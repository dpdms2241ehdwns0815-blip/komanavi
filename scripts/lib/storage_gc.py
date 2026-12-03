#!/usr/bin/env python3
"""
KomaNavi v13.10 — Lock-Aware & 2-Generation Snapshot-Safe Storage Garbage Collector
===================================================================================
Implements `scripts/lib/storage_gc.py`:
  - Strictly bans `SELECT *`, using minimal column projections + `Accept-Encoding: gzip`.
  - Executes `enforce_db_capacity_guard_v13('STORAGE_GC_CLEANUP')` so GC runs safely
    even when Stage 3 (>= 470 MB) emergency write lock is active.
  - Cross-checks `syllabus-raw` bucket `.json.gz` objects against:
      1) `public.courses.syllabus_storage_path` (active production references)
      2) `public.university_snapshot_checkpoints` (latest 2 generations per university for DR rollback)
      3) `public.crawl_locks` (`locked_until > now()`): unconditionally skips any prefix belonging
         to an actively crawling university!
  - Deletes ONLY unreferenced `.json.gz` orphans older than 24 hours (`>= 86400s`).

Usage:
  python scripts/lib/storage_gc.py --self-test
  python scripts/lib/storage_gc.py --dry-run
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

SCRIPT_LIB_DIR = Path(__file__).resolve().parent
SCRIPTS_DIR = SCRIPT_LIB_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from lib.db_skip_helper import (  # noqa: E402
    decode_http_body,
    get_supabase_env,
    validate_select_columns,
)
from lib.distributed_lock import call_v13_rpc  # noqa: E402

DEFAULT_BUCKET = os.environ.get("KOMANAVI_STORAGE_BUCKET", "syllabus-raw")
DEFAULT_MIN_AGE_HOURS = 24.0


@dataclass
class StorageGcReport:
    bucket: str
    dry_run: bool
    scanned_objects: int = 0
    referenced_in_courses: int = 0
    protected_by_snapshots: int = 0
    active_locked_univs: List[str] = field(default_factory=list)
    skipped_active_lock: int = 0
    skipped_young_objects: int = 0
    skipped_referenced: int = 0
    deleted_objects: List[str] = field(default_factory=list)
    reclaimed_kb: float = 0.0

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def parse_iso_utc(ts: Optional[str]) -> Optional[datetime]:
    """Parse ISO-8601 timestamp string into timezone-aware UTC datetime."""
    if not ts:
        return None
    s = ts.strip()
    if not s:
        return None
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


def extract_univ_from_storage_path(storage_path: str) -> Optional[str]:
    """
    Extract `univ_id` from deterministic Storage path `{year}/{univ_id}/{bundle}.json.gz`
    (or `{univ_id}/{bundle}.json.gz` fallback).
    """
    parts = [p.strip() for p in (storage_path or "").strip("/").split("/") if p.strip()]
    if len(parts) >= 3 and parts[0].isdigit() and len(parts[0]) == 4:
        return parts[1]
    if len(parts) >= 2:
        return parts[0]
    return None


def _get_json_gzip(
    url: str,
    service_key: str,
    *,
    range_header: Optional[str] = None,
    timeout: int = 30,
) -> Tuple[Any, Dict[str, str]]:
    headers: Dict[str, str] = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
    }
    if range_header:
        headers["Range-Unit"] = "items"
        headers["Range"] = range_header
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = decode_http_body(resp.read(), resp.headers.get("Content-Encoding"))
            return (json.loads(body) if body.strip() else []), dict(resp.headers.items())
    except urllib.error.HTTPError as exc:
        if exc.code == 416:
            return [], {}
        raise


def _is_local_mock_url(base_url: str) -> bool:
    low = (base_url or "").lower()
    return "127.0.0.1" in low or "localhost" in low


def fetch_referenced_course_paths(base_url: str, service_key: str, page_size: int = 1000) -> Set[str]:
    """
    Fetch all non-null `courses.syllabus_storage_path` values without `SELECT *`.
    Uses O(1) `id=gt.<last_id>` PK keyset pagination + 5x retry on remote Supabase
    to prevent PostgREST OFFSET statement timeouts on 150k+ rows.
    """
    if _is_local_mock_url(base_url):
        sel = validate_select_columns("syllabus_storage_path")
        qs = urllib.parse.urlencode({"select": sel, "syllabus_storage_path": "not.is.null", "order": "id.asc"})
        endpoint = f"{base_url}/rest/v1/courses?{qs}"

        paths: Set[str] = set()
        offset = 0
        while True:
            rows, _ = _get_json_gzip(endpoint, service_key, range_header=f"{offset}-{offset + page_size - 1}")
            if not rows:
                break
            for r in rows:
                p = (r.get("syllabus_storage_path") or "").strip()
                if p:
                    paths.add(p)
            if len(rows) < page_size:
                break
            offset += len(rows)
        return paths

    sel = validate_select_columns("id,syllabus_storage_path")
    paths = set()
    last_id = ""
    cur_limit = max(200, int(page_size))
    import time as _time

    while True:
        params: Dict[str, str] = {
            "select": sel,
            "order": "id.asc",
            "limit": str(cur_limit),
        }
        if last_id:
            params["id"] = f"gt.{last_id}"
        endpoint = f"{base_url.rstrip('/')}/rest/v1/courses?{urllib.parse.urlencode(params)}"

        rows = None
        last_exc: Optional[Exception] = None
        for attempt in range(5):
            if attempt > 0:
                params["limit"] = str(cur_limit)
                endpoint = f"{base_url.rstrip('/')}/rest/v1/courses?{urllib.parse.urlencode(params)}"
            try:
                rows, _ = _get_json_gzip(endpoint, service_key, timeout=40)
                break
            except Exception as exc:
                last_exc = exc
                if attempt < 4:
                    cur_limit = max(250, cur_limit // 2)
                    _time.sleep(1.0 * (2**attempt))
                    continue
                raise
        if rows is None:
            if last_exc is not None:
                raise last_exc
            break
        if not rows:
            break
        for r in rows:
            p = (r.get("syllabus_storage_path") or "").strip()
            if p:
                paths.add(p)
        tail_id = str(rows[-1].get("id") or "")
        if len(rows) < cur_limit or not tail_id or tail_id == last_id:
            break
        last_id = tail_id
    return paths


def fetch_snapshot_protected_paths(base_url: str, service_key: str) -> Set[str]:
    """
    Fetch `syllabus_storage_path` pointers inside the latest 2 generations per university
    in `university_snapshot_checkpoints` so 3-second DR rollback bundles are never garbage-collected.
    """
    sel = validate_select_columns("university_id,generation_no,snapshot_payload")
    qs = urllib.parse.urlencode({"select": sel, "order": "university_id.asc,generation_no.desc"})
    endpoint = f"{base_url}/rest/v1/university_snapshot_checkpoints?{qs}"

    rows, _ = _get_json_gzip(endpoint, service_key)
    protected: Set[str] = set()
    seen_gens_per_univ: Dict[str, int] = {}

    for row in rows or []:
        uid = str(row.get("university_id") or "").strip()
        if not uid:
            continue
        cnt = seen_gens_per_univ.get(uid, 0)
        if cnt >= 2:
            continue
        seen_gens_per_univ[uid] = cnt + 1
        payload = row.get("snapshot_payload")
        if isinstance(payload, list):
            for item in payload:
                if isinstance(item, dict):
                    sp = (item.get("syllabus_storage_path") or "").strip()
                    if sp:
                        protected.add(sp)
    return protected


def fetch_active_locked_universities(
    base_url: str,
    service_key: str,
    *,
    now_utc: Optional[datetime] = None,
) -> Set[str]:
    """Fetch `university_id`s from `crawl_locks` where `locked_until > now()`."""
    ref_now = now_utc or datetime.now(timezone.utc)
    sel = validate_select_columns("university_id,locked_until")
    qs = urllib.parse.urlencode({"select": sel})
    endpoint = f"{base_url}/rest/v1/crawl_locks?{qs}"

    rows, _ = _get_json_gzip(endpoint, service_key)
    active: Set[str] = set()
    for row in rows or []:
        uid = str(row.get("university_id") or "").strip()
        locked_until = parse_iso_utc(row.get("locked_until"))
        if uid and locked_until is not None and locked_until > ref_now:
            active.add(uid)
    return active


def list_storage_gzip_objects(
    base_url: str,
    service_key: str,
    bucket: str = DEFAULT_BUCKET,
    prefix: str = "",
) -> List[Dict[str, Any]]:
    """Recursively list `.json.gz` objects in Supabase Storage bucket."""
    endpoint = f"{base_url}/storage/v1/object/list/{urllib.parse.quote(bucket, safe='')}"
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
    }
    found: List[Dict[str, Any]] = []
    stack = [prefix.strip("/")]

    while stack:
        cur_prefix = stack.pop()
        offset = 0
        while True:
            body = json.dumps(
                {"prefix": cur_prefix, "limit": 1000, "offset": offset, "sortBy": {"column": "name", "order": "asc"}}
            ).encode("utf-8")
            req = urllib.request.Request(endpoint, data=body, headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=30) as resp:
                txt = decode_http_body(resp.read(), resp.headers.get("Content-Encoding"))
                items = json.loads(txt) if txt.strip() else []
            if not items:
                break
            for item in items:
                name = str(item.get("name") or "").strip("/")
                if not name:
                    continue
                full_path = f"{cur_prefix}/{name}".strip("/") if cur_prefix else name
                is_folder = item.get("id") is None and not name.endswith(".json.gz")
                if is_folder:
                    stack.append(full_path)
                elif full_path.endswith(".json.gz"):
                    meta = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
                    size_bytes = int(meta.get("size") or item.get("size") or 0)
                    created_str = item.get("created_at") or item.get("updated_at") or meta.get("lastModified")
                    found.append(
                        {
                            "path": full_path,
                            "size_bytes": size_bytes,
                            "created_at": created_str,
                        }
                    )
            if len(items) < 1000:
                break
            offset += len(items)

    return found


def delete_storage_objects(
    base_url: str,
    service_key: str,
    bucket: str,
    paths: List[str],
) -> None:
    """Batch-delete orphan Storage objects from `bucket`."""
    if not paths:
        return
    endpoint = f"{base_url}/storage/v1/object/{urllib.parse.quote(bucket, safe='')}"
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
        "Accept-Encoding": "gzip",
    }
    for idx in range(0, len(paths), 200):
        chunk = paths[idx : idx + 200]
        payload = json.dumps({"prefixes": chunk}).encode("utf-8")
        req = urllib.request.Request(endpoint, data=payload, headers=headers, method="DELETE")
        with urllib.request.urlopen(req, timeout=45) as resp:
            if resp.status not in (200, 204):
                raise RuntimeError(f"Storage batch delete failed with HTTP {resp.status}")


def run_storage_gc(
    *,
    bucket: str = DEFAULT_BUCKET,
    min_age_hours: float = DEFAULT_MIN_AGE_HOURS,
    dry_run: bool = False,
    base_url: Optional[str] = None,
    service_key: Optional[str] = None,
    now_utc: Optional[datetime] = None,
) -> StorageGcReport:
    """
    Execute lock-aware, 2-generation-snapshot-safe Storage garbage collection.
    """
    if not base_url or not service_key:
        resolved_url, resolved_key = get_supabase_env()
    else:
        resolved_url, resolved_key = base_url.rstrip("/"), service_key

    ref_now = now_utc or datetime.now(timezone.utc)
    min_age_delta = timedelta(hours=max(0.0, float(min_age_hours)))

    # Ensure Stage 3 capacity emergency lock explicitly permits STORAGE_GC_CLEANUP
    try:
        guard = call_v13_rpc(
            "enforce_db_capacity_guard_v13",
            {"p_operation_type": "STORAGE_GC_CLEANUP"},
            base_url=resolved_url,
            service_key=resolved_key,
        )
        if isinstance(guard, dict) and guard.get("allowed") is False:
            raise RuntimeError(f"Capacity guard unexpectedly blocked STORAGE_GC_CLEANUP: {guard}")
    except RuntimeError as exc:
        if "PGRST202" not in str(exc) and "404" not in str(exc):
            raise

    course_paths = fetch_referenced_course_paths(resolved_url, resolved_key)
    snap_paths = fetch_snapshot_protected_paths(resolved_url, resolved_key)
    active_locked_univs = fetch_active_locked_universities(resolved_url, resolved_key, now_utc=ref_now)
    objects = list_storage_gzip_objects(resolved_url, resolved_key, bucket=bucket)

    all_protected = course_paths | snap_paths
    report = StorageGcReport(
        bucket=bucket,
        dry_run=dry_run,
        scanned_objects=len(objects),
        referenced_in_courses=len(course_paths),
        protected_by_snapshots=len(snap_paths),
        active_locked_univs=sorted(active_locked_univs),
    )

    candidates_to_delete: List[Tuple[str, int]] = []
    for obj in objects:
        path = obj["path"]
        size_b = int(obj.get("size_bytes") or 0)
        univ_id = extract_univ_from_storage_path(path)

        if univ_id and univ_id in active_locked_univs:
            report.skipped_active_lock += 1
            continue

        if path in all_protected:
            report.skipped_referenced += 1
            continue

        created_dt = parse_iso_utc(obj.get("created_at"))
        if created_dt is None or (ref_now - created_dt) < min_age_delta:
            report.skipped_young_objects += 1
            continue

        candidates_to_delete.append((path, size_b))

    delete_paths = [p for p, _ in candidates_to_delete]
    reclaimed_bytes = sum(sz for _, sz in candidates_to_delete)

    if delete_paths and not dry_run:
        delete_storage_objects(resolved_url, resolved_key, bucket, delete_paths)

    report.deleted_objects = delete_paths
    report.reclaimed_kb = round(reclaimed_bytes / 1024.0, 2)
    return report


def run_self_test() -> None:
    """
    Verify Storage GC safety invariants:
      1. Active `courses.syllabus_storage_path` bundle -> protected.
      2. Unreferenced in `courses` but present in Gen-1/Gen-2 snapshot -> protected (Gen-3 ignored).
      3. Unreferenced & 48h old under actively locked university (`locked_until > now()`) -> protected!
      4. Unreferenced & unlocked & 3h old (`< 24h`) -> protected!
      5. Unreferenced & unlocked & 36h old (`> 24h`) -> deleted & `reclaimed_kb` accurate.
    """
    fixed_now = datetime(2026, 12, 1, 12, 0, 0, tzinfo=timezone.utc)
    old_ts = (fixed_now - timedelta(hours=36)).isoformat()
    young_ts = (fixed_now - timedelta(hours=3)).isoformat()
    future_lock = (fixed_now + timedelta(seconds=90)).isoformat()
    expired_lock = (fixed_now - timedelta(seconds=30)).isoformat()

    deleted_batches: List[List[str]] = []

    storage_tree: Dict[str, List[Dict[str, Any]]] = {
        "": [{"name": "2026", "id": None}],
        "2026": [
            {"name": "utokyo", "id": None},
            {"name": "waseda", "id": None},
            {"name": "keio", "id": None},
        ],
        "2026/utokyo": [
            {"name": "live_bundle.json.gz", "id": "1", "created_at": old_ts, "metadata": {"size": 4096}},
            {"name": "snap_gen2.json.gz", "id": "2", "created_at": old_ts, "metadata": {"size": 8192}},
            {"name": "snap_gen3_expired.json.gz", "id": "3", "created_at": old_ts, "metadata": {"size": 10240}},
            {"name": "young_temp.json.gz", "id": "4", "created_at": young_ts, "metadata": {"size": 2048}},
        ],
        "2026/waseda": [
            {"name": "in_progress_orphan.json.gz", "id": "5", "created_at": old_ts, "metadata": {"size": 16384}},
        ],
        "2026/keio": [
            {"name": "stale_orphan.json.gz", "id": "6", "created_at": old_ts, "metadata": {"size": 6144}},
        ],
    }

    class GcServerHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            _ = (fmt, args)

        def _send_gz(self, payload: Any, status: int = 200) -> None:
            gz = gzip.compress(json.dumps(payload).encode("utf-8"))
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Length", str(len(gz)))
            self.end_headers()
            self.wfile.write(gz)

        def do_GET(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(parsed.query)
            if "*" in qs.get("select", [""])[0]:
                self._send_gz({"error": "SELECT * forbidden"}, status=400)
                return
            if parsed.path.endswith("/courses"):
                self._send_gz([{"syllabus_storage_path": "2026/utokyo/live_bundle.json.gz"}])
            elif parsed.path.endswith("/university_snapshot_checkpoints"):
                self._send_gz(
                    [
                        {
                            "university_id": "utokyo",
                            "generation_no": 3,
                            "snapshot_payload": [{"syllabus_storage_path": "2026/utokyo/live_bundle.json.gz"}],
                        },
                        {
                            "university_id": "utokyo",
                            "generation_no": 2,
                            "snapshot_payload": [{"syllabus_storage_path": "2026/utokyo/snap_gen2.json.gz"}],
                        },
                        {
                            "university_id": "utokyo",
                            "generation_no": 1,
                            "snapshot_payload": [{"syllabus_storage_path": "2026/utokyo/snap_gen3_expired.json.gz"}],
                        },
                    ]
                )
            elif parsed.path.endswith("/crawl_locks"):
                self._send_gz(
                    [
                        {"university_id": "waseda", "locked_until": future_lock},
                        {"university_id": "keio", "locked_until": expired_lock},
                    ]
                )
            else:
                self._send_gz([], status=404)

        def do_POST(self) -> None:  # noqa: N802
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
            if self.path.endswith("/rpc/enforce_db_capacity_guard_v13"):
                self._send_gz({"stage": 3, "allowed": body.get("p_operation_type") == "STORAGE_GC_CLEANUP"})
            elif "/storage/v1/object/list/" in self.path:
                prefix = str(body.get("prefix") or "").strip("/")
                self._send_gz(storage_tree.get(prefix, []))
            else:
                self._send_gz({}, status=404)

        def do_DELETE(self) -> None:  # noqa: N802
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
            deleted_batches.append(list(body.get("prefixes") or []))
            self._send_gz({"deleted": len(body.get("prefixes") or [])}, status=200)

    server = ThreadingHTTPServer(("127.0.0.1", 0), GcServerHandler)
    port = server.server_address[1]
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()

    saved_proxies = {k: os.environ.pop(k, None) for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy")}
    try:
        url = f"http://127.0.0.1:{port}"
        key = "test-service-role"

        assert extract_univ_from_storage_path("2026/waseda/bundle_001.json.gz") == "waseda"
        assert extract_univ_from_storage_path("utokyo/bundle_001.json.gz") == "utokyo"

        dry_rep = run_storage_gc(base_url=url, service_key=key, dry_run=True, now_utc=fixed_now)
        assert dry_rep.scanned_objects == 6
        assert len(deleted_batches) == 0, "dry_run must not issue DELETE calls"

        live_rep = run_storage_gc(base_url=url, service_key=key, dry_run=False, now_utc=fixed_now)
        expected_deleted = ["2026/utokyo/snap_gen3_expired.json.gz", "2026/keio/stale_orphan.json.gz"]
        assert sorted(live_rep.deleted_objects) == sorted(expected_deleted), f"Unexpected deletes: {live_rep.deleted_objects}"
        assert live_rep.skipped_active_lock == 1, "waseda active crawl_lock prefix must be skipped"
        assert live_rep.skipped_young_objects == 1, "3h-old utokyo bundle must be skipped"
        assert live_rep.skipped_referenced == 2, "live_bundle + snap_gen2 must be protected"
        assert live_rep.reclaimed_kb == 16.0, f"Expected 16.0 KB reclaimed (10KB + 6KB), got {live_rep.reclaimed_kb}"
        assert len(deleted_batches) == 1 and sorted(deleted_batches[0]) == sorted(expected_deleted)

        print(
            f"[SELF-TEST PASSED] storage_gc verified "
            f"(scanned={live_rep.scanned_objects}, deleted={len(live_rep.deleted_objects)}, "
            f"active_lock_skipped={live_rep.skipped_active_lock}, reclaimed_kb={live_rep.reclaimed_kb})."
        )
    finally:
        server.shutdown()
        server.server_close()
        for k, v in saved_proxies.items():
            if v is not None:
                os.environ[k] = v


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v13 Lock-Aware Storage Garbage Collector")
    parser.add_argument("--bucket", default=DEFAULT_BUCKET, help="Supabase Storage bucket name")
    parser.add_argument("--min-age-hours", type=float, default=DEFAULT_MIN_AGE_HOURS, help="Minimum orphan age in hours")
    parser.add_argument("--dry-run", action="store_true", help="Report deletions without deleting objects")
    parser.add_argument("--self-test", action="store_true", help="Run built-in unit self-test")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    rep = run_storage_gc(bucket=args.bucket, min_age_hours=args.min_age_hours, dry_run=args.dry_run)
    print(json.dumps(rep.to_dict(), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
