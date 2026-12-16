#!/usr/bin/env python3
"""
KomaNavi v14.0 — R2-First Direct Syllabus & Catalog Store (`scripts/lib/r2_direct_store.py`)
============================================================================================
Enables 100% Supabase-DB-Free ("0 MB DB Growth") crawling and catalog publishing directly
against Cloudflare R2 (10 GB free storage, 0 egress):

  1. Private Raw Full-Text Archive (`komanavi-raw-syllabi`):
       - `raw_syllabi/{year}/{db_univ_id}/{course_code}.json.gz` (full-text syllabus + metadata)
       - `raw_syllabi/{year}/{db_univ_id}/_index.json.gz`        (per-univ code/hash + §0-2 record index)
  2. Public Search Catalog (`komanavi-catalog`):
       - `catalog/{year}/{db_univ_id}.v{YYYYMMDDHHMM}.json`      (immutable §0-2 search bundle)
       - `catalog/{year}/manifest.json`                          (cross-process locked atomic update)

Key properties:
  - 0-second `--skip-existing` and Diff-Hash incremental updates without touching Supabase Postgres!
  - Automatically seeds `_index.json.gz` from existing `komanavi-catalog` bundle on first run so
    previously exported universities (158k+ courses) are never lost or redundantly re-crawled.
  - Cross-process Windows file lock (`msvcrt.locking`) prevents 15 parallel workers from clobbering
    `manifest.json` during concurrent catalog updates.

Usage:
  python scripts/lib/r2_direct_store.py --self-test
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
import gzip
import hashlib
import json
import os
from pathlib import Path
import sys
import threading
import time
import re
import urllib.parse
import uuid
from typing import Any, Callable, Dict, List, Optional, Sequence, Set, Tuple

SCRIPT_LIB_DIR = Path(__file__).resolve().parent
SCRIPTS_DIR = SCRIPT_LIB_DIR.parent
REPO_ROOT = SCRIPTS_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from lib.crawler_engines import resolve_db_university_id  # noqa: E402
from lib.r2_raw_archive import (  # noqa: E402
    R2Config,
    R2ObjectNotFoundError,
    R2SigV4Client,
    build_raw_syllabus_key,
    pack_raw_syllabus_gz,
)
from lib.completeness_oracle import COMPLETENESS_FAILURES  # noqa: E402
from lib.crawl_denylist import blocked_university_ids
from lib.failure_guard import sanitize_url_for_log  # noqa: E402

JST = timezone(timedelta(hours=9))
CATALOG_SCHEMA_VERSION = 1
CACHE_CONTROL_BUNDLE = "public, max-age=31536000, immutable"
CACHE_CONTROL_MANIFEST = "public, max-age=300"
DEFAULT_R2_CHUNK_SIZE = 100
MANIFEST_LOCK_PATH = REPO_ROOT / "data" / "r2_manifest.lock"
REGISTRY_PATH = SCRIPTS_DIR / "komanavi_verified_urls_50.json"

_DAY_JP = {0: "月", 1: "火", 2: "水", 3: "木", 4: "金", 5: "土", 6: "集中"}


class _R2ManifestFileLock:
    """Cross-process exclusive lock guarding concurrent `manifest.json` read-modify-write across workers."""

    def __init__(self, lock_path: Path = MANIFEST_LOCK_PATH, timeout_sec: float = 30.0) -> None:
        self._lock_path = Path(lock_path)
        self._timeout_sec = max(1.0, float(timeout_sec))
        self._fh: Any = None

    def __enter__(self) -> "_R2ManifestFileLock":
        self._lock_path.parent.mkdir(parents=True, exist_ok=True)
        self._fh = open(self._lock_path, "a+b")
        deadline = time.monotonic() + self._timeout_sec
        while True:
            try:
                if os.name == "nt":
                    import msvcrt

                    self._fh.seek(0)
                    msvcrt.locking(self._fh.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl

                    fcntl.flock(self._fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                return self
            except OSError:
                if time.monotonic() >= deadline:
                    return self
                time.sleep(0.1)

    def __exit__(self, _exc_type: Any, _exc: Any, _tb: Any) -> None:
        if self._fh is None:
            return
        try:
            if os.name == "nt":
                import msvcrt

                self._fh.seek(0)
                msvcrt.locking(self._fh.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl

                fcntl.flock(self._fh.fileno(), fcntl.LOCK_UN)
        except OSError:
            pass
        try:
            self._fh.close()
        except OSError:
            pass
        self._fh = None


def _lookup_university_display_name(univ_id: str) -> str:
    db_uid = resolve_db_university_id(univ_id)
    try:
        data = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
        for u in data.get("universities") or []:
            if u.get("id") == univ_id or resolve_db_university_id(str(u.get("id") or "")) == db_uid:
                return str(u.get("name") or db_uid)
    except Exception:
        pass
    return db_uid


def _format_day_period(day: Any, period: Any) -> str:
    if day is None:
        return "その他"
    try:
        d_int = int(day)
    except (TypeError, ValueError):
        return "その他"
    if d_int == 6:
        return "集中"
    d_lbl = _DAY_JP.get(d_int)
    if not d_lbl:
        return "その他"
    if period is not None:
        try:
            p_int = int(period)
            if 1 <= p_int <= 7:
                return f"{d_lbl}{p_int}"
        except (TypeError, ValueError):
            pass
    return d_lbl


def _extract_summary_tags(course: Dict[str, Any]) -> List[str]:
    tags: List[str] = []
    raw_ai = course.get("ai_tags")
    if isinstance(raw_ai, list):
        for t in raw_ai:
            s = str(t or "").strip()
            if s and s not in tags:
                tags.append(s[:32])
    st = course.get("structured_tags")
    if isinstance(st, dict):
        mode = str(st.get("delivery_mode") or "").strip()
        if mode and mode not in tags:
            tags.append(mode)
        score = st.get("rakutan_score")
        if isinstance(score, (int, float)) and score >= 75 and "楽単傾向" not in tags:
            tags.append("楽単傾向")
        if st.get("has_final_exam") is False and "試験なし" not in tags:
            tags.append("試験なし")
        if st.get("attendance_required") is False and "出席なし" not in tags:
            tags.append("出席なし")
        if st.get("open_book_exam") is True and "持ち込み可" not in tags:
            tags.append("持ち込み可")
        lang = str(st.get("language") or "").strip()
        if lang and lang.lower() != "ja" and f"lang:{lang}" not in tags:
            tags.append(f"lang:{lang}")
    return tags[:10]


def course_to_catalog_record(course: Dict[str, Any], db_univ_id: str, year: str) -> Dict[str, Any]:
    """Convert a normalized crawler course dict into the §0-2 lightweight catalog schema (zero raw text)."""
    code = str(course.get("course_code") or course.get("code") or "").strip()
    sem = str(course.get("semester") or course.get("term") or "春学期").strip() or "春学期"
    # Deterministic UUIDv5 when not already assigned by DB
    existing_id = str(course.get("id") or "").strip()
    cid = existing_id or str(uuid.uuid5(uuid.NAMESPACE_URL, f"komanavi:{year}:{db_univ_id}:{sem}:{code}"))
    prof = str(course.get("professor_name") or course.get("professor") or "未定").strip() or "未定"
    campus = str(course.get("campus_name") or course.get("campus_code") or course.get("campus") or "").strip()
    try:
        credits_val: Any = round(float(course.get("credits")), 1) if course.get("credits") is not None else 2.0
    except (TypeError, ValueError):
        credits_val = 2.0

    day_period = str(course.get("day_period") or "").strip() or _format_day_period(
        course.get("day") if course.get("day") is not None else course.get("day_of_week"),
        course.get("period"),
    )
    return {
        "id": cid,
        "university_id": db_univ_id,
        "code": code,
        "title": str(course.get("title") or "").strip(),
        "professor": prof,
        "faculty": str(course.get("faculty_name") or course.get("faculty") or "").strip(),
        "term": sem,
        "day_period": day_period,
        "credits": credits_val,
        "campus": campus,
        "syllabus_url": _public_syllabus_url(str(course.get("syllabus_url") or "")),
        "ai_summary_tags": _extract_summary_tags(course),
    }


def _public_syllabus_url(value: str) -> str:
    try:
        parts = urllib.parse.urlsplit(sanitize_url_for_log(value))
    except ValueError:
        return ""
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return ""
    query = [(key, val) for key, val in urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
             if "REDACTED" not in val]
    path = re.sub(r"(?i);jsessionid=\[REDACTED\]", "", parts.path)
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, path, urllib.parse.urlencode(query), ""))


def build_r2_index_key(academic_year: Any, univ_id: str) -> str:
    db_uid = resolve_db_university_id(univ_id)
    return f"raw_syllabi/{str(academic_year).strip()}/{db_uid}/_index.json.gz"


def _get_r2_client(r2_client: Optional[R2SigV4Client] = None) -> R2SigV4Client:
    return r2_client or R2SigV4Client(R2Config.from_env())


def fetch_r2_manifest(
    academic_year: Any = 2026,
    *,
    r2_client: Optional[R2SigV4Client] = None,
) -> Dict[str, Any]:
    r2 = _get_r2_client(r2_client)
    m_key = f"catalog/{str(academic_year).strip()}/manifest.json"
    try:
        raw = r2.get_object(r2.config.bucket_catalog, m_key)
        parsed = json.loads(raw.decode("utf-8") or "{}")
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


def _read_catalog_metadata(r2: R2SigV4Client, key: str) -> Dict[str, Any]:
    try:
        parsed = json.loads(r2.get_object(r2.config.bucket_catalog, key))
    except (R2ObjectNotFoundError, FileNotFoundError):
        return {}
    if not isinstance(parsed, dict):
        raise ValueError("Invalid R2 catalogue metadata")
    return parsed


def fetch_published_count_metadata(
    academic_year: Any, *, r2_client: Optional[R2SigV4Client] = None,
    university_id: Optional[str] = None,
) -> Dict[str, Dict[str, Any]]:
    """Return published metadata and the best observed count, independent of private checkpoints."""
    r2 = _get_r2_client(r2_client)
    root = f"catalog/{academic_year}"
    manifest = _read_catalog_metadata(r2, f"{root}/manifest.json")
    entries = manifest.get("universities") or {}
    if not isinstance(entries, dict):
        raise ValueError("Invalid R2 university manifest")
    if university_id:
        uid = resolve_db_university_id(university_id)
        counts = {uid: dict(entries[uid])} if isinstance(entries.get(uid), dict) else {}
        keys = [f"{root}/_entries/{uid}.json"]
    else:
        counts = {uid: dict(meta) for uid, meta in entries.items() if isinstance(meta, dict)}
        keys = [str(obj["key"]) for obj in r2.list_objects(r2.config.bucket_catalog, prefix=f"{root}/_entries/")
                if str(obj.get("key") or "").endswith(".json")]

    with ThreadPoolExecutor(max_workers=6) as pool:
        for key, entry in zip(keys, pool.map(lambda key: _read_catalog_metadata(r2, key), keys)):
            if not entry:
                continue
            uid = key.rsplit("/", 1)[-1].removesuffix(".json")
            previous = counts.get(uid, {})
            latest = entry if str(entry.get("version") or "") >= str(previous.get("version") or "") else previous
            counts[uid] = {
                **latest,
                "high_water_count": max(
                    int(meta.get(field) or 0)
                    for meta in (entry, previous) for field in ("count", "high_water_count")
                ),
            }
    return counts


def fetch_r2_manifest_counts(
    academic_year: Any = 2026,
    *,
    r2_client: Optional[R2SigV4Client] = None,
) -> Tuple[Dict[str, Tuple[int, str]], Dict[str, Any]]:
    """Fast 1-request lookup of `{db_univ_id: (course_count, generated_at)}` directly from R2 `manifest.json`."""
    man = fetch_r2_manifest(academic_year, r2_client=r2_client)
    gen_at = str(man.get("generated_at") or "")
    univs = man.get("universities") if isinstance(man.get("universities"), dict) else {}
    counts: Dict[str, Tuple[int, str]] = {}
    for db_uid, meta in univs.items():
        if isinstance(meta, dict):
            ver = str(meta.get("version") or "")
            ts_lbl = f"{ver[:4]}-{ver[4:6]}-{ver[6:8]} {ver[8:10]}:{ver[10:12]}" if len(ver) >= 12 else gen_at
            counts[str(db_uid)] = (int(meta.get("count") or 0), ts_lbl)
    return counts, man


def load_r2_university_index(
    univ_id: str,
    academic_year: Any = 2026,
    *,
    r2_client: Optional[R2SigV4Client] = None,
    seed_from_catalog: bool = True,
) -> Dict[str, Dict[str, Any]]:
    """
    Load per-university index `{course_code: {syllabus_hash, raw_r2_key, record}}` from Private R2.
    If `_index.json.gz` does not exist yet and `seed_from_catalog=True`, seeds seamlessly from the
    active `komanavi-catalog` bundle so previously exported courses are preserved and skipped in 0s.
    """
    r2 = _get_r2_client(r2_client)
    db_uid = resolve_db_university_id(univ_id)
    yr = str(academic_year).strip()
    candidate_keys = [build_r2_index_key(yr, db_uid)]
    raw_uid = str(univ_id or "").strip().lower()
    if raw_uid and raw_uid != db_uid:
        alt_key = f"raw_syllabi/{yr}/{raw_uid}/_index.json.gz"
        if alt_key not in candidate_keys:
            candidate_keys.append(alt_key)

    for idx_key in candidate_keys:
        try:
            gz = r2.get_object(r2.config.bucket_raw, idx_key)
            # Tolerate both raw gzip bytes (\x1f\x8b) and transport-decompressed UTF-8 JSON bytes
            raw_bytes = gzip.decompress(gz) if gz[:2] == b"\x1f\x8b" else gz
            parsed = json.loads(raw_bytes.decode("utf-8") or "{}")
            if isinstance(parsed, dict) and parsed:
                return parsed
        except (R2ObjectNotFoundError, FileNotFoundError):
            continue
        except Exception as exc:
            print(f"[R2-INDEX-WARN] {univ_id} ({idx_key}): {type(exc).__name__}: {str(exc)[:120]}", flush=True)
            continue

    if not seed_from_catalog:
        return {}

    # Seed from existing public catalog bundle if present (preserves all 158k+ previously exported courses!)
    seeded: Dict[str, Dict[str, Any]] = {}
    try:
        man = fetch_r2_manifest(yr, r2_client=r2)
        u_meta = (man.get("universities") or {}).get(db_uid)
        if isinstance(u_meta, dict) and u_meta.get("file"):
            bundle_raw = r2.get_object(r2.config.bucket_catalog, str(u_meta["file"]))
            items = json.loads(bundle_raw.decode("utf-8") or "[]")
            if isinstance(items, list):
                for rec in items:
                    if not isinstance(rec, dict):
                        continue
                    code = str(rec.get("code") or "").strip()
                    if not code:
                        continue
                    seeded[code] = {
                        "syllabus_hash": "",
                        "raw_present": False,
                        "raw_r2_key": build_raw_syllabus_key(yr, db_uid, code),
                        "record": rec,
                    }
    except Exception:
        pass
    return seeded


def extract_raw_present_codes(index_map: Optional[Dict[str, Any]]) -> Set[str]:
    """Return only course codes that have a real raw syllabus object uploaded in R2 (non-empty hash)."""
    if not isinstance(index_map, dict):
        return set()
    return {
        str(code)
        for code, entry in index_map.items()
        if isinstance(entry, dict)
        and entry.get("raw_present") is not False
        and bool(str(entry.get("syllabus_hash") or "").strip())
    }


def catalog_matches_raw_index(
    univ_id: str, year: str, metadata: Dict[str, Any], *, r2_client: R2SigV4Client,
) -> bool:
    count = int(metadata.get("count") or 0)
    file = metadata.get("file")
    if count <= 0 or not isinstance(file, str) or not file:
        return False
    index = load_r2_university_index(univ_id, year, r2_client=r2_client, seed_from_catalog=False)
    raw_codes = extract_raw_present_codes(index)
    if len(index) != count or len(raw_codes) != count:
        return False
    try:
        bundle = json.loads(r2_client.get_object(r2_client.config.bucket_catalog, file))
    except (R2ObjectNotFoundError, FileNotFoundError, ValueError):
        return False
    if not isinstance(bundle, list) or len(bundle) != count:
        return False
    catalog_codes = {str(row.get("code") or "").strip() for row in bundle if isinstance(row, dict)}
    return "" not in catalog_codes and catalog_codes == raw_codes


def _encode_json_utf8(obj: Any, **dumps_kwargs: Any) -> bytes:
    """Serialize JSON to UTF-8 bytes, replacing stray lone UTF-16 surrogates safely."""
    return json.dumps(obj, ensure_ascii=False, **dumps_kwargs).encode("utf-8", errors="replace")


def save_r2_university_index(
    univ_id: str,
    academic_year: Any,
    index_map: Dict[str, Dict[str, Any]],
    *,
    r2_client: Optional[R2SigV4Client] = None,
) -> str:
    r2 = _get_r2_client(r2_client)
    db_uid = resolve_db_university_id(univ_id)
    idx_key = build_r2_index_key(academic_year, db_uid)
    canonical = _encode_json_utf8(index_map, sort_keys=True, separators=(",", ":"))
    gz_bytes = gzip.compress(canonical, compresslevel=6, mtime=0)
    r2.put_object(
        r2.config.bucket_raw,
        idx_key,
        gz_bytes,
        content_type="application/json",
        content_encoding="gzip",
    )
    return idx_key


FACULTY_REGRESSION_PREV_THRESHOLD = 0.90
FACULTY_REGRESSION_NEW_FLOOR = 0.80


def compute_faculty_fill_ratio(records: Sequence[Dict[str, Any]]) -> Tuple[int, float]:
    """Return `(filled_count, ratio_4dp)` for non-empty `faculty` values in a catalog record list."""
    total = len(records)
    if total <= 0:
        return 0, 0.0
    filled = sum(
        1
        for rec in records
        if isinstance(rec, dict) and bool(str(rec.get("faculty") or rec.get("f") or "").strip())
    )
    return filled, round(filled / total, 4)


def publish_r2_university_catalog(
    univ_id: str,
    academic_year: Any = 2026,
    *,
    univ_name: Optional[str] = None,
    index_map: Optional[Dict[str, Dict[str, Any]]] = None,
    r2_client: Optional[R2SigV4Client] = None,
    prune_superseded: bool = True,
    lock_path: Path = MANIFEST_LOCK_PATH,
    now_jst: Optional[datetime] = None,
    aborted_by_breaker: bool = False,
    failure_category: Optional[str] = None,
    enriched_count: Optional[int] = None,
    min_enriched_to_publish: int = 1,
    completion_ratio: Optional[float] = None,
    min_prev_faculty_ratio: float = FACULTY_REGRESSION_PREV_THRESHOLD,
    min_new_faculty_ratio: float = FACULTY_REGRESSION_NEW_FLOOR,
    allow_faculty_regression: bool = False,
) -> Dict[str, Any]:
    """
    Build §0-2 catalog JSON bundle for `univ_id` directly from R2 `_index.json.gz`,
    upload immutable versioned file if SHA-256 changed, atomically merge into `manifest.json`
    under cross-process lock, and prune superseded old versions of this university.
    Enforces No-Clobber protection when aborted by CircuitBreaker, blocked by
    NIGHT_MAINTENANCE / GEO_OR_WAF_BLOCKED, or when `enriched_count == 0`.
    """
    db_uid = resolve_db_university_id(univ_id)
    if str(univ_id).strip().lower() in blocked_university_ids() or db_uid in blocked_university_ids():
        raise ValueError("PERMANENTLY_EXCLUDED_UNIVERSITY")
    r2 = _get_r2_client(r2_client)
    yr = str(academic_year).strip()
    m_key = f"catalog/{yr}/manifest.json"
    bkt_cat = r2.config.bucket_catalog
    eff_cat = str(failure_category or "").strip().upper()

    if enriched_count is not None and int(enriched_count) <= 0:
        prev_man = fetch_r2_manifest(yr, r2_client=r2)
        prev_univs = prev_man.get("universities") if isinstance(prev_man.get("universities"), dict) else {}
        prev_meta = prev_univs.get(db_uid) if isinstance(prev_univs.get(db_uid), dict) else None
        prev_cnt = int((prev_meta or {}).get("count") or 0)
        print(
            f"  [R2-NO-CLOBBER] {db_uid}: blocked publish because enriched=0 (preserved existing count={prev_cnt}).",
            flush=True,
        )
        return {
            "university_id": db_uid,
            "count": prev_cnt,
            "file": (prev_meta or {}).get("file"),
            "uploaded": False,
            "skipped_unchanged": False,
            "blocked_no_clobber": True,
            "preserved_existing": True,
            "reason": "enriched_count_zero",
        }

    if eff_cat in COMPLETENESS_FAILURES or eff_cat in (
        "NIGHT_MAINTENANCE", "GEO_OR_WAF_BLOCKED", "RATE_LIMIT_429", "UPSTREAM_5XX_TRANSIENT",
    ):
        prev_man = fetch_r2_manifest(yr, r2_client=r2)
        prev_univs = prev_man.get("universities") if isinstance(prev_man.get("universities"), dict) else {}
        prev_meta = prev_univs.get(db_uid) if isinstance(prev_univs.get(db_uid), dict) else None
        prev_cnt = int((prev_meta or {}).get("count") or 0)
        allow_initial_transient = (
            eff_cat == "UPSTREAM_5XX_TRANSIENT"
            and prev_cnt == 0
            and not aborted_by_breaker
            and (enriched_count is None or int(enriched_count) >= max(1, int(min_enriched_to_publish)))
            and (completion_ratio is not None and float(completion_ratio) >= 0.95)
        )
        if not allow_initial_transient:
            print(
                f"  [R2-NO-CLOBBER] {db_uid}: blocked publish on {eff_cat} (preserved existing count={prev_cnt}).",
                flush=True,
            )
            return {
                "university_id": db_uid,
                "count": prev_cnt,
                "file": (prev_meta or {}).get("file"),
                "uploaded": False,
                "skipped_unchanged": False,
                "blocked_no_clobber": True,
                "preserved_existing": True,
                "reason": f"blocked_{eff_cat}",
            }

    idx_data = index_map if index_map is not None else load_r2_university_index(db_uid, yr, r2_client=r2)
    records = [
        entry["record"]
        for code in sorted(idx_data.keys())
        for entry in (idx_data[code],)
        if isinstance(entry, dict) and isinstance(entry.get("record"), dict)
    ]
    if not records:
        return {
            "university_id": db_uid,
            "count": 0,
            "uploaded": False,
            "skipped_unchanged": True,
            "preserved_existing": True,
        }

    if aborted_by_breaker:
        prev_man = fetch_r2_manifest(yr, r2_client=r2)
        prev_univs = prev_man.get("universities") if isinstance(prev_man.get("universities"), dict) else {}
        prev_meta = prev_univs.get(db_uid) if isinstance(prev_univs.get(db_uid), dict) else None
        prev_cnt = int((prev_meta or {}).get("count") or 0)
        below_min = enriched_count is None or int(enriched_count) < max(1, int(min_enriched_to_publish))
        shrinks_existing = prev_cnt > 0 and len(records) < prev_cnt
        if below_min or shrinks_existing:
            reason = "aborted_below_min_enriched" if below_min else "aborted_shrinks_existing"
            print(
                f"  [R2-NO-CLOBBER] {db_uid}: blocked publish on CircuitBreakerTripped ({reason}, "
                f"records={len(records)}, prev={prev_cnt}, enriched={enriched_count}).",
                flush=True,
            )
            return {
                "university_id": db_uid,
                "count": prev_cnt,
                "file": (prev_meta or {}).get("file"),
                "uploaded": False,
                "skipped_unchanged": False,
                "blocked_no_clobber": True,
                "preserved_existing": True,
                "reason": reason,
            }

    ref_now = (now_jst or datetime.now(JST)).astimezone(JST)
    version = ref_now.strftime("%Y%m%d%H%M")
    fac_filled, fac_ratio = compute_faculty_fill_ratio(records)
    bundle_bytes = _encode_json_utf8(records, separators=(",", ":"))
    bundle_sha = hashlib.sha256(bundle_bytes).hexdigest()
    bundle_key = f"catalog/{yr}/{db_uid}.v{version}-{bundle_sha[:12]}.json"
    display_name = univ_name or _lookup_university_display_name(univ_id)

    with _R2ManifestFileLock(lock_path=lock_path):
        prev_man = fetch_r2_manifest(yr, r2_client=r2)
        prev_univs = prev_man.get("universities") if isinstance(prev_man.get("universities"), dict) else {}
        prev_meta = prev_univs.get(db_uid) if isinstance(prev_univs.get(db_uid), dict) else None
        entry_key = f"catalog/{yr}/_entries/{db_uid}.json"
        previous_entry = _read_catalog_metadata(r2, entry_key)
        high_water = max(
            len(records),
            *(int(meta.get(field) or 0) for meta in (prev_meta or {}, previous_entry)
              for field in ("count", "high_water_count")),
        )
        prev_fac_ratios = [
            float(meta["faculty_fill_ratio"])
            for meta in (prev_meta or {}, previous_entry)
            if isinstance(meta.get("faculty_fill_ratio"), (int, float))
        ]
        prev_fac_ratio = max(prev_fac_ratios) if prev_fac_ratios else 0.0
        prev_cnt = int((prev_meta or previous_entry or {}).get("count") or 0)

        if (
            not allow_faculty_regression
            and prev_cnt > 0
            and prev_fac_ratio >= float(min_prev_faculty_ratio)
            and fac_ratio < float(min_new_faculty_ratio)
        ):
            print(
                f"  [R2-NO-CLOBBER] {db_uid}: blocked publish on FACULTY_QUALITY_REGRESSION "
                f"(prev_faculty_fill_ratio={prev_fac_ratio:.1%} -> new={fac_ratio:.1%}, preserved existing count={prev_cnt}).",
                flush=True,
            )
            return {
                "university_id": db_uid,
                "count": prev_cnt,
                "file": (prev_meta or previous_entry or {}).get("file"),
                "faculty_fill_ratio": fac_ratio,
                "prev_faculty_fill_ratio": prev_fac_ratio,
                "uploaded": False,
                "skipped_unchanged": False,
                "blocked_no_clobber": True,
                "preserved_existing": True,
                "reason": "faculty_quality_regression",
            }

        if prev_meta and prev_meta.get("sha256") == bundle_sha and prev_meta.get("file"):
            return {
                "university_id": db_uid,
                "count": len(records),
                "file": prev_meta["file"],
                "sha256": bundle_sha,
                "faculty_fill_ratio": fac_ratio,
                "faculty_filled_count": fac_filled,
                "uploaded": False,
                "skipped_unchanged": True,
                "pruned": 0,
            }

        r2.put_object(
            bkt_cat,
            bundle_key,
            bundle_bytes,
            content_type="application/json; charset=utf-8",
            cache_control=CACHE_CONTROL_BUNDLE,
        )

        entry_meta = {
            "name": display_name,
            "version": version,
            "sha256": bundle_sha,
            "count": len(records),
            "high_water_count": high_water,
            "faculty_filled_count": fac_filled,
            "faculty_fill_ratio": fac_ratio,
            "bytes": len(bundle_bytes),
            "file": bundle_key,
        }
        # Disjoint per-university entry key prevents lost-updates across parallel GitHub Actions VMs
        r2.put_object(
            bkt_cat,
            entry_key,
            _encode_json_utf8(entry_meta),
            content_type="application/json; charset=utf-8",
            cache_control=CACHE_CONTROL_MANIFEST,
        )

        merged_univs = dict(prev_univs)
        merged_univs[db_uid] = entry_meta
        new_man = {
            "academic_year": int(yr),
            "generated_at": ref_now.isoformat(timespec="seconds"),
            "schema_version": CATALOG_SCHEMA_VERSION,
            "universities": dict(sorted(merged_univs.items())),
        }
        r2.put_object(
            bkt_cat,
            m_key,
            _encode_json_utf8(new_man, indent=2),
            content_type="application/json; charset=utf-8",
            cache_control=CACHE_CONTROL_MANIFEST,
        )

        pruned = 0
        if prune_superseded:
            try:
                objs = r2.list_objects(bkt_cat, prefix=f"catalog/{yr}/{db_uid}.v")
                for o in objs:
                    k = str(o.get("key") or "")
                    if k and k != bundle_key and k.endswith(".json"):
                        r2.delete_object(bkt_cat, k)
                        pruned += 1
            except Exception:
                pass

    print(
        f"  [R2-CATALOG-PUBLISHED] {db_uid}: count={len(records):,} faculty_fill={fac_ratio:.1%} "
        f"file={bundle_key} pruned_old={pruned}",
        flush=True,
    )
    return {
        "university_id": db_uid,
        "count": len(records),
        "file": bundle_key,
        "sha256": bundle_sha,
        "faculty_fill_ratio": fac_ratio,
        "faculty_filled_count": fac_filled,
        "uploaded": True,
        "skipped_unchanged": False,
        "pruned": pruned,
    }


class R2DirectChunkFlusher:
    """
    Drop-in replacement for `IncrementalChunkFlusher` that writes 100-course chunks
    directly to Cloudflare R2 (`komanavi-raw-syllabi`) with ZERO Supabase DB writes.
    """

    def __init__(
        self,
        *,
        univ_id: str,
        year: str,
        index_map: Optional[Dict[str, Dict[str, Any]]] = None,
        existing_hashes: Optional[Dict[str, str]] = None,
        existing_codes: Optional[Set[str]] = None,
        chunk_size: int = DEFAULT_R2_CHUNK_SIZE,
        dry_run: bool = False,
        normalize_fn: Optional[Callable[[List[Dict[str, Any]]], List[Dict[str, Any]]]] = None,
        r2_client: Optional[R2SigV4Client] = None,
    ) -> None:
        self.univ_id = univ_id
        self.db_univ_id = resolve_db_university_id(univ_id)
        self.year = str(year)
        self.index_map: Dict[str, Dict[str, Any]] = dict(index_map or {})
        self.existing_hashes: Dict[str, str] = dict(existing_hashes or {})
        self.existing_codes: Set[str] = set(existing_codes or set())
        self.chunk_size = max(1, int(chunk_size))
        self.dry_run = bool(dry_run)
        self.normalize_fn = normalize_fn
        self._r2 = r2_client
        self._lock = threading.Lock()

        self._buffer: List[Dict[str, Any]] = []
        self.flushed_codes: Set[str] = set()
        self.total_synced = 0
        self.total_skipped_unchanged = 0
        self.chunks_flushed = 0
        self._index_dirty = False
        self._synced_since_index_save = 0
        self._last_index_save_ts = 0.0
        self.total_flush_elapsed_sec = 0.0

    def _client(self) -> R2SigV4Client:
        if self._r2 is None:
            self._r2 = R2SigV4Client(R2Config.from_env())
        return self._r2

    def push(self, course: Dict[str, Any]) -> None:
        if self.dry_run:
            return
        code = str(course.get("course_code") or "").strip()
        if not code:
            return
        with self._lock:
            if code in self.flushed_codes:
                return
            self._buffer.append(dict(course))
            if len(self._buffer) >= self.chunk_size:
                self._flush_locked(force_index_save=False)

    def add(self, course: Dict[str, Any]) -> None:
        """Implement the shared incremental flusher interface."""
        self.push(course)

    def flush(self, extra_courses: Optional[List[Dict[str, Any]]] = None) -> Dict[str, int]:
        if self.dry_run:
            return {"synced": 0, "skipped": 0}
        with self._lock:
            return self._flush_locked(extra_courses=extra_courses, force_index_save=True)

    def _flush_locked(
        self,
        extra_courses: Optional[List[Dict[str, Any]]] = None,
        *,
        force_index_save: bool = True,
    ) -> Dict[str, int]:
        t_flush_start = time.monotonic()
        batch: List[Dict[str, Any]] = []
        seen_in_batch: Set[str] = set()
        for c in list(self._buffer) + list(extra_courses or []):
            code = str(c.get("course_code") or "").strip()
            if not code or code in self.flushed_codes or code in seen_in_batch:
                continue
            seen_in_batch.add(code)
            batch.append(c)
        if not batch:
            self._buffer.clear()
            if force_index_save and self._index_dirty:
                r2 = self._client()
                save_r2_university_index(self.db_univ_id, self.year, self.index_map, r2_client=r2)
                self._index_dirty = False
                self._synced_since_index_save = 0
                self._last_index_save_ts = time.monotonic()
                self.total_flush_elapsed_sec += time.monotonic() - t_flush_start
            return {"synced": 0, "skipped": 0}

        if self.normalize_fn is not None:
            batch = self.normalize_fn(batch)
        if not batch:
            self._buffer.clear()
            if force_index_save and self._index_dirty:
                r2 = self._client()
                save_r2_university_index(self.db_univ_id, self.year, self.index_map, r2_client=r2)
                self._index_dirty = False
                self._synced_since_index_save = 0
                self._last_index_save_ts = time.monotonic()
                self.total_flush_elapsed_sec += time.monotonic() - t_flush_start
            return {"synced": 0, "skipped": 0}

        to_upload: List[Tuple[Dict[str, Any], bytes, str, str]] = []
        skipped_now = 0
        for c in batch:
            code = str(c.get("course_code") or "").strip()
            if not code:
                continue
            gz_bytes, content_hash = pack_raw_syllabus_gz(c)
            indexed = self.index_map.get(code) or {}
            prev_hash = indexed.get("syllabus_hash")
            if prev_hash and indexed.get("raw_present") is not False:
                prev_hash = self.existing_hashes.get(code) or prev_hash
            else:
                prev_hash = ""
            if prev_hash and prev_hash == content_hash:
                skipped_now += 1
                self.flushed_codes.add(code)
                continue
            raw_key = build_raw_syllabus_key(self.year, self.db_univ_id, code)
            to_upload.append((c, gz_bytes, content_hash, raw_key))

        self.total_skipped_unchanged += skipped_now
        if not to_upload:
            self._buffer.clear()
            if force_index_save and self._index_dirty:
                r2 = self._client()
                save_r2_university_index(self.db_univ_id, self.year, self.index_map, r2_client=r2)
                self._index_dirty = False
                self._synced_since_index_save = 0
                self._last_index_save_ts = time.monotonic()
                self.total_flush_elapsed_sec += time.monotonic() - t_flush_start
            return {"synced": 0, "skipped": skipped_now}

        r2 = self._client()
        bkt_raw = r2.config.bucket_raw
        pending_index = dict(self.index_map)
        persisted = {}
        up_workers = 1 if len(to_upload) <= 1 else min(24, len(to_upload))
        with ThreadPoolExecutor(max_workers=up_workers) as pool:
            futs = {
                pool.submit(
                    r2.put_object,
                    bkt_raw,
                    raw_key,
                    gz_bytes,
                    content_type="application/json",
                    content_encoding="gzip",
                    metadata={"sha256": content_hash, "univ": self.db_univ_id, "year": self.year},
                ): (c, content_hash, raw_key)
                for c, gz_bytes, content_hash, raw_key in to_upload
            }
            for fut in as_completed(futs):
                fut.result()
                c, content_hash, raw_key = futs[fut]
                code = str(c.get("course_code") or "").strip()
                pending_index[code] = {
                    "syllabus_hash": content_hash,
                    "raw_present": True,
                    "raw_r2_key": raw_key,
                    "record": course_to_catalog_record(c, self.db_univ_id, self.year),
                }
                persisted[code] = content_hash

        synced_now = len(to_upload)

        # Checkpoint huge per-university _index.json.gz periodically (every 1000 courses or 180s)
        # instead of re-serializing/gzipping 15k-56k courses on every 100-course chunk.
        # Small catalogues (<= 2000) and final/SIGTERM flush() always persist atomically BEFORE
        # clearing self._buffer / updating self.flushed_codes so failed index saves can retry cleanly.
        now_mono = time.monotonic()
        should_save_index = (
            force_index_save
            or len(pending_index) <= 2000
            or self.chunks_flushed == 0
            or (self._synced_since_index_save + synced_now) >= 1000
            or (now_mono - self._last_index_save_ts) >= 180.0
        )
        if should_save_index:
            save_r2_university_index(self.db_univ_id, self.year, pending_index, r2_client=r2)
            self._index_dirty = False
            self._synced_since_index_save = 0
            self._last_index_save_ts = time.monotonic()
        else:
            self._index_dirty = True
            self._synced_since_index_save += synced_now

        self.index_map = pending_index
        self.existing_hashes.update(persisted)
        self.flushed_codes.update(persisted)
        self._buffer.clear()

        self.total_synced += synced_now
        self.chunks_flushed += 1
        self.total_flush_elapsed_sec += time.monotonic() - t_flush_start
        print(
            f"  [R2-CHUNK_FLUSH] {self.db_univ_id}: +{synced_now} courses -> R2 "
            f"(total_synced={self.total_synced}, index_total={len(self.index_map)}, chunks={self.chunks_flushed})",
            flush=True,
        )
        return {"synced": synced_now, "skipped": skipped_now}


def build_r2_preflight_key(academic_year: Any, univ_id: str) -> str:
    yr = str(academic_year).strip()
    db_uid = resolve_db_university_id(univ_id)
    return f"raw_syllabi/{yr}/{db_uid}/_preflight.json"


def load_r2_preflight_state(
    univ_id: str,
    academic_year: Any = 2026,
    *,
    r2_client: Optional[R2SigV4Client] = None,
) -> Optional[Dict[str, Any]]:
    r2 = _get_r2_client(r2_client)
    db_uid = resolve_db_university_id(univ_id)
    key = build_r2_preflight_key(academic_year, db_uid)
    try:
        raw = r2.get_object(r2.config.bucket_raw, key)
    except (R2ObjectNotFoundError, FileNotFoundError):
        return None
    if not raw:
        return None
    try:
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def save_r2_preflight_state(
    univ_id: str,
    academic_year: Any = 2026,
    *,
    entry_fingerprint: Optional[str] = None,
    partial_incomplete: bool = False,
    status: str = "ok",
    crawled_count: Optional[int] = None,
    r2_client: Optional[R2SigV4Client] = None,
) -> Dict[str, Any]:
    r2 = _get_r2_client(r2_client)
    db_uid = resolve_db_university_id(univ_id)
    yr = str(academic_year).strip()
    existing = load_r2_preflight_state(univ_id, yr, r2_client=r2) or {}
    payload: Dict[str, Any] = {
        "univ_id": str(univ_id),
        "db_univ_id": db_uid,
        "year": yr,
        "entry_fingerprint": entry_fingerprint if entry_fingerprint else existing.get("entry_fingerprint"),
        "partial_incomplete": bool(partial_incomplete),
        "status": str(status or "ok"),
        "crawled_count": int(crawled_count) if crawled_count is not None else existing.get("crawled_count"),
        "updated_at": datetime.now(JST).isoformat(timespec="seconds"),
    }
    key = build_r2_preflight_key(yr, db_uid)
    r2.put_object(
        r2.config.bucket_raw,
        key,
        _encode_json_utf8(payload, indent=2),
        content_type="application/json; charset=utf-8",
    )
    return payload


def fetch_r2_entry_fingerprint(
    univ_id: str,
    academic_year: Any = 2026,
    *,
    r2_client: Optional[R2SigV4Client] = None,
    enforce_completeness_guard: bool = True,
) -> Optional[str]:
    """
    Return the previous Pre-Flight fingerprint stored in R2 ONLY when safe to skip:
      - Not marked `partial_incomplete` (e.g., never skip after PARTIAL_TIME_BUDGET)
      - Published catalog count > 0 and >= CompletenessOracle `min_expected_courses`
      - Published course codes match the raw-present codes in the private index
    """
    try:
        r2 = _get_r2_client(r2_client)
    except Exception:
        return None
    db_uid = resolve_db_university_id(univ_id)
    yr = str(academic_year).strip()
    state = load_r2_preflight_state(univ_id, yr, r2_client=r2)
    entry_meta = _read_catalog_metadata(r2, f"catalog/{yr}/_entries/{db_uid}.json")
    fp = None
    if isinstance(state, dict):
        if state.get("partial_incomplete"):
            return None
        fp = str(state.get("entry_fingerprint") or "").strip() or None
    if not fp and entry_meta:
        fp = str(entry_meta.get("entry_fingerprint") or "").strip() or None
    if not fp:
        return None

    if enforce_completeness_guard:
        pub = fetch_published_count_metadata(yr, university_id=univ_id, r2_client=r2).get(db_uid, {})
        pub_count = int(pub.get("count") or 0)
        high_water = int(pub.get("high_water_count") or pub_count)
        if pub_count <= 0 or high_water > pub_count:
            return None
        from lib.completeness_oracle import CompletenessOracle
        from lib.university_registry import registered_universities

        grade = next((str(s.get("grade") or "B") for s in registered_universities() if s["id"] == univ_id), "B")
        cov = CompletenessOracle().evaluate(
            univ_id,
            yr,
            grade,
            discovered=pub_count,
            crawled=pub_count,
            detail_completed=pub_count,
            existing_r2_count=high_water,
        )
        if cov.min_expected_courses > 0 and pub_count < cov.min_expected_courses:
            return None
        if not catalog_matches_raw_index(univ_id, yr, pub, r2_client=r2):
            return None

    return fp


def rebuild_r2_manifest_from_entries(
    academic_year: Any = 2026,
    *,
    r2_client: Optional[R2SigV4Client] = None,
    now_jst: Optional[datetime] = None,
    allowed_db_ids: Optional[set[str]] = None,
    backfill_missing_faculty_ratios: bool = True,
) -> Dict[str, Any]:
    """
    Merge existing `catalog/{year}/manifest.json` with all disjoint `catalog/{year}/_entries/{db_uid}.json`
    objects so parallel GitHub Actions shards + Tokyo runner never lose updates.
    Also preserves and (when missing) computes `faculty_fill_ratio` for every published university.
    """
    r2 = _get_r2_client(r2_client)
    yr = str(academic_year).strip()
    bkt_cat = r2.config.bucket_catalog
    prev_man = _read_catalog_metadata(r2, f"catalog/{yr}/manifest.json")
    merged: Dict[str, Dict[str, Any]] = {}
    prev_univs = prev_man.get("universities") if isinstance(prev_man.get("universities"), dict) else {}
    for k, v in prev_univs.items():
        if isinstance(v, dict) and (allowed_db_ids is None or k in allowed_db_ids):
            merged[str(k)] = dict(v)

    entry_objs = r2.list_objects(bkt_cat, prefix=f"catalog/{yr}/_entries/")
    entries_read = 0
    for obj in entry_objs:
        ekey = str(obj.get("key") or "")
        if not ekey.endswith(".json"):
            continue
        db_uid = ekey.rsplit("/", 1)[-1][:-5]
        if allowed_db_ids is not None and db_uid not in allowed_db_ids:
            continue
        meta = _read_catalog_metadata(r2, ekey)
        if not meta or not meta.get("file"):
            continue
        entries_read += 1
        cur = merged.get(db_uid) or {}
        latest = dict(meta if str(meta.get("version") or "") >= str(cur.get("version") or "") else cur)
        if "faculty_fill_ratio" not in latest:
            other = cur if latest is meta else meta
            if isinstance(other.get("faculty_fill_ratio"), (int, float)):
                latest["faculty_fill_ratio"] = other["faculty_fill_ratio"]
                if "faculty_filled_count" in other:
                    latest["faculty_filled_count"] = other["faculty_filled_count"]
        merged[db_uid] = {
            **latest,
            "high_water_count": max(int(x.get(field) or 0) for x in (meta, cur) for field in ("count", "high_water_count")),
        }

    if backfill_missing_faculty_ratios:
        missing = [
            (uid, meta)
            for uid, meta in merged.items()
            if meta.get("file") and not isinstance(meta.get("faculty_fill_ratio"), (int, float))
        ]
        if missing:
            def _probe_ratio(item: Tuple[str, Dict[str, Any]]) -> Tuple[str, Optional[Tuple[int, float]]]:
                uid, meta = item
                try:
                    raw = r2.get_object(bkt_cat, str(meta["file"]))
                    parsed = json.loads(raw.decode("utf-8") or "[]")
                    recs = parsed if isinstance(parsed, list) else (parsed.get("c") or parsed.get("courses") or [])
                    return uid, compute_faculty_fill_ratio(recs)
                except Exception:
                    return uid, None

            with ThreadPoolExecutor(max_workers=min(8, len(missing))) as pool:
                for uid, res in pool.map(_probe_ratio, missing):
                    if res is not None:
                        filled, ratio = res
                        merged[uid]["faculty_filled_count"] = filled
                        merged[uid]["faculty_fill_ratio"] = ratio

    ref_now = (now_jst or datetime.now(JST)).astimezone(JST)
    new_man = {
        "academic_year": int(yr),
        "generated_at": ref_now.isoformat(timespec="seconds"),
        "schema_version": CATALOG_SCHEMA_VERSION,
        "universities": dict(sorted(merged.items())),
    }
    r2.put_object(
        bkt_cat,
        f"catalog/{yr}/manifest.json",
        _encode_json_utf8(new_man, indent=2),
        content_type="application/json; charset=utf-8",
        cache_control=CACHE_CONTROL_MANIFEST,
    )
    tot = sum(int(v.get("count") or 0) for v in merged.values())
    ratios = [float(v["faculty_fill_ratio"]) for v in merged.values() if isinstance(v.get("faculty_fill_ratio"), (int, float))]
    avg_fac = round(sum(ratios) / len(ratios), 4) if ratios else 0.0
    print(
        f"[R2-MANIFEST-REBUILT] year={yr} universities={len(merged)} total_courses={tot:,} "
        f"avg_faculty_fill={avg_fac:.1%} entries_merged={entries_read}",
        flush=True,
    )
    return {
        "academic_year": int(yr),
        "universities_count": len(merged),
        "total_courses": tot,
        "avg_faculty_fill_ratio": avg_fac,
        "entries_merged": entries_read,
    }


def reconcile_catalog_from_raw_indexes(
    academic_year: Any = 2026,
    *,
    univ_ids: Optional[Sequence[str]] = None,
    r2_client: Optional[R2SigV4Client] = None,
    now_jst: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Reconcile raw-only or ahead-of-catalog `_index.json.gz` checkpoints (e.g., `gakushuin`, `osaka`)
    into public catalog bundles + `_entries/{db_uid}.json` + `manifest.json` without clobbering larger catalogs.
    """
    r2 = _get_r2_client(r2_client)
    yr = str(academic_year).strip()
    if univ_ids is None:
        raw_objs = r2.list_objects(r2.config.bucket_raw, prefix=f"raw_syllabi/{yr}/")
        candidates = sorted(
            {
                str(o.get("key") or "").split("/")[2]
                for o in raw_objs
                if str(o.get("key") or "").endswith("/_index.json.gz")
                and len(str(o.get("key") or "").split("/")) >= 4
            }
        )
    else:
        candidates = [resolve_db_university_id(u) for u in univ_ids]

    pub_counts, _ = fetch_r2_manifest_counts(yr, r2_client=r2)
    promoted: Dict[str, Dict[str, Any]] = {}
    for db_uid in candidates:
        idx_map = load_r2_university_index(db_uid, yr, r2_client=r2, seed_from_catalog=False)
        raw_cnt = len(idx_map)
        prev_cnt = int((pub_counts.get(db_uid) or (0, ""))[0])
        if raw_cnt > prev_cnt and raw_cnt > 0:
            res = publish_r2_university_catalog(
                db_uid,
                yr,
                index_map=idx_map,
                r2_client=r2,
                now_jst=now_jst,
                enriched_count=raw_cnt,
            )
            if not res.get("blocked_no_clobber"):
                promoted[db_uid] = {"prev_count": prev_cnt, "new_count": raw_cnt, "file": res.get("file")}
    return {"academic_year": int(yr), "checked": len(candidates), "promoted": promoted}


