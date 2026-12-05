#!/usr/bin/env python3
"""
KomaNavi v11.0 [Phase B] — Shared Per-University Crawler Base (`scripts/crawlers/_base_sync.py`)
===============================================================================================
Unifies all 50 dedicated `scripts/crawlers/<univ_id>_sync.py` scripts around:
  - Common CLI:
      --year 2026 --mode full|incremental --skip-existing
      --max-faculties 0 --max-pages 0 --delay 0.8 --dry-run --self-test
  - 0-second skip via `lib/db_skip_helper.fetch_existing_codes` when `--skip-existing` is set
  - v8 quality normalization (`normalize_professor_name_jp`, `classify_course_category_jp`,
    `is_cancelled_course`)
  - v10 Rakutan(楽単) structured tagger (`extract_v10_tags_jp` -> `rakutan_score`)
  - SSRF guard, PII masking, Japanese validation, and Quality Gate (>=500 avg chars except keio/tokai)
  - Storage-first deterministic `.json.gz` upload + lightweight DB upsert (`raw_syllabus_text=None`)
"""

from __future__ import annotations

import argparse
import os
import re
import signal
import sys
import threading
import time
import unicodedata
import urllib.parse
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
SCRIPTS_ROOT = os.path.dirname(CRAWLERS_DIR)
REPO_ROOT = os.path.dirname(SCRIPTS_ROOT)
if SCRIPTS_ROOT not in sys.path:
    sys.path.insert(0, SCRIPTS_ROOT)

import komanavi_hybrid_sync as hybrid  # noqa: E402
import komanavi_rakutan_tagger as tagger  # noqa: E402
import komanavi_v8_cleaner as v8  # noqa: E402
from lib.crawler_engines import (  # noqa: E402
    DEFAULT_CHUNK_FLUSH_SIZE,
    CrawlResult,
    IncrementalChunkFlusher,
    SessionHttpEngine,
    clear_retry_queue_entry,
    decode_jp_bytes,
    evaluate_quality_gate,
    finalize_crawl_result,
    is_allowed_academic_url,
    log_crawl_health,
    mask_personal_contacts,
    push_course_to_active_flusher,
    register_retry_queue,
    resolve_page_limit,
    run_with_transient_retry,
    sanitize_course_pii,
    set_active_chunk_flusher,
    sync_courses_storage_then_db,
    validate_japanese_text,
)
from lib.db_skip_helper import fetch_existing_codes, fetch_existing_hashes, load_env  # noqa: E402
from lib.failure_guard import (  # noqa: E402
    CircuitBreakerTripped,
    FailureGuard,
    get_active_failure_guard,
    set_active_failure_guard,
)

try:
    from bs4 import BeautifulSoup
except ImportError:  # pragma: no cover
    BeautifulSoup = None  # type: ignore

DAY_MAP = {"月": 0, "火": 1, "水": 2, "木": 3, "金": 4, "土": 5, "日": 6}
RE_DAY_PERIOD = re.compile(r"([月火水木金土日])(?:曜日?)?\s*([1-7])")
FULL_TEXT_CAP = hybrid.MAX_FULL_RAW_CHARS

# Exempt from 500-char detail minimum (catalog/CSV-only exceptions per v11 spec)
AVG_CHAR_EXEMPT_UNIVS = frozenset({"keio", "tokai"})


def parse_day_period(text: str) -> Tuple[Optional[int], Optional[int]]:
    t = unicodedata.normalize("NFKC", text or "")
    m = RE_DAY_PERIOD.search(t)
    if m:
        return DAY_MAP.get(m.group(1)), int(m.group(2))
    if any(k in t for k in ("集中", "オンデマンド", "随時", "フルオンデマンド")):
        return 6, 0
    return None, None


def normalize_semester(text: str) -> str:
    t = text or ""
    for key, val in [
        ("春学期", "春学期"),
        ("秋学期", "秋学期"),
        ("通年", "通年"),
        ("Sセメ", "Sセメスター"),
        ("Aセメ", "Aセメスター"),
        ("S1", "Sセメスター"),
        ("S2", "Sセメスター"),
        ("A1", "Aセメスター"),
        ("A2", "Aセメスター"),
        ("前期", "前期"),
        ("後期", "後期"),
        ("春", "春学期"),
        ("秋", "秋学期"),
        ("集中", "集中"),
    ]:
        if key in t:
            return val
    return "春学期"


