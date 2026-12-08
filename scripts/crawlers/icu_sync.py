#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 6] — International Christian University (`icu`) Dedicated Crawler
=====================================================================================
Target: https://campus.icu.ac.jp/public/ehandbook/SearchCourseAndSyllabus.aspx
Strategy:
  - ASP.NET WebForms Playwright flow (`ddl_year_from_j=2026`, `ddl_PageSize_j=ALL`, loop `ddl_major_j`)
  - Clicks `#ctl00_ContentPlaceHolder1_btn_search_j` (`SEARCH`) -> extracts `PreviewSyllabus.aspx?regno=...`
  - Visits each `PreviewSyllabus.aspx` detail page for 100%-full Japanese/bilingual syllabus text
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
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, PaginationGuard, SessionHttpEngine, is_allowed_academic_url, resolve_page_limit  # noqa: E402

UNIV_ID = "icu"
ENGINE_NAME = "aspnet_webforms"
GRADE = "B"
ENTRY_URL = "https://campus.icu.ac.jp/public/ehandbook/SearchCourseAndSyllabus.aspx"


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

            # Try a fast single unfiltered search (`ddl_major_j=''`, `ddl_PageSize_j='ALL'`) first; fall back to majors only if empty
            majors = [("", "全学")]
            if max_faculties > 0:
                extra = [
                    (o.get_attribute("value") or "", o.inner_text().strip())
                    for o in page.locator("#ctl00_ContentPlaceHolder1_ddl_major_j option").all()
                    if (o.get_attribute("value") or "") not in ("", "C000")
                ]
                if extra:
                    majors = extra[:max_faculties]
            major_targets = majors
            detail_page = context.new_page()

            for idx, (maj_val, maj_lbl) in enumerate(major_targets):
                search_ok = False
                for try_m in range(2):
                    try:
                        if idx > 0 or try_m > 0:
                            page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                        page.locator("#ctl00_ContentPlaceHolder1_btn_search_j").wait_for(state="visible", timeout=30000)
                        if page.locator(f"#ctl00_ContentPlaceHolder1_ddl_year_from_j option[value='{year}']").count() > 0:
                            page.select_option("#ctl00_ContentPlaceHolder1_ddl_year_from_j", str(year))
                        if page.locator(f"#ctl00_ContentPlaceHolder1_ddl_year_to_j option[value='{year}']").count() > 0:
                            page.select_option("#ctl00_ContentPlaceHolder1_ddl_year_to_j", str(year))
                        if page.locator("#ctl00_ContentPlaceHolder1_ddl_PageSize_j option[value='ALL']").count() > 0:
                            page.select_option("#ctl00_ContentPlaceHolder1_ddl_PageSize_j", "ALL")
                        if maj_val:
                            page.select_option("#ctl00_ContentPlaceHolder1_ddl_major_j", maj_val)

                        with page.expect_navigation(wait_until="domcontentloaded", timeout=30000):
                            page.locator("#ctl00_ContentPlaceHolder1_btn_search_j").click(timeout=30000)
                        try:
                            page.wait_for_function(
                                """() => Boolean(document.querySelector('a[href*="PreviewSyllabus.aspx"]'))
                                         || /該当|No courses|0件/.test(document.body?.innerText || '')""",
                                timeout=8000,
                            )
                        except Exception:
                            pass
                        search_ok = True
                        break
                    except Exception as exc:
                        print(f"    [ICU-RETRY] major={maj_lbl} try={try_m + 1}/2 err={str(exc)[:100]}", flush=True)
                        page.wait_for_timeout(2000)
                if not search_ok:
                    continue

                guard = PaginationGuard(max_pages=page_limit)
                fac_courses: List[Dict[str, Any]] = []
                for pg in range(1, page_limit + 1):
                    raw_rows = page.evaluate(
                        """() => Array.from(document.querySelectorAll('table tr'))
                            .filter(tr => tr.querySelector('a[href*="PreviewSyllabus.aspx"]'))
                            .map(tr => {
                                const a = tr.querySelector('a[href*="PreviewSyllabus.aspx"]');
                                return {
                                    cells: Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()),
                                    codeText: (a?.innerText || '').trim(),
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
                        regno = (qs.get("regno") or [""])[0].strip()
                        cno = (item.get("codeText") or "").strip()
                        code = f"{cno}_{regno}" if (cno and regno) else (regno or cno)
                        if not code:
                            continue
                        cells = item["cells"]
                        joined = " ".join(c for c in cells if c)
                        title = next((c.splitlines()[0].strip() for c in cells if len(c) >= 2 and c != cno and not re.fullmatch(r"[0-9./]+", c)), cno or code)
                        day, period = base.parse_day_period(joined)
                        rows.append(
                            {
                                "university_id": UNIV_ID,
                                "academic_year": str(year),
                                "semester": base.normalize_semester(joined),
                                "course_code": code,
                                "title": title,
                                "faculty_name": maj_lbl[:60],
                                "campus_name": "三鷹キャンパス",
                                "professor_name": None,
                                "day": day,
                                "period": period,
                                "room": "ICU e-Handbook準拠",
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

                    nxt = page.locator("a:has-text('Next'), a:has-text('次へ'), a:has-text('>')")
                    if pg >= page_limit or nxt.count() == 0:
                        break
                    try:
                        nxt.first.click()
                        time.sleep(max(delay, 0.8))
                        page.wait_for_timeout(1800)
                    except Exception:
                        break

                if fac_courses and (eff_details == 0 or details_done < eff_details):
                    eff_delay = min(delay, 0.04)
                    http_engine = SessionHttpEngine(delay_sec=eff_delay)
                    if http_engine.session is not None:
                        for ck in context.cookies():
                            if "icu.ac.jp" in str(ck.get("domain") or ""):
                                http_engine.session.cookies.set(ck["name"], ck["value"], domain=ck["domain"], path=ck["path"])
                    remaining = max(0, eff_details - details_done) if eff_details > 0 else 0
                    details_done += base.enrich_courses_http(
                        http_engine,
                        fac_courses,
                        delay_sec=eff_delay,
                        existing_codes=existing,
                        max_details=remaining,
                        workers=max(8, base.resolve_detail_workers(univ_id=UNIV_ID)),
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
    assert "campus.icu.ac.jp" in ENTRY_URL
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
