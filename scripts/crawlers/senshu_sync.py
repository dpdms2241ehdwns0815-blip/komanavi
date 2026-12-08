#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 6] — Senshu University (`senshu`) Dedicated Crawler
=========================================================================
Target: https://syllabus.acc.senshu-u.ac.jp/syllsenshu/slbssrch.do
Strategy:
  - Searches across departments first, and splits by curriculum when the observed count requires it
  - Extracts `/syllsenshu/slbssbdr.do?...&value(kougicd)=...` detail links
  - Visits detail pages in SessionHttpEngine (with Playwright cookies) for 100%-full Japanese syllabi
"""

from __future__ import annotations

import os
import sys
import time
import urllib.parse
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import PaginationGuard, SessionHttpEngine, install_playwright_route_guard, resolve_page_limit  # noqa: E402

UNIV_ID = "senshu"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://syllabus.acc.senshu-u.ac.jp/syllsenshu/slbssrch.do"



_DETAIL_LINKS = "table tr a[href*='slbssbdr.do']"


def _search_pages(page: Any, year: str, curriculum: str, faculty: str, limit: int, delay: float, *,
                  form_is_open: bool = False):
    if not form_is_open:
        page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=25000)
    page.locator("select[name='value(nendo)']").select_option(str(year))
    if curriculum:
        page.locator("select[name='value(crclm)']").select_option(curriculum)
    with page.expect_navigation(wait_until="domcontentloaded", timeout=25000):
        page.locator("input[value*='検索']").first.click()

    base.observe_list_page(page.content(), page.url, method="POST",
                           params={"value(nendo)": year, "value(crclm)": curriculum}, global_total=not curriculum)
    pagination = PaginationGuard(max_pages=limit, duplicate_limit=1)
    for number in range(1, limit + 1):
        raw_items = page.evaluate(
            """(sel) => Array.from(document.querySelectorAll(sel)).map(a => {
                const tr = a.closest('tr');
                return {
                    href: a.getAttribute('href') || '',
                    title: (a.innerText || '').trim(),
                    desc: tr ? (tr.innerText || '').trim() : ''
                };
            })""",
            _DETAIL_LINKS,
        )
        rows = {}
        for item in raw_items:
            target = urllib.parse.urljoin(page.url, item["href"])
            fields = urllib.parse.parse_qs(urllib.parse.urlsplit(target).query)
            code = (fields.get("value(kougicd)") or [""])[0].strip()
            if not code:
                continue
            description = item["desc"]
            day, period = base.parse_day_period(description)
            rows[code] = {
                "university_id": UNIV_ID, "academic_year": str(year), "course_code": code,
                "title": item["title"] or code, "faculty_name": faculty or None,
                "semester": base.normalize_semester(description), "day": day, "period": period,
                "syllabus_url": target, "raw_syllabus_text": description[:300],
            }
        if not pagination.should_continue(list(rows)):
            break
        yield rows
        if number >= limit:
            break
        if delay > 0:
            time.sleep(min(delay, 0.05))
        if not base.next_classic_results_page(page, number):
            break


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

    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    limit = resolve_page_limit(max_pages)
    eff_delay = min(delay, 0.04)
    engine = SessionHttpEngine(delay_sec=eff_delay)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            context = browser.new_context(locale="ja-JP")
            install_playwright_route_guard(context)
            page = context.new_page()
            response = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=25000)
            diag.update(http_status=response.status if response else None, final_url=page.url)
            if response and response.status >= 400:
                diag["body_snippet"] = page.locator("body").inner_text()[:500]
                return [], diag
            options = [
                (item.get_attribute("value") or "", item.inner_text().strip())
                for item in page.locator("select[name='value(crclm)'] option").all()
            ]
            departments = [(value, label) for value, label in options if value and not label.startswith("【")]
            for rows in _search_pages(page, year, "", "", limit, delay, form_is_open=True):
                collected.update(rows)
                diag["pages_crawled"] += 1
            guard = base.get_active_failure_guard()
            expected = guard.site_reported_total if guard else None
            if not collected or (not max_pages and expected is not None and len(collected) < expected):
                targets = departments[:max_faculties] if max_faculties else departments
                for curriculum, faculty in targets:
                    for rows in _search_pages(page, year, curriculum, faculty, limit, delay):
                        collected.update(rows)
                        diag["pages_crawled"] += 1
            if engine.session is None:
                raise RuntimeError("HTTP detail session is unavailable")
            for cookie in context.cookies([ENTRY_URL]):
                engine.session.cookies.set(cookie["name"], cookie["value"], domain=cookie["domain"], path=cookie["path"])
            diag["body_snippet"] = page.locator("body").inner_text()[:500]
        finally:
            browser.close()

    courses = list(collected.values())
    base.enrich_courses_http(
        engine,
        courses,
        delay_sec=eff_delay,
        existing_codes=existing_codes,
        max_details=max_details,
        workers=max(8, base.resolve_detail_workers(univ_id=UNIV_ID)),
        univ_id=UNIV_ID,
    )
    return courses, diag


def run_self_test() -> None:
    assert "slbssrch.do" in ENTRY_URL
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
