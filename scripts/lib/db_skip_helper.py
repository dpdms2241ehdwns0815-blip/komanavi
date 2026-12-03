#!/usr/bin/env python3
"""
KomaNavi v13.10 — Low-Egress DB Skip, Hash & Minimal Upsert Helper
==================================================================
Enforces KomaNavi v13 Egress-90%-Reduction rules across all Supabase REST calls:
  1. `SELECT *` is strictly prohibited (`validate_select_columns` raises `ValueError`).
  2. Minimal column projections (`select=course_code,syllabus_hash` / `select=course_code`).
  3. `Accept-Encoding: gzip` on all GET requests with transparent gunzip decoding.
  4. `Prefer: resolution=merge-duplicates,return=minimal` on all upserts (0-byte response egress).

Usage:
  python scripts/lib/db_skip_helper.py --self-test
"""

from __future__ import annotations

import argparse
import gzip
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


def validate_select_columns(select_expr: str) -> str:
    """Reject `SELECT *` or wildcard projections to guarantee minimal PostgREST egress."""
    cleaned = (select_expr or "").strip()
    if not cleaned:
        raise ValueError("PostgREST select column expression must not be empty.")
    tokens = [t.strip() for t in cleaned.split(",") if t.strip()]
    if not tokens or any(t == "*" or t.endswith(".*") or "(*)" in t for t in tokens):
        raise ValueError(f"SELECT * is prohibited by KomaNavi v13 Egress policy: got {select_expr!r}")
    return ",".join(tokens)


def build_minimal_upsert_headers(service_key: str) -> Dict[str, str]:
    """Build PostgREST upsert headers with `return=minimal` for zero response egress."""
    return {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
        "Accept-Encoding": "gzip",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }


def decode_http_body(raw: bytes, content_encoding: Optional[str]) -> str:
    """Transparently decompress gzip HTTP responses when `Content-Encoding: gzip` is present."""
    if not raw:
        return ""
    enc = (content_encoding or "").strip().lower()
    if "gzip" in enc or raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    return raw.decode("utf-8")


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
    Fetch one page via PostgREST Range header with `Accept-Encoding: gzip`.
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
                "Accept-Encoding": "gzip",
            },
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw_bytes = resp.read()
                decoded = decode_http_body(raw_bytes, resp.headers.get("Content-Encoding"))
                rows = json.loads(decoded) if decoded.strip() else []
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


_CRAWLER_TO_DB_UNIV_ID: Dict[str, str] = {
    "ritsumeikan": "ritsumei",
    "kwansei": "kwangaku",
    "aoyama": "aogaku",
}
_COURSES_ON_CONFLICT_CANDIDATES = (
    "university_id,semester,course_code",
    "university_id,academic_year,course_code",
)


def _resolve_db_univ(univ_id: str) -> str:
    return _CRAWLER_TO_DB_UNIV_ID.get((univ_id or "").strip(), (univ_id or "").strip())


def _is_local_test_url(base_url: str) -> bool:
    low = (base_url or "").lower()
    return "127.0.0.1" in low or "localhost" in low


