#!/usr/bin/env python3
"""
KomaNavi Data Pipeline — R2 Static Catalog Bundle Exporter (`scripts/export_r2_catalog.py`)
===========================================================================================
Exports lightweight offline-search JSON bundles from Supabase `courses` to Cloudflare R2
(`komanavi-catalog`) following the shared cross-department Interface Contract (§0-2):

  - Bundle key : `catalog/{academic_year}/{univ_id}.v{version}.json`
                 Cache-Control: `public, max-age=31536000, immutable`
  - Manifest   : `catalog/{academic_year}/manifest.json`
                 Cache-Control: `public, max-age=300`

Record keys (lightweight search array, NEVER includes long `raw_syllabus_text`):
  id, university_id, code, title, professor, faculty, term, day_period,
  credits, campus, syllabus_url, ai_summary_tags

Usage:
  python scripts/export_r2_catalog.py --self-test
  python scripts/export_r2_catalog.py --year 2026 --dry-run --out-dir data/catalog_preview
  python scripts/export_r2_catalog.py --year 2026 --univ ritsumeikan
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
import os
import random
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from lib.crawler_engines import resolve_db_university_id  # noqa: E402
from lib.db_skip_helper import decode_http_body, get_supabase_env, load_env  # noqa: E402
from lib.r2_raw_archive import R2Config, R2SigV4Client  # noqa: E402

REGISTRY_PATH = SCRIPT_DIR / "komanavi_verified_urls_50.json"
CATALOG_SCHEMA_VERSION = 1
CACHE_CONTROL_BUNDLE = "public, max-age=31536000, immutable"
CACHE_CONTROL_MANIFEST = "public, max-age=300"
JST = timezone(timedelta(hours=9))

_DAY_JP = {0: "月", 1: "火", 2: "水", 3: "木", 4: "金", 5: "土", 6: "集中"}

REQUIRED_RECORD_KEYS = (
    "id",
    "university_id",
    "code",
    "title",
    "professor",
    "faculty",
    "term",
    "day_period",
    "credits",
    "campus",
    "syllabus_url",
    "ai_summary_tags",
)


def format_day_period(day: Any, period: Any) -> str:
    """Format DB `(day, period)` into compact Japanese timetable label (e.g. `月2`, `集中`)."""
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


def extract_ai_summary_tags(row: Dict[str, Any]) -> List[str]:
    """Build compact searchable tag array from `ai_tags` + `structured_tags` without leaking long text."""
    tags: List[str] = []
    raw_ai_tags = row.get("ai_tags")
    if isinstance(raw_ai_tags, list):
        for t in raw_ai_tags:
            s = str(t or "").strip()
            if s and s not in tags:
                tags.append(s[:32])

    st = row.get("structured_tags")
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


def normalize_catalog_record(row: Dict[str, Any]) -> Dict[str, Any]:
    """Map a Supabase `courses` row to the §0-2 lightweight offline-search record schema."""
    prof = str(row.get("professor_name") or row.get("professor") or "未定").strip() or "未定"
    campus = str(row.get("campus_name") or row.get("campus_code") or "").strip()
    try:
        credits_val: Any = round(float(row.get("credits")), 1) if row.get("credits") is not None else 2.0
    except (TypeError, ValueError):
        credits_val = 2.0

    rec = {
        "id": str(row.get("id") or ""),
        "university_id": str(row.get("university_id") or ""),
        "code": str(row.get("course_code") or row.get("code") or ""),
        "title": str(row.get("title") or ""),
        "professor": prof,
        "faculty": str(row.get("faculty_name") or row.get("faculty") or ""),
        "term": str(row.get("semester") or row.get("term") or ""),
        "day_period": format_day_period(row.get("day") if row.get("day") is not None else row.get("day_of_week"), row.get("period")),
        "credits": credits_val,
        "campus": campus,
        "syllabus_url": str(row.get("syllabus_url") or ""),
        "ai_summary_tags": extract_ai_summary_tags(row),
    }
    return rec


def load_university_registry(registry_path: Path = REGISTRY_PATH) -> List[Dict[str, Any]]:
    data = json.loads(registry_path.read_text(encoding="utf-8"))
    return list(data.get("universities") or [])


def fetch_university_courses_from_supabase(
    db_univ_id: str,
    academic_year: int,
    *,
    base_url: Optional[str] = None,
    service_key: Optional[str] = None,
    page_size: int = 1000,
) -> List[Dict[str, Any]]:
    """
    Fetch lightweight metadata columns only (explicitly omits `raw_syllabus_text`).
    Uses O(1) primary-key keyset pagination (`order=id.asc` + `id=gt.<last_id>`) and
    exponential-backoff retries with adaptive chunk size to eliminate Postgres OFFSET
    timeouts and transient Supabase HTTP 500/502/503/504 errors.
    """
    if not base_url or not service_key:
        base_url, service_key = get_supabase_env()

    select_cols = (
        "id,university_id,course_code,title,professor_name,professor,"
        "faculty_name,semester,day,day_of_week,period,credits,campus_name,campus_code,"
        "syllabus_url,ai_tags,structured_tags"
    )
    rows: List[Dict[str, Any]] = []
    seen_ids: set[str] = set()
    last_code = ""
    last_id = ""
    cur_limit = max(1, int(page_size))
    shrink_floor = min(cur_limit, 250)

    while True:
        params: Dict[str, str] = {
            "select": select_cols,
            "university_id": f"eq.{db_univ_id}",
            "academic_year": f"eq.{academic_year}",
            "order": "course_code.asc,id.asc",
            "limit": str(cur_limit),
        }
        if last_code or last_id:
            esc_code = last_code.replace("\\", "\\\\").replace('"', '\\"')
            esc_id = last_id.replace("\\", "\\\\").replace('"', '\\"')
            if last_code and last_id:
                params["or"] = f'(course_code.gt."{esc_code}",and(course_code.eq."{esc_code}",id.gt."{esc_id}"))'
            elif last_code:
                params["course_code"] = f"gt.{last_code}"
            else:
                params["id"] = f"gt.{last_id}"
        qs = urllib.parse.urlencode(params)

        page: Optional[List[Dict[str, Any]]] = None
        last_exc: Optional[Exception] = None
        for attempt in range(5):
            # Re-encode if `cur_limit` was reduced after a transient 500
            if attempt > 0:
                params["limit"] = str(cur_limit)
                qs = urllib.parse.urlencode(params)
            req = urllib.request.Request(
                f"{base_url.rstrip('/')}/rest/v1/courses?{qs}",
                headers={
                    "apikey": service_key,
                    "Authorization": f"Bearer {service_key}",
                    "Accept": "application/json",
                    "Accept-Encoding": "gzip",
                },
                method="GET",
            )
            try:
                with urllib.request.urlopen(req, timeout=35) as resp:
                    body = decode_http_body(resp.read(), resp.headers.get("Content-Encoding"))
                    parsed = json.loads(body or "[]")
                    page = parsed if isinstance(parsed, list) else []
                    break
            except urllib.error.HTTPError as exc:
                last_exc = exc
                if exc.code in (429, 500, 502, 503, 504) and attempt < 4:
                    cur_limit = max(shrink_floor, cur_limit // 2)
                    time.sleep(min(12.0, (1.2 * (2 ** attempt)) + random.uniform(0.0, 0.5)))
                    continue
                raise
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
                last_exc = exc
                if attempt < 4:
                    cur_limit = max(shrink_floor, cur_limit // 2)
                    time.sleep(min(12.0, (1.2 * (2 ** attempt)) + random.uniform(0.0, 0.5)))
                    continue
                raise

        if page is None:
            if last_exc is not None:
                raise last_exc
            break
        if not page:
            break

        for r in page:
            rid = str(r.get("id") or "")
            if rid:
                if rid in seen_ids:
                    continue
                seen_ids.add(rid)
            rows.append(r)

        tail_id = str(page[-1].get("id") or "")
        tail_code = str(page[-1].get("course_code") or page[-1].get("code") or "")
        if len(page) < cur_limit or ((tail_code, tail_id) == (last_code, last_id)) or (not tail_code and not tail_id):
            break
        last_code, last_id = tail_code, tail_id

    return rows


def build_bundle_and_manifest(
    academic_year: int,
    univ_records_map: Dict[str, Tuple[str, List[Dict[str, Any]]]],
    *,
    now_jst: Optional[datetime] = None,
) -> Tuple[Dict[str, bytes], Dict[str, Any]]:
    """
    Build deterministic versioned bundle bytes and manifest dict adhering strictly to §0-2 contract.
    `univ_records_map`: `{db_univ_id: (display_name, raw_db_rows)}`
    Returns `({r2_key: utf8_json_bytes}, manifest_dict)`.
    """
    ref_now = (now_jst or datetime.now(JST)).astimezone(JST)
    version = ref_now.strftime("%Y%m%d%H%M")
    bundles: Dict[str, bytes] = {}
    manifest_univs: Dict[str, Dict[str, Any]] = {}

    for db_uid in sorted(univ_records_map.keys()):
        name, raw_rows = univ_records_map[db_uid]
        normalized = [normalize_catalog_record(r) for r in raw_rows]
        if not normalized:
            continue
        bundle_key = f"catalog/{academic_year}/{db_uid}.v{version}.json"
        bundle_bytes = json.dumps(normalized, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        bundle_sha = hashlib.sha256(bundle_bytes).hexdigest()
        bundles[bundle_key] = bundle_bytes
        manifest_univs[db_uid] = {
            "name": name,
            "version": version,
            "sha256": bundle_sha,
            "count": len(normalized),
            "bytes": len(bundle_bytes),
            "file": bundle_key,
        }

    manifest = {
        "academic_year": int(academic_year),
        "generated_at": ref_now.isoformat(timespec="seconds"),
        "schema_version": CATALOG_SCHEMA_VERSION,
        "universities": manifest_univs,
    }
    return bundles, manifest


def export_catalog(
    academic_year: int = 2026,
    *,
    univ_filter: Optional[str] = None,
    dry_run: bool = False,
    out_dir: Optional[Path] = None,
    r2_client: Optional[R2SigV4Client] = None,
    fetch_fn: Optional[Callable[[str, int], List[Dict[str, Any]]]] = None,
    now_jst: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Export static catalog bundles locally (`--dry-run` / `--out-dir`) or upload to `komanavi-catalog`."""
    registry = load_university_registry()
    targets = registry
    if univ_filter:
        wanted = {u.strip() for u in univ_filter.split(",") if u.strip()}
        wanted_db = {resolve_db_university_id(w) for w in wanted}
        targets = [u for u in registry if u["id"] in wanted or resolve_db_university_id(u["id"]) in wanted_db]

    fetcher = fetch_fn or fetch_university_courses_from_supabase
    univ_map: Dict[str, Tuple[str, List[Dict[str, Any]]]] = {}

    unique_targets: List[Tuple[str, str]] = []
    seen_db: set[str] = set()
    for u in targets:
        db_uid = resolve_db_university_id(u["id"])
        if db_uid in seen_db:
            continue
        seen_db.add(db_uid)
        unique_targets.append((db_uid, str(u.get("name") or db_uid)))

    max_fetch_workers = 1 if len(unique_targets) <= 1 else min(4, len(unique_targets))
    with ThreadPoolExecutor(max_workers=max_fetch_workers) as pool:
        fut_map = {pool.submit(fetcher, db_uid, int(academic_year)): (db_uid, name) for db_uid, name in unique_targets}
        for fut in as_completed(fut_map):
            db_uid, name = fut_map[fut]
            rows = fut.result()
            if rows:
                univ_map[db_uid] = (name, rows)
                print(f"[R2-FETCH] {db_uid}: {len(rows)} courses", flush=True)

    bundles, manifest = build_bundle_and_manifest(int(academic_year), univ_map, now_jst=now_jst)
    manifest_key = f"catalog/{academic_year}/manifest.json"
    manifest_bytes = json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8")

    written_files: List[str] = []
    if out_dir is not None:
        base_out = Path(out_dir)
        for key, data in bundles.items():
            dest = base_out / key
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            written_files.append(str(dest))
        m_dest = base_out / manifest_key
        m_dest.parent.mkdir(parents=True, exist_ok=True)
        m_dest.write_bytes(manifest_bytes)
        written_files.append(str(m_dest))

    uploaded_keys: List[str] = []
    if not dry_run:
        r2 = r2_client or R2SigV4Client(R2Config.from_env())
        bucket = r2.config.bucket_catalog
        if bundles:
            up_workers = 1 if len(bundles) <= 1 else min(6, len(bundles))
            with ThreadPoolExecutor(max_workers=up_workers) as pool:
                futs = {
                    pool.submit(
                        r2.put_object,
                        bucket,
                        key,
                        data,
                        content_type="application/json; charset=utf-8",
                        cache_control=CACHE_CONTROL_BUNDLE,
                    ): key
                    for key, data in bundles.items()
                }
                for fut in as_completed(futs):
                    fut.result()
                    uploaded_keys.append(futs[fut])
        r2.put_object(
            bucket,
            manifest_key,
            manifest_bytes,
            content_type="application/json; charset=utf-8",
            cache_control=CACHE_CONTROL_MANIFEST,
        )
        uploaded_keys.append(manifest_key)

    return {
        "academic_year": int(academic_year),
        "universities_exported": len(manifest["universities"]),
        "total_courses": sum(v["count"] for v in manifest["universities"].values()),
        "manifest_key": manifest_key,
        "written_files": written_files,
        "uploaded_keys": uploaded_keys,
        "dry_run": dry_run,
    }


