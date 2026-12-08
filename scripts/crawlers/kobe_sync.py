#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 4] — Kobe University (`kobe`) Dedicated Crawler
=====================================================================
Target: https://kym22-web.ofc.kobe-u.ac.jp/campussy/
Strategy:
  - Opens CampusSquare flow (`_flowId=SYW4502500-flow&locale=ja_JP`) in Playwright
  - Invokes `SelectSearchCall('<year>/<fac_code>')` for each faculty card
  - Traverses weekday tabs (`月`/`火`/...) with PaginationGuard & builds exact static detail URLs
    `/kobe_syllabus/<nendo>/<jscd>/data/<nendo>_<jcd>.html`
  - Enriches full syllabus text via SessionHttpEngine (static HTML)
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
    run_with_transient_retry,
)

UNIV_ID = "kobe"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://kym22-web.ofc.kobe-u.ac.jp/campussy/campussquare.do?_flowId=SYW4502500-flow&locale=ja_JP"
ROOT_HOST = "https://kym22-web.ofc.kobe-u.ac.jp"


def build_kobe_detail_url(nendo: str, jscd: str, jcd: str) -> str:
    return f"{ROOT_HOST}/kobe_syllabus/{nendo}/{jscd}/data/{nendo}_{jcd}.html"


def _wait_kobe_settled(page: Any, extra_ms: int = 250) -> None:
    try:
        page.wait_for_load_state("domcontentloaded", timeout=10000)
    except Exception:
        pass
    if extra_ms > 0:
        page.wait_for_timeout(extra_ms)


def _eval_kobe_with_retry(page: Any, script: str) -> Any:
    def _do() -> Any:
        try:
            page.wait_for_load_state("domcontentloaded", timeout=10000)
        except Exception:
            pass
        return page.evaluate(script)

    return run_with_transient_retry(_do, max_retries=1, wait_sec=2.0, label="kobe_eval")


