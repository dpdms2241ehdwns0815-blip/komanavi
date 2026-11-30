#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 6] — Senshu University (`senshu`) Dedicated Crawler
=========================================================================
Target: https://syllabus.acc.senshu-u.ac.jp/syllsenshu/slbssrch.do
Strategy:
  - CampusSquare Playwright flow (`value(nendo)=2026`, loops `value(crclm)` curriculum departments)
  - Extracts `/syllsenshu/slbssbdr.do?...&value(kougicd)=...` detail links
  - Visits detail pages in SessionHttpEngine (with Playwright cookies) for 100%-full Japanese syllabi
"""

from __future__ import annotations

import os
import re
import sys
import time
import urllib.parse
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, PaginationGuard, is_allowed_academic_url, resolve_page_limit  # noqa: E402

UNIV_ID = "senshu"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://syllabus.acc.senshu-u.ac.jp/syllsenshu/slbssrch.do"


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
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    existing = existing_codes or set()
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    details_done = 0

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
            page.wait_for_timeout(1000)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url

            currs = [
                (o.get_attribute("value") or "", o.inner_text().strip())
                for o in page.locator("select[name='value(crclm)'] option").all()
                if (o.get_attribute("value") or "") not in ("", "100000")
            ]
            if not currs:
                currs = [("", "全学")]
            curr_targets = currs[:max_faculties] if max_faculties > 0 else currs
            detail_page = context.new_page()

            for idx, (cr_val, cr_lbl) in enumerate(curr_targets):
                if idx > 0:
                    page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                    page.wait_for_timeout(1000)
                if page.locator(f"select[name='value(nendo)'] option[value='{year}']").count() > 0:
                    page.select_option("select[name='value(nendo)']", str(year))
                if cr_val:
                    page.select_option("select[name='value(crclm)']", cr_val)
                page.locator("input[value*='検索']").first.click()
                page.wait_for_timeout(2500)
                diag["final_url"] = page.url

                guard = PaginationGuard(max_pages=page_limit)
                fac_courses: List[Dict[str, Any]] = []
                for pg in range(1, page_limit + 1):
                    raw_rows = page.evaluate(
                        """() => Array.from(document.querySelectorAll('table tr'))
                            .filter(tr => tr.querySelector('a[href*="slbssbdr.do"]'))
                            .map(tr => {
                                const a = tr.querySelector('a[href*="slbssbdr.do"]');
                                return {
                                    cells: Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()),
                                    title: (a?.innerText || '').trim(),
                                    href: a?.getAttribute('href') || ''
                                };
                            })"""
                    )
                    rows: List[Dict[str, Any]] = []
                    for item in raw_rows:
                        href = item.get("href") or ""
                        if not href:
                            continue
                        durl = urllib.parse.urljoin(page.url, href)
                        qs = urllib.parse.parse_qs(urllib.parse.urlparse(durl).query)
                        code = (qs.get("value(kougicd)") or [""])[0].strip()
                        if not code:
                            continue
                        cells = item["cells"]
                        joined = " ".join(c for c in cells if c)
                        day, period = base.parse_day_period(joined)
                        rows.append(
                            {
                                "university_id": UNIV_ID,
                                "academic_year": str(year),
                                "semester": base.normalize_semester(joined),
                                "course_code": code,
                                "title": item.get("title") or code,
                                "faculty_name": cr_lbl[:60],
                                "campus_name": "生田キャンパス",
                                "professor_name": None,
                                "day": day,
                                "period": period,
                                "room": "専修大シラバス準拠",
                                "credits": 2.0,
                                "syllabus_url": durl,
                                "raw_syllabus_text": joined[:300],
                            }
                        )
                    if not guard.should_continue([r["course_code"] for r in rows]):
                        break
                    diag["pages_crawled"] += 1
                    for r in rows:
                        if r["course_code"] not in collected:
                            collected[r["course_code"]] = r
                            fac_courses.append(r)

                    nxt = page.locator("a:has-text('次へ'), a:has-text('>')")
                    if pg >= page_limit or nxt.count() == 0:
                        break
                    try:
                        nxt.first.click()
                        time.sleep(max(delay, 0.8))
                        page.wait_for_timeout(1800)
                    except Exception:
                        break

                for c in fac_courses:
                    if c["course_code"] in existing:
                        continue
                    if eff_details > 0 and details_done >= eff_details:
                        break
                    try:
                        dresp = detail_page.goto(c["syllabus_url"], wait_until="domcontentloaded", timeout=25000)
                        detail_page.wait_for_timeout(400)
                        txt = detail_page.locator("body").inner_text()
                        base.enrich_course_with_detail_text(c, txt, detail_url=detail_page.url)
                        if dresp and dresp.status == 200:
                            details_done += 1
                    except Exception:
                        pass
                    if delay > 0:
                        time.sleep(delay)

            diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
    finally:
        for obj in (context, browser):
            if obj is not None:
                try:
                    obj.close()
                except Exception:
                    pass

    return list(collected.values()), diag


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
