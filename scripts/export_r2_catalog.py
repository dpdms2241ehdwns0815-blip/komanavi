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


def evaluate_catalog_quality(
    normalized_by_univ: Dict[str, Tuple[str, List[Dict[str, Any]]]],
) -> Dict[str, Any]:
    """
    Evaluate catalog metadata completeness across universities (#15):
      - missing_professor_pct (`professor` in "", "未定")
      - missing_day_period_pct (`day_period` in "", "その他")
      - missing_url_pct (`syllabus_url` empty)
      - weighted overall `quality_score` (0..100) and actionable warnings
    """
    per_univ: Dict[str, Dict[str, Any]] = {}
    warnings: List[Dict[str, Any]] = []
    tot_rows = 0
    tot_miss_prof = 0
    tot_miss_dp = 0
    tot_miss_url = 0

    for db_uid in sorted(normalized_by_univ.keys()):
        name, records = normalized_by_univ[db_uid]
        n = len(records)
        if n <= 0:
            continue
        m_prof = sum(1 for r in records if str(r.get("professor") or "").strip() in ("", "未定"))
        m_dp = sum(1 for r in records if str(r.get("day_period") or "").strip() in ("", "その他"))
        m_url = sum(1 for r in records if not str(r.get("syllabus_url") or "").strip())

        tot_rows += n
        tot_miss_prof += m_prof
        tot_miss_dp += m_dp
        tot_miss_url += m_url

        p_prof = round((m_prof / n) * 100.0, 1)
        p_dp = round((m_dp / n) * 100.0, 1)
        p_url = round((m_url / n) * 100.0, 1)
        u_score = round(max(0.0, 100.0 - (0.45 * p_prof) - (0.35 * p_dp) - (0.20 * p_url)), 1)

        per_univ[db_uid] = {
            "name": name,
            "count": n,
            "missing_professor_pct": p_prof,
            "missing_day_period_pct": p_dp,
            "missing_url_pct": p_url,
            "quality_score": u_score,
        }
        reasons: List[str] = []
        if p_prof > 30.0:
            reasons.append(f"교수 미기재 {p_prof}%")
        if p_dp > 40.0:
            reasons.append(f"요일·교시 미기재 {p_dp}%")
        if p_url > 25.0:
            reasons.append(f"URL 누락 {p_url}%")
        if reasons:
            warnings.append(
                {
                    "university_id": db_uid,
                    "name": name,
                    "count": n,
                    "quality_score": u_score,
                    "reasons": reasons,
                }
            )

    if tot_rows > 0:
        ov_prof = round((tot_miss_prof / tot_rows) * 100.0, 1)
        ov_dp = round((tot_miss_dp / tot_rows) * 100.0, 1)
        ov_url = round((tot_miss_url / tot_rows) * 100.0, 1)
        overall_score = round(max(0.0, 100.0 - (0.45 * ov_prof) - (0.35 * ov_dp) - (0.20 * ov_url)), 1)
    else:
        ov_prof = ov_dp = ov_url = 0.0
        overall_score = 100.0

    return {
        "overall_score": overall_score,
        "total_courses": tot_rows,
        "missing_professor_pct": ov_prof,
        "missing_day_period_pct": ov_dp,
        "missing_url_pct": ov_url,
        "warning_count": len(warnings),
        "warnings": warnings,
        "per_university": per_univ,
    }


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


def _fetch_existing_manifest(r2: R2SigV4Client, bucket: str, manifest_key: str) -> Dict[str, Any]:
    try:
        raw = r2.get_object(bucket, manifest_key)
        parsed = json.loads(raw.decode("utf-8") or "{}")
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


