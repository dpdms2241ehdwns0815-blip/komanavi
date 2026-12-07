#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 5] — Tokyo Metropolitan University (`tmu`) Dedicated Crawler
===================================================================================
Target: https://kyouikujouhou.eas.tmu.ac.jp/syllabus/flame.html
Strategy:
  - Pure static HTML SSR crawler using SessionHttpEngine
  - Parses faculty index links (`YobiIchiran_<fac>_1.html`) from `<year>/shozoku_ichiran.html`
  - Traverses weekday tabs (`YobiIchiran_<fac>_{1,2,3,4,5,6,9}.html`) with PaginationGuard
  - Extracts `OpenInfo('<rel_path>')` detail URLs (`<year>/<rel_path>`) and fetches 100%-full Japanese syllabi
"""

from __future__ import annotations

from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
import os
import re
import sys
import threading
import time
import urllib.parse
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from bs4 import BeautifulSoup  # noqa: E402
from lib.crawler_engines import (  # noqa: E402
    CrawlTimeoutError,
    PaginationGuard,
    SessionHttpEngine,
    resolve_page_limit,
    run_with_transient_retry,
)
from lib.failure_guard import CircuitBreakerTripped, FailureGuard  # noqa: E402

UNIV_ID = "tmu"
ENGINE_NAME = "static_html"
GRADE = "A"
BASE_URL = "https://kyouikujouhou.eas.tmu.ac.jp/syllabus/"
_TMU_DAY_DIR_RE = re.compile(r"/(\d+)/(\d+)/([^/]+\.html)$", re.I)
_TMU_TAB_NUM_RE = re.compile(r"_(\d+)\.html$", re.I)
_TMU_FALLBACK_DAYS = ("1", "2", "3", "4", "5", "6", "9")


def _tmu_day_rank(url: str) -> Tuple[int, str]:
    """Return sortable `(weekday_dir_num, url)` so TMU's canonical earliest-weekday URL wins."""
    m = _TMU_DAY_DIR_RE.search(url or "")
    if m:
        return int(m.group(2)), url
    return 99, url or ""


def _tmu_tab_sort_key(url: str) -> Tuple[int, str]:
    m = _TMU_TAB_NUM_RE.search(url or "")
    return (int(m.group(1)), url) if m else (99, url or "")


def _merge_tmu_course(collected: Dict[str, Dict[str, Any]], row: Dict[str, Any]) -> None:
    """
    Merge a TMU listing row without letting later weekday tabs (`0/4/...` -> 404)
    overwrite the canonical earliest-weekday detail URL (`0/1/...` -> 200).
    """
    code = row["course_code"]
    new_url = str(row.get("syllabus_url") or "")
    existing = collected.get(code)
    if existing is None:
        item = dict(row)
        item["_alt_urls"] = []
        collected[code] = item
        return

    cur_url = str(existing.get("syllabus_url") or "")
    alt_urls: List[str] = existing.setdefault("_alt_urls", [])
    if new_url and new_url != cur_url:
        if _tmu_day_rank(new_url) < _tmu_day_rank(cur_url):
            if cur_url and cur_url not in alt_urls:
                alt_urls.append(cur_url)
            existing["syllabus_url"] = new_url
            if row.get("day") is not None:
                existing["day"] = row["day"]
                existing["period"] = row.get("period")
        elif new_url not in alt_urls:
            alt_urls.append(new_url)


def _candidate_tmu_detail_urls(course: Dict[str, Any]) -> List[str]:
    """Build ordered detail URL candidates: canonical URL -> listing alternates -> sibling weekday dirs."""
    primary = str(course.get("syllabus_url") or "")
    cands: List[str] = []
    if primary:
        cands.append(primary)
    for alt in sorted(course.get("_alt_urls") or [], key=_tmu_day_rank):
        if alt and alt not in cands:
            cands.append(alt)
    m = _TMU_DAY_DIR_RE.search(primary)
    if m:
        prefix = primary[: m.start()]
        grp, cur_day, fname = m.group(1), m.group(2), m.group(3)
        for d in _TMU_FALLBACK_DAYS:
            if d == cur_day:
                continue
            cand = f"{prefix}/{grp}/{d}/{fname}"
            if cand not in cands:
                cands.append(cand)
    return cands


