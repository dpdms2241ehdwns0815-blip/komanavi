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
  - Storage-first deterministic `.json.gz` upload + DB payload strips syllabus detail text/hash/path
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
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from contextlib import nullcontext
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
    CrawlTimeoutError,
    CrawlResult,
    IncrementalChunkFlusher,
    SessionHttpEngine,
    clear_retry_queue_entry,
    decode_jp_bytes,
    evaluate_quality_gate,
    fetch_legacy_payload_course_codes,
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
    mask_sensitive_text,
    sanitize_url_for_log,
    set_active_failure_guard,
)
from lib.completeness_oracle import (  # noqa: E402
    CompletenessOracle, PARTIAL_TIME_BUDGET, SLOW_CRAWL_BOTTLENECK, UNDER_CRAWL_THRESHOLD, parse_site_reported_total,
)
from lib.university_registry import is_permanently_excluded  # noqa: E402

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


_FACULTY_STOP_LABELS = (
    "年次", "クラス", "講義学期", "開講学期", "単位", "必選区分", "学期", "曜日", "時限",
    "教室", "担当", "教員", "科目コード", "講義コード", "科目ナンバリング", "授業形態",
    "校地", "使用言語", "履修", "配当年次", "職 名", "職名", "氏 名", "氏名",
    "Subject Code", "Course Code", "Course Number", "Academic Year",
)
_FACULTY_UNIT_HINT_RE = re.compile(
    r"(?:学部|学群|学域|研究科|学類|学院|学環|学科|専攻|全学|共通|教養|課程|講座|センター|教育|科目|前期課程|後期課程)"
)


def merge_faculty_names(existing: Optional[str], incoming: Optional[str]) -> Optional[str]:
    """Merge comma-separated faculty/department names cleanly without duplicates."""
    parts: List[str] = []
    seen: Set[str] = set()
    for raw in (existing, incoming):
        if not raw:
            continue
        for token in re.split(r"[,、\n]+", str(raw)):
            clean = re.sub(r"\s+", " ", token).strip()
            if not clean:
                continue
            key = clean.lower()
            if key not in seen:
                seen.add(key)
                parts.append(clean)
    return ",".join(parts) if parts else None


def _clean_extracted_faculty(val: str) -> Optional[str]:
    text = re.sub(r"\s+", " ", (val or "")).strip(" ：:\t|｜/／・-")
    if not text:
        return None
    # Strip trailing English translation like `文学部/College of Arts`
    if "/" in text:
        left, right = text.split("/", 1)
        if re.search(r"[\u3040-\u30ff\u4e00-\u9fff]", left) and re.fullmatch(r"[A-Za-z0-9\s&.,\-()'’/]+", right.strip()):
            text = left.strip()
    if len(text) > 120 or not _FACULTY_UNIT_HINT_RE.search(text):
        return None
    if any(w in text for w in ("参照して", "確認して", "履修登録システム")):
        return None
    return text


