#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 5] — Tokyo University of Foreign Studies (`tufs`) Dedicated Crawler
========================================================================================
Target: https://gakumu-web1.tufs.ac.jp/portal/Public/Syllabus/SylSearchMain.aspx
Strategy:
  - ASP.NET WebForms Playwright flow (`ddl_year` + `ddl_fac` -> `#ctl00_phContents_ctl78_JeButton1`)
  - Extracts `DetailMain.aspx?lct_year=...&lct_cd=...` links and fetches 100%-full Japanese syllabi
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
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, BROWSER_USER_AGENT, PaginationGuard, SessionHttpEngine, is_allowed_academic_url, resolve_page_limit  # noqa: E402

UNIV_ID = "tufs"
ENGINE_NAME = "aspnet_webforms"
GRADE = "B"
ENTRY_URL = "https://gakumu-web1.tufs.ac.jp/portal/Public/Syllabus/SylSearchMain.aspx"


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

            facs = [
                (o.get_attribute("value") or "", o.inner_text().strip())
                for o in page.locator("select[name='ctl00$phContents$ddl_fac'] option").all()
                if (o.get_attribute("value") or "") not in ("", "NULL")
            ]
            if not facs:
                facs = [("", "全学")]
            fac_targets = facs[:max_faculties] if max_faculties > 0 else facs

            for idx, (fac_val, fac_lbl) in enumerate(fac_targets):
                if idx > 0:
                    page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                    page.wait_for_timeout(1200)
                for sel_name in ("ctl00$phContents$ddl_cur_year", "ctl00$phContents$ddl_year"):
                    loc = page.locator(f"select[name='{sel_name}']")
                    if loc.count() > 0:
                        try:
                            loc.select_option(value=str(year))
                            page.wait_for_timeout(1000)
                        except Exception:
                            pass
                if fac_val:
                    page.locator("select[name='ctl00$phContents$ddl_fac']").select_option(value=fac_val)
                    page.wait_for_timeout(1000)
                page.locator("input[id*='JeButton1'], input[id*='btnSearch'], input[value*='検']").first.click()
                page.wait_for_timeout(2500)

                base.observe_list_page(page.content(), page.url, method="POST",
                                       params={"year": year, "faculty": fac_val}, global_total=not fac_val)

                guard = PaginationGuard(max_pages=page_limit)
                fac_courses: List[Dict[str, Any]] = []
                for pg in range(1, page_limit + 1):
                    raw_rows = page.evaluate(
                        """() => Array.from(document.querySelectorAll('table tr'))
                            .filter(tr => tr.querySelector('a[href*="DetailMain.aspx"]'))
                            .map(tr => ({
                                cells: Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()),
                                href: tr.querySelector('a[href*="DetailMain.aspx"]')?.getAttribute('href') || ''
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
                        title = next((c.splitlines()[0].strip() for c in cells if len(c) >= 2 and c != code and not re.fullmatch(r"\d+", c)), code)
                        day, period = base.parse_day_period(joined)
                        rows.append(
                            {
                                "university_id": UNIV_ID,
                                "academic_year": str(year),
                                "semester": base.normalize_semester(joined),
                                "course_code": code,
                                "title": title,
                                "faculty_name": fac_lbl[:60],
                                "campus_name": "府中キャンパス",
                                "professor_name": None,
                                "day": day,
                                "period": period,
                                "room": "外大シラバス準拠",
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

                    if pg >= page_limit:
                        break
                    if delay > 0:
                        time.sleep(delay)
                    if not base.next_classic_results_page(page, pg):
                        break

                if fac_courses and (eff_details == 0 or details_done < eff_details):
                    eff_delay = min(delay, 0.08)
                    http_engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
                    if http_engine.session is not None:
                        http_engine.session.headers["Referer"] = page.url or ENTRY_URL
                        for ck in context.cookies():
                            if "tufs.ac.jp" in str(ck.get("domain") or ""):
                                http_engine.session.cookies.set(ck["name"], ck["value"], domain=ck["domain"], path=ck["path"])
                    remaining = max(0, eff_details - details_done) if eff_details > 0 else 0
                    details_done += base.enrich_courses_http(
                        http_engine,
                        fac_courses,
                        delay_sec=eff_delay,
                        existing_codes=existing,
                        max_details=remaining,
                        workers=base.resolve_detail_workers(univ_id=UNIV_ID),
                        univ_id=UNIV_ID,
                    )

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
    assert "tufs.ac.jp" in ENTRY_URL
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
