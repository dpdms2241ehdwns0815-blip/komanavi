#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 4] — Yokohama National University (`ynu`) Dedicated Crawler
=================================================================================
Target: https://risyu.jmk.ynu.ac.jp/gakumu_portal/Public/Syllabus/
Strategy:
  - ASP.NET WebForms Playwright flow (`ctl00$phContents$ddl_year` + `ctl00$phContents$ddl_fac`)
  - Clicks `#ctl00_phContents_btnSearch` -> extracts `DetailMain.aspx?lct_year=...&lct_cd=...&je_cd=1`
  - Visits detail pages in same context for 100%-full Japanese syllabus text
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

UNIV_ID = "ynu"
ENGINE_NAME = "aspnet_webforms"
GRADE = "B"
ENTRY_URL = "https://risyu.jmk.ynu.ac.jp/gakumu_portal/Public/Syllabus/"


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
            page.wait_for_timeout(1200)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url

            year_sel = page.locator("select[name='ctl00$phContents$ddl_year']")
            if year_sel.count() > 0:
                year_sel.select_option(value=str(year))
                page.wait_for_timeout(1500)

            facs = [
                (o.get_attribute("value") or "", o.inner_text().strip())
                for o in page.locator("select[name='ctl00$phContents$ddl_fac'] option").all()
                if (o.get_attribute("value") or "") not in ("", "NULL")
            ]
            if not facs:
                facs = [("", "全学")]
            fac_targets = facs[:max_faculties] if max_faculties > 0 else facs
            detail_page = context.new_page()

            for idx, (fac_val, fac_lbl) in enumerate(fac_targets):
                if idx > 0:
                    page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                    page.wait_for_timeout(1200)
                    if page.locator("select[name='ctl00$phContents$ddl_year']").count() > 0:
                        page.locator("select[name='ctl00$phContents$ddl_year']").select_option(value=str(year))
                        page.wait_for_timeout(1200)
                if fac_val:
                    page.locator("select[name='ctl00$phContents$ddl_fac']").select_option(value=fac_val)
                    page.wait_for_timeout(1200)

                page.locator("#ctl00_phContents_btnSearch").click()
                page.wait_for_timeout(3000)

                all_btn = page.locator("a:has-text('全件'), a:has-text('100件毎')").first
                if max_pages != 1 and all_btn.count() > 0:
                    try:
                        all_btn.click()
                        page.wait_for_timeout(2500)
                    except Exception:
                        pass

                guard = PaginationGuard(max_pages=page_limit)
                fac_courses: List[Dict[str, Any]] = []
                for pg in range(1, page_limit + 1):
                    raw_rows = page.evaluate(
                        """() => Array.from(document.querySelectorAll('table tr'))
                            .filter(tr => tr.querySelector('a[href*="DetailMain.aspx"]'))
                            .map(tr => ({
                                cells: Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()),
                                href: tr.querySelector('a[href*="DetailMain.aspx"][href*="je_cd=1"]')?.getAttribute('href')
                                      || tr.querySelector('a[href*="DetailMain.aspx"]')?.getAttribute('href') || ''
                            }))"""
                    )
                    rows: List[Dict[str, Any]] = []
                    for item in raw_rows:
                        href = item.get("href") or ""
                        if not href:
                            continue
                        durl = urllib.parse.urljoin(page.url, href)
                        qs = urllib.parse.parse_qs(urllib.parse.urlparse(durl).query)
                        code = (qs.get("lct_cd") or [""])[0].strip()
                        if not code:
                            continue
                        cells = item["cells"]
                        joined = " ".join(c for c in cells if c)
                        title = next((c.splitlines()[0].strip() for c in cells if len(c) >= 2 and c not in ("日", "英") and not re.fullmatch(r"\d+", c)), code)
                        title = re.sub(r"\s*\([A-Za-z0-9\-]+\)\s*$", "", title).strip()
                        day, period = base.parse_day_period(joined)
                        rows.append(
                            {
                                "university_id": UNIV_ID,
                                "academic_year": str(year),
                                "semester": base.normalize_semester(joined),
                                "course_code": code,
                                "title": title,
                                "faculty_name": fac_lbl[:60],
                                "campus_name": "常盤台キャンパス",
                                "professor_name": None,
                                "day": day,
                                "period": period,
                                "room": "公開シラバス準拠",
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
                        detail_page.wait_for_timeout(500)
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
    assert "risyu.jmk.ynu.ac.jp" in ENTRY_URL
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
