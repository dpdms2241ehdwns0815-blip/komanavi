#!/usr/bin/env python3
"""
KomaNavi Data Pipeline — Diff-Hash Upsert & HTTP Conditional Fetch (`scripts/lib/diff_sync_helper.py`)
======================================================================================================
Provides two non-destructive, env-gated optimization layers:
  1. `KOMANAVI_DIFF_HASH_UPSERT=1`:
       Computes deterministic SHA-256 `raw_content_hash` per course and filters out unchanged
       courses before Postgres Upsert (minimizing WAL, disk I/O, and index bloat).
  2. `ConditionalHttpState` / `conditional_fetch()`:
       Sends `If-None-Match` (`ETag`) and `If-Modified-Since` on static/semi-static syllabus
       list pages so `304 Not Modified` responses skip redundant parsing in 0ms.
  3. `KOMANAVI_R2_RAW_ARCHIVE=1`:
       Delegates raw full-text archiving to `r2_raw_archive.archive_courses_batch_to_r2()`.

Usage:
  python scripts/lib/diff_sync_helper.py --self-test
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

SCRIPT_LIB_DIR = Path(__file__).resolve().parent
SCRIPTS_DIR = SCRIPT_LIB_DIR.parent
REPO_ROOT = SCRIPTS_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from lib.r2_raw_archive import archive_courses_batch_to_r2, pack_raw_syllabus_gz  # noqa: E402

DEFAULT_HASH_CACHE_DIR = REPO_ROOT / "data" / "diff_hash_cache"
DEFAULT_HTTP_CACHE_PATH = REPO_ROOT / "data" / "http_conditional_cache.json"


def compute_record_raw_hash(course: Dict[str, Any]) -> str:
    """Compute canonical SHA-256 `raw_content_hash` matching `r2_raw_archive.pack_raw_syllabus_gz`."""
    _, digest = pack_raw_syllabus_gz(course)
    return digest


def _atomic_write_json(path: Path, payload: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8")
    os.replace(tmp, path)


class LocalDiffHashCache:
    """Per-(academic_year, university_id) SHA-256 hash store for diff-only Upsert filtering."""

    def __init__(self, univ_id: str, year: str, *, cache_dir: Path = DEFAULT_HASH_CACHE_DIR) -> None:
        self.univ_id = str(univ_id).strip()
        self.year = str(year).strip()
        self.path = Path(cache_dir) / f"{self.year}_{self.univ_id}.json"

    def load(self) -> Dict[str, str]:
        if not self.path.exists():
            return {}
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                return {str(k): str(v) for k, v in raw.items()}
        except Exception:
            return {}
        return {}

    def save(self, hashes: Dict[str, str]) -> None:
        _atomic_write_json(self.path, hashes)


def filter_changed_courses(
    courses: Sequence[Dict[str, Any]],
    known_hashes: Optional[Dict[str, str]] = None,
) -> Tuple[List[Dict[str, Any]], int, Dict[str, str]]:
    """
    Annotate every course with `raw_content_hash` and return only changed/new records:
    `(changed_courses, unchanged_count, merged_hashes)`.
    """
    merged: Dict[str, str] = dict(known_hashes or {})
    changed: List[Dict[str, Any]] = []
    unchanged = 0

    for item in courses:
        code = str(item.get("course_code") or item.get("code") or "").strip()
        if not code:
            continue
        h = str(item.get("raw_content_hash") or "") or compute_record_raw_hash(item)
        item["raw_content_hash"] = h
        if merged.get(code) == h:
            unchanged += 1
            continue
        merged[code] = h
        changed.append(item)

    return changed, unchanged, merged


class ConditionalHttpState:
    """Stores per-URL `ETag` and `Last-Modified` validators for 304 Not Modified skipping."""

    def __init__(self, path: Path = DEFAULT_HTTP_CACHE_PATH) -> None:
        self.path = Path(path)

    def load(self) -> Dict[str, Dict[str, str]]:
        if not self.path.exists():
            return {}
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            return raw if isinstance(raw, dict) else {}
        except Exception:
            return {}

    def save(self, data: Dict[str, Dict[str, str]]) -> None:
        _atomic_write_json(self.path, data)

    def build_headers(self, url: str) -> Dict[str, str]:
        entry = self.load().get(url) or {}
        out: Dict[str, str] = {}
        if entry.get("etag"):
            out["If-None-Match"] = entry["etag"]
        if entry.get("last_modified"):
            out["If-Modified-Since"] = entry["last_modified"]
        return out

    def update(self, url: str, resp_headers: Dict[str, str]) -> None:
        lower = {k.lower(): v for k, v in resp_headers.items()}
        etag = (lower.get("etag") or "").strip()
        lm = (lower.get("last-modified") or "").strip()
        if not etag and not lm:
            return
        data = self.load()
        entry = dict(data.get(url) or {})
        if etag:
            entry["etag"] = etag
        if lm:
            entry["last_modified"] = lm
        data[url] = entry
        self.save(data)


HttpFetcher = Callable[[str, Dict[str, str], float], Tuple[int, Dict[str, str], bytes]]


def _default_conditional_fetcher(url: str, headers: Dict[str, str], timeout: float) -> Tuple[int, Dict[str, str], bytes]:
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, dict(resp.headers.items()), resp.read()
    except urllib.error.HTTPError as exc:
        if exc.code == 304:
            return 304, dict(exc.headers.items()), b""
        raise


def conditional_fetch(
    url: str,
    state: Optional[ConditionalHttpState] = None,
    *,
    extra_headers: Optional[Dict[str, str]] = None,
    timeout_sec: float = 20.0,
    fetcher_fn: Optional[HttpFetcher] = None,
) -> Tuple[bool, int, bytes]:
    """
    Fetch `url` with `If-None-Match` / `If-Modified-Since`.
    Returns `(not_modified, http_status, body_bytes)`.
    """
    st = state or ConditionalHttpState()
    req_headers = dict(extra_headers or {})
    req_headers.update(st.build_headers(url))
    fetch = fetcher_fn or _default_conditional_fetcher

    status, resp_headers, body = fetch(url, req_headers, timeout_sec)
    if status == 304:
        return True, 304, b""
    if status == 200:
        st.update(url, resp_headers)
    return False, status, body


def apply_env_gated_pipeline_hooks(
    univ_id: str,
    year: str,
    courses: List[Dict[str, Any]],
    *,
    dry_run: bool = False,
    cache_dir: Path = DEFAULT_HASH_CACHE_DIR,
    r2_client: Optional[Any] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """
    Non-destructive env-gated post-crawl optimization hook for `_base_sync.py`:
      - `KOMANAVI_R2_RAW_ARCHIVE=1`: uploads full raw syllabus `.json.gz` to Private R2 bucket
      - `KOMANAVI_DIFF_HASH_UPSERT=1`: filters out courses whose `raw_content_hash` is unchanged
    When neither env var is enabled (default CLI / CI), returns `(courses, {})` untouched.
    """
    r2_on = os.environ.get("KOMANAVI_R2_RAW_ARCHIVE", "").strip() == "1"
    diff_on = os.environ.get("KOMANAVI_DIFF_HASH_UPSERT", "").strip() == "1"
    if not r2_on and not diff_on:
        return courses, {}

    meta: Dict[str, Any] = {}
    cache = LocalDiffHashCache(univ_id, year, cache_dir=cache_dir)
    known_hashes = cache.load() if (diff_on or r2_on) else {}

    if r2_on and not dry_run and courses:
        try:
            r2_stats = archive_courses_batch_to_r2(
                courses,
                year,
                univ_id,
                client=r2_client,
                existing_hashes=known_hashes,
            )
            meta["r2_raw_archive"] = r2_stats
        except Exception as exc:
            meta["r2_raw_archive_error"] = str(exc)[:240]

    target_courses = courses
    if diff_on and courses:
        changed, unchanged, merged = filter_changed_courses(courses, known_hashes)
        meta["diff_hash_changed"] = len(changed)
        meta["diff_hash_skipped"] = unchanged
        if not dry_run:
            cache.save(merged)
            target_courses = changed

    return target_courses, meta


def run_self_test() -> None:
    """Verify SHA-256 diff filtering, cache persistence, 304 Not Modified skip, and env-gated isolation."""
    c1 = {"university_id": "utokyo", "academic_year": "2026", "course_code": "A001", "title": "経済学", "raw_syllabus_text": "試験70% レポート30%"}
    c2 = {"university_id": "utokyo", "academic_year": "2026", "course_code": "A002", "title": "統計学", "raw_syllabus_text": "レポート100%"}

    # 1. Diff-hash filtering: run 1 -> 2 changed; run 2 (c2 modified) -> only c2 changed
    changed1, skip1, merged1 = filter_changed_courses([dict(c1), dict(c2)], {})
    assert len(changed1) == 2 and skip1 == 0 and len(merged1["A001"]) == 64

    c2_mod = dict(c2, raw_syllabus_text="レポート80% 出席20%")
    changed2, skip2, merged2 = filter_changed_courses([dict(c1), c2_mod], merged1)
    assert len(changed2) == 1 and changed2[0]["course_code"] == "A002" and skip2 == 1
    assert merged2["A001"] == merged1["A001"] and merged2["A002"] != merged1["A002"]

    # 2. HTTP Conditional 304 Not Modified check
    with tempfile.TemporaryDirectory() as td:
        http_state = ConditionalHttpState(Path(td) / "http_cond.json")
        seen_headers: List[Dict[str, str]] = []

        def fake_fetch(url: str, hdrs: Dict[str, str], _t: float) -> Tuple[int, Dict[str, str], bytes]:
            seen_headers.append(dict(hdrs))
            if hdrs.get("If-None-Match") == '"v1-etag"':
                return 304, {}, b""
            return 200, {"ETag": '"v1-etag"', "Last-Modified": "Thu, 03 Dec 2026 00:00:00 GMT"}, b"<html>list</html>"

        nm1, st1, body1 = conditional_fetch("https://example.ac.jp/list", http_state, fetcher_fn=fake_fetch)
        assert nm1 is False and st1 == 200 and body1 == b"<html>list</html>"
        nm2, st2, body2 = conditional_fetch("https://example.ac.jp/list", http_state, fetcher_fn=fake_fetch)
        assert nm2 is True and st2 == 304 and body2 == b""
        assert seen_headers[1].get("If-None-Match") == '"v1-etag"'

        # 3. Env-gated isolation: unset env returns list untouched; enabled filters via cache
        prev_diff = os.environ.pop("KOMANAVI_DIFF_HASH_UPSERT", None)
        prev_r2 = os.environ.pop("KOMANAVI_R2_RAW_ARCHIVE", None)
        try:
            out_off, meta_off = apply_env_gated_pipeline_hooks("utokyo", "2026", [dict(c1)], cache_dir=Path(td))
            assert len(out_off) == 1 and meta_off == {}

            os.environ["KOMANAVI_DIFF_HASH_UPSERT"] = "1"
            out_on1, meta_on1 = apply_env_gated_pipeline_hooks("utokyo", "2026", [dict(c1), dict(c2)], cache_dir=Path(td))
            assert len(out_on1) == 2 and meta_on1["diff_hash_skipped"] == 0
            out_on2, meta_on2 = apply_env_gated_pipeline_hooks("utokyo", "2026", [dict(c1), dict(c2)], cache_dir=Path(td))
            assert len(out_on2) == 0 and meta_on2["diff_hash_skipped"] == 2
        finally:
            if prev_diff is not None:
                os.environ["KOMANAVI_DIFF_HASH_UPSERT"] = prev_diff
            else:
                os.environ.pop("KOMANAVI_DIFF_HASH_UPSERT", None)
            if prev_r2 is not None:
                os.environ["KOMANAVI_R2_RAW_ARCHIVE"] = prev_r2

    print("[SELF-TEST PASSED] diff_sync_helper.py verified (SHA256-Diff=OK, HTTP-304=OK, EnvGate=OK).")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi Diff-Hash & Conditional HTTP Sync Helper")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