def export_catalog(
    academic_year: int = 2026,
    *,
    univ_filter: Optional[str] = None,
    dry_run: bool = False,
    incremental: bool = True,
    prune_superseded: bool = True,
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

    total_targets = len(unique_targets)
    fetched_done = 0
    max_fetch_workers = 1 if total_targets <= 1 else min(4, total_targets)
    with ThreadPoolExecutor(max_workers=max_fetch_workers) as pool:
        fut_map = {pool.submit(fetcher, db_uid, int(academic_year)): (db_uid, name) for db_uid, name in unique_targets}
        for fut in as_completed(fut_map):
            db_uid, name = fut_map[fut]
            fetched_done += 1
            rows = fut.result()
            if rows:
                univ_map[db_uid] = (name, rows)
                print(f"[R2-FETCH] {db_uid}: {len(rows)} courses ({fetched_done}/{total_targets})", flush=True)
            else:
                print(f"[R2-FETCH] {db_uid}: 0 courses ({fetched_done}/{total_targets})", flush=True)

    normalized_for_quality: Dict[str, Tuple[str, List[Dict[str, Any]]]] = {
        db_uid: (name, [normalize_catalog_record(r) for r in rows])
        for db_uid, (name, rows) in univ_map.items()
    }
    quality_report = evaluate_catalog_quality(normalized_for_quality)
    print(
        f"[R2-QUALITY] score={quality_report['overall_score']}/100 "
        f"courses={quality_report['total_courses']} warnings={quality_report['warning_count']} "
        f"(miss_prof={quality_report['missing_professor_pct']}%, miss_slot={quality_report['missing_day_period_pct']}%)",
        flush=True,
    )
    for w in quality_report["warnings"][:8]:
        print(f"[R2-QUALITY-WARN] {w['university_id']} ({w['name']}): {', '.join(w['reasons'])}", flush=True)

    bundles, manifest = build_bundle_and_manifest(int(academic_year), univ_map, now_jst=now_jst)
    manifest_key = f"catalog/{academic_year}/manifest.json"

    uploaded_keys: List[str] = []
    skipped_unchanged: List[str] = []
    pruned_keys: List[str] = []
    bundles_to_upload: Dict[str, bytes] = dict(bundles)
    manifest_changed = True

    if not dry_run:
        r2 = r2_client or R2SigV4Client(R2Config.from_env())
        bucket = r2.config.bucket_catalog
        if incremental or univ_filter:
            prev_manifest = _fetch_existing_manifest(r2, bucket, manifest_key)
            prev_univs = prev_manifest.get("universities") if isinstance(prev_manifest.get("universities"), dict) else {}
            if prev_univs:
                changed_any = False
                for db_uid, meta in list(manifest["universities"].items()):
                    prev_meta = prev_univs.get(db_uid)
                    if (
                        incremental
                        and isinstance(prev_meta, dict)
                        and prev_meta.get("sha256") == meta.get("sha256")
                        and prev_meta.get("file")
                        and prev_meta.get("version")
                    ):
                        # Preserve existing immutable bundle key/version and skip redundant PUT
                        bundles_to_upload.pop(meta["file"], None)
                        manifest["universities"][db_uid] = dict(prev_meta)
                        skipped_unchanged.append(db_uid)
                    else:
                        changed_any = True
                # When `--univ` partial filter is used, preserve unaffected universities in manifest.json
                if univ_filter:
                    merged = dict(prev_univs)
                    merged.update(manifest["universities"])
                    manifest["universities"] = dict(sorted(merged.items()))
                if not changed_any and set(prev_univs.keys()) == set(manifest["universities"].keys()):
                    manifest_changed = False
                    if prev_manifest.get("generated_at"):
                        manifest["generated_at"] = prev_manifest["generated_at"]

        print(
            f"[R2-DIFF] upload_bundles={len(bundles_to_upload)} skipped_unchanged={len(skipped_unchanged)} "
            f"manifest_changed={manifest_changed}",
            flush=True,
        )

        if bundles_to_upload:
            up_workers = 1 if len(bundles_to_upload) <= 1 else min(6, len(bundles_to_upload))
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
                    for key, data in bundles_to_upload.items()
                }
                for fut in as_completed(futs):
                    fut.result()
                    uploaded_keys.append(futs[fut])
                    print(f"[R2-PUT] {futs[fut]}", flush=True)

        manifest_bytes = json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8")
        if manifest_changed or not incremental:
            r2.put_object(
                bucket,
                manifest_key,
                manifest_bytes,
                content_type="application/json; charset=utf-8",
                cache_control=CACHE_CONTROL_MANIFEST,
            )
            uploaded_keys.append(manifest_key)
            print(f"[R2-PUT] {manifest_key}", flush=True)

        # Automatically prune superseded `.vXXXX.json` bundles not referenced by the active manifest
        if prune_superseded:
            try:
                active_set = {manifest_key} | {
                    str(v.get("file"))
                    for v in manifest.get("universities", {}).values()
                    if isinstance(v, dict) and v.get("file")
                }
                existing_objs = r2.list_objects(bucket, prefix=f"catalog/{academic_year}/")
                stale_keys = [
                    str(obj["key"])
                    for obj in existing_objs
                    if obj.get("key") and str(obj["key"]) not in active_set and str(obj["key"]).endswith(".json")
                ]
                for sk in stale_keys:
                    r2.delete_object(bucket, sk)
                    pruned_keys.append(sk)
                if pruned_keys:
                    print(f"[R2-PRUNE] deleted_superseded={len(pruned_keys)}", flush=True)
            except Exception:
                pass
    else:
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

    return {
        "academic_year": int(academic_year),
        "universities_exported": len(manifest["universities"]),
        "total_courses": sum(v["count"] for v in manifest["universities"].values()),
        "manifest_key": manifest_key,
        "written_files": written_files,
        "uploaded_keys": uploaded_keys,
        "skipped_unchanged": skipped_unchanged,
        "pruned_keys": pruned_keys,
        "incremental": incremental,
        "quality_score": quality_report["overall_score"],
        "quality_warnings": quality_report["warnings"],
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
    stored_objects: Dict[Tuple[str, str], bytes] = {}

    def fake_transport(method: str, url: str, headers: Dict[str, str], body: bytes, _t: float) -> Tuple[int, Dict[str, str], bytes]:
        parsed = urllib.parse.urlparse(url)
        bkt, key = parsed.path.lstrip("/").split("/", 1)
        if method.upper() == "GET":
            if (bkt, key) in stored_objects:
                return 200, {}, stored_objects[(bkt, key)]
            return 404, {}, b"NotFound"
        captured_puts.append((bkt, key, dict(headers), body))
        stored_objects[(bkt, key)] = body
        return 200, {"ETag": '"ok"'}, b""

    cfg = R2Config(account_id="acc01", access_key_id="key01", secret_access_key="sec01")
    r2 = R2SigV4Client(cfg, transport_fn=fake_transport)

    with tempfile.TemporaryDirectory() as td:
        res = export_catalog(
            2026,
            univ_filter="ritsumeikan",
            dry_run=False,
            incremental=True,
            out_dir=Path(td),
            r2_client=r2,
            fetch_fn=_sample_offline_rows,
            now_jst=fixed_jst,
        )
        assert res["universities_exported"] == 1 and res["total_courses"] == 1
        assert res["quality_score"] == 100.0 and res["quality_warnings"] == []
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

        # Second incremental run with identical data must skip bundle & manifest PUT (0 uploads)
        res2 = export_catalog(
            2026,
            univ_filter="ritsumeikan",
            dry_run=False,
            incremental=True,
            r2_client=r2,
            fetch_fn=_sample_offline_rows,
            now_jst=fixed_jst + timedelta(minutes=10),
        )
        assert res2["skipped_unchanged"] == ["ritsumei"] and res2["uploaded_keys"] == []
        assert len(captured_puts) == 2

    print("[SELF-TEST PASSED] export_r2_catalog.py verified (Contract-v1=OK, DiffSkip=OK, QualityScore=OK, ZeroRawLeak=OK).")


def main() -> None:
    load_env()
    parser = argparse.ArgumentParser(description="KomaNavi R2 Static Catalog Bundle Exporter")
    parser.add_argument("--year", type=int, default=2026)
    parser.add_argument("--univ", default="", help="Optional comma-separated university IDs")
    parser.add_argument("--dry-run", action="store_true", help="Write local files only without R2 upload")
    parser.add_argument("--force-all", action="store_true", help="Force re-uploading all bundles even if SHA-256 matches R2 manifest")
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
        incremental=not bool(args.force_all),
        out_dir=out_path,
        fetch_fn=_sample_offline_rows if args.sample_fixture else None,
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