def extract_faculty_from_detail_text(full_text: str) -> Optional[str]:
    """Extract faculty/department from standard Japanese university syllabus detail text."""
    if not full_text:
        return None

    # 1. UTokyo catalog page title: `憲法演習 - 法学部 - 東京大学授業カタログ`
    m_ut = re.search(r"-\s*([^\-\n]{2,40})\s*-\s*東京大学授業カタログ", full_text[:400])
    if m_ut:
        cand = _clean_extracted_faculty(m_ut.group(1))
        if cand:
            return cand

    lines = [re.sub(r"\s+", " ", ln).strip() for ln in full_text.splitlines() if ln.strip()]

    # 2. Kyoto KULASIS 3-column header: `(所属部局) / (職 名) / (氏 名) / <faculty>`
    for idx, ln in enumerate(lines[:60]):
        if ln in ("(所属部局)", "（所属部局）", "所属部局"):
            scan = lines[idx + 1 : idx + 6]
            for cand_ln in scan:
                if cand_ln.startswith("(") or cand_ln.startswith("（") or cand_ln in ("職 名", "職名", "氏 名", "氏名"):
                    continue
                cand = _clean_extracted_faculty(cand_ln)
                if cand:
                    return cand

    # 3. Meijo multi-row `全開講対象学科` / `対象研究科・専攻` list (stops at next table header like `年次`)
    for idx, ln in enumerate(lines[:60]):
        if ln in ("全開講対象学科", "対象研究科・専攻"):
            items: List[str] = []
            for cand_ln in lines[idx + 1 : idx + 25]:
                if any(cand_ln.startswith(stop) for stop in _FACULTY_STOP_LABELS):
                    break
                cand = _clean_extracted_faculty(cand_ln)
                if cand:
                    # Normalize `経済学部経済学科` -> `経済学部` / `理工学研究科数学専攻...` -> `理工学研究科`
                    m_fac = re.match(r"^(.+?(?:学部|研究科|学群|学域|学院|学環))", cand)
                    items.append(m_fac.group(1) if m_fac else cand)
            if items:
                merged = merge_faculty_names(None, ",".join(items))
                if merged:
                    return merged

    # 3b. Chuo horizontal table: headers `授業科目名 / 年度 / 学期 / 開講曜日・時限 / 学部・研究科など / ... / 単位数` followed by values at same offset
    for idx, ln in enumerate(lines[:50]):
        if ln == "学部・研究科など":
            hdr_start = idx
            while hdr_start > 0 and lines[hdr_start - 1] in ("開講曜日・時限", "学期", "年度", "授業科目名"):
                hdr_start -= 1
            hdr_end = idx
            while hdr_end + 1 < len(lines) and lines[hdr_end + 1] in ("担当教員", "教員カナ氏名", "配当年次", "単位数"):
                hdr_end += 1
            offset = idx - hdr_start
            val_idx = hdr_end + 1 + offset
            if hdr_end > idx and val_idx < len(lines):
                cand = _clean_extracted_faculty(lines[val_idx])
                if cand:
                    return cand

    # 3c. Senshu syllabus detail (`配 当` line + `職名／担当教員` faculty prefix fallback)
    if any("専修大学" in ln for ln in lines[:4]):
        haito_facs: List[str] = []
        for idx, ln in enumerate(lines[:30]):
            if re.sub(r"\s+", "", ln) == "配当" and idx + 1 < len(lines):
                val = lines[idx + 1]
                for m_fac in re.finditer(r"([^\s・／/、,（）()0-9０-９]+?(?:学部|研究科|課程))", val):
                    c_fac = _clean_extracted_faculty(m_fac.group(1))
                    if c_fac:
                        haito_facs.append(c_fac)
                break
        if haito_facs:
            merged = merge_faculty_names(None, ",".join(haito_facs))
            if merged:
                return merged
        for idx, ln in enumerate(lines[:20]):
            if ln == "職名／担当教員" and idx + 1 < len(lines):
                m_fac = re.match(r"^([^\s　]+?(?:学部|研究科|センター))", lines[idx + 1])
                if m_fac:
                    cand = _clean_extracted_faculty(m_fac.group(1))
                    if cand:
                        return cand

    # 4. Generic labeled key -> value lines (Gakushuin, Rikkyo, Kagoshima, Kyoto Sangyo, and future portals)
    label_prefixes = (
        "科目設置学部/College",
        "科目設置学部/",
        "科目設置学部",
        "開設部門/Faculty・Department",
        "開設部門",
        "開講所属",
        "開講学部・研究科",
        "開講学部等",
        "開講学部",
        "開設学部",
        "対象学部",
        "開講部局",
        "所属学部",
        "学部・研究科",
    )
    for idx, ln in enumerate(lines[:80]):
        for prefix in label_prefixes:
            if ln == prefix or ln.startswith(prefix + " ") or ln.startswith(prefix + ":") or ln.startswith(prefix + "："):
                rest = ln[len(prefix) :].strip(" ：:/|｜")
                if rest and not re.fullmatch(r"[A-Za-z・\s/]+", rest):
                    cand = _clean_extracted_faculty(rest)
                    if cand:
                        return cand
                # Value may be on the next 1-3 lines (skipping bilingual header rows like `College`)
                for nxt in lines[idx + 1 : idx + 5]:
                    if any(nxt.startswith(stop) for stop in _FACULTY_STOP_LABELS):
                        break
                    if re.fullmatch(r"[A-Za-z・\s/]+", nxt):
                        continue
                    cand = _clean_extracted_faculty(nxt)
                    if cand:
                        return cand
                break

    return None


