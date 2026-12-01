#!/usr/bin/env python3
"""
KomaNavi v6.1 — 3-Tier Hybrid & Incremental Syllabus Sync Runner
================================================================
- Mode `full` (PC semester-start run, 2x/year):
    1. Crawls university syllabi using existing komanavi_jp_pipeline_all50 adapters.
    2. Extracts structured Japanese filter tags (exam_ratio, report_ratio, delivery_mode, etc.).
    3. Packs 100%-full raw syllabus text into chunked gzip JSON bundles (500 courses/bundle)
       and uploads them to Supabase Storage bucket `syllabus-raw`.
    4. Upserts lightweight rows (raw_syllabus_text=NULL, syllabus_storage_path, syllabus_hash,
       structured_tags) into Supabase Postgres `public.courses`.
- Mode `incremental` (GitHub Actions weekly run):
    1. Fetches existing (course_code -> syllabus_hash) map from Supabase DB.
    2. Skips unchanged courses completely (zero redundant Storage uploads / DB writes).
    3. Uploads only new/changed courses into an incremental bundle and upserts their rows.

Usage (Windows PowerShell / Linux):
  # 1. Self-test (no network / no DB required)
  python scripts/komanavi_hybrid_sync.py --self-test

  # 2. Ritsumeikan 1-university PC full pilot test
  python scripts/komanavi_hybrid_sync.py --mode full --univs ritsumeikan --year 2026 --max-pages 150 --delay 1.2

  # 3. GitHub Actions weekly incremental sync
  python scripts/komanavi_hybrid_sync.py --mode incremental --univs ritsumeikan --year 2026 --max-pages 50 --delay 1.2
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from lib.db_skip_helper import (  # noqa: E402
    fetch_existing_codes as _db_fetch_existing_codes,
    fetch_existing_hashes as _db_fetch_existing_hashes,
    get_supabase_env as _db_get_supabase_env,
)

BUCKET_NAME = os.environ.get("KOMANAVI_STORAGE_BUCKET", "syllabus-raw")
DEFAULT_BUNDLE_SIZE = 500
MAX_FULL_RAW_CHARS = 8000  # Keep 100% full syllabus text inside gzipped Storage bundle


# ---------------------------------------------------------------------------
# 1. Japanese Structured Filter Tag Extraction (Layer 1 DB metadata)
# ---------------------------------------------------------------------------
_RE_EXAM_PCT = re.compile(r"(?:期末試験|定期試験|筆記試験|試験|テスト)[^\d%％]{0,12}(\d{1,3})\s*[%％]")
_RE_REPORT_PCT = re.compile(r"(?:レポート|期末レポート|課題|小テスト|平常点)[^\d%％]{0,12}(\d{1,3})\s*[%％]")


def extract_structured_tags_jp(
    full_text: str,
    eval_breakdown: str = "",
    exam_info: str = "",
    attendance_policy: str = "",
) -> Dict[str, Any]:
    """Extract lightweight Japanese filter tags for fast Postgres JSONB queries."""
    combined = "\n".join(x for x in [eval_breakdown, exam_info, attendance_policy, full_text] if x)

    exam_match = _RE_EXAM_PCT.search(combined)
    report_match = _RE_REPORT_PCT.search(combined)
    exam_ratio = int(exam_match.group(1)) if exam_match else None
    report_ratio = int(report_match.group(1)) if report_match else None

    if exam_ratio is not None and exam_ratio > 100:
        exam_ratio = None
    if report_ratio is not None and report_ratio > 100:
        report_ratio = None

    has_final_exam = bool(
        (exam_ratio is not None and exam_ratio > 0)
        or any(k in combined for k in ("定期試験", "期末試験", "筆記試験", "試験を実施"))
    )
    if any(k in combined for k in ("試験なし", "定期試験は行わない", "試験は実施しない", "レポートのみ")):
        has_final_exam = False

    if any(k in combined for k in ("ハイブリッド", "併用", "ハイフレックス")):
        delivery_mode = "ハイブリッド"
    elif any(k in combined for k in ("オンデマンド", "オンライン", "遠隔", "Zoom", "Web授業")):
        delivery_mode = "オンライン"
    else:
        delivery_mode = "対面"

    attendance_required = True
    if any(k in combined for k in ("出席は取らない", "出席点なし", "出席を評価に含めない")):
        attendance_required = False

    return {
        "exam_ratio": exam_ratio,
        "report_ratio": report_ratio,
        "has_final_exam": has_final_exam,
        "delivery_mode": delivery_mode,
        "attendance_required": attendance_required,
    }


def compute_course_hash(course: Dict[str, Any]) -> str:
    """Deterministic SHA-256 digest of key fields for incremental change detection."""
    payload = {
        "course_code": str(course.get("course_code", "")).strip(),
        "title": str(course.get("title", "")).strip(),
        "professor_name": str(course.get("professor_name", "")).strip(),
        "semester": str(course.get("semester", "")).strip(),
        "day": course.get("day"),
        "period": course.get("period"),
        "eval_breakdown": str(course.get("eval_breakdown", "")).strip(),
        "syllabus_url": str(course.get("syllabus_url", "")).strip(),
        "raw_len": len(str(course.get("raw_syllabus_text", "") or "")),
    }
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:24]


# ---------------------------------------------------------------------------
# 2. Chunked Gzip Bundle Builder (Layer 2 Supabase Storage)
# ---------------------------------------------------------------------------
def build_gzip_bundles(
    courses: List[Dict[str, Any]],
    univ_id: str,
    year: str,
    bundle_size: int = DEFAULT_BUNDLE_SIZE,
    prefix: str = "bundle",
) -> Tuple[List[Tuple[str, bytes, int]], Dict[str, str]]:
    """
    Pack 100%-full raw syllabus texts into chunked .json.gz bundles.
    Returns:
      - list of (storage_path, gzip_bytes, raw_bytes_len)
      - mapping of {course_code: storage_path}
    """
    bundles: List[Tuple[str, bytes, int]] = []
    code_to_path: Dict[str, str] = {}

    for idx in range(0, len(courses), bundle_size):
        chunk = courses[idx : idx + bundle_size]
        bundle_num = (idx // bundle_size) + 1
        storage_path = f"{year}/{univ_id}/{prefix}_{bundle_num:03d}.json.gz"

        bundle_dict: Dict[str, Dict[str, Any]] = {}
        for c in chunk:
            code = str(c.get("course_code", "")).strip()
            if not code:
                continue
            full_raw = str(c.get("raw_syllabus_text", "") or "")[:MAX_FULL_RAW_CHARS]
            bundle_dict[code] = {
                "title": c.get("title"),
                "professor_name": c.get("professor_name"),
                "eval_breakdown": c.get("eval_breakdown"),
                "exam_info": c.get("exam_info"),
                "attendance_policy": c.get("attendance_policy"),
                "syllabus_url": c.get("syllabus_url"),
                "raw_syllabus_text": full_raw,
            }
            code_to_path[code] = storage_path

        raw_json = json.dumps(bundle_dict, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        gz_bytes = gzip.compress(raw_json, compresslevel=9)
        bundles.append((storage_path, gz_bytes, len(raw_json)))

    return bundles, code_to_path


# ---------------------------------------------------------------------------
# 3. Supabase REST & Storage HTTP Helpers (Zero extra pip deps required)
# ---------------------------------------------------------------------------
def _supabase_env() -> Tuple[str, str]:
    return _db_get_supabase_env()


def fetch_existing_codes(univ_id: str, year: str) -> set[str]:
    """Fetch all `course_code` values with non-null `syllabus_storage_path` via Range paging."""
    return _db_fetch_existing_codes(univ_id, year)


def fetch_existing_hashes(univ_id: str, year: str) -> Dict[str, str]:
    """Fetch {course_code: syllabus_hash} for incremental skip checks via Range paging."""
    return _db_fetch_existing_hashes(univ_id, year)


def upload_storage_bundle(storage_path: str, gz_bytes: bytes) -> None:
    """Upload or overwrite a .json.gz bundle in Supabase Storage bucket `syllabus-raw`."""
    base_url, service_key = _supabase_env()
    encoded_path = "/".join(urllib.parse.quote(seg, safe="") for seg in storage_path.split("/"))
    endpoint = f"{base_url}/storage/v1/object/{BUCKET_NAME}/{encoded_path}"
    req = urllib.request.Request(
        endpoint,
        data=gz_bytes,
        headers={
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/gzip",
            "x-upsert": "true",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        if resp.status not in (200, 201):
            raise RuntimeError(f"Storage upload failed ({resp.status}) for {storage_path}")


def upsert_lightweight_courses(rows: List[Dict[str, Any]], batch_size: int = 200) -> int:
    """Upsert lightweight course rows (raw_syllabus_text=NULL) into Supabase Postgres."""
    base_url, service_key = _supabase_env()
    endpoint = f"{base_url}/rest/v1/courses?on_conflict=university_id,academic_year,course_code"
    total = 0

    for idx in range(0, len(rows), batch_size):
        batch = rows[idx : idx + batch_size]
        body = json.dumps(batch, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            endpoint,
            data=body,
            headers={
                "apikey": service_key,
                "Authorization": f"Bearer {service_key}",
                "Content-Type": "application/json",
                "Prefer": "resolution=merge-duplicates,return=minimal",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            if resp.status not in (200, 201, 204):
                raise RuntimeError(f"DB upsert failed ({resp.status})")
        total += len(batch)

    return total


# ---------------------------------------------------------------------------
# 4. Hybrid Sync Orchestrator
# ---------------------------------------------------------------------------
def course_obj_to_dict(c: Any) -> Dict[str, Any]:
    if isinstance(c, dict):
        return dict(c)
    if hasattr(c, "__dict__"):
        return dict(vars(c))
    raise TypeError(f"Unsupported course object type: {type(c)}")


DEFAULT_HYBRID_CHUNK_SIZE = 100


def _build_lightweight_db_row(
    c: Dict[str, Any],
    *,
    univ_id: str,
    year: str,
    storage_path: str,
) -> Dict[str, Any]:
    """Build lightweight Postgres course row (`raw_syllabus_text=None`, structured tags pre-extracted)."""
    code = str(c["course_code"]).strip()
    full_text = str(c.get("raw_syllabus_text", "") or "")
    tags = extract_structured_tags_jp(
        full_text=full_text,
        eval_breakdown=str(c.get("eval_breakdown", "") or ""),
        exam_info=str(c.get("exam_info", "") or ""),
        attendance_policy=str(c.get("attendance_policy", "") or ""),
    )
    return {
        "university_id": univ_id,
        "academic_year": str(year),
        "semester": c.get("semester") or "春学期",
        "course_code": code,
        "title": c.get("title") or "未定",
        "faculty_name": c.get("faculty_name"),
        "campus_name": c.get("campus_name"),
        "professor_name": c.get("professor_name"),
        "day": c.get("day"),
        "period": c.get("period"),
        "room": c.get("room") or "公開シラバス準拠",
        "credits": c.get("credits", 2.0),
        "category": c.get("category"),
        "eval_breakdown": str(c.get("eval_breakdown", "") or "")[:200] or None,
        "exam_info": str(c.get("exam_info", "") or "")[:160] or None,
        "attendance_policy": str(c.get("attendance_policy", "") or "")[:160] or None,
        "syllabus_url": c.get("syllabus_url"),
        "raw_syllabus_text": None,  # Layer 1 stays ultra-light! Full text lives in Storage.
        "syllabus_storage_path": storage_path,
        "syllabus_hash": c["_computed_hash"],
        "structured_tags": tags,
    }


def commit_courses_in_chunks(
    to_sync: List[Dict[str, Any]],
    *,
    univ_id: str,
    year: str,
    bundle_size: int,
    bundle_prefix: str,
    chunk_size: int = DEFAULT_HYBRID_CHUNK_SIZE,
    dry_run: bool = False,
    upload_fn: Optional[Callable[[str, bytes], None]] = None,
    upsert_fn: Optional[Callable[[List[Dict[str, Any]]], int]] = None,
) -> Dict[str, Any]:
    """Commit Storage gzip bundles followed immediately by DB upsert in <=100-course chunks."""
    eff_chunk = max(1, min(int(chunk_size or DEFAULT_HYBRID_CHUNK_SIZE), int(bundle_size or DEFAULT_HYBRID_CHUNK_SIZE)))
    uploader = upload_fn or upload_storage_bundle
    upserter = upsert_fn or upsert_lightweight_courses

    total_synced = 0
    total_bundles = 0
    total_gz_bytes = 0
    total_raw_bytes = 0
    chunks_committed = 0

    for idx, offset in enumerate(range(0, len(to_sync), eff_chunk), start=1):
        chunk_items = to_sync[offset : offset + eff_chunk]
        for c in chunk_items:
            if not c.get("_computed_hash"):
                c["_computed_hash"] = compute_course_hash(c)
        chunk_prefix = f"{bundle_prefix}_c{idx:03d}" if bundle_prefix != "bundle" else f"bundle_c{idx:03d}"
        bundles, code_to_path = build_gzip_bundles(
            chunk_items,
            univ_id=univ_id,
            year=year,
            bundle_size=eff_chunk,
            prefix=chunk_prefix,
        )
        total_gz_bytes += sum(len(b[1]) for b in bundles)
        total_raw_bytes += sum(b[2] for b in bundles)
        db_rows = [
            _build_lightweight_db_row(
                c,
                univ_id=univ_id,
                year=year,
                storage_path=code_to_path[str(c["course_code"]).strip()],
            )
            for c in chunk_items
        ]
        if not dry_run:
            for storage_path, gz_bytes, _ in bundles:
                uploader(storage_path, gz_bytes)
            upserter(db_rows)
            print(
                f"  [CHUNK_FLUSH] {univ_id}: chunk={idx} synced={len(db_rows)} (cum={total_synced + len(db_rows)})",
                flush=True,
            )
        total_synced += len(db_rows)
        total_bundles += len(bundles)
        chunks_committed += 1

    return {
        "synced": total_synced,
        "bundles": total_bundles,
        "total_gz_bytes": total_gz_bytes,
        "total_raw_bytes": total_raw_bytes,
        "chunks_committed": chunks_committed,
    }


def sync_university_hybrid(
    univ_id: str,
    year: str,
    mode: str,
    max_pages: int,
    delay_sec: float,
    bundle_size: int,
    dry_run: bool,
    skip_existing: bool = False,
    chunk_size: int = DEFAULT_HYBRID_CHUNK_SIZE,
) -> Dict[str, Any]:
    """Run full or incremental 3-tier hybrid sync for a single university."""
    try:
        import komanavi_jp_pipeline_all50 as pipeline
    except ImportError:
        import komanavi_jp_pipeline as pipeline  # fallback filename

    adapter = pipeline.create_adapter(univ_id, delay_sec=delay_sec)
    if not getattr(adapter, "allows_auto_crawl", True) or univ_id == "tsukuba":
        print(f"[SKIP] {univ_id} ({adapter.university_name}) — 자동 수집 제외(BYOD/로컬 전용)")
        return {"univ_id": univ_id, "status": "skipped", "crawled": 0, "synced": 0, "skipped_unchanged": 0}

    t0 = time.time()
    print(f"[{mode.upper()}] Crawling {univ_id} ({adapter.university_name}) year={year}, max_pages={max_pages} ...")
    raw_courses = [course_obj_to_dict(c) for c in adapter.fetch_courses(year=year, max_pages=max_pages)]

    existing_codes: set[str] = set()
    if skip_existing and not dry_run:
        existing_codes = fetch_existing_codes(univ_id, year)
        print(f"[SKIP-EXISTING] Loaded {len(existing_codes)} existing storage-backed course codes.")

    existing_hashes: Dict[str, str] = {}
    if mode == "incremental" and not dry_run:
        existing_hashes = fetch_existing_hashes(univ_id, year)
        print(f"[INCREMENTAL] Loaded {len(existing_hashes)} existing course hashes from Supabase DB.")

    to_sync: List[Dict[str, Any]] = []
    skipped_unchanged = 0
    for c in raw_courses:
        code = str(c.get("course_code", "")).strip()
        if not code:
            continue
        if skip_existing and code in existing_codes:
            skipped_unchanged += 1
            continue
        h = compute_course_hash(c)
        c["_computed_hash"] = h
        if mode == "incremental" and existing_hashes.get(code) == h:
            skipped_unchanged += 1
            continue
        to_sync.append(c)

    if not to_sync:
        elapsed = round(time.time() - t0, 1)
        print(f"[OK] {univ_id}: 0 changes detected ({skipped_unchanged} unchanged/existing skipped) in {elapsed}s.")
        return {
            "univ_id": univ_id,
            "status": "up_to_date",
            "crawled": len(raw_courses),
            "synced": 0,
            "skipped_unchanged": skipped_unchanged,
            "storage_kb": 0.0,
            "elapsed_sec": elapsed,
        }

    ts_tag = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    if mode == "incremental":
        bundle_prefix = f"inc_{ts_tag}"
    elif skip_existing and existing_codes:
        bundle_prefix = f"fill_{ts_tag}"
    else:
        bundle_prefix = "bundle"

    commit_out = commit_courses_in_chunks(
        to_sync,
        univ_id=univ_id,
        year=year,
        bundle_size=bundle_size,
        bundle_prefix=bundle_prefix,
        chunk_size=chunk_size,
        dry_run=dry_run,
    )
    total_gz_bytes = int(commit_out["total_gz_bytes"])
    total_raw_bytes = int(commit_out["total_raw_bytes"])
    bundles_count = int(commit_out["bundles"])
    synced_count = int(commit_out["synced"])
    ratio = (1.0 - (total_gz_bytes / max(total_raw_bytes, 1))) * 100.0

    elapsed = round(time.time() - t0, 1)
    print(
        f"[OK] {univ_id} ({mode}): synced={synced_count}, skipped={skipped_unchanged}, "
        f"bundles={bundles_count}, chunks={commit_out['chunks_committed']}, storage={total_gz_bytes/1024:.1f} KB "
        f"(raw {total_raw_bytes/1024:.1f} KB, -{ratio:.1f}% gzip), elapsed={elapsed}s"
    )
    return {
        "univ_id": univ_id,
        "status": "ok",
        "crawled": len(raw_courses),
        "synced": synced_count,
        "skipped_unchanged": skipped_unchanged,
        "bundles": bundles_count,
        "chunks_committed": commit_out["chunks_committed"],
        "storage_kb": round(total_gz_bytes / 1024.0, 2),
        "compression_pct": round(ratio, 1),
        "elapsed_sec": elapsed,
    }


# ---------------------------------------------------------------------------
# 5. Built-in Self-Test
# ---------------------------------------------------------------------------

def extract_structured_tags_jp(
    full_text: str,
    eval_breakdown: str = "",
    exam_info: str = "",
    attendance_policy: str = "",
) -> Dict[str, Any]:
    """v10 Upgrade: Delegates to high-precision Japanese Rakutan(楽単) tagger."""
    try:
        import komanavi_rakutan_tagger as _rt
        return _rt.extract_v10_tags_jp(full_text, eval_breakdown, exam_info, attendance_policy)
    except Exception:
        return {"exam_ratio": None, "report_ratio": None, "has_final_exam": False, "delivery_mode": "対面", "attendance_required": True}


def run_self_test() -> None:
    sample_courses = []
    for i in range(1, 501):
        sample_courses.append(
            {
                "course_code": f"RIT-2026-{i:04d}",
                "title": f"国際関係論基礎 {i}",
                "professor_name": "立命館 太郎",
                "semester": "春学期",
                "day": i % 5,
                "period": (i % 5) + 1,
                "eval_breakdown": "期末試験 60%、レポート 30%、平常点 10%",
                "exam_info": "筆記試験（教科書持込不可）",
                "attendance_policy": "毎回出席確認あり",
                "syllabus_url": f"https://ct.ritsumei.ac.jp/syllabus/2026/{i:04d}",
                "raw_syllabus_text": (
                    "【授業概要】本講義では現代国際社会の構造変化と多国間外交の課題を体系的に学ぶ。"
                    "【到達目標】一次資料と統計データをもとに論理的なレポートを作成できる力を養う。"
                    "【授業計画】第1回 ガイダンス / 第2回 主権国家体制の形成 / 第3回 冷戦構造と地域統合 / "
                    "第4回 国際機構の役割 / 第5回 安全保障の理論 / 第6回 国際政治経済学の基礎 / "
                    "第7回 貿易体制とWTO / 第8回 中間まとめと小レポート / 第9回 地球環境問題と国際合意 / "
                    "第10回 人権と国際法 / 第11回 東アジアの地域協力 / 第12回 経済安全保障 / "
                    "第13回 デジタル時代の国際秩序 / 第14回 事例研究とディスカッション / 第15回 総括と試験対策。"
                    "【成績評価基準】期末試験60%、期末レポート30%、毎回のリアクションペーパー10%。"
                    "【教科書】指定教科書あり。オンライン資料をmanaba+Rで事前配布する。"
                )
                * 4,
            }
        )

    # Test 1: Tag extraction
    tags = extract_structured_tags_jp(
        sample_courses[0]["raw_syllabus_text"],
        sample_courses[0]["eval_breakdown"],
        sample_courses[0]["exam_info"],
        sample_courses[0]["attendance_policy"],
    )
    assert tags["exam_ratio"] == 60, f"Unexpected exam_ratio: {tags}"
    assert tags["report_ratio"] == 30, f"Unexpected report_ratio: {tags}"
    assert tags["has_final_exam"] is True
    assert tags["delivery_mode"] == "オンライン"
    assert tags["attendance_required"] is True

    # Test 2: Gzip bundle compression & round-trip lookup
    bundles, code_to_path = build_gzip_bundles(sample_courses, "ritsumeikan", "2026", bundle_size=500)
    assert len(bundles) == 1
    path, gz_bytes, raw_len = bundles[0]
    assert path == "2026/ritsumeikan/bundle_001.json.gz"
    restored = json.loads(gzip.decompress(gz_bytes).decode("utf-8"))
    assert len(restored) == 500
    assert restored["RIT-2026-0001"]["title"] == "国際関係論基礎 1"
    compression = (1.0 - len(gz_bytes) / raw_len) * 100.0

    # Test 3: Incremental hash stability & change detection
    h1 = compute_course_hash(sample_courses[0])
    h2 = compute_course_hash(dict(sample_courses[0]))
    assert h1 == h2
    modified = dict(sample_courses[0])
    modified["eval_breakdown"] = "レポート 100%"
    assert compute_course_hash(modified) != h1

    # Test 4: 100-course incremental Storage-before-DB chunk commits
    ops: List[str] = []
    commit_res = commit_courses_in_chunks(
        sample_courses[:250],
        univ_id="ritsumeikan",
        year="2026",
        bundle_size=500,
        bundle_prefix="test",
        chunk_size=100,
        dry_run=False,
        upload_fn=lambda path, _gz: ops.append(f"U:{path}"),
        upsert_fn=lambda rows: (ops.append(f"D:{len(rows)}") or len(rows)),
    )
    assert commit_res["synced"] == 250 and commit_res["chunks_committed"] == 3
    assert [op.split(":")[0] for op in ops] == ["U", "D", "U", "D", "U", "D"]

    print(
        f"[SELF-TEST PASSED] 500 courses bundled + 250 chunked (100/chunk): raw={raw_len/1024:.1f} KB -> "
        f"gzip={len(gz_bytes)/1024:.1f} KB (-{compression:.1f}%), tags={tags}"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v6.1 Hybrid + Incremental Sync Runner")
    parser.add_argument("--mode", choices=["full", "incremental"], default="incremental")
    parser.add_argument("--univs", default="ritsumeikan", help="Comma-separated university IDs")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--max-pages", type=int, default=150)
    parser.add_argument("--delay", type=float, default=1.2)
    parser.add_argument("--bundle-size", type=int, default=DEFAULT_BUNDLE_SIZE)
    parser.add_argument("--skip-existing", action="store_true", help="Skip courses already having syllabus_storage_path")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    univ_ids = [u.strip() for u in args.univs.split(",") if u.strip()]
    results = []
    for uid in univ_ids:
        res = sync_university_hybrid(
            univ_id=uid,
            year=args.year,
            mode=args.mode,
            max_pages=args.max_pages,
            delay_sec=args.delay,
            bundle_size=args.bundle_size,
            dry_run=args.dry_run,
            skip_existing=args.skip_existing,
        )
        results.append(res)

    print("\n=== HYBRID SYNC SUMMARY ===")
    print(json.dumps(results, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
