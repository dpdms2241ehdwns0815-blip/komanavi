#!/usr/bin/env python3
"""
KomaNavi DB Skip & Incremental Hash Helper
==========================================
Shared Supabase REST pagination helper using HTTP Range headers for fast,
lightweight skip checks across all 47 universities:

  - fetch_existing_codes(univ_id, year) -> set[str]
      Fetches all `course_code` values in `public.courses` for `(univ_id, year)`
      where `syllabus_storage_path IS NOT NULL` using Range-header paging.

  - fetch_existing_hashes(univ_id, year) -> dict[str, str]
      Fetches `{course_code: syllabus_hash}` for `--mode incremental` diff checks
      using Range-header paging.

  - load_env(...) / get_supabase_env(...)
      Automatically loads `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from
      `.env` (or `.env.local` / `env` fallback) without overwriting active
      process environment variables.

Usage:
  python scripts/lib/db_skip_helper.py --self-test
"""

from __future__ import annotations

import argparse
import json
import os
import re
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PAGE_SIZE = 1000
_ENV_LINE_RE = re.compile(r"^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$")


def _strip_quotes(val: str) -> str:
    s = val.strip()
    if len(s) >= 2 and ((s[0] == '"' and s[-1] == '"') or (s[0] == "'" and s[-1] == "'")):
        return s[1:-1]
    return s


def load_env(
    env_paths: Optional[Iterable[Path | str]] = None,
    *,
    override: bool = False,
) -> Dict[str, str]:
    """Load key=value pairs from .env / .env.local / env into os.environ."""
    if env_paths is None:
        candidates = [
            PROJECT_ROOT / ".env",
            PROJECT_ROOT / ".env.local",
            PROJECT_ROOT / "env",
        ]
    else:
        candidates = [Path(p) for p in env_paths]

    loaded: Dict[str, str] = {}
    for path in candidates:
        if not path.is_file():
            continue
        try:
            text = path.read_text(encoding="utf-8-sig")
        except OSError:
            continue
        for raw_line in text.splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue
            m = _ENV_LINE_RE.match(line)
            if not m:
                continue
            key, raw_val = m.group(1), m.group(2).strip()
            # Strip inline comments only when value is unquoted
            if raw_val and raw_val[0] not in ('"', "'") and " #" in raw_val:
                raw_val = raw_val.split(" #", 1)[0].strip()
            val = _strip_quotes(raw_val)
            if override or not os.environ.get(key):
                os.environ[key] = val
            loaded[key] = os.environ[key]
    return loaded


def get_supabase_env() -> Tuple[str, str]:
    """Return (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY), auto-loading .env if needed."""
    if not os.environ.get("SUPABASE_URL") or not os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
        load_env()

    url = (
        os.environ.get("SUPABASE_URL")
        or os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
        or ""
    ).strip().rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()

    if not url or not key:
        raise RuntimeError(
            "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in environment variables or .env."
        )
    return url, key


def _parse_content_range_total(header_val: Optional[str]) -> Optional[int]:
    if not header_val or "/" not in header_val:
        return None
    total_part = header_val.split("/")[-1].strip()
    return int(total_part) if total_part.isdigit() else None