def _enrich_tmu_courses_http(
    engine: SessionHttpEngine,
    courses: List[Dict[str, Any]],
    *,
    delay_sec: float = 0.8,
    existing_codes: Optional[Set[str]] = None,
    max_details: int = 0,
    guard: Optional[FailureGuard] = None,
    workers: Optional[int] = None,
) -> Tuple[int, int]:
    """
    Fetch TMU detail syllabi concurrently while gracefully resolving TMU's multi-day 404 links:
      - Tries canonical earliest-weekday URL first, then alternate weekday directories on HTTP 404.
      - Genuine server-side 404 across all candidates is logged and skipped WITHOUT tripping
        `FailureGuard` (`CIRCUIT_BREAKER_TRIPPED`), preserving all healthy collected courses.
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
    if not targets:
        return 0, 0

    active_guard = guard or base.get_active_failure_guard()
    if active_guard is None:
        active_guard = FailureGuard(target_id=UNIV_ID, step="DETAIL")
    elif active_guard.step != "DETAIL":
        active_guard.step = "DETAIL"

    eff_workers = base.resolve_detail_workers(workers, univ_id=UNIV_ID)
    can_fork = hasattr(engine, "fork")
    worker_state = threading.local()

    def _fetch_one(c: Dict[str, Any]):
        if hasattr(active_guard, "wait_cooldown"):
            active_guard.wait_cooldown()
        use_fork = eff_workers > 1 and can_fork
        if use_fork and not hasattr(worker_state, "engine"):
            worker_state.engine = engine.fork()
        http_engine = worker_state.engine if use_fork else engine
        cands = _candidate_tmu_detail_urls(c)
        t_req = time.monotonic()
        last_status: Optional[int] = None
        last_url = cands[0] if cands else str(c.get("syllabus_url") or "")
        last_html = ""
        try:
            for idx_u, url in enumerate(cands):
                status, final_url, html, _ = run_with_transient_retry(
                    lambda u=url: http_engine.fetch(u),
                    max_retries=1,
                    wait_sec=2.0,
                    label=str(c.get("course_code") or "tmu"),
                )
                last_status, last_url, last_html = status, final_url, html
                if status == 200 and html:
                    return status, final_url, html, None, (time.monotonic() - t_req) * 1000.0
                if status != 404:
                    # Non-404 error (5xx, 403, etc.): do not hammer sibling paths
                    break
                # On 404, try alternate weekday directories (TMU only publishes under 1 weekday dir)
                if idx_u >= 6:
                    break
            return last_status, last_url, last_html, None, (time.monotonic() - t_req) * 1000.0
        except (CircuitBreakerTripped, CrawlTimeoutError):
            raise
        except Exception as exc:
            return None, last_url, "", exc, (time.monotonic() - t_req) * 1000.0
        finally:
            if eff_workers > 1 and delay_sec > 0:
                time.sleep(delay_sec)

    enriched = 0
    skipped_404 = 0
    failed = 0

    def _apply(c: Dict[str, Any], result: tuple) -> None:
        nonlocal enriched, skipped_404, failed
        status, final_url, html, exc, elapsed_ms = result
        if exc is not None:
            failed += 1
            active_guard.record_failure(url=final_url, exception=exc, elapsed_ms=elapsed_ms)
            return
        if status == 404:
            # TMU-side unpublished/missing syllabus HTML: keep listing metadata, do not trip breaker
            skipped_404 += 1
            if skipped_404 <= 10 or skipped_404 % 25 == 0:
                print(
                    f"    [TMU-404-SKIP] {c.get('course_code')}: detail unpublished (404); keeping listing metadata (skipped_404={skipped_404})",
                    flush=True,
                )
            return
        if status == 200 and html:
            txt = base.clean_html_to_text(html)
            usable, lang = base._is_usable_syllabus_text(txt)
            if usable:
                if lang != "ja":
                    c["_language"] = lang
                c["syllabus_url"] = final_url
                base.enrich_course_with_detail_text(c, txt, detail_url=final_url, guard=active_guard)
                active_guard.record_success()
                enriched += 1
                return
            failed += 1
            active_guard.record_failure(
                url=final_url,
                http_status=status,
                final_url=final_url,
                body_excerpt=txt or html,
                raw_html=html,
                elapsed_ms=elapsed_ms,
            )
            return
        failed += 1
        active_guard.record_failure(
            url=final_url,
            http_status=status,
            final_url=final_url,
            body_excerpt=html or "",
            raw_html=html or "",
            elapsed_ms=elapsed_ms,
        )

    width = min(6, max(1, eff_workers))
    started_details = time.monotonic()
    if width <= 1:
        for idx, c in enumerate(targets, 1):
            _apply(c, _fetch_one(c))
            if idx % 25 == 0 or idx == len(targets):
                print(f"    [DETAIL {idx}/{len(targets)}] enriched={enriched} skipped_404={skipped_404} failed={failed}", flush=True)
            if delay_sec > 0 and idx < len(targets):
                time.sleep(delay_sec)
    else:
        idx = 0
        target_iter = iter(targets)
        in_flight: Dict[Any, Dict[str, Any]] = {}
        with ThreadPoolExecutor(max_workers=width) as pool:
            try:
                for _ in range(min(width, len(targets))):
                    nxt_c = next(target_iter, None)
                    if nxt_c is not None:
                        in_flight[pool.submit(_fetch_one, nxt_c)] = nxt_c
                while in_flight:
                    done_futs, _ = wait(in_flight.keys(), return_when=FIRST_COMPLETED)
                    for fut in done_futs:
                        course = in_flight.pop(fut)
                        res = fut.result()
                        idx += 1
                        _apply(course, res)
                        if idx % 25 == 0 or idx == len(targets):
                            print(
                                f"    [DETAIL {idx}/{len(targets)}] enriched={enriched} skipped_404={skipped_404} failed={failed}",
                                flush=True,
                            )
                        nxt_c = next(target_iter, None)
                        if nxt_c is not None:
                            in_flight[pool.submit(_fetch_one, nxt_c)] = nxt_c
            except (CircuitBreakerTripped, CrawlTimeoutError):
                for pending in in_flight:
                    pending.cancel()
                raise
    base.record_detail_elapsed(started_details)
    return enriched, skipped_404


def parse_tmu_list_html(html: str, year_base_url: str, fac_lbl: str, year: str) -> Tuple[List[Dict[str, Any]], List[str]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    next_tabs: List[str] = []
    for a in soup.find_all("a"):
        href = a.get("href") or ""
        if href.startswith("YobiIchiran_") and href.endswith(".html"):
            u = urllib.parse.urljoin(year_base_url, href)
            if u not in next_tabs:
                next_tabs.append(u)
            continue
        oc = a.get("onclick") or ""
        m = re.search(r"OpenInfo\('([^']+)'\)", oc)
        if not m:
            continue
        rel = m.group(1).strip()
        durl = urllib.parse.urljoin(year_base_url, rel)
        code = os.path.splitext(os.path.basename(rel))[0].upper()
        if code in out:
            continue
        tr = a.find_parent("tr")
        ctx = re.sub(r"\s+", " ", tr.get_text(" ", strip=True)).strip() if tr else ""
        day, period = base.parse_day_period(ctx)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(ctx),
            "course_code": code,
            "title": re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or code,
            "faculty_name": fac_lbl[:60] if fac_lbl else None,
            "campus_name": "南大沢キャンパス",
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "都立大シラバス準拠",
            "credits": 2.0,
            "syllabus_url": durl,
            "raw_syllabus_text": ctx[:300],
        }
    return list(out.values()), next_tabs


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    engine = SessionHttpEngine(delay_sec=delay)
    year_base = f"{BASE_URL}{year}/"
    index_url = f"{year_base}shozoku_ichiran.html"
    diag: Dict[str, Any] = {"http_status": None, "final_url": index_url, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}

    st, fu, h0, _ = engine.fetch(index_url)
    diag.update({"http_status": st, "final_url": fu, "body_snippet": h0[:500]})
    if st >= 400:
        return [], diag

    s0 = BeautifulSoup(h0, "lxml")
    fac_pages: List[Tuple[str, str]] = []
    seen_fac: Set[str] = set()
    for a in s0.find_all("a", href=re.compile(r"YobiIchiran_.*\.html$", re.I)):
        u = urllib.parse.urljoin(year_base, a["href"])
        if u in seen_fac:
            continue
        seen_fac.add(u)
        lbl = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or "全学"
        fac_pages.append((u, lbl))

    # Avoid '全学部' (_0_1) as first slice if specific faculties exist, else keep
    fac_pages.sort(key=lambda x: 1 if "_0_1.html" in x[0] else 0)
    fac_cap = max_faculties if max_faculties > 0 else len(fac_pages)
    page_limit = resolve_page_limit(max_pages)

    for fac_url, fac_lbl in fac_pages[:fac_cap]:
        queue: List[str] = [fac_url]
        visited_tabs: Set[str] = set()
        guard = PaginationGuard(max_pages=page_limit)
        while queue and len(visited_tabs) < page_limit:
            tab_u = queue.pop(0)
            if tab_u in visited_tabs:
                continue
            visited_tabs.add(tab_u)
            try:
                pst, pfu, ph, _ = engine.fetch(tab_u)
            except Exception:
                continue
            diag.update({"http_status": pst, "final_url": pfu, "body_snippet": ph[:500]})
            if pst >= 400:
                continue
            rows, more_tabs = parse_tmu_list_html(ph, year_base, fac_lbl, year)
            for mt in sorted(more_tabs, key=_tmu_tab_sort_key):
                if mt not in visited_tabs and mt not in queue:
                    queue.append(mt)
            if not guard.should_continue([r["course_code"] for r in rows]):
                continue
            diag["pages_crawled"] += 1
            for r in rows:
                _merge_tmu_course(collected, r)
            if delay > 0:
                time.sleep(delay)

    courses = list(collected.values())
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    enriched, skipped_404 = _enrich_tmu_courses_http(
        engine,
        courses,
        delay_sec=delay,
        existing_codes=existing_codes or set(),
        max_details=eff_details,
    )
    if skipped_404:
        diag["skipped_404"] = skipped_404
    for c in courses:
        c.pop("_alt_urls", None)
    return courses, diag


def run_self_test() -> None:
    sample = '<table><tr><td><a onclick="return OpenInfo(\'0/1/2026_08_M0006.html\');">生理学</a></td><td>火2</td></tr></table>'
    rows, _ = parse_tmu_list_html(sample, "https://kyouikujouhou.eas.tmu.ac.jp/syllabus/2026/", "健康福祉学部", "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "2026_08_M0006" and rows[0]["day"] == 1

    # Verify multi-tab merge preserves earliest weekday URL (0/1/ -> 200) and never overwrites with 0/4/ (-> 404)
    merged: Dict[str, Dict[str, Any]] = {}
    _merge_tmu_course(
        merged,
        {
            "course_code": "2026_08_M0922",
            "syllabus_url": "https://kyouikujouhou.eas.tmu.ac.jp/syllabus/2026/0/4/2026_08_M0922.html",
            "day": 3,
            "period": 2,
        },
    )
    _merge_tmu_course(
        merged,
        {
            "course_code": "2026_08_M0922",
            "syllabus_url": "https://kyouikujouhou.eas.tmu.ac.jp/syllabus/2026/0/1/2026_08_M0922.html",
            "day": 0,
            "period": 1,
        },
    )
    assert merged["2026_08_M0922"]["syllabus_url"].endswith("/0/1/2026_08_M0922.html")
    assert merged["2026_08_M0922"]["_alt_urls"] == [
        "https://kyouikujouhou.eas.tmu.ac.jp/syllabus/2026/0/4/2026_08_M0922.html"
    ]

    # Verify 35 consecutive genuine HTTP 404s do NOT trip FailureGuard circuit breaker,
    # while fallback resolution succeeds when an alternate weekday directory returns 200.
    class _MockEngine:
        def fork(self):
            return self

        def fetch(self, url: str):
            if url.endswith("/0/1/2026_08_M0922.html"):
                return 200, url, "<html><body><p>整形外科学Ⅰ 授業概要 " + ("詳細解説" * 60) + "</p></body></html>", None
            return 404, url, "<html><body>404 Not Found</body></html>", None

    test_courses: List[Dict[str, Any]] = [
        {
            "university_id": UNIV_ID,
            "course_code": "2026_08_M0922",
            "title": "整形外科学Ⅰ",
            "syllabus_url": "https://kyouikujouhou.eas.tmu.ac.jp/syllabus/2026/0/4/2026_08_M0922.html",
            "raw_syllabus_text": "",
        }
    ] + [
        {
            "university_id": UNIV_ID,
            "course_code": f"2026_08_MISSING_{i:02d}",
            "title": f"未公開科目{i}",
            "syllabus_url": f"https://kyouikujouhou.eas.tmu.ac.jp/syllabus/2026/0/4/2026_08_MISSING_{i:02d}.html",
            "raw_syllabus_text": "一覧メタデータ",
        }
        for i in range(35)
    ]
    g = FailureGuard(target_id=UNIV_ID, step="DETAIL")
    enr, sk404 = _enrich_tmu_courses_http(_MockEngine(), test_courses, delay_sec=0.0, guard=g, workers=2)
    assert enr == 1 and sk404 == 35 and not g.tripped
    assert test_courses[0]["syllabus_url"].endswith("/0/1/2026_08_M0922.html")
    print(f"[SELF-TEST PASSED] {UNIV_ID} dedicated crawler verified (canonical_day_merge=OK, 404_fallback=OK, 35x_404_no_trip=OK).")


def main() -> None:
    args = base.build_common_arg_parser(UNIV_ID).parse_args()
    if args.self_test:
        run_self_test()
        return
    summary = base.run_crawler_pipeline(
        univ_id=UNIV_ID,
        engine_name=ENGINE_NAME,
        grade=GRADE,
        year=args.year,
        mode=args.mode,
        skip_existing=args.skip_existing,
        max_faculties=args.max_faculties,
        max_pages=args.max_pages,
        max_details=args.max_details,
        delay=args.delay,
        dry_run=args.dry_run,
        crawl_fn=crawl_courses,
    )
    if summary["status"] != "ok":
        sys.exit(1)


if __name__ == "__main__":
    main()