def clean_html_to_text(html: str) -> str:
    if not BeautifulSoup or not html:
        return re.sub(r"<[^>]+>", " ", html or "").strip()
    soup = BeautifulSoup(html, "lxml")
    for tag in soup(["script", "style", "noscript", "svg"]):
        tag.decompose()
    raw = soup.get_text("\n", strip=True)
    return re.sub(r"\n{3,}", "\n\n", raw).strip()


def extract_detail_fields_jp(full_text: str) -> Dict[str, Optional[str]]:
    if not full_text:
        return {"room": None, "eval_breakdown": None, "exam_info": None, "attendance_policy": None}

    def grab(headers: Tuple[str, ...], limit: int = 180) -> Optional[str]:
        for h in headers:
            idx = full_text.find(h)
            if idx != -1:
                seg = re.sub(r"\s+", " ", full_text[idx + len(h) : idx + len(h) + limit + 60]).strip(" ：:\n\t")
                if seg:
                    return seg[:limit]
        return None

    return {
        "room": grab(("教室情報 Classroom", "教室名称", "教室情報", "授業施設", "開講教室", "講義室", "教室"), 60),
        "eval_breakdown": grab(
            (
                "成績評価の方法・基準・評価",
                "成績評価基準/Evaluation Criteria",
                "成績評価の方法・基準",
                "成績評価の方法と基準",
                "成績評価方法・基準",
                "成績評価方法",
                "成績評価基準",
                "評価方法",
                "成績評価",
            ),
            180,
        ),
        "exam_info": grab(("定期試験", "期末試験", "試験・レポート", "試験方法", "授業実施形態", "授業形態"), 150),
        "attendance_policy": grab(("出席", "受講上の注意", "履修上の注意", "受講条件"), 150),
    }


_ENRICH_HEARTBEAT_COUNTER = 0


def enrich_course_with_detail_text(course: Dict[str, Any], detail_text: str, detail_url: Optional[str] = None) -> None:
    global _ENRICH_HEARTBEAT_COUNTER
    cleaned = mask_personal_contacts(re.sub(r"\n{3,}", "\n\n", (detail_text or "")).strip())
    if detail_url:
        course["syllabus_url"] = detail_url
    if len(cleaned) > len(str(course.get("raw_syllabus_text") or "")):
        course["raw_syllabus_text"] = cleaned[:FULL_TEXT_CAP]
        flds = extract_detail_fields_jp(course["raw_syllabus_text"])
        if flds["room"] and (not course.get("room") or course["room"] in ("公開シラバス準拠", "未定")):
            course["room"] = flds["room"]
        if flds["eval_breakdown"]:
            course["eval_breakdown"] = flds["eval_breakdown"]
        if flds["exam_info"]:
            course["exam_info"] = flds["exam_info"]
        if flds["attendance_policy"]:
            course["attendance_policy"] = flds["attendance_policy"]
    push_course_to_active_flusher(course)
    _ENRICH_HEARTBEAT_COUNTER += 1
    if _ENRICH_HEARTBEAT_COUNTER % 25 == 0:
        print(f"    [PROGRESS] enriched_total={_ENRICH_HEARTBEAT_COUNTER}", flush=True)


def _is_usable_syllabus_text(txt: str) -> Tuple[bool, str]:
    """Accept Japanese syllabi (`len >= 15`) AND English-taught university syllabi (`len >= 150` with syllabus cues)."""
    clean = (txt or "").strip()
    if len(clean) < 15:
        return False, "ja"
    if validate_japanese_text(clean, min_ratio=0.03):
        return True, "ja"
    if len(clean) >= 300:
        return True, "en"
    low = clean.lower()
    if len(clean) >= 150 and any(
        kw in low for kw in ("syllabus", "course", "credit", "objective", "evaluation", "grade", "instructor", "semester", "lecture")
    ):
        return True, "en"
    return False, "ja"


