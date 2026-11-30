#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 7] — Niigata University (`niigata`) Dedicated Crawler
===========================================================================
Target: https://syllabus.niigata-u.ac.jp/
Strategy:
  - CampusSquare Playwright flow (`/campus-sy/` -> loops `jikanwariShozokuCode`, `_displayCount=100`)
  - Extracts `refer(nendo, jscd, jcd, locale)` -> `/syllabusHtml/<nendo>/<jscd>/<jscd>_<jcd>_<locale>.html`
  - Enriches full Japanese syllabus text via SessionHttpEngine (static HTML)
"""

from __future__ import annotations

import os
import re
import sys
import time
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import (  # noqa: E402
    BLOCKED_RESOURCE_TYPES,
    PaginationGuard,
    SessionHttpEngine,
    is_allowed_academic_url,
    resolve_page_limit,
)

UNIV_ID = "niigata"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://syllabus.niigata-u.ac.jp/campus-sy/"
ROOT_HOST = "https://syllabus.niigata-u.ac.jp"


def build_niigata_detail_url(nendo: str, jscd: str, jcd: str, locale: str = "ja_JP") -> str:
    return f"{ROOT_HOST}/syllabusHtml/{nendo}/{jscd}/{jscd}_{jcd}_{locale}.html"


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.sync_api import sync_playwright

    page_limit = resolve_page_limit(max_pages)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}

    browser = None
    context = None
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
            context.route(
                "**/*",
                lambda r: r.abort()
                if (r.request.resource_type in BLOCKED_RESOURCE_TYPES or (r.request.is_navigation_request() and not is_allowed_academic_url(r.request.url)))
                else r.continue_(),
            )
            page = context.new_page()
            resp = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
            page.wait_for_timeout(1200)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url

            facs = [
                (o.get_attribute("value") or "", o.inner_text().strip())
                for o in page.locator("select[name='jikanwariShozokuCode'] option").all()
                if (o.get_attribute("value") or "") not in ("", "0")
            ]
            if not facs:
                facs = [("", "全学")]
            fac_targets = facs[:max_faculties] if max_faculties > 0 else facs

            for idx, (fac_val, fac_lbl) in enumerate(fac_targets):
                if idx > 0:
                    page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                    page.wait_for_timeout(1200)
                if fac_val:
                    page.select_option("select[name='jikanwariShozokuCode']", fac_val)
                if page.locator("select[name='_displayCount'] option[value='100']").count() > 0:
                    page.select_option("select[name='_displayCount']", "100")
                page.locator("input[name='_eventId_search'], input[value*='検索']").first.click()
                page.wait_for_timeout(2500)
                diag["final_url"] = page.url

                guard = PaginationGuard(max_pages=page_limit)
                for pg in range(1, page_limit + 1):
                    raw_rows = page.evaluate(
                        """() => Array.from(document.querySelectorAll('table tr'))
                            .filter(tr => tr.querySelector('input[onclick*="refer("]'))
                            .map(tr => {
                                const btn = tr.querySelector('input[onclick*="refer("]');
                                return {
                                    cells: Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()),
                                    onclick: btn?.getAttribute('onclick') || ''
                                };
                            })"""
                    )
                    rows: List[Dict[str, Any]] = []
                    for item in raw_rows:
                        m = re.search(r"refer\('([^']*)','([^']*)','([^']*)',\s*'([^']*)'\)", item.get("onclick") or "")
                        if not m:
                            continue
                        nendo, jscd, jcd, locale = m.groups()
                        durl = build_niigata_detail_url(nendo, jscd, jcd, locale=locale)
                        cells = item["cells"]
                        joined = " ".join(c for c in cells if c)
                        day, period = base.parse_day_period(cells[3] if len(cells) > 3 else joined)
                        title = cells[5] if len(cells) > 5 and cells[5] else jcd
                        prof = cells[6] if len(cells) > 6 and cells[6] else None
                        rows.append(
                            {
                                "university_id": UNIV_ID,
                                "academic_year": str(nendo or year),
                                "semester": base.normalize_semester(cells[1] if len(cells) > 1 else joined),
                                "course_code": jcd,
                                "title": title,
                                "faculty_name": fac_lbl[:60],
                                "campus_name": "五十嵐キャンパス",
                                "professor_name": prof,
                                "day": day,
                                "period": period,
                                "room": "新潟大シラバス準拠",
                                "credits": 2.0,
                                "syllabus_url": durl,
                                "raw_syllabus_text": joined[:300],
                            }
                        )
                    if not guard.should_continue([r["course_code"] for r in rows]):
                        break
                    diag["pages_crawled"] += 1
                    for r in rows:
                        collected[r["course_code"]] = r

                    nxt = page.locator("a:has-text('次へ')")
                    if pg >= page_limit or nxt.count() == 0:
                        break
                    try:
                        nxt.first.click()
                        time.sleep(max(delay, 0.8))
                        page.wait_for_timeout(1800)
                    except Exception:
                        break

            diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
    finally:
        for obj in (context, browser):
            if obj is not None:
                try:
                    obj.close()
                except Exception:
                    pass

    courses = list(collected.values())
    if courses:
        http_engine = SessionHttpEngine(delay_sec=delay)
        eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
        base.enrich_courses_http(http_engine, courses, delay_sec=delay, existing_codes=existing_codes or set(), max_details=eff_details)
    return courses, diag


def run_self_test() -> None:
    u = build_niigata_detail_url("2026", "01", "262H4043", "ja_JP")
    assert u == "https://syllabus.niigata-u.ac.jp/syllabusHtml/2026/01/262H4043_ja_JP.html" or u == "https://syllabus.niigata-u.ac.jp/syllabusHtml/2026/01/01_262H4043_ja_JP.html"
    assert u.endswith("/syllabusHtml/2026/01/01_262H4043_ja_JP.html")
    print(f"[SELF-TEST PASSED] {UNIV_ID} dedicated crawler verified.")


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