def extract_detail_fields_jp(full_text: str) -> Dict[str, Optional[str]]:
    if not full_text:
        return {"faculty_name": None, "room": None, "eval_breakdown": None, "exam_info": None, "attendance_policy": None}

    def grab(headers: Tuple[str, ...], limit: int = 180) -> Optional[str]:
        for h in headers:
            idx = full_text.find(h)
            if idx != -1:
                seg = re.sub(r"\s+", " ", full_text[idx + len(h) : idx + len(h) + limit + 60]).strip(" ：:\n\t")
                if seg:
                    return seg[:limit]
        return None

    return {
        "faculty_name": extract_faculty_from_detail_text(full_text),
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


DEFAULT_HTTP_DETAIL_WORKERS = 4
STATIC_HTTP_DETAIL_WORKERS = {
    "utokyo": 6,
    "kyoto": 6,
    "kobe": 10,
    "meiji": 8,
    "nagoya": 6,
    "fukuoka": 12,
    "kindai": 6,
    "kwansei": 12,
    "nihon": 6,
    "rikkyo": 6,
    "senshu": 6,
}
UNIV_DETAIL_WORKER_CAPS: Dict[str, int] = {
    "chiba": 4,
    "doshisha": 4,
    "fukuoka": 12,
    "gakushuin": 4,
    "kagoshima": 2,
    "kindai": 6,
    "kobe": 10,
    "kwansei": 12,
    "kyushu": 4,
    "meiji": 8,
    "meijo": 2,
    "nihon": 6,
    "rikkyo": 6,
    "ryukoku": 6,
    "senshu": 6,
    "shibaura": 2,
    "tokai": 4,
}
_ENRICH_STATE_LOCK = threading.Lock()
_ENRICH_HEARTBEAT_COUNTER = 0
_CLI_DETAIL_WORKERS: Optional[int] = None


def resolve_detail_workers(
    requested: Optional[int] = None,
    *,
    univ_id: Optional[str] = None,
    default_workers: Optional[int] = None,
) -> int:
    """Resolve HTTP detail worker count from explicit arg, CLI `--workers`, env, and per-univ cap."""
    university = str(univ_id or "").lower()
    if default_workers is None:
        default_workers = STATIC_HTTP_DETAIL_WORKERS.get(university, DEFAULT_HTTP_DETAIL_WORKERS)
    if requested is not None and int(requested) > 0:
        w = int(requested)
    elif _CLI_DETAIL_WORKERS is not None and int(_CLI_DETAIL_WORKERS) > 0:
        w = int(_CLI_DETAIL_WORKERS)
    else:
        env_w = os.environ.get("KOMANAVI_DETAIL_WORKERS", "").strip()
        w = int(env_w) if env_w.isdigit() and int(env_w) > 0 else int(default_workers)
    cap = UNIV_DETAIL_WORKER_CAPS.get(university, 6)
    return max(1, min(cap, w))


def observe_list_page(html: str, url: str, *, method: str = "GET",
                      params: Optional[Dict[str, Any]] = None, global_total: bool = True) -> None:
    guard = get_active_failure_guard()
    if guard is not None:
        guard.observe_list_page(html, url, method=method, params=params, global_total=global_total)


def next_classic_results_page(page: Any, current_page: int) -> bool:
    """Advance through the numbered links and next-group links used by classic catalogues."""
    links = page.locator("a:visible")
    next_page = links.filter(has_text=re.compile(rf"^\s*{current_page + 1}\s*$"))
    if not next_page.count():
        next_page = links.filter(has_text=re.compile(r"^\s*(?:次(?:へ|のページ|の\s*\d+\s*件)?\s*[>＞»]*|[>＞»]+)\s*$"))
    if not next_page.count():
        return False
    for attempt in range(2):
        try:
            with page.expect_navigation(wait_until="domcontentloaded", timeout=45000):
                next_page.first.click(timeout=15000)
            return True
        except Exception:
            if attempt == 1:
                raise
            time.sleep(1.5)
    return False


def record_detail_elapsed(started: float) -> None:
    guard = get_active_failure_guard()
    if guard:
        guard.detail_elapsed_sec += time.monotonic() - started


def enrich_course_with_detail_text(
    course: Dict[str, Any],
    detail_text: str,
    detail_url: Optional[str] = None,
    *,
    guard: Optional[FailureGuard] = None,
) -> None:
    global _ENRICH_HEARTBEAT_COUNTER
    cleaned = mask_personal_contacts(re.sub(r"\n{3,}", "\n\n", (detail_text or "")).strip())
    if detail_url:
        course["syllabus_url"] = detail_url
    if len(cleaned) > len(str(course.get("raw_syllabus_text") or "")):
        course["raw_syllabus_text"] = cleaned[:FULL_TEXT_CAP]
        flds = extract_detail_fields_jp(course["raw_syllabus_text"])
        if flds.get("faculty_name") and not str(course.get("faculty_name") or "").strip():
            course["faculty_name"] = flds["faculty_name"]
        if flds["room"] and (not course.get("room") or course["room"] in ("公開シラバス準拠", "未定")):
            course["room"] = flds["room"]
        if flds["eval_breakdown"]:
            course["eval_breakdown"] = flds["eval_breakdown"]
        if flds["exam_info"]:
            course["exam_info"] = flds["exam_info"]
        if flds["attendance_policy"]:
            course["attendance_policy"] = flds["attendance_policy"]
    if len(cleaned) >= 150 and _is_usable_syllabus_text(cleaned)[0]:
        target_guard = guard or get_active_failure_guard()
        if target_guard:
            if hasattr(target_guard, "record_detail_code"):
                target_guard.record_detail_code(str(course.get("course_code") or ""))
            else:
                with _ENRICH_STATE_LOCK:
                    target_guard.detail_codes.add(str(course.get("course_code") or ""))
        push_course_to_active_flusher(course)
    with _ENRICH_STATE_LOCK:
        _ENRICH_HEARTBEAT_COUNTER += 1
        hb = _ENRICH_HEARTBEAT_COUNTER
    if hb % 25 == 0:
        print(f"    [PROGRESS] enriched_total={hb}", flush=True)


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
    workers: Optional[int] = None,
    text_extractor: Optional[Callable[[str], str]] = None,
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

    worker_state = threading.local()

    eff_workers = resolve_detail_workers(workers, univ_id=eff_uid)
    can_fork = hasattr(engine, "fork")

    def fetch_detail(c: Dict[str, Any]):
        url = str(c["syllabus_url"])
        if hasattr(active_guard, "wait_cooldown"):
            active_guard.wait_cooldown()
        t_req = time.monotonic()
        use_fork = eff_workers > 1 and can_fork
        if use_fork and not hasattr(worker_state, "engine"):
            worker_state.engine = engine.fork()
        http_engine = worker_state.engine if use_fork else engine
        try:
            status, final_url, html, _ = run_with_transient_retry(
                lambda: http_engine.fetch(url),
                max_retries=2,
                wait_sec=1.5,
                label=str(c.get("course_code") or "detail"),
            )
            return status, final_url, html, None, (time.monotonic() - t_req) * 1000.0
        except (CircuitBreakerTripped, CrawlTimeoutError):
            raise
        except Exception as exc:
            return None, url, "", exc, (time.monotonic() - t_req) * 1000.0
        finally:
            if eff_workers > 1 and delay_sec > 0:
                time.sleep(min(delay_sec, 0.10))

    def apply_detail(c: Dict[str, Any], result: tuple) -> bool:
        status, final_url, html, exception, elapsed_ms = result
        url = str(c["syllabus_url"])
        try:
            if exception:
                active_guard.record_failure(url=url, exception=exception, elapsed_ms=elapsed_ms)
                return False
            if status == 200 and html:
                txt = text_extractor(html) if text_extractor is not None else clean_html_to_text(html)
                usable, lang = _is_usable_syllabus_text(txt)
                if usable and len(txt) >= 150:
                    if lang != "ja":
                        c["_language"] = lang
                    enrich_course_with_detail_text(c, txt, detail_url=final_url, guard=active_guard)
                    active_guard.record_success()
                    return True
                else:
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
                active_guard.record_failure(
                    url=url,
                    http_status=status,
                    final_url=final_url,
                    body_excerpt=html or "",
                    raw_html=html or "",
                    elapsed_ms=elapsed_ms,
                )
        except (CircuitBreakerTripped, CrawlTimeoutError):
            raise
        except Exception as exc:
            active_guard.record_failure(
                url=url,
                exception=exc,
                elapsed_ms=elapsed_ms,
            )
        return False

    enriched = 0
    failed = 0
    width = max(1, eff_workers)
    started_details = time.monotonic()
    if width <= 1:
        for idx, course in enumerate(targets, 1):
            if apply_detail(course, fetch_detail(course)):
                enriched += 1
            else:
                failed += 1
            if idx % 25 == 0 or idx == len(targets):
                print(f"    [DETAIL {idx}/{len(targets)}] enriched={enriched} failed={failed}", flush=True)
            if delay_sec > 0 and idx < len(targets):
                time.sleep(delay_sec)
    else:
        # Continuous sliding-window pool: eliminates batch-barrier straggler stalls
        idx = 0
        target_iter = iter(targets)
        in_flight: Dict[Any, Dict[str, Any]] = {}
        with ThreadPoolExecutor(max_workers=width) as pool:
            try:
                for _ in range(min(width, len(targets))):
                    nxt_c = next(target_iter, None)
                    if nxt_c is not None:
                        in_flight[pool.submit(fetch_detail, nxt_c)] = nxt_c
                while in_flight:
                    done_futs, _ = wait(in_flight.keys(), return_when=FIRST_COMPLETED)
                    for fut in done_futs:
                        course = in_flight.pop(fut)
                        result = fut.result()
                        idx += 1
                        if apply_detail(course, result):
                            enriched += 1
                        else:
                            failed += 1
                        if idx % 25 == 0 or idx == len(targets):
                            print(f"    [DETAIL {idx}/{len(targets)}] enriched={enriched} failed={failed}", flush=True)
                        nxt_c = next(target_iter, None)
                        if nxt_c is not None:
                            in_flight[pool.submit(fetch_detail, nxt_c)] = nxt_c
            except (CircuitBreakerTripped, CrawlTimeoutError):
                for pending in in_flight:
                    pending.cancel()
                raise
    if targets:
        record_detail_elapsed(started_details)
    return enriched


def normalize_bilingual_faculty_name(raw: Optional[str]) -> Optional[str]:
    """Strip leading numeric department codes (`22 `) and trailing English bilingual labels (`／School of ...`).
    Preserves the original text when the Japanese portion would otherwise be empty (e.g. English-only programs).
    """
    orig = re.sub(r"\s+", " ", str(raw or "")).strip()
    if not orig:
        return None
    # Strip leading numeric code (e.g. `22 文学部` or `22文学部`) while sparing names like `21世紀...`
    no_code = re.sub(r"^\d+\s*(?=[^\d世紀年])", "", orig).strip()
    # Strip trailing slash-delimited English translation (e.g. `/International Studies／School of ...` or `／School of ...`)
    jp_only = re.sub(r"\s*[／/]\s*[A-Za-z].*$", "", no_code).strip()
    if jp_only:
        return jp_only
    return orig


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

        if univ_id in ("kwansei", "kwangaku") and c.get("faculty_name"):
            c["faculty_name"] = normalize_bilingual_faculty_name(c.get("faculty_name"))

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


class _StoreWorkersAction(argparse.Action):
    """Capture explicit CLI `--workers N` into `_CLI_DETAIL_WORKERS` across crawler pipelines."""

    def __call__(self, parser: argparse.ArgumentParser, namespace: argparse.Namespace, values: Any, option_string: Optional[str] = None) -> None:
        global _CLI_DETAIL_WORKERS
        val = int(values) if values is not None else 0
        setattr(namespace, self.dest, val)
        if val > 0:
            _CLI_DETAIL_WORKERS = val


def build_common_arg_parser(univ_id: str, description: Optional[str] = None) -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=description or f"KomaNavi v11 {univ_id} Dedicated Crawler")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--mode", choices=["full", "incremental"], default="full")
    parser.add_argument("--skip-existing", action="store_true", help="Skip existing storage-backed course_codes in 0s")
    parser.add_argument("--max-faculties", type=int, default=0, help="0 = ALL faculties")
    parser.add_argument("--max-pages", type=int, default=0, help="0 = auto to last page (max 5000)")
    parser.add_argument("--max-details", type=int, default=0, help="0 = ALL courses on crawled pages")
    parser.add_argument("--delay", type=float, default=0.8)
    parser.add_argument("--workers", type=int, default=0, action=_StoreWorkersAction, help="Concurrent HTTP detail workers (0 = default 4)")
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
    workers: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Standardized end-to-end execution flow for dedicated crawlers:
      1. Load `.env` and existing codes/hashes (0s skip on `--skip-existing`)
      2. Invoke `crawl_fn(...) -> (raw_courses, diag_meta)`
      3. Normalize (v8), tag (v10 Rakutan), mask PII, check Quality Gate (>=500 chars except keio/tokai)
      4. In live mode, upload `.json.gz` bundles to Storage FIRST then upsert lightweight DB rows
      5. Emit machine-readable `[SUMMARY_JSON]` line
    """
    import json

    if is_permanently_excluded(univ_id):
        summary = {"univ_id": univ_id, "status": "POLICY_EXCLUDED", "crawled": 0, "synced": 0}
        print("[SUMMARY_JSON] " + json.dumps(summary), flush=True)
        return summary

    t0 = time.time()
    load_env()
    global _CLI_DETAIL_WORKERS
    prev_cli_workers = _CLI_DETAIL_WORKERS
    if workers is not None and int(workers) > 0:
        _CLI_DETAIL_WORKERS = int(workers)
    r2_direct = (os.environ.get("KOMANAVI_R2_DIRECT") == "1") and (not dry_run)
    if (
        not dry_run
        and not r2_direct
        and (
            os.environ.get("KOMANAVI_BLOCK_SUPABASE_COURSES_WRITE", "").strip() == "1"
            or os.environ.get("GITHUB_ACTIONS", "").strip().lower() == "true"
        )
    ):
        raise RuntimeError(
            "R2_FIRST_GUARD: Supabase public.courses writes are disabled in CI/R2-First mode; pass --r2-direct (KOMANAVI_R2_DIRECT=1)."
        )

    existing_codes: Set[str] = set()
    existing_hashes: Dict[str, str] = {}
    r2_index_map: Dict[str, Dict[str, Any]] = {}
    existing_r2_count = 0
    published_count = None
    if not dry_run:
        if r2_direct:
            from lib.r2_direct_store import fetch_published_count_metadata, load_r2_university_index
            from lib.crawler_engines import resolve_db_university_id

            try:
                published = fetch_published_count_metadata(year, university_id=univ_id).get(resolve_db_university_id(univ_id), {})
                published_count = int(published.get("count") or 0)
                existing_r2_count = max(int(published.get(key) or 0) for key in ("count", "high_water_count"))
            except (OSError, RuntimeError, ValueError) as exc:
                print(f"[R2-COUNT-WARN] {univ_id}: {type(exc).__name__}; using the local baseline.", flush=True)

            try:
                from lib.r2_direct_store import extract_raw_present_codes

                r2_index_map = load_r2_university_index(univ_id, year)
                if skip_existing:
                    existing_codes = extract_raw_present_codes(r2_index_map)
                    missing_raw = max(0, len(r2_index_map) - len(existing_codes))
                    print(
                        f"[R2-DIRECT][SKIP-EXISTING] {univ_id}: loaded {len(existing_codes)} raw-verified codes from R2 "
                        f"(index_total={len(r2_index_map)}, missing_raw_backfill={missing_raw}, 0 Supabase calls).",
                        flush=True,
                    )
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

            # Older rows may still carry syllabus text even when their source
            # hash is unchanged. Re-crawl only those codes so the slim payload
            # clears legacy values without re-upserting the entire catalogue.
            if skip_existing or mode == "incremental":
                try:
                    legacy_payload_codes = fetch_legacy_payload_course_codes(univ_id, str(year))
                    if legacy_payload_codes:
                        existing_codes.difference_update(legacy_payload_codes)
                        for legacy_code in legacy_payload_codes:
                            existing_hashes.pop(legacy_code, None)
                        print(
                            f"[LEGACY-SYLLABUS-SLIM] {univ_id}: scheduled {len(legacy_payload_codes)} existing rows for R2-first slim upsert.",
                            flush=True,
                        )
                except Exception as exc:
                    # Fail open for crawl availability but disable skip filters
                    # so discovered legacy courses are still eligible to clear.
                    print(
                        f"[LEGACY-SYLLABUS-SLIM-WARN] {univ_id}: cleanup scan unavailable; disabling existing-row skips ({type(exc).__name__}).",
                        flush=True,
                    )
                    existing_codes.clear()
                    existing_hashes.clear()

    # When testing `--max-faculties 1 --max-pages 1 --dry-run`, keep smoke sample focused (~10-20 courses)
    # unless caller explicitly specified `--max-details`.
    effective_max_details = max_details
    if dry_run and max_details == 0:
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
    timed_out = False
    tripped_cb: Optional[CircuitBreakerTripped] = None
    pipeline_guard = FailureGuard(target_id=univ_id, step="DETAIL")
    prev_sigterm = None
    has_sigterm = hasattr(signal, "SIGTERM") and threading.current_thread() is threading.main_thread()
    if has_sigterm:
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
                existing_codes=existing_codes | (flusher.flushed_codes if flusher is not None else set()),
            ),
            max_retries=1,
            wait_sec=5.0,
            label=univ_id,
        )
    except (SystemExit, CrawlTimeoutError) as exc:
        if isinstance(exc, SystemExit) and exc.code != 124:
            raise
        timed_out = True
        err_msg = PARTIAL_TIME_BUDGET
        if flusher is not None:
            try:
                rem_out = flusher.flush()
                print(
                    f"[SIGTERM_FLUSH] {univ_id}: flushed={rem_out.get('synced', 0)}, "
                    f"total_synced={flusher.total_synced}",
                    flush=True,
                )
            except Exception as flush_exc:
                print(f"[SIGTERM_FLUSH_ERR] {univ_id}: {mask_sensitive_text(str(flush_exc))}", flush=True)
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
        _CLI_DETAIL_WORKERS = prev_cli_workers
        if prev_sigterm is not None:
            signal.signal(signal.SIGTERM, prev_sigterm)

    cleaned_courses = normalize_and_tag_courses(univ_id, year, raw_courses)
    crawled_codes = {str(c["course_code"]) for c in cleaned_courses}
    cancelled_codes = {
        str(c.get("course_code"))
        for c in raw_courses
        if c.get("course_code") and v8.is_cancelled_course(str(c.get("title") or ""))
    } - crawled_codes
    discovered_codes = {str(c.get("course_code")) for c in raw_courses if c.get("course_code")} - cancelled_codes
    completed_codes = pipeline_guard.detail_codes | (crawled_codes & existing_codes)
    if not pipeline_guard.detail_codes:
        completed_codes |= {str(c["course_code"]) for c in cleaned_courses
                            if len(str(c.get("raw_syllabus_text") or "")) >= 500}
    # A signal may arrive before the crawler returns its list. The buffer still holds verified detail rows.
    if timed_out:
        crawled_codes |= completed_codes
        discovered_codes |= crawled_codes
    site_total = pipeline_guard.site_reported_total
    if site_total is None and not pipeline_guard.list_evidence:
        site_total = parse_site_reported_total(str(diag.get("raw_html") or diag.get("body_snippet") or ""))
    already_raw = len(crawled_codes & existing_codes)
    incremental_backfill = bool(
        not dry_run
        and skip_existing
        and existing_codes
        and len(crawled_codes) >= 500
        and already_raw * 100 >= len(crawled_codes) * 90
    )
    coverage = CompletenessOracle().evaluate(
        univ_id, str(year), grade,
        discovered=len(discovered_codes), crawled=len(crawled_codes),
        detail_completed=len(completed_codes & crawled_codes),
        site_reported_total=site_total, existing_r2_count=existing_r2_count, timed_out=timed_out,
        bounded_sample=bool(dry_run or max_pages > 0 or max_details > 0),
        fetched_details=len(pipeline_guard.detail_codes),
        detail_elapsed_sec=pipeline_guard.detail_elapsed_sec,
        incremental_backfill=incremental_backfill,
    )
    coverage_summary = coverage.to_summary()
    coverage_summary["max_reported_partition_total"] = pipeline_guard.reported_partition_total
    coverage_summary["detail_elapsed_sec"] = round(pipeline_guard.detail_elapsed_sec, 2) or None
    if diag.get("verified_tier") is not None:
        coverage_summary["verified_tier"] = diag["verified_tier"]
    coverage_failure = next(iter(coverage.failure_categories), None)
    if not timed_out and UNDER_CRAWL_THRESHOLD in coverage.failure_categories:
        coverage_failure = UNDER_CRAWL_THRESHOLD
    diag_cat = str(diag.get("failure_category") or "").strip() or None
    if coverage_failure and (timed_out or (not err_msg and (not tripped_cb or tripped_cb.auto_fix_eligible))):
        evidence = pipeline_guard.list_evidence
        pipeline_guard.step = "LIST" if (diag_cat or coverage_failure) in (UNDER_CRAWL_THRESHOLD, SLOW_CRAWL_BOTTLENECK) else "DETAIL"
        try:
            category = pipeline_guard.record_failure(
                url=str(evidence.get("url") or diag.get("final_url") or ""),
                method=str(evidence.get("method") or "GET"),
                http_status=diag.get("http_status"),
                body_excerpt=str(evidence.get("body_excerpt") or diag.get("body_snippet") or ""),
                raw_html=str(evidence.get("raw_html") or diag.get("raw_html") or ""),
                parameters=evidence.get("parameters"),
                failure_category=diag_cat or coverage_failure,
            )
        except CircuitBreakerTripped as exc:
            tripped_cb = exc
            category = exc.category
        err_msg = category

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
        if r2_direct and published_count is not None and max(coverage.detail_completed, len(r2_index_map)) > published_count:
            # A prior attempt may have checkpointed all details without publishing them.
            from lib.r2_direct_store import publish_r2_university_catalog

            publish_r2_university_catalog(
                univ_id, str(year), index_map=r2_index_map,
                enriched_count=max(coverage.detail_completed, len(r2_index_map)),
            )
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
            "final_url": sanitize_url_for_log(str(diag.get("final_url") or "")),
            "error": "",
            "failed_dom_path": None,
            "elapsed_sec": elapsed_now,
            **coverage_summary,
        }
        print("[SUMMARY_JSON]", json.dumps(summary), flush=True)
        return summary

    guard_report: Optional[Dict[str, Any]] = None
    if tripped_cb is not None and not coverage_failure:
        guard_report = tripped_cb.report
    elif pipeline_guard.failed > 0:
        guard_report = pipeline_guard.to_diagnostic_entry()

    res = CrawlResult(
        univ_id=univ_id,
        year=str(year),
        engine=engine_name,
        status="failed" if tripped_cb is not None or coverage_failure else "ok",
        courses=cleaned_courses,
        http_status=diag.get("http_status"),
        final_url=sanitize_url_for_log(str(diag.get("final_url") or "")),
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

    if err_msg or tripped_cb is not None:
        res.status = "failed"
    # In R2-Direct mode, suppress Supabase `crawl_health_logs` writes (zero Supabase DB writes!)
    detail_sample = None
    if dry_run and pipeline_guard.detail_codes:
        detail_sample = [c for c in cleaned_courses if c["course_code"] in pipeline_guard.detail_codes]
    finalized = finalize_crawl_result(
        res, grade=grade, dry_run=(dry_run or r2_direct), quality_courses=detail_sample, write_retry_queue=not dry_run,
    )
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
                failure_category=diag.get("failure_category"),
            )
        except CircuitBreakerTripped as cb_fin:
            guard_report = cb_fin.report
        else:
            guard_report = pipeline_guard.to_diagnostic_entry()
        if isinstance(guard_report, dict) and not finalized.failed_dom_path:
            finalized.failed_dom_path = guard_report.get("failed_dom_path")
    if isinstance(guard_report, dict):
        guard_report["coverage"] = coverage_summary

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
                failure_category=(
                    guard_report.get("category")
                    if (isinstance(guard_report, dict) and (tripped_cb is not None or coverage_failure))
                    else None
                ),
                enriched_count=enriched_n,
                completion_ratio=coverage.detail_completion_ratio,
            )
    elif finalized.status != "ok" and r2_direct and not dry_run and flusher is not None:
        print(f"[R2-NO-CLOBBER] {univ_id}: kept the public catalogue after a failed crawl.", flush=True)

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
        **coverage_summary,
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
        "pages_crawled": finalized.pages_crawled,
        "failure_guard": guard_report,
    }
    print("[SUMMARY_JSON]", json.dumps(summary), flush=True)
    return summary


def run_base_self_test() -> None:
    import gzip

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
    uploaded: List[Tuple[str, bytes]] = []
    upserted: List[int] = []
    upsert_payloads: List[Dict[str, Any]] = []

    def capture_upload(path: str, compressed: bytes) -> None:
        uploaded.append((path, compressed))

    def capture_upsert(rows: List[Dict[str, Any]]) -> int:
        upserted.append(len(rows))
        upsert_payloads.extend(rows)
        return len(rows)

    fl = IncrementalChunkFlusher(
        univ_id="ritsumeikan",
        year="2026",
        chunk_size=100,
        dry_run=False,
        normalize_fn=lambda batch: normalize_and_tag_courses("ritsumeikan", "2026", batch),
        upload_fn=capture_upload,
        upsert_fn=capture_upsert,
    )
    set_active_chunk_flusher(fl)
    try:
        long_detail = "授業概要：マクロ経済学の基礎理論と金融政策を分析する。試験なしレポート100%。" * 20
        for idx in range(105):
            item = {"course_code": f"RIT-{idx:04d}", "title": f"経済学 {idx}"}
            enrich_course_with_detail_text(item, long_detail)
        assert fl.total_synced == 100 and len(uploaded) == 1 and upserted == [100]
        raw_bundle = gzip.decompress(uploaded[0][1]).decode("utf-8")
        assert long_detail in raw_bundle, "Full syllabus detail MUST remain in the R2 bundle!"
        assert all(row.get("eval_breakdown") == {} for row in upsert_payloads)
        assert all(row.get("exam_info") is None and row.get("attendance_policy") is None for row in upsert_payloads)
        assert all(row.get("syllabus_hash") is None and row.get("syllabus_storage_path") is None for row in upsert_payloads)
        assert all(row.get("raw_syllabus_text") is None for row in upsert_payloads)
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
    assert resolve_detail_workers(univ_id="utokyo") == 6
    assert resolve_detail_workers(6, univ_id="chiba") == 4
    assert resolve_detail_workers(2, univ_id="utokyo") == 2

    print("[SELF-TEST PASSED] _base_sync.py (with 100-course incremental chunk flush) verified.")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--self-test", action="store_true")
    a = p.parse_args()
    if a.self_test:
        run_base_self_test()