def run_self_test() -> None:
    """Offline end-to-end test of R2DirectChunkFlusher, _index.json.gz, catalog publish, and superseded prune."""
    import tempfile

    stored: Dict[Tuple[str, str], bytes] = {}
    deleted: List[str] = []

    def fake_transport(method: str, url: str, _hdrs: Dict[str, str], body: bytes, _t: float) -> Tuple[int, Dict[str, str], bytes]:
        parsed = urllib.parse.urlparse(url)
        parts = parsed.path.lstrip("/").split("/", 1)
        bkt = parts[0]
        key = parts[1] if len(parts) > 1 else ""
        m = method.upper()
        if m == "PUT":
            stored[(bkt, key)] = body
            return 200, {"ETag": '"ok"'}, b""
        if m == "GET":
            qs = urllib.parse.parse_qs(parsed.query)
            if qs.get("list-type") == ["2"]:
                pref = (qs.get("prefix") or [""])[0]
                items = "".join(
                    f"<Contents><Key>{k}</Key><Size>{len(v)}</Size><ETag>\"ok\"</ETag></Contents>"
                    for (b, k), v in sorted(stored.items())
                    if b == bkt and k.startswith(pref)
                )
                xml = f'<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>{items}</ListBucketResult>'.encode("utf-8")
                return 200, {}, xml
            if (bkt, key) in stored:
                return 200, {}, stored[(bkt, key)]
            return 404, {}, b"NotFound"
        if m == "DELETE":
            stored.pop((bkt, key), None)
            deleted.append(key)
            return 204, {}, b""
        return 405, {}, b""

    r2 = R2SigV4Client(R2Config("acc", "ak", "sk"), transport_fn=fake_transport)
    with tempfile.TemporaryDirectory() as td:
        lk = Path(td) / "manifest.lock"
        # 1) Chunk flush 3 courses directly to R2
        fl = R2DirectChunkFlusher(univ_id="ritsumeikan", year="2026", chunk_size=2, r2_client=r2)
        for i in range(3):
            fl.push(
                {
                    "university_id": "ritsumeikan",
                    "academic_year": "2026",
                    "semester": "春学期",
                    "course_code": f"RIT-{i:03d}",
                    "title": f"経済学 {i}",
                    "professor_name": "立命 太郎",
                    "day": 0,
                    "period": 2,
                    "syllabus_url": f"https://syllabus.ritsumei.ac.jp/{i}",
                    "raw_syllabus_text": "授業概要：テスト本文" * 30,
                    "structured_tags": {"rakutan_score": 82, "delivery_mode": "オンライン"},
                }
            )
        assert fl.total_synced == 2 and fl.chunks_flushed == 1
        fl.flush()
        assert fl.total_synced == 3 and fl.chunks_flushed == 2

        # 2) Reload index & verify 3 courses present + unchanged skip
        idx2 = load_r2_university_index("ritsumeikan", "2026", r2_client=r2)
        assert len(idx2) == 3 and "RIT-000" in idx2

        # 3) Publish catalog v1 -> manifest.json created
        t1 = datetime(2026, 12, 3, 22, 0, tzinfo=JST)
        pub1 = publish_r2_university_catalog("ritsumeikan", "2026", index_map=idx2, r2_client=r2, lock_path=lk, now_jst=t1)
        assert pub1["uploaded"] is True and pub1["count"] == 3

        # 4) Re-publish identical data -> SHA-256 skip
        pub_same = publish_r2_university_catalog(
            "ritsumeikan", "2026", index_map=idx2, r2_client=r2, lock_path=lk, now_jst=t1 + timedelta(minutes=5)
        )
        assert pub_same["uploaded"] is False and pub_same["skipped_unchanged"] is True

        # 5) Add 4th course -> publish v2 -> v1 automatically pruned!
        idx2["RIT-003"] = {
            "syllabus_hash": "h4",
            "raw_r2_key": "raw_syllabi/2026/ritsumei/RIT-003.json.gz",
            "record": course_to_catalog_record({"course_code": "RIT-003", "title": "新設科目"}, "ritsumei", "2026"),
        }
        pub2 = publish_r2_university_catalog(
            "ritsumeikan", "2026", index_map=idx2, r2_client=r2, lock_path=lk, now_jst=t1 + timedelta(minutes=10)
        )
        assert pub2["uploaded"] is True and pub2["count"] == 4 and pub2["pruned"] == 1
        assert deleted == [pub1["file"]]
        assert (r2.config.bucket_catalog, pub2["file"]) in stored

        counts, _ = fetch_r2_manifest_counts("2026", r2_client=r2)
        assert counts["ritsumei"][0] == 4

        # 6) Cross-VM distributed _entries merge check
        stored[(r2.config.bucket_catalog, "catalog/2026/_entries/waseda.json")] = json.dumps(
            {
                "name": "早稲田大学",
                "version": "202612041200",
                "sha256": "ws1",
                "count": 8500,
                "bytes": 123456,
                "file": "catalog/2026/waseda.v202612041200.json",
            },
            ensure_ascii=False,
        ).encode("utf-8")
        reb = rebuild_r2_manifest_from_entries("2026", r2_client=r2)
        assert reb["universities_count"] == 2 and reb["total_courses"] == 8504

        # 7) R2 Pre-Flight fingerprint + completeness/partial safety guards
        # Published count is 4 for ritsumeikan -> below min_expected_courses, so guard blocks Pre-Flight skip!
        save_r2_preflight_state("ritsumeikan", "2026", entry_fingerprint="fp-abc", partial_incomplete=False, status="ok", crawled_count=4, r2_client=r2)
        assert fetch_r2_entry_fingerprint("ritsumeikan", "2026", r2_client=r2, enforce_completeness_guard=True) is None
        assert fetch_r2_entry_fingerprint("ritsumeikan", "2026", r2_client=r2, enforce_completeness_guard=False) == "fp-abc"
        # Partial incomplete state ALWAYS returns None even without threshold guard
        save_r2_preflight_state("ritsumeikan", "2026", entry_fingerprint="fp-abc", partial_incomplete=True, status="PARTIAL_TIME_BUDGET", crawled_count=4, r2_client=r2)
        assert fetch_r2_entry_fingerprint("ritsumeikan", "2026", r2_client=r2, enforce_completeness_guard=False) is None

        # 8) Lone UTF-16 surrogate (\ud98e) safety in raw gz packing & index/catalog JSON UTF-8 encoding
        dirty_course = {
            "university_id": "shinshu",
            "academic_year": "2026",
            "course_code": "SHIN-SURR",
            "title": "講義\ud98e概要",
            "raw_syllabus_text": "信州大学\ud98eシラバス",
        }
        gz_surr, h_surr = pack_raw_syllabus_gz(dirty_course)
        assert gz_surr and len(h_surr) == 64
        surr_bytes = _encode_json_utf8({"text": dirty_course["raw_syllabus_text"]}, sort_keys=True)
        assert json.loads(surr_bytes.decode("utf-8"))["text"].startswith("信州大学")

        # 9) Pre-decompressed (Content-Encoding: gzip auto-decoded) `_index.json.gz` compatibility
        raw_idx_key = build_r2_index_key("2026", "ritsumeikan")
        assert raw_idx_key == "raw_syllabi/2026/ritsumei/_index.json.gz"
        stored[(r2.config.bucket_raw, raw_idx_key)] = _encode_json_utf8({"RIT-3100": {"syllabus_hash": "h3100"}})
        loaded_plain = load_r2_university_index("ritsumeikan", "2026", r2_client=r2, seed_from_catalog=False)
        assert "RIT-3100" in loaded_plain

        # 10) Faculty Quality Gate (`faculty_fill_ratio` >= 90% -> < 80% blocked by R2-NO-CLOBBER)
        good_fac_idx = {
            f"KG-{i:03d}": {"record": course_to_catalog_record({"course_code": f"KG-{i:03d}", "title": f"科目{i}", "faculty_name": "文学部"}, "kwangaku", "2026")}
            for i in range(10)
        }
        pub_good = publish_r2_university_catalog("kwangaku", "2026", index_map=good_fac_idx, r2_client=r2, lock_path=lk, now_jst=t1)
        assert pub_good["uploaded"] is True and pub_good["faculty_fill_ratio"] == 1.0
        bad_fac_idx = {
            f"KG-{i:03d}": {"record": course_to_catalog_record({"course_code": f"KG-{i:03d}", "title": f"科目{i}", "faculty_name": "文学部" if i < 5 else ""}, "kwangaku", "2026")}
            for i in range(10)
        }
        pub_bad = publish_r2_university_catalog("kwangaku", "2026", index_map=bad_fac_idx, r2_client=r2, lock_path=lk, now_jst=t1 + timedelta(minutes=5))
        assert pub_bad["uploaded"] is False and pub_bad["blocked_no_clobber"] is True and pub_bad["reason"] == "faculty_quality_regression"

    print("[SELF-TEST PASSED] r2_direct_store.py verified (ChunkFlush=OK, Index=OK, Publish=OK, DiffSkip=OK, Prune=OK, Rebuild=OK, Preflight=OK, SurrogateSafe=OK, GzipPlainCompat=OK, FacultyGate=OK).")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--self-test", action="store_true")
    ap.add_argument("--rebuild-manifest", action="store_true")
    ap.add_argument("--year", default="2026")
    ns = ap.parse_args()
    if ns.self_test:
        run_self_test()
    elif ns.rebuild_manifest:
        rebuild_r2_manifest_from_entries(ns.year)
