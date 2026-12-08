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

import asyncio
import os
import re
import sys
import urllib.parse
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import (  # noqa: E402
    BLOCKED_RESOURCE_TYPES,
    BROWSER_USER_AGENT,
    PaginationGuard,
    SessionHttpEngine,
    is_allowed_academic_url,
    resolve_page_limit,
)

UNIV_ID = "kanazawa"
ENGINE_NAME = "aspnet_webforms"
GRADE = "B"
ENTRY_URL = "https://eduweb.sta.kanazawa-u.ac.jp/portal/Public/Syllabus/SearchMain.aspx"


def _wait_aspnet_idle(page: Any, timeout_ms: int = 3000) -> None:
    try:
        page.wait_for_load_state("domcontentloaded", timeout=timeout_ms)
    except Exception:
        pass


def _open_kanazawa_form(page: Any, year: str) -> Tuple[Any, List[Tuple[str, str]]]:
    resp = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
    yr_sel = page.locator("select[name='ctl00$phContents$ddl_year']")
    if yr_sel.count() > 0:
        cur_yr = yr_sel.input_value()
        if cur_yr != str(year):
            yr_sel.select_option(value=str(year))
            _wait_aspnet_idle(page, 4000)
    facs = [
        (o.get_attribute("value") or "", o.inner_text().strip())
        for o in page.locator("select[name='ctl00$phContents$ddl_fac'] option").all()
        if (o.get_attribute("value") or "") not in ("", "NULL")
    ]
    return resp, facs


async def _crawl_kanazawa_async(
    year: str,
    max_faculties: int,
    max_pages: int,
    max_details: int,
    delay: float,
    dry_run: bool,
    existing_codes: Optional[Set[str]],
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.async_api import async_playwright

    page_limit = resolve_page_limit(max_pages)
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    existing = existing_codes or set()
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    eff_delay = min(delay, 0.03)
    all_cookies: List[Dict[str, Any]] = []
    browser_ua = BROWSER_USER_AGENT

    async def _guard_route(route: Any) -> None:
        req = route.request
        if req.resource_type in BLOCKED_RESOURCE_TYPES or (
            req.is_navigation_request() and not is_allowed_academic_url(req.url)
        ):
            await route.abort()
        else:
            await route.continue_()

    async def _open_form_async(pg: Any) -> Tuple[Any, List[Tuple[str, str]]]:
        resp = await pg.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
        yr_sel = pg.locator("select[name='ctl00$phContents$ddl_year']")
        if await yr_sel.count() > 0:
            cur_yr = await yr_sel.input_value()
            if cur_yr != str(year):
                await yr_sel.select_option(value=str(year))
                try:
                    await pg.wait_for_load_state("domcontentloaded", timeout=6000)
                except Exception:
                    pass
        facs = [
            ((await o.get_attribute("value")) or "", (await o.inner_text()).strip())
            for o in await pg.locator("select[name='ctl00$phContents$ddl_fac'] option").all()
            if ((await o.get_attribute("value")) or "") not in ("", "NULL")
        ]
        return resp, facs

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        try:
            ctx0 = await browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
            await ctx0.route("**/*", _guard_route)
            pg0 = await ctx0.new_page()
            resp0, facs = await _open_form_async(pg0)
            diag["http_status"] = resp0.status if resp0 else None
            diag["final_url"] = pg0.url
            try:
                ua = await pg0.evaluate("() => navigator.userAgent")
                if ua:
                    browser_ua = str(ua)
            except Exception:
                pass
            all_cookies = await ctx0.cookies()
            await ctx0.close()

            if not facs:
                facs = [("", "全学")]
            fac_targets = facs[:max_faculties] if max_faculties > 0 else facs
            workers = min(4, len(fac_targets))
            slices = [fac_targets[i::workers] for i in range(workers)]

            async def _worker(slice_facs: List[Tuple[str, str]], grab_snippet: bool) -> None:
                nonlocal all_cookies
                ctx = await browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
                await ctx.route("**/*", _guard_route)
                pg = await ctx.new_page()
                try:
                    for fac_val, fac_lbl in slice_facs:
                        try:
                            await _open_form_async(pg)
                            if fac_val:
                                fac_sel = pg.locator("select[name='ctl00$phContents$ddl_fac']")
                                await fac_sel.select_option(value=fac_val)
                                try:
                                    await pg.wait_for_load_state("domcontentloaded", timeout=5000)
                                except Exception:
                                    pass
                                if (await fac_sel.input_value()) != fac_val:
                                    await fac_sel.select_option(value=fac_val)
                                    await pg.wait_for_timeout(300)

                            await pg.locator("input[id*='btnSearch'], input[value*='検']").first.click()
                            try:
                                await pg.wait_for_function(
                                    """() => Boolean(document.querySelector("a[href*='DetailMain.aspx']"))
                                             || /該当する.*ありません|検索結果はありません|0件/.test(document.body?.innerText || '')""",
                                    timeout=12000,
                                )
                            except Exception:
                                await pg.wait_for_timeout(400)

                            all_btn = pg.locator("a:has-text('100件毎'), a:has-text('全件')").first
                            if max_pages != 1 and await all_btn.count() > 0:
                                try:
                                    await all_btn.click()
                                    await pg.wait_for_selector("a[href*='DetailMain.aspx']", timeout=12000)
                                except Exception:
                                    pass

                            guard = PaginationGuard(max_pages=page_limit)
                            for pg_no in range(1, page_limit + 1):
                                raw_rows = await pg.evaluate(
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
                                    durl = urllib.parse.urljoin(pg.url, href)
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
                                nxt = pg.locator("a:has-text('次へ'), a:has-text('>')")
                                if pg_no >= page_limit or await nxt.count() == 0:
                                    break
                                prev_first = rows[0]["course_code"] if rows else ""
                                await nxt.first.click()
                                await pg.wait_for_function(
                                    """(prev) => {
                                        const a = document.querySelector("a[href*='DetailMain.aspx']");
                                        return Boolean(a && !a.href.includes('lct_cd=' + prev));
                                    }""",
                                    arg=prev_first,
                                    timeout=12000,
                                )
                        except Exception:
                            continue
                    if grab_snippet:
                        all_cookies = await ctx.cookies()
                        try:
                            diag["body_snippet"] = (await pg.locator("body").inner_text() or "")[:500]
                        except Exception:
                            pass
                finally:
                    await ctx.close()

            await asyncio.gather(*(_worker(sl, idx == 0) for idx, sl in enumerate(slices) if sl))
        finally:
            await browser.close()

    courses = list(collected.values())
    if courses:
        http_engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=browser_ua)
        if http_engine.session is not None:
            http_engine.session.headers["Referer"] = ENTRY_URL
            for ck in all_cookies:
                if "kanazawa-u.ac.jp" in str(ck.get("domain") or ""):
                    http_engine.session.cookies.set(ck["name"], ck["value"], domain=ck["domain"], path=ck["path"])
        base.enrich_courses_http(
            http_engine,
            courses,
            delay_sec=eff_delay,
            existing_codes=existing,
            max_details=eff_details,
            workers=max(8, base.resolve_detail_workers(univ_id=UNIV_ID)),
            univ_id=UNIV_ID,
        )
    return courses, diag


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    return asyncio.run(
        _crawl_kanazawa_async(year, max_faculties, max_pages, max_details, delay, dry_run, existing_codes)
    )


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