def _request_range_page(
    endpoint: str,
    service_key: str,
    start: int,
    end: int,
    timeout: int = 30,
    retries: int = 3,
) -> Tuple[List[Dict[str, Any]], Optional[int], bool]:
    """
    Fetch one page via PostgREST Range header.
    Returns (rows, total_count_or_none, range_exhausted).
    """
    last_err: Optional[Exception] = None
    for attempt in range(retries):
        req = urllib.request.Request(
            endpoint,
            headers={
                "apikey": service_key,
                "Authorization": f"Bearer {service_key}",
                "Range-Unit": "items",
                "Range": f"{start}-{end}",
                "Prefer": "count=exact",
                "Accept": "application/json",
            },
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8")
                rows = json.loads(raw) if raw.strip() else []
                total = _parse_content_range_total(resp.headers.get("Content-Range"))
                return rows, total, False
        except urllib.error.HTTPError as exc:
            if exc.code == 416:
                return [], _parse_content_range_total(exc.headers.get("Content-Range")), True
            last_err = exc
            if exc.code in (429, 500, 502, 503, 504) and attempt + 1 < retries:
                time.sleep(0.5 * (2**attempt))
                continue
            raise
        except (urllib.error.URLError, TimeoutError) as exc:
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(0.5 * (2**attempt))
                continue
            raise
    if last_err:
        raise last_err
    return [], None, True


def _fetch_paginated_courses(
    univ_id: str,
    year: str | int,
    params: Dict[str, str],
    *,
    page_size: int = DEFAULT_PAGE_SIZE,
    base_url: Optional[str] = None,
    service_key: Optional[str] = None,
    timeout: int = 30,
) -> List[Dict[str, Any]]:
    if not base_url or not service_key:
        base_url, service_key = get_supabase_env()
    else:
        base_url = base_url.rstrip("/")

    query_params = {
        "university_id": f"eq.{univ_id}",
        "academic_year": f"eq.{str(year)}",
        "order": "course_code.asc",
        **params,
    }
    endpoint = f"{base_url}/rest/v1/courses?{urllib.parse.urlencode(query_params)}"

    collected: List[Dict[str, Any]] = []
    offset = 0
    step = max(1, int(page_size))

    while True:
        rows, total, exhausted = _request_range_page(
            endpoint=endpoint,
            service_key=service_key,
            start=offset,
            end=offset + step - 1,
            timeout=timeout,
        )
        if exhausted or not rows:
            break
        collected.extend(rows)
        offset += len(rows)
        if total is not None and offset >= total:
            break
        if total is None and len(rows) < step:
            break

    return collected


def fetch_existing_codes(
    univ_id: str,
    year: str | int = "2026",
    *,
    page_size: int = DEFAULT_PAGE_SIZE,
    base_url: Optional[str] = None,
    service_key: Optional[str] = None,
    timeout: int = 30,
) -> Set[str]:
    """
    Fetch all `course_code` values in Supabase `courses` for `(univ_id, year)`
    where `syllabus_storage_path IS NOT NULL` using Range-header pagination.
    """
    rows = _fetch_paginated_courses(
        univ_id=univ_id,
        year=year,
        params={
            "select": "course_code",
            "syllabus_storage_path": "not.is.null",
        },
        page_size=page_size,
        base_url=base_url,
        service_key=service_key,
        timeout=timeout,
    )
    return {str(r["course_code"]).strip() for r in rows if r.get("course_code")}


def fetch_existing_hashes(
    univ_id: str,
    year: str | int = "2026",
    *,
    page_size: int = DEFAULT_PAGE_SIZE,
    base_url: Optional[str] = None,
    service_key: Optional[str] = None,
    timeout: int = 30,
) -> Dict[str, str]:
    """
    Fetch `{course_code: syllabus_hash}` from Supabase `courses` for `(univ_id, year)`
    for `--mode incremental` change detection using Range-header pagination.
    """
    rows = _fetch_paginated_courses(
        univ_id=univ_id,
        year=year,
        params={"select": "course_code,syllabus_hash"},
        page_size=page_size,
        base_url=base_url,
        service_key=service_key,
        timeout=timeout,
    )
    existing: Dict[str, str] = {}
    for r in rows:
        code = r.get("course_code")
        if code:
            existing[str(code).strip()] = str(r.get("syllabus_hash") or "")
    return existing


def run_self_test() -> None:
    """Verify .env loading and Range-header pagination against an in-process mock server."""
    sample_rows = [
        {"university_id": "ritsumeikan", "academic_year": "2026", "course_code": "RIT-001", "syllabus_storage_path": "2026/ritsumeikan/bundle_001.json.gz", "syllabus_hash": "hash1"},
        {"university_id": "ritsumeikan", "academic_year": "2026", "course_code": "RIT-002", "syllabus_storage_path": None, "syllabus_hash": "hash2"},
        {"university_id": "ritsumeikan", "academic_year": "2026", "course_code": "RIT-003", "syllabus_storage_path": "2026/ritsumeikan/bundle_001.json.gz", "syllabus_hash": "hash3"},
        {"university_id": "ritsumeikan", "academic_year": "2026", "course_code": "RIT-004", "syllabus_storage_path": "2026/ritsumeikan/bundle_001.json.gz", "syllabus_hash": "hash4"},
        {"university_id": "ritsumeikan", "academic_year": "2026", "course_code": "RIT-005", "syllabus_storage_path": "2026/ritsumeikan/bundle_001.json.gz", "syllabus_hash": "hash5"},
        {"university_id": "utokyo", "academic_year": "2026", "course_code": "UT-999", "syllabus_storage_path": "2026/utokyo/bundle_001.json.gz", "syllabus_hash": "hash9"},
    ]
    observed_ranges: List[str] = []

    class MockSupabaseHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def do_GET(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(parsed.query)
            uid = qs.get("university_id", [""])[0].removeprefix("eq.")
            yr = qs.get("academic_year", [""])[0].removeprefix("eq.")
            only_non_null = qs.get("syllabus_storage_path", [""])[0] == "not.is.null"
            select_cols = [c.strip() for c in qs.get("select", ["*"])[0].split(",") if c.strip()]

            filtered = [
                r for r in sample_rows
                if r["university_id"] == uid
                and r["academic_year"] == yr
                and (not only_non_null or r["syllabus_storage_path"] is not None)
            ]
            filtered.sort(key=lambda r: r["course_code"])

            range_hdr = self.headers.get("Range", "0-999")
            observed_ranges.append(range_hdr)
            start_s, end_s = range_hdr.split("-", 1)
            start, end = int(start_s), int(end_s)
            total = len(filtered)

            if start >= total:
                self.send_response(416)
                self.send_header("Content-Range", f"*/{total}")
                self.end_headers()
                return

            sliced = filtered[start : end + 1]
            actual_end = start + len(sliced) - 1
            payload = [{col: row.get(col) for col in select_cols} for row in sliced]
            body = json.dumps(payload).encode("utf-8")

            self.send_response(206 if len(sliced) < total else 200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Range", f"{start}-{actual_end}/{total}")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    server = ThreadingHTTPServer(("127.0.0.1", 0), MockSupabaseHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    tmp_env_path = None
    orig_url = os.environ.get("SUPABASE_URL")
    orig_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    orig_http_proxy = os.environ.get("HTTP_PROXY")
    orig_https_proxy = os.environ.get("HTTPS_PROXY")
    orig_http_proxy_l = os.environ.get("http_proxy")
    orig_https_proxy_l = os.environ.get("https_proxy")
    try:
        for pk in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
            os.environ.pop(pk, None)
        mock_url = f"http://127.0.0.1:{port}"
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".env", delete=False) as tf:
            tf.write(f'# comment\nSUPABASE_URL="{mock_url}"\nSUPABASE_SERVICE_ROLE_KEY=test-secret-key\n')
            tmp_env_path = tf.name

        os.environ.pop("SUPABASE_URL", None)
        os.environ.pop("SUPABASE_SERVICE_ROLE_KEY", None)
        load_env([tmp_env_path], override=True)
        resolved_url, resolved_key = get_supabase_env()
        assert resolved_url == mock_url and resolved_key == "test-secret-key"

        # Page size = 2 forces multiple Range requests (0-1, 2-3)
        codes = fetch_existing_codes("ritsumeikan", "2026", page_size=2)
        assert codes == {"RIT-001", "RIT-003", "RIT-004", "RIT-005"}, f"Unexpected codes: {codes}"
        assert "0-1" in observed_ranges and "2-3" in observed_ranges, f"Missing Range headers: {observed_ranges}"

        hashes = fetch_existing_hashes("ritsumeikan", "2026", page_size=2)
        assert hashes == {
            "RIT-001": "hash1",
            "RIT-002": "hash2",
            "RIT-003": "hash3",
            "RIT-004": "hash4",
            "RIT-005": "hash5",
        }, f"Unexpected hashes: {hashes}"

        empty_codes = fetch_existing_codes("nonexistent", "2026", page_size=2)
        assert empty_codes == set()
        print(
            f"[SELF-TEST PASSED] db_skip_helper verified "
            f"(codes={len(codes)}, hashes={len(hashes)}, ranges={observed_ranges})."
        )
    finally:
        server.shutdown()
        server.server_close()
        if tmp_env_path and os.path.exists(tmp_env_path):
            os.remove(tmp_env_path)
        if orig_url is not None:
            os.environ["SUPABASE_URL"] = orig_url
        else:
            os.environ.pop("SUPABASE_URL", None)
        if orig_key is not None:
            os.environ["SUPABASE_SERVICE_ROLE_KEY"] = orig_key
        else:
            os.environ.pop("SUPABASE_SERVICE_ROLE_KEY", None)
        for pk, ov in (
            ("HTTP_PROXY", orig_http_proxy),
            ("HTTPS_PROXY", orig_https_proxy),
            ("http_proxy", orig_http_proxy_l),
            ("https_proxy", orig_https_proxy_l),
        ):
            if ov is not None:
                os.environ[pk] = ov
            else:
                os.environ.pop(pk, None)


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi Supabase DB Skip & Hash Helper")
    parser.add_argument("--univ", default="", help="University ID to inspect")
    parser.add_argument("--year", default="2026", help="Academic year (default: 2026)")
    parser.add_argument("--hashes", action="store_true", help="Print hash count instead of storage-backed code count")
    parser.add_argument("--self-test", action="store_true", help="Run built-in unit self-test")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    if not args.univ:
        parser.error("Provide --univ <id> or --self-test")

    if args.hashes:
        hashes = fetch_existing_hashes(args.univ, args.year)
        print(json.dumps({"univ_id": args.univ, "year": args.year, "hash_count": len(hashes)}, ensure_ascii=False))
    else:
        codes = fetch_existing_codes(args.univ, args.year)
        print(json.dumps({"univ_id": args.univ, "year": args.year, "existing_code_count": len(codes)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