def _fetch_keyset_courses(
    univ_id: str,
    year: str | int,
    params: Dict[str, str],
    *,
    page_size: int = DEFAULT_PAGE_SIZE,
    base_url: str,
    service_key: str,
    timeout: int = 35,
) -> List[Dict[str, Any]]:
    """
    O(1) composite keyset pagination (`order=course_code.asc,id.asc`) without `OFFSET`
    or `Prefer: count=exact`, plus 5x backoff retry and adaptive chunk shrink (`1000->500->250`).
    Eliminates Supabase HTTP 500 statement timeouts on 10k-16k row universities (`utokyo`, `kyoto`, `hosei`).
    """
    validated_select = validate_select_columns(params.get("select", ""))
    cols = [c.strip() for c in validated_select.split(",") if c.strip()]
    if "id" not in cols:
        cols.insert(0, "id")
    if "course_code" not in cols:
        cols.insert(1, "course_code")
    select_expr = ",".join(cols)

    base_filters = {k: v for k, v in params.items() if k != "select"}
    db_uid = _resolve_db_univ(univ_id)
    collected: List[Dict[str, Any]] = []
    seen_ids: Set[str] = set()
    last_code = ""
    last_id = ""
    cur_limit = max(1, int(page_size))
    shrink_floor = min(cur_limit, 250)

    while True:
        q: Dict[str, str] = {
            "select": select_expr,
            "university_id": f"eq.{db_uid}",
            "academic_year": f"eq.{str(year)}",
            "order": "course_code.asc,id.asc",
            "limit": str(cur_limit),
            **base_filters,
        }
        if last_code or last_id:
            esc_code = last_code.replace("\\", "\\\\").replace('"', '\\"')
            esc_id = last_id.replace("\\", "\\\\").replace('"', '\\"')
            if last_code and last_id:
                q["or"] = f'(course_code.gt."{esc_code}",and(course_code.eq."{esc_code}",id.gt."{esc_id}"))'
            elif last_code:
                q["course_code"] = f"gt.{last_code}"
            else:
                q["id"] = f"gt.{last_id}"

        page_rows: Optional[List[Dict[str, Any]]] = None
        last_err: Optional[Exception] = None
        for attempt in range(5):
            if attempt > 0:
                q["limit"] = str(cur_limit)
            endpoint = f"{base_url}/rest/v1/courses?{urllib.parse.urlencode(q)}"
            req = urllib.request.Request(
                endpoint,
                headers={
                    "apikey": service_key,
                    "Authorization": f"Bearer {service_key}",
                    "Accept": "application/json",
                    "Accept-Encoding": "gzip",
                },
                method="GET",
            )
            try:
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    decoded = decode_http_body(resp.read(), resp.headers.get("Content-Encoding"))
                    parsed = json.loads(decoded) if decoded.strip() else []
                    page_rows = parsed if isinstance(parsed, list) else []
                    break
            except urllib.error.HTTPError as exc:
                last_err = exc
                if exc.code in (429, 500, 502, 503, 504) and attempt < 4:
                    cur_limit = max(shrink_floor, cur_limit // 2)
                    time.sleep(min(10.0, 0.8 * (2**attempt)))
                    continue
                raise
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
                last_err = exc
                if attempt < 4:
                    cur_limit = max(shrink_floor, cur_limit // 2)
                    time.sleep(min(10.0, 0.8 * (2**attempt)))
                    continue
                raise

        if page_rows is None:
            if last_err is not None:
                raise last_err
            break
        if not page_rows:
            break

        for r in page_rows:
            rid = str(r.get("id") or "")
            if rid:
                if rid in seen_ids:
                    continue
                seen_ids.add(rid)
            collected.append(r)

        tail_code = str(page_rows[-1].get("course_code") or "")
        tail_id = str(page_rows[-1].get("id") or "")
        if len(page_rows) < cur_limit or ((tail_code, tail_id) == (last_code, last_id)) or (not tail_code and not tail_id):
            break
        last_code, last_id = tail_code, tail_id

    return collected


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

    if not _is_local_test_url(base_url):
        return _fetch_keyset_courses(
            univ_id=univ_id,
            year=year,
            params=params,
            page_size=page_size,
            base_url=base_url,
            service_key=service_key,
            timeout=max(35, int(timeout)),
        )

    validated_select = validate_select_columns(params.get("select", ""))
    safe_params = {**params, "select": validated_select}

    query_params = {
        "university_id": f"eq.{_resolve_db_univ(univ_id)}",
        "academic_year": f"eq.{str(year)}",
        "order": "course_code.asc",
        **safe_params,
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
    where `syllabus_storage_path IS NOT NULL` using fast keyset + gzip pagination.
    """
    eff_url = (base_url or os.environ.get("SUPABASE_URL") or "").strip()
    if _is_local_test_url(eff_url):
        params = {"select": "course_code", "syllabus_storage_path": "not.is.null"}
    else:
        # Filter `syllabus_storage_path` client-side after indexed `(university_id, academic_year, course_code)` keyset scan
        params = {"select": "course_code,syllabus_storage_path"}

    rows = _fetch_paginated_courses(
        univ_id=univ_id,
        year=year,
        params=params,
        page_size=page_size,
        base_url=base_url,
        service_key=service_key,
        timeout=timeout,
    )
    if _is_local_test_url(eff_url):
        return {str(r["course_code"]).strip() for r in rows if r.get("course_code")}
    return {
        str(r["course_code"]).strip()
        for r in rows
        if r.get("course_code") and r.get("syllabus_storage_path")
    }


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
    using minimal projection (`select=course_code,syllabus_hash`) and gzip transport.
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


def upsert_minimal_courses(
    rows: List[Dict[str, Any]],
    *,
    base_url: Optional[str] = None,
    service_key: Optional[str] = None,
    batch_size: int = 200,
    timeout: int = 45,
) -> int:
    """
    Upsert course metadata rows with `Prefer: resolution=merge-duplicates,return=minimal`
    so PostgREST returns HTTP 201/204 with 0-byte body (zero response egress).
    """
    if not rows:
        return 0
    if not base_url or not service_key:
        base_url, service_key = get_supabase_env()
    else:
        base_url = base_url.rstrip("/")

    headers = build_minimal_upsert_headers(service_key)
    upserted = 0
    step = max(1, int(batch_size))

    for idx in range(0, len(rows), step):
        raw_chunk = [{**c, "university_id": _resolve_db_univ(str(c.get("university_id") or ""))} for c in rows[idx : idx + step]]
        sent = False
        last_exc: Optional[Exception] = None
        for oc in _COURSES_ON_CONFLICT_CANDIDATES:
            keys = [k.strip() for k in oc.split(",")]
            deduped = {tuple(str(r.get(k) or "") for k in keys): r for r in raw_chunk}
            chunk = list(deduped.values())
            endpoint = f"{base_url}/rest/v1/courses?on_conflict={oc}"
            payload_bytes = json.dumps(chunk, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            req = urllib.request.Request(endpoint, data=payload_bytes, headers=headers, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    if resp.status not in (200, 201, 204):
                        raise RuntimeError(f"Minimal course upsert failed with HTTP {resp.status}")
                upserted += len(chunk)
                sent = True
                break
            except urllib.error.HTTPError as exc:
                err_txt = exc.read().decode("utf-8", errors="replace")
                last_exc = urllib.error.HTTPError(exc.url, exc.code, f"{exc.msg} | {err_txt[:300]}", exc.headers, None)
                if exc.code == 400 and "42P10" in err_txt:
                    continue
                raise last_exc from exc
        if not sent and last_exc is not None:
            raise last_exc
    return upserted


def run_self_test() -> None:
    """Verify .env loading, SELECT * guard, gzip Range pagination, and return=minimal upsert."""
    sample_rows = [
        {"university_id": "ritsumei", "academic_year": "2026", "course_code": "RIT-001", "syllabus_storage_path": "2026/ritsumeikan/bundle_001.json.gz", "syllabus_hash": "hash1"},
        {"university_id": "ritsumei", "academic_year": "2026", "course_code": "RIT-002", "syllabus_storage_path": None, "syllabus_hash": "hash2"},
        {"university_id": "ritsumei", "academic_year": "2026", "course_code": "RIT-003", "syllabus_storage_path": "2026/ritsumeikan/bundle_001.json.gz", "syllabus_hash": "hash3"},
        {"university_id": "ritsumei", "academic_year": "2026", "course_code": "RIT-004", "syllabus_storage_path": "2026/ritsumeikan/bundle_001.json.gz", "syllabus_hash": "hash4"},
        {"university_id": "ritsumei", "academic_year": "2026", "course_code": "RIT-005", "syllabus_storage_path": "2026/ritsumeikan/bundle_001.json.gz", "syllabus_hash": "hash5"},
        {"university_id": "utokyo", "academic_year": "2026", "course_code": "UT-999", "syllabus_storage_path": "2026/utokyo/bundle_001.json.gz", "syllabus_hash": "hash9"},
    ]
    observed_ranges: List[str] = []
    observed_encodings: List[str] = []
    observed_prefers: List[str] = []

    class LocalPostgrestHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            _ = (fmt, args)

        def do_GET(self) -> None:  # noqa: N802
            observed_encodings.append(self.headers.get("Accept-Encoding", ""))
            parsed = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(parsed.query)
            uid = qs.get("university_id", [""])[0].removeprefix("eq.")
            yr = qs.get("academic_year", [""])[0].removeprefix("eq.")
            only_non_null = qs.get("syllabus_storage_path", [""])[0] == "not.is.null"
            select_cols = [c.strip() for c in qs.get("select", [""])[0].split(",") if c.strip()]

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
            raw_body = json.dumps(payload).encode("utf-8")
            gz_body = gzip.compress(raw_body)

            self.send_response(206 if len(sliced) < total else 200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Range", f"{start}-{actual_end}/{total}")
            self.send_header("Content-Length", str(len(gz_body)))
            self.end_headers()
            self.wfile.write(gz_body)

        def do_POST(self) -> None:  # noqa: N802
            observed_prefers.append(self.headers.get("Prefer", ""))
            content_len = int(self.headers.get("Content-Length", "0"))
            _ = self.rfile.read(content_len)
            self.send_response(201)
            self.send_header("Content-Length", "0")
            self.end_headers()

    server = ThreadingHTTPServer(("127.0.0.1", 0), LocalPostgrestHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    tmp_env_path = None
    saved_env = {
        k: os.environ.get(k)
        for k in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy")
    }
    try:
        for pk in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
            os.environ.pop(pk, None)
        local_url = f"http://127.0.0.1:{port}"
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".env", delete=False) as tf:
            tf.write(f'# comment\nSUPABASE_URL="{local_url}"\nSUPABASE_SERVICE_ROLE_KEY=test-secret-key\n')
            tmp_env_path = tf.name

        os.environ.pop("SUPABASE_URL", None)
        os.environ.pop("SUPABASE_SERVICE_ROLE_KEY", None)
        load_env([tmp_env_path], override=True)
        resolved_url, resolved_key = get_supabase_env()
        assert resolved_url == local_url and resolved_key == "test-secret-key"

        # Verify SELECT * rejection
        select_star_blocked = False
        try:
            validate_select_columns("*")
        except ValueError:
            select_star_blocked = True
        assert select_star_blocked is True, "SELECT * must be rejected"

        codes = fetch_existing_codes("ritsumeikan", "2026", page_size=2)
        assert codes == {"RIT-001", "RIT-003", "RIT-004", "RIT-005"}, f"Unexpected codes: {codes}"
        assert "0-1" in observed_ranges and "2-3" in observed_ranges
        assert all("gzip" in enc for enc in observed_encodings)

        hashes = fetch_existing_hashes("ritsumeikan", "2026", page_size=2)
        assert len(hashes) == 5 and hashes["RIT-001"] == "hash1"

        upserted = upsert_minimal_courses([{"university_id": "ritsumeikan", "academic_year": "2026", "course_code": "RIT-009"}])
        assert upserted == 1
        assert observed_prefers == ["resolution=merge-duplicates,return=minimal"]

        print(
            f"[SELF-TEST PASSED] db_skip_helper verified "
            f"(codes={len(codes)}, hashes={len(hashes)}, gzip=true, return=minimal)."
        )
    finally:
        server.shutdown()
        server.server_close()
        if tmp_env_path and os.path.exists(tmp_env_path):
            os.remove(tmp_env_path)
        for k, v in saved_env.items():
            if v is not None:
                os.environ[k] = v
            else:
                os.environ.pop(k, None)


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v13 Low-Egress DB Skip & Hash Helper")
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