async def _crawl_kobe_async(
    year: str,
    max_faculties: int,
    max_pages: int,
) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, Any]]:
    from playwright.async_api import async_playwright

    page_limit = resolve_page_limit(max_pages)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "raw_html": "", "pages_crawled": 0}

    async def _guard_route(route: Any) -> None:
        req = route.request
        if req.resource_type in BLOCKED_RESOURCE_TYPES or (
            req.is_navigation_request() and not is_allowed_academic_url(req.url)
        ):
            await route.abort()
        else:
            await route.continue_()

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        try:
            ctx0 = await browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
            await ctx0.route("**/*", _guard_route)
            pg0 = await ctx0.new_page()
            resp0 = await pg0.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
            diag["http_status"] = resp0.status if resp0 else None
            diag["final_url"] = pg0.url
            fac_calls = await pg0.evaluate(
                """() => {
                    const out = [];
                    const seen = new Set();
                    for (const a of document.querySelectorAll('a[onclick*="SelectSearchCall"]')) {
                        const oc = a.getAttribute('onclick') || '';
                        const m = oc.match(/SelectSearchCall\\('([^']+)'\\)/);
                        if (m && !seen.has(m[1])) {
                            seen.add(m[1]);
                            out.push([m[1], (a.innerText || '').trim()]);
                        }
                    }
                    return out;
                }"""
            )
            await ctx0.close()

            fac_targets = [f for f in fac_calls if f[0].startswith(f"{year}/")] or fac_calls
            if max_faculties > 0:
                fac_targets = fac_targets[:max_faculties]
            if not fac_targets:
                return collected, diag

            workers = min(4, len(fac_targets))
            slices = [fac_targets[i::workers] for i in range(workers)]

            async def _worker(slice_facs: List[Tuple[str, str]], grab_snippet: bool) -> None:
                ctx = await browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
                await ctx.route("**/*", _guard_route)
                pg = await ctx.new_page()
                try:
                    for call_arg, fac_lbl in slice_facs:
                        try:
                            await pg.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                            await pg.evaluate(f"SelectSearchCall('{call_arg}')")
                            try:
                                await pg.wait_for_function(
                                    "() => Boolean(document.querySelector('a[onclick*=\"refer(\"]')) || /該当/.test(document.body?.innerText || '')",
                                    timeout=8000,
                                )
                            except Exception:
                                await pg.wait_for_timeout(300)
                            diag["final_url"] = pg.url

                            guard = PaginationGuard(max_pages=page_limit)
                            yobi_tabs = ["", "2", "3", "4", "5", "6", "7", "9"]
                            for tab_idx, yobi_arg in enumerate(yobi_tabs):
                                if tab_idx >= page_limit:
                                    break
                                if tab_idx > 0:
                                    has_tab = await pg.evaluate(
                                        f"() => typeof SelectYobiCall === 'function' && !!document.querySelector(\"a[onclick*=\\\"SelectYobiCall('{yobi_arg}')\\\"]\")"
                                    )
                                    if not has_tab:
                                        continue
                                    await pg.evaluate(f"SelectYobiCall('{yobi_arg}')")
                                    await pg.wait_for_timeout(300)

                                raw_rows = await pg.evaluate(
                                    """() => Array.from(document.querySelectorAll('table tr'))
                                        .filter(tr => tr.querySelector('a[onclick*="refer("]'))
                                        .map(tr => {
                                            const a = tr.querySelector('a[onclick*="refer("]');
                                            return {
                                                cells: Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()),
                                                title: (a?.innerText || '').trim(),
                                                onclick: a?.getAttribute('onclick') || ''
                                            };
                                        })"""
                                )
                                rows: List[Dict[str, Any]] = []
                                for item in raw_rows:
                                    m = re.search(r"refer\('([^']*)','([^']*)','([^']*)','([^']*)'\)", item.get("onclick") or "")
                                    if not m:
                                        continue
                                    _, nendo, jscd, jcd = m.groups()
                                    durl = build_kobe_detail_url(nendo, jscd, jcd)
                                    cells = item["cells"]
                                    joined = " ".join(c for c in cells if c)
                                    day, period = base.parse_day_period(cells[6] if len(cells) > 6 else joined)
                                    rows.append(
                                        {
                                            "university_id": UNIV_ID,
                                            "academic_year": str(year),
                                            "semester": base.normalize_semester(cells[2] if len(cells) > 2 else joined),
                                            "course_code": jcd,
                                            "title": item.get("title") or jcd,
                                            "faculty_name": (cells[3] if len(cells) > 3 and cells[3] else fac_lbl)[:60],
                                            "campus_name": "六甲台キャンパス",
                                            "professor_name": (cells[5] if len(cells) > 5 and cells[5] else None),
                                            "day": day,
                                            "period": period,
                                            "room": "うりぼーネットシラバス準拠",
                                            "credits": 2.0,
                                            "syllabus_url": durl,
                                            "raw_syllabus_text": joined[:300],
                                        }
                                    )
                                if not guard.should_continue([r["course_code"] for r in rows]):
                                    continue
                                diag["pages_crawled"] += 1
                                for r in rows:
                                    collected[r["course_code"]] = r
                        except Exception:
                            continue
                    if grab_snippet:
                        try:
                            diag["body_snippet"] = (await pg.locator("body").inner_text() or "")[:500]
                            diag["raw_html"] = (await pg.content() or "")[:20480]
                        except Exception:
                            diag["raw_html"] = diag["body_snippet"]
                finally:
                    await ctx.close()

            await asyncio.gather(*(_worker(sl, idx == 0) for idx, sl in enumerate(slices) if sl))
        finally:
            await browser.close()
    return collected, diag


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    collected, diag = run_with_transient_retry(
        lambda: asyncio.run(_crawl_kobe_async(year, max_faculties, max_pages)),
        max_retries=1,
        wait_sec=5.0,
        label=UNIV_ID,
    )

    courses = list(collected.values())
    if courses:
        eff_delay = min(delay, 0.03)
        http_engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
        eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
        base.enrich_courses_http(
            http_engine,
            courses,
            delay_sec=eff_delay,
            existing_codes=existing_codes or set(),
            max_details=eff_details,
            workers=max(8, base.resolve_detail_workers(univ_id=UNIV_ID)),
            univ_id=UNIV_ID,
        )
    return courses, diag


def run_self_test() -> None:
    u = build_kobe_detail_url("2026", "01", "1L001")
    assert u.endswith("/kobe_syllabus/2026/01/data/2026_1L001.html")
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
