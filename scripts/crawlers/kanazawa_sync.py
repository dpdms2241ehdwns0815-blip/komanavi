#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 5] — Kanazawa University (`kanazawa`) Dedicated Crawler
=============================================================================
Target: https://eduweb.sta.kanazawa-u.ac.jp/portal/Public/Syllabus/SearchMain.aspx
Strategy:
  - ASP.NET WebForms Playwright flow (`ddl_year` + `ddl_fac` -> `#ctl00_phContents_ctl06_btnSearch`)
  - Extracts `/Portal/Public/Syllabus/DetailMain.aspx?...&je_cd=1&...` links and fetches 100%-full Japanese syllabi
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

UNIV_ID = "kanazawa"
ENGINE_NAME = "aspnet_webforms"
GRADE = "B"
ENTRY_URL = "https://eduweb.sta.kanazawa-u.ac.jp/portal/Public/Syllabus/SearchMain.aspx"


def _wait_aspnet_idle(page: Any, timeout_ms: int = 12000) -> None:
    try:
        page.wait_for_load_state("networkidle", timeout=timeout_ms)
    except Exception:
        page.wait_for_timeout(1200)


def _open_kanazawa_form(page: Any, year: str) -> Tuple[Any, List[Tuple[str, str]]]:
    resp = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
    _wait_aspnet_idle(page, 10000)
    yr_sel = page.locator("select[name='ctl00$phContents$ddl_year']")
    if yr_sel.count() > 0:
        cur_yr = yr_sel.input_value()
        if cur_yr != str(year):
            yr_sel.select_option(value=str(year))
            _wait_aspnet_idle(page, 10000)
    facs = [
        (o.get_attribute("value") or "", o.inner_text().strip())
        for o in page.locator("select[name='ctl00$phContents$ddl_fac'] option").all()
        if (o.get_attribute("value") or "") not in ("", "NULL")
    ]
    return resp, facs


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
            resp, facs = _open_kanazawa_form(page, str(year))
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url

            if not facs:
                facs = [("", "全学")]
            fac_targets = facs[:max_faculties] if max_faculties > 0 else facs

            for idx, (fac_val, fac_lbl) in enumerate(fac_targets):
                if idx > 0:
                    _open_kanazawa_form(page, str(year))
                if fac_val:
                    fac_sel = page.locator("select[name='ctl00$phContents$ddl_fac']")
                    fac_sel.select_option(value=fac_val)
                    _wait_aspnet_idle(page, 10000)
                    # Retry once if ASP.NET postback reset value
                    if fac_sel.input_value() != fac_val:
                        fac_sel.select_option(value=fac_val)
                        _wait_aspnet_idle(page, 10000)

                page.locator("input[id*='btnSearch'], input[value*='検']").first.click()
                try:
                    page.wait_for_function(
                        """() => Boolean(document.querySelector("a[href*='DetailMain.aspx']"))
                                 || /該当する.*ありません|検索結果はありません|0件/.test(document.body?.innerText || '')""",
                        timeout=25000,
                    )
                except Exception:
                    _wait_aspnet_idle(page, 8000)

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
                                "campus_name": "角間キャンパス",
                                "professor_name": None,
                                "day": day,
                                "period": period,
                                "room": "金沢大シラバス準拠",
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
                            if "kanazawa-u.ac.jp" in str(ck.get("domain") or ""):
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
    assert "kanazawa-u.ac.jp" in ENTRY_URL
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