def _sample_offline_rows(db_univ_id: str, academic_year: int) -> List[Dict[str, Any]]:
    if db_univ_id != "ritsumei":
        return []
    return [
        {
            "id": "11111111-1111-4111-8111-111111111111",
            "university_id": "ritsumei",
            "academic_year": str(academic_year),
            "course_code": "11849",
            "title": "専門演習Ⅰ",
            "professor_name": "立命館 太郎",
            "faculty_name": "経済学部",
            "semester": "春学期",
            "day": 0,
            "period": 2,
            "credits": 2.0,
            "campus_name": "びわこ・くさつキャンパス",
            "syllabus_url": "https://syllabus.ritsumei.ac.jp/11849",
            "ai_tags": ["#レポート重視"],
            "structured_tags": {"rakutan_score": 82, "delivery_mode": "オンライン", "has_final_exam": False},
            "raw_syllabus_text": "VERY LONG RAW TEXT THAT MUST NEVER APPEAR IN CATALOG" * 50,
        }
    ]


def run_self_test() -> None:
    """Verify §0-2 manifest/bundle schema, Cache-Control headers, and strict exclusion of raw_syllabus_text."""
    assert format_day_period(0, 2) == "月2" and format_day_period(6, 0) == "集中"
    sample_row = _sample_offline_rows("ritsumei", 2026)[0]
    tags_out = extract_ai_summary_tags(sample_row)
    assert "楽単傾向" in tags_out and "オンライン" in tags_out
    norm_rec = normalize_catalog_record(sample_row)
    assert norm_rec["code"] == "11849" and "raw_syllabus_text" not in norm_rec

    fixed_jst = datetime(2026, 12, 3, 4, 33, 0, tzinfo=JST)
    captured_puts: List[Tuple[str, str, Dict[str, str], bytes]] = []

    def fake_transport(method: str, url: str, headers: Dict[str, str], body: bytes, _t: float) -> Tuple[int, Dict[str, str], bytes]:
        parsed = urllib.parse.urlparse(url)
        bkt, key = parsed.path.lstrip("/").split("/", 1)
        captured_puts.append((bkt, key, dict(headers), body))
        return 200, {"ETag": '"ok"'}, b""

    cfg = R2Config(account_id="acc01", access_key_id="key01", secret_access_key="sec01")
    r2 = R2SigV4Client(cfg, transport_fn=fake_transport)

    with tempfile.TemporaryDirectory() as td:
        res = export_catalog(
            2026,
            univ_filter="ritsumeikan",
            dry_run=False,
            out_dir=Path(td),
            r2_client=r2,
            fetch_fn=_sample_offline_rows,
            now_jst=fixed_jst,
        )
        assert res["universities_exported"] == 1 and res["total_courses"] == 1
        assert len(captured_puts) == 2

        bundle_bkt, bundle_key, bundle_hdrs, bundle_body = captured_puts[0]
        man_bkt, man_key, man_hdrs, man_body = captured_puts[1]
        assert bundle_bkt == "komanavi-catalog" and bundle_key == "catalog/2026/ritsumei.v202612030433.json"
        assert bundle_hdrs.get("cache-control") == CACHE_CONTROL_BUNDLE
        assert man_bkt == "komanavi-catalog" and man_key == "catalog/2026/manifest.json"
        assert man_hdrs.get("cache-control") == CACHE_CONTROL_MANIFEST

        bundle_items = json.loads(bundle_body.decode("utf-8"))
        assert len(bundle_items) == 1
        rec = bundle_items[0]
        for req_k in REQUIRED_RECORD_KEYS:
            assert req_k in rec, f"Missing required §0-2 key: {req_k}"
        assert "raw_syllabus_text" not in rec
        assert rec["day_period"] == "月2" and "楽単傾向" in rec["ai_summary_tags"]

        manifest = json.loads(man_body.decode("utf-8"))
        assert manifest["academic_year"] == 2026 and manifest["schema_version"] == 1
        u_meta = manifest["universities"]["ritsumei"]
        assert u_meta["version"] == "202612030433" and u_meta["count"] == 1
        assert u_meta["sha256"] == hashlib.sha256(bundle_body).hexdigest()
        assert u_meta["file"] == bundle_key

    print("[SELF-TEST PASSED] export_r2_catalog.py verified (Contract-v1=OK, CacheControl=OK, ZeroRawLeak=OK).")


def main() -> None:
    load_env()
    parser = argparse.ArgumentParser(description="KomaNavi R2 Static Catalog Bundle Exporter")
    parser.add_argument("--year", type=int, default=2026)
    parser.add_argument("--univ", default="", help="Optional comma-separated university IDs")
    parser.add_argument("--dry-run", action="store_true", help="Write local files only without R2 upload")
    parser.add_argument("--out-dir", default="", help="Optional local output directory (e.g. data/catalog_preview)")
    parser.add_argument("--sample-fixture", action="store_true", help="Use offline sample rows instead of Supabase query")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    out_path = Path(args.out_dir) if args.out_dir else (REPO_ROOT / "data" / "catalog_preview" if args.dry_run else None)
    res = export_catalog(
        academic_year=args.year,
        univ_filter=args.univ or None,
        dry_run=args.dry_run,
        out_dir=out_path,
        fetch_fn=_sample_offline_rows if args.sample_fixture else None,
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