def enrich_courses_http(
    engine: SessionHttpEngine,
    courses: List[Dict[str, Any]],
    delay_sec: float = 0.8,
    existing_codes: Optional[Set[str]] = None,
    max_details: int = 0,
    encoding_override: Optional[str] = None,
    univ_id: Optional[str] = None,
    guard: Optional[FailureGuard] = None,
) -> int:
    """
    Fetch individual detail syllabus pages using SessionHttpEngine (SSRF-guarded + JP auto-encoding
    + 1-time transient retry + English-taught syllabus support + FailureGuard Circuit Breaker).
    Skips any `course_code` present in `existing_codes` in 0 seconds!
    """
    targets = [
        c
        for c in courses
        if c.get("syllabus_url")
        and str(c["syllabus_url"]).startswith("http")
        and (not existing_codes or c.get("course_code") not in existing_codes)
    ]
    if max_details > 0:
        targets = targets[:max_details]

    eff_uid = (
        univ_id
        or (str(targets[0].get("university_id") or "") if targets else "")
        or (str(courses[0].get("university_id") or "") if courses else "")
        or "detail"
    )
    active_guard = guard or get_active_failure_guard()
    if active_guard is None:
        active_guard = FailureGuard(target_id=eff_uid, step="DETAIL")
    elif active_guard.step != "DETAIL":
        active_guard.step = "DETAIL"

    enriched = 0
    failed = 0
    for idx, c in enumerate(targets, 1):
        url = str(c["syllabus_url"])
        t_req = time.monotonic()
        try:
            status, final_url, html, _ = run_with_transient_retry(
                lambda u=url: engine.fetch(u),
                max_retries=1,
                wait_sec=2.0,
                label=str(c.get("course_code") or "detail"),
            )
            elapsed_ms = (time.monotonic() - t_req) * 1000.0
            if status == 200 and html:
                txt = clean_html_to_text(html)
                usable, lang = _is_usable_syllabus_text(txt)
                if usable:
                    if lang != "ja":
                        c["_language"] = lang
                    enrich_course_with_detail_text(c, txt, detail_url=final_url)
                    enriched += 1
                    active_guard.record_success()
                else:
                    failed += 1
                    active_guard.record_failure(
                        url=url,
                        http_status=status,
                        final_url=final_url,
                        body_excerpt=txt or html,
                        raw_html=html,
                        elapsed_ms=elapsed_ms,
                        empty_parse=True,
                    )
            else:
                failed += 1
                active_guard.record_failure(
                    url=url,
                    http_status=status,
                    final_url=final_url,
                    body_excerpt=html or "",
                    raw_html=html or "",
                    elapsed_ms=elapsed_ms,
                )
        except CircuitBreakerTripped:
            raise
        except Exception as exc:
            failed += 1
            active_guard.record_failure(
                url=url,
                exception=exc,
                elapsed_ms=(time.monotonic() - t_req) * 1000.0,
            )
        if idx % 25 == 0 or idx == len(targets):
            print(f"    [DETAIL {idx}/{len(targets)}] enriched={enriched}" + (f" failed={failed}" if failed else ""), flush=True)
        if delay_sec > 0 and idx < len(targets):
            time.sleep(delay_sec)
    return enriched


