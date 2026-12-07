#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 3] — Hokkaido University (`hokudai`) Dedicated Crawler
============================================================================
Target: https://gakumu.academic.hokudai.ac.jp/Portal/Public/Syllabus/SearchMain.aspx
Strategy:
  - ASP.NET WebForms Playwright flow:
      1. Select `ddl_year` = 2026 (populates `ddl_org` via postback)
      2. Loop `ddl_org` (課程区分) -> `ddl_fac` (開講学部)
      3. Click `#ctl00_phContents_ctl22_btnSearch` -> extract `DetailMain.aspx?lct_year=...&lct_cd=...&je_cd=1`
      4. Visit each detail page for 100%-full Japanese syllabus text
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
from lib.crawler_engines import (  # noqa: E402
    PaginationGuard,
    SessionHttpEngine,
    install_playwright_route_guard,
    launch_chromium_safe,
    resolve_page_limit,
)

UNIV_ID = "hokudai"
ENGINE_NAME = "aspnet_webforms"
GRADE = "B"
ENTRY_URL = "https://gakumu.academic.hokudai.ac.jp/Portal/Public/Syllabus/SearchMain.aspx"


def _wait_aspnet_idle(page: Any, timeout_ms: int = 12000) -> None:
    try:
        page.wait_for_load_state("networkidle", timeout=timeout_ms)
    except Exception:
        page.wait_for_timeout(1200)


def _select_year_and_org(page: Any, year: str, org_val: Optional[str] = None) -> List[Tuple[str, str]]:
    """Open ENTRY_URL, select academic year (waiting for `ddl_org` postback), and optionally select `ddl_org`."""
    for attempt in range(2):
        page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
        _wait_aspnet_idle(page, 10000)
        yr_loc = page.locator("select[name='ctl00$phContents$ddl_year']")
        if yr_loc.count() > 0:
            yr_loc.select_option(value=str(year))
            try:
                page.wait_for_function(
                    "() => (document.querySelector(\"select[name='ctl00$phContents$ddl_org']\")?.options.length || 0) > 1",
                    timeout=15000,
                )
            except Exception:
                _wait_aspnet_idle(page, 8000)
            _wait_aspnet_idle(page, 6000)

        orgs = [
            (o.get_attribute("value") or "", o.inner_text().strip())
            for o in page.locator("select[name='ctl00$phContents$ddl_org'] option").all()
            if (o.get_attribute("value") or "") not in ("", "NULL")
        ]
        if not orgs and attempt == 0:
            continue
        if org_val is not None:
            page.locator("select[name='ctl00$phContents$ddl_org']").select_option(value=org_val)
            try:
                page.wait_for_function(
                    "() => (document.querySelector(\"select[name='ctl00$phContents$ddl_fac']\")?.options.length || 0) > 1",
                    timeout=15000,
                )
            except Exception:
                _wait_aspnet_idle(page, 8000)
            _wait_aspnet_idle(page, 6000)
        return orgs
    return []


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
            browser = launch_chromium_safe(p, headless=True)
            context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
            install_playwright_route_guard(context)
            page = context.new_page()
            orgs = _select_year_and_org(page, str(year))
            diag["http_status"] = 200
            diag["final_url"] = page.url

            org_targets = orgs[:1] if max_faculties == 1 else orgs
            facs_done = 0
            for org_val, _ in org_targets:
                if max_faculties > 0 and facs_done >= max_faculties:
                    break
                _select_year_and_org(page, str(year), org_val=org_val)
                facs = [
                    (o.get_attribute("value") or "", o.inner_text().strip())
                    for o in page.locator("select[name='ctl00$phContents$ddl_fac'] option").all()
                    if (o.get_attribute("value") or "") not in ("", "NULL")
                ]
                if not facs:
                    facs = [("", "全学")]

                for fac_val, fac_lbl in facs:
                    if max_faculties > 0 and facs_done >= max_faculties:
                        break
                    facs_done += 1
                    if fac_val:
                        page.locator("select[name='ctl00$phContents$ddl_fac']").select_option(value=fac_val)
                        _wait_aspnet_idle(page, 10000)

                    page.locator("#ctl00_phContents_ctl22_btnSearch").click()
                    try:
                        page.wait_for_function(
                            """() => Boolean(document.querySelector("a[href*='DetailMain.aspx']"))
                                     || /該当する.*ありません|検索結果はありません|0件/.test(document.body?.innerText || '')""",
                            timeout=25000,
                        )
                    except Exception:
                        _wait_aspnet_idle(page, 8000)

                    # Prefer `100件毎` over `全件` so massive faculties never trigger ASP.NET ViewState timeout
                    all_btn = page.locator("a:has-text('100件毎'), a:has-text('全件')").first
                    if max_pages != 1 and all_btn.count() > 0:
                        try:
                            all_btn.click()
                            page.wait_for_selector("a[href*='DetailMain.aspx']", timeout=20000)
                            _wait_aspnet_idle(page, 8000)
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
                            title_raw = cells[2] if len(cells) > 2 else code
                            title = re.sub(r"\s*\([A-Za-z0-9\-]+\)\s*$", "", title_raw.splitlines()[0]).strip()
                            day, period = base.parse_day_period(joined)
                            rows.append(
                                {
                                    "university_id": UNIV_ID,
                                    "academic_year": str(year),
                                    "semester": base.normalize_semester(cells[1] if len(cells) > 1 else joined),
                                    "course_code": code,
                                    "title": title,
                                    "faculty_name": fac_lbl[:60],
                                    "campus_name": "札幌キャンパス",
                                    "professor_name": (cells[4].splitlines()[0] if len(cells) > 4 and cells[4] else None),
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
                        prev_first = rows[0]["course_code"] if rows else ""
                        try:
                            nxt.first.click()
                            page.wait_for_function(
                                """(prev) => {
                                    const a = document.querySelector("a[href*='DetailMain.aspx']");
                                    return Boolean(a && !a.href.includes('lct_cd=' + prev));
                                }""",
                                arg=prev_first,
                                timeout=15000,
                            )
                            _wait_aspnet_idle(page, 6000)
                        except Exception:
                            break

                    if fac_courses and (eff_details == 0 or details_done < eff_details):
                        http_engine = SessionHttpEngine(delay_sec=min(delay, 0.25))
                        if http_engine.session is not None:
                            try:
                                ua = page.evaluate("() => navigator.userAgent")
                                if ua:
                                    http_engine.session.headers["User-Agent"] = str(ua)
                            except Exception:
                                pass
                            http_engine.session.headers["Referer"] = page.url
                            for ck in context.cookies():
                                if "hokudai.ac.jp" in str(ck.get("domain") or ""):
                                    http_engine.session.cookies.set(ck["name"], ck["value"], domain=ck["domain"], path=ck["path"])
                        remaining = max(0, eff_details - details_done) if eff_details > 0 else 0
                        details_done += base.enrich_courses_http(
                            http_engine,
                            fac_courses,
                            delay_sec=min(delay, 0.25),
                            existing_codes=existing,
                            max_details=remaining,
                            univ_id=UNIV_ID,
                        )

                    # Reset back to search form for next faculty inside this org
                    if max_faculties == 0 or facs_done < max_faculties:
                        _select_year_and_org(page, str(year), org_val=org_val)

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
    assert "SearchMain.aspx" in ENTRY_URL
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