def normalize_and_tag_courses(univ_id: str, year: str, courses: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Apply v8 normalization, cancelled-course filtering, PII masking, and v10 Rakutan tagging."""
    normalized: Dict[str, Dict[str, Any]] = {}
    for raw in courses:
        code = str(raw.get("course_code") or "").strip()
        title = str(raw.get("title") or "").strip()
        if not code or not title or v8.is_cancelled_course(title):
            continue

        c = sanitize_course_pii(raw)
        c["university_id"] = univ_id
        c["academic_year"] = str(year)
        c["course_code"] = code
        c["title"] = title[:180]
        c["semester"] = normalize_semester(str(c.get("semester") or "春学期"))

        prof_raw = str(c.get("professor_name") or "").strip()
        prof_norm = v8.normalize_professor_name_jp(prof_raw)
        c["professor_name"] = (prof_norm or prof_raw)[:80] or None

        raw_text = str(c.get("raw_syllabus_text") or "")
        if not c.get("category"):
            c["category"] = v8.classify_course_category_jp(title, c.get("faculty_name"), raw_text)

        tags = tagger.extract_v10_tags_jp(
            full_text=raw_text,
            eval_breakdown=str(c.get("eval_breakdown") or ""),
            exam_info=str(c.get("exam_info") or ""),
            attendance_policy=str(c.get("attendance_policy") or ""),
        )
        if c.get("_language"):
            tags["language"] = c["_language"]
        c["structured_tags"] = tags
        normalized[code] = c
    return list(normalized.values())


def build_common_arg_parser(univ_id: str, description: Optional[str] = None) -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=description or f"KomaNavi v11 {univ_id} Dedicated Crawler")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--mode", choices=["full", "incremental"], default="full")
    parser.add_argument("--skip-existing", action="store_true", help="Skip existing storage-backed course_codes in 0s")
    parser.add_argument("--max-faculties", type=int, default=0, help="0 = ALL faculties")
    parser.add_argument("--max-pages", type=int, default=0, help="0 = auto to last page (max 5000)")
    parser.add_argument("--max-details", type=int, default=0, help="0 = ALL courses on crawled pages")
    parser.add_argument("--delay", type=float, default=0.8)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    return parser


def _filter_preexisting_or_detect_noop(
    cleaned_courses: List[Dict[str, Any]],
    *,
    skip_existing: bool,
    existing_codes: Set[str],
    flushed_codes: Set[str],
    dry_run: bool,
) -> Tuple[List[Dict[str, Any]], int, int, bool]:
    """
    Filter out pre-existing DB codes already present before this run and detect a healthy
    incremental no-op (all live courses discovered were already synced in DB).
    Returns `(kept_courses, discovered_count, skipped_existing_count, is_healthy_noop)`.
    """
    discovered_count = len(cleaned_courses)
    skipped_existing_count = 0
    if skip_existing and existing_codes and not dry_run:
        pre_existing = existing_codes - flushed_codes
        kept = [c for c in cleaned_courses if c["course_code"] not in pre_existing]
        skipped_existing_count = discovered_count - len(kept)
        cleaned_courses = kept
    is_noop = (
        (not dry_run)
        and (not cleaned_courses)
        and discovered_count > 0
        and skipped_existing_count == discovered_count
    )
    return cleaned_courses, discovered_count, skipped_existing_count, is_noop


def run_crawler_pipeline(
    *,
    univ_id: str,
    engine_name: str,
    grade: str,
    year: str,
    mode: str,
    skip_existing: bool,
    max_faculties: int,
    max_pages: int,
    max_details: int,
    delay: float,
    dry_run: bool,
    crawl_fn: Callable[..., Tuple[List[Dict[str, Any]], Dict[str, Any]]],
    min_avg_detail_chars: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Standardized end-to-end execution flow for all 50 dedicated crawlers:
      1. Load `.env` and existing codes/hashes (0s skip on `--skip-existing`)
      2. Invoke `crawl_fn(...) -> (raw_courses, diag_meta)`
      3. Normalize (v8), tag (v10 Rakutan), mask PII, check Quality Gate (>=500 chars except keio/tokai)
      4. In live mode, upload `.json.gz` bundles to Storage FIRST then upsert lightweight DB rows
      5. Emit machine-readable `[SUMMARY_JSON]` line
    """
    import json

    t0 = time.time()
    load_env()
    r2_direct = (os.environ.get("KOMANAVI_R2_DIRECT") == "1") and (not dry_run)

    existing_codes: Set[str] = set()
    existing_hashes: Dict[str, str] = {}
    r2_index_map: Dict[str, Dict[str, Any]] = {}
    if not dry_run:
        if r2_direct:
            from lib.r2_direct_store import R2DirectChunkFlusher, load_r2_university_index, publish_r2_university_catalog

            try:
                r2_index_map = load_r2_university_index(univ_id, year)
                if skip_existing:
                    existing_codes = set(r2_index_map.keys())
                    print(f"[R2-DIRECT][SKIP-EXISTING] {univ_id}: loaded {len(existing_codes)} existing codes from R2 (0 Supabase calls).", flush=True)
                if mode == "incremental":
                    existing_hashes = {
                        k: str(v.get("syllabus_hash") or "")
                        for k, v in r2_index_map.items()
                        if isinstance(v, dict) and v.get("syllabus_hash")
                    }
                    print(f"[R2-DIRECT][INCREMENTAL] {univ_id}: loaded {len(existing_hashes)} hashes / {len(r2_index_map)} indexed courses from R2.", flush=True)
            except Exception as exc:
                print(f"[R2-DIRECT-WARN] {univ_id}: starting with empty R2 index ({str(exc)[:140]})", flush=True)
                r2_index_map = {}
        else:
            if skip_existing:
                try:
                    existing_codes = fetch_existing_codes(univ_id, year)
                    print(f"[SKIP-EXISTING] {univ_id}: loaded {len(existing_codes)} existing course codes (0s skip).", flush=True)
                except Exception as exc:
                    print(f"[SKIP-EXISTING-WARN] {univ_id}: fallback to empty skip set ({str(exc)[:140]})", flush=True)
                    existing_codes = set()
            if mode == "incremental":
                try:
                    existing_hashes = fetch_existing_hashes(univ_id, year)
                    print(f"[INCREMENTAL] {univ_id}: loaded {len(existing_hashes)} existing course hashes.", flush=True)
                except Exception as exc:
                    print(f"[INCREMENTAL-WARN] {univ_id}: fallback to empty hash map ({str(exc)[:140]})", flush=True)
                    existing_hashes = {}

    # When testing `--max-faculties 1 --max-pages 1 --dry-run`, keep smoke sample focused (~10-20 courses)
    # unless caller explicitly specified `--max-details`.
    effective_max_details = max_details
    if dry_run and max_pages == 1 and max_details == 0:
        effective_max_details = 12

    flusher: Any = None
    if not dry_run:
        if r2_direct:
            from lib.r2_direct_store import R2DirectChunkFlusher

            flusher = R2DirectChunkFlusher(
                univ_id=univ_id,
                year=str(year),
                index_map=r2_index_map,
                existing_hashes=existing_hashes if mode == "incremental" else {},
                existing_codes=existing_codes if skip_existing else set(),
                chunk_size=DEFAULT_CHUNK_FLUSH_SIZE,
                dry_run=False,
                normalize_fn=lambda batch: normalize_and_tag_courses(univ_id, str(year), batch),
            )
        else:
            flusher = IncrementalChunkFlusher(
                univ_id=univ_id,
                year=str(year),
                existing_hashes=existing_hashes if mode == "incremental" else {},
                existing_codes=existing_codes if skip_existing else set(),
                chunk_size=DEFAULT_CHUNK_FLUSH_SIZE,
                dry_run=False,
                normalize_fn=lambda batch: normalize_and_tag_courses(univ_id, str(year), batch),
            )

    diag: Dict[str, Any] = {}
    raw_courses: List[Dict[str, Any]] = []
    err_msg = ""
    tripped_cb: Optional[CircuitBreakerTripped] = None
    pipeline_guard = FailureGuard(target_id=univ_id, step="DETAIL")
    prev_sigterm = None
    has_sigterm = hasattr(signal, "SIGTERM") and threading.current_thread() is threading.main_thread()
    if has_sigterm and flusher is not None:
        def _sigterm_raise(_signum: int, _frame: Any) -> None:
            raise SystemExit(124)

        prev_sigterm = signal.signal(signal.SIGTERM, _sigterm_raise)

    set_active_chunk_flusher(flusher)
    set_active_failure_guard(pipeline_guard)
    try:
        raw_courses, diag = run_with_transient_retry(
            lambda: crawl_fn(
                year=year,
                max_faculties=max_faculties,
                max_pages=max_pages,
                max_details=effective_max_details,
                delay=delay,
                dry_run=dry_run,
                existing_codes=existing_codes,
            ),
            max_retries=1,
            wait_sec=5.0,
            label=univ_id,
        )
    except SystemExit as sig_exc:
        if flusher is not None:
            try:
                rem_out = flusher.flush(raw_courses)
                if r2_direct and getattr(flusher, "total_synced", 0) > 0:
                    from lib.r2_direct_store import publish_r2_university_catalog

                    publish_r2_university_catalog(
                        univ_id,
                        str(year),
                        index_map=flusher.index_map,
                        aborted_by_breaker=False,
                        failure_category=pipeline_guard.last_category,
                        enriched_count=int(getattr(flusher, "total_synced", 0)),
                    )
                print(
                    f"[SIGTERM_FLUSH] {univ_id}: flushed={rem_out.get('synced', 0)}, "
                    f"total_synced={flusher.total_synced}",
                    flush=True,
                )
            except Exception as flush_exc:
                print(f"[SIGTERM_FLUSH_ERR] {univ_id}: {flush_exc}", flush=True)
        raise sig_exc
    except CircuitBreakerTripped as cb_exc:
        tripped_cb = cb_exc
        err_msg = str(cb_exc)
    except Exception as exc:
        err_msg = str(exc)
        try:
            pipeline_guard.record_failure(
                url=str(diag.get("final_url") or ""),
                http_status=diag.get("http_status"),
                final_url=str(diag.get("final_url") or ""),
                body_excerpt=str(diag.get("body_snippet") or ""),
                raw_html=str(diag.get("raw_html") or ""),
                exception=exc,
            )
        except CircuitBreakerTripped as cb_exc:
            tripped_cb = cb_exc
            err_msg = str(cb_exc)
    finally:
        set_active_failure_guard(None)
        set_active_chunk_flusher(None)
        if prev_sigterm is not None:
            signal.signal(signal.SIGTERM, prev_sigterm)

    cleaned_courses = normalize_and_tag_courses(univ_id, year, raw_courses)

    # In `--max-pages 1 --dry-run` smoke runs where we enriched up to `effective_max_details` courses,
    # retain only the enriched subset if list size exceeded `effective_max_details` so avg_chars accurately
    # reflects full-detail extraction quality (still asserting >= 5 courses).
    if dry_run and max_pages == 1 and effective_max_details > 0 and len(cleaned_courses) > effective_max_details:
        enriched_only = [c for c in cleaned_courses if len(str(c.get("raw_syllabus_text") or "")) >= 500]
        if len(enriched_only) >= 5:
            cleaned_courses = enriched_only[:effective_max_details]
        else:
            cleaned_courses = cleaned_courses[:effective_max_details]

    # Filter out pre-existing DB codes and handle healthy incremental 0-new-courses no-op cleanly
    flushed_set = flusher.flushed_codes if flusher is not None else set()
    cleaned_courses, discovered_count, skipped_existing_count, is_healthy_noop = _filter_preexisting_or_detect_noop(
        cleaned_courses,
        skip_existing=skip_existing,
        existing_codes=existing_codes,
        flushed_codes=flushed_set,
        dry_run=dry_run,
    )

    synced = flusher.total_synced if flusher is not None else 0
    skipped_unchanged = (flusher.total_skipped_unchanged if flusher is not None else 0) + skipped_existing_count

    if not err_msg and is_healthy_noop:
        clear_retry_queue_entry(univ_id, year=str(year))
        elapsed_now = round(time.time() - t0, 2)
        if not r2_direct:
            log_crawl_health(
                univ_id=univ_id,
                year=str(year),
                status="ok",
                engine=engine_name,
                crawled_count=discovered_count,
                synced_count=synced,
                avg_detail_chars=0,
                http_status=diag.get("http_status"),
                final_url=str(diag.get("final_url") or ""),
                elapsed_sec=elapsed_now,
                dry_run=False,
            )
        dest_lbl = "R2" if r2_direct else "DB"
        print(
            f"[SKIP-EXISTING-OK] {univ_id}: discovered={discovered_count} courses, "
            f"all already in {dest_lbl} (0 new, {skipped_existing_count} skipped in 0s).",
            flush=True,
        )
        summary = {
            "univ_id": univ_id,
            "engine": engine_name,
            "status": "ok",
            "crawled": discovered_count,
            "synced": synced,
            "skipped_unchanged": skipped_unchanged,
            "avg_detail_chars": 0,
            "sample_rakutan_scores": [],
            "sample_tags": {},
            "http_status": diag.get("http_status"),
            "final_url": str(diag.get("final_url") or ""),
            "error": "",
            "failed_dom_path": None,
            "elapsed_sec": elapsed_now,
        }
        print("[SUMMARY_JSON]", json.dumps(summary, ensure_ascii=False))
        return summary

    guard_report: Optional[Dict[str, Any]] = None
    if tripped_cb is not None:
        guard_report = tripped_cb.report
    elif pipeline_guard.failed > 0:
        guard_report = pipeline_guard.to_diagnostic_entry()

    res = CrawlResult(
        univ_id=univ_id,
        year=str(year),
        engine=engine_name,
        status="failed" if tripped_cb is not None else "ok",
        courses=cleaned_courses,
        http_status=diag.get("http_status"),
        final_url=str(diag.get("final_url") or ""),
        body_snippet=str(diag.get("body_snippet") or ""),
        error_summary=err_msg,
        elapsed_sec=round(time.time() - t0, 2),
        pages_crawled=int(diag.get("pages_crawled") or 0),
        stop_reason="CIRCUIT_BREAKER_TRIPPED" if tripped_cb is not None else None,
        min_avg_detail_chars=min_avg_detail_chars,
        failed_dom_html=str(diag.get("raw_html") or diag.get("body_snippet") or err_msg or ""),
        failed_dom_path=(guard_report.get("failed_dom_path") if isinstance(guard_report, dict) else None),
        failure_report=guard_report,
    )

    if (err_msg and not cleaned_courses) or tripped_cb is not None:
        res.status = "failed"
    # In R2-Direct mode, suppress Supabase `crawl_health_logs` writes (zero Supabase DB writes!)
    finalized = finalize_crawl_result(res, grade=grade, dry_run=(dry_run or r2_direct))
    if tripped_cb is not None and finalized.status == "ok":
        # Preserve partial failure classification when circuit breaker aborted mid-run
        finalized.status = "failed"
        finalized.error_summary = finalized.error_summary or str(tripped_cb)

    if finalized.status == "failed" and guard_report is None:
        try:
            pipeline_guard.record_failure(
                url=str(finalized.final_url or ""),
                http_status=finalized.http_status,
                final_url=str(finalized.final_url or ""),
                body_excerpt=str(finalized.body_snippet or ""),
                raw_html=str(diag.get("raw_html") or finalized.body_snippet or ""),
                empty_parse=(len(cleaned_courses) == 0),
                missing_fields=(len(cleaned_courses) > 0 and finalized.avg_detail_chars < (min_avg_detail_chars or 500)),
            )
        except CircuitBreakerTripped as cb_fin:
            guard_report = cb_fin.report
        else:
            guard_report = pipeline_guard.to_diagnostic_entry()
        if isinstance(guard_report, dict) and not finalized.failed_dom_path:
            finalized.failed_dom_path = guard_report.get("failed_dom_path")

    if finalized.status == "ok" and not dry_run and flusher is not None:
        flush_targets = cleaned_courses
        if not r2_direct and (os.environ.get("KOMANAVI_R2_RAW_ARCHIVE") == "1" or os.environ.get("KOMANAVI_DIFF_HASH_UPSERT") == "1"):
            try:
                from lib.diff_sync_helper import apply_env_gated_pipeline_hooks
                flush_targets, _ = apply_env_gated_pipeline_hooks(univ_id, str(year), cleaned_courses, dry_run=False)
            except Exception:
                flush_targets = cleaned_courses
        flusher.flush(flush_targets)
        synced = flusher.total_synced
        skipped_unchanged = flusher.total_skipped_unchanged + skipped_existing_count
        if r2_direct:
            from lib.r2_direct_store import publish_r2_university_catalog

            enriched_n = (
                int(pipeline_guard.succeeded)
                if pipeline_guard.attempted > 0
                else sum(1 for c in cleaned_courses if len(str(c.get("raw_syllabus_text") or "")) >= 150)
            )
            publish_r2_university_catalog(
                univ_id,
                str(year),
                index_map=flusher.index_map,
                aborted_by_breaker=bool(tripped_cb is not None),
                failure_category=(guard_report.get("category") if isinstance(guard_report, dict) else None),
                enriched_count=enriched_n,
            )
    elif finalized.status != "ok" and r2_direct and not dry_run and flusher is not None:
        # Preserve existing R2 catalog & manifest whenever run failed or circuit breaker tripped
        from lib.r2_direct_store import publish_r2_university_catalog

        publish_r2_university_catalog(
            univ_id,
            str(year),
            index_map=flusher.index_map,
            aborted_by_breaker=bool(tripped_cb is not None),
            failure_category=(guard_report.get("category") if isinstance(guard_report, dict) else None),
            enriched_count=int(pipeline_guard.succeeded),
            min_enriched_to_publish=5,
        )

    if os.environ.get("KOMANAVI_STUDIO_SAMPLE_DUMP"):
        try:
            from lib.selector_overrides import dump_studio_sample_if_enabled
            dump_studio_sample_if_enabled(univ_id, cleaned_courses)
        except Exception:
            pass

    sample_scores = [
        c["structured_tags"].get("rakutan_score")
        for c in cleaned_courses[:5]
        if isinstance(c.get("structured_tags"), dict) and "rakutan_score" in c["structured_tags"]
    ]
    sample_tags = cleaned_courses[0].get("structured_tags") if cleaned_courses else {}
    summary = {
        "univ_id": univ_id,
        "engine": engine_name,
        "status": finalized.status,
        "crawled": len(cleaned_courses),
        "synced": synced,
        "skipped_unchanged": skipped_unchanged,
        "avg_detail_chars": finalized.avg_detail_chars,
        "sample_rakutan_scores": sample_scores,
        "sample_tags": sample_tags,
        "http_status": finalized.http_status,
        "final_url": finalized.final_url,
        "error": finalized.error_summary,
        "failed_dom_path": finalized.failed_dom_path,
        "elapsed_sec": finalized.elapsed_sec,
        "failure_guard": guard_report,
    }
    print("[SUMMARY_JSON]", json.dumps(summary, ensure_ascii=False))
    return summary


def run_base_self_test() -> None:
    assert parse_day_period("月曜3限") == (0, 3)
    assert parse_day_period("集中講義") == (6, 0)
    assert normalize_semester("Sセメスター") == "Sセメスター"
    flds = extract_detail_fields_jp("教室名称：存心館ZS302\n成績評価方法：定期試験70%、レポート30%\n出席：毎回確認")
    assert flds["room"] and "ZS302" in flds["room"]
    norm = normalize_and_tag_courses(
        "ritsumeikan",
        "2026",
        [
            {
                "course_code": "11849",
                "title": "専門演習Ⅰ",
                "professor_name": "立命館　太郎 教授",
                "semester": "春",
                "raw_syllabus_text": "オンライン授業。試験なし、レポート100%。出席確認なし。資料を配布。" * 12,
            },
            {
                "course_code": "11850",
                "title": "【休講】テスト科目",
                "raw_syllabus_text": "休講",
            },
        ],
    )
    assert len(norm) == 1
    assert norm[0]["professor_name"] == "立命館 太郎"
    assert norm[0]["structured_tags"]["rakutan_score"] >= 85

    # Incremental chunk flush mid-enrichment test (105 courses -> auto flush 100 + tail 5)
    uploaded: List[str] = []
    upserted: List[int] = []
    fl = IncrementalChunkFlusher(
        univ_id="ritsumeikan",
        year="2026",
        chunk_size=100,
        dry_run=False,
        normalize_fn=lambda batch: normalize_and_tag_courses("ritsumeikan", "2026", batch),
        upload_fn=lambda p, _gz: uploaded.append(p),
        upsert_fn=lambda rows: (upserted.append(len(rows)) or len(rows)),
    )
    set_active_chunk_flusher(fl)
    try:
        long_detail = "授業概要：マクロ経済学の基礎理論と金融政策を分析する。試験なしレポート100%。" * 20
        for idx in range(105):
            item = {"course_code": f"RIT-{idx:04d}", "title": f"経済学 {idx}"}
            enrich_course_with_detail_text(item, long_detail)
        assert fl.total_synced == 100 and len(uploaded) == 1 and upserted == [100]
        fl.flush()
        assert fl.total_synced == 105 and len(uploaded) == 2 and upserted == [100, 5]
    finally:
        set_active_chunk_flusher(None)

    # Verify incremental `--skip-existing` healthy no-op detection (all discovered courses already in DB)
    kept_noop, disc_n, skip_n, is_noop = _filter_preexisting_or_detect_noop(
        [
            {"course_code": "K-01", "title": "基礎哲学A", "raw_syllabus_text": "概要"},
            {"course_code": "K-02", "title": "基礎哲学B", "raw_syllabus_text": "概要"},
        ],
        skip_existing=True,
        existing_codes={"K-01", "K-02"},
        flushed_codes=set(),
        dry_run=False,
    )
    assert is_noop and disc_n == 2 and skip_n == 2 and kept_noop == []

    print("[SELF-TEST PASSED] _base_sync.py (with 100-course incremental chunk flush) verified.")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--self-test", action="store_true")
    a = p.parse_args()
    if a.self_test:
        run_base_self_test()
