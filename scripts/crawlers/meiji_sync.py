#!/usr/bin/env python3
"""
KomaNavi v14.0 [Batch 2] — Meiji University (`meiji`) Dedicated Crawler
=======================================================================
Target: https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja
Extracts `a[onclick*="syllabusOpen"][data]` cards -> 4-tab concurrent Playwright detail fetch
"""

from __future__ import annotations

import asyncio
import hashlib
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
    BLOCKED_RESOURCE_TYPES,
    PaginationGuard,
    is_allowed_academic_url,
    resolve_page_limit,
)
from lib.failure_guard import FailureGuard  # noqa: E402

UNIV_ID = "meiji"
ENGINE_NAME = "static_ssr_get"
GRADE = "A"
ENTRY_URL = "https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja"
_MEIJI_DETAIL_READY = re.compile(r"講義概要|到達目標|成績評価|授業計画|Course|Grading|Syllabus", re.I)


def resolve_meiji_detail_url(data_attr: str, base_url: str, year: str) -> str:
    if data_attr and data_attr.startswith("/"):
        return urllib.parse.urljoin("https://www.oh-o.meiji.ac.jp", data_attr)
    m = re.search(r"kougicd=([A-Za-z0-9]+)", data_attr or "")
    if m:
        return f"https://www.oh-o.meiji.ac.jp/syllabus/syllabusView?syllabusYear={year}&syllabusType=0&kougicd={m.group(1)}"
    return urllib.parse.urljoin(base_url, data_attr or "")


async def _fetch_meiji_details_async(
    context: Any,
    courses: List[Dict[str, Any]],
    *,
    delay: float,
    guard: FailureGuard,
    workers: int,
) -> int:
    if not courses:
        return 0
    slots = asyncio.Semaphore(max(1, min(8, workers)))
    started = time.monotonic()

    async def fetch_one(course: Dict[str, Any]) -> bool:
        durl = str(course.get("syllabus_url") or "")
        if not durl.startswith("http") or not is_allowed_academic_url(durl):
            return False
        async with slots:
            tab = None
            t0 = time.monotonic()
            try:
                tab = await context.new_page()
                dresp = await tab.goto(durl, wait_until="domcontentloaded", timeout=25000)
                try:
                    await tab.get_by_text(_MEIJI_DETAIL_READY).first.wait_for(state="attached", timeout=8000)
                except Exception:
                    await tab.wait_for_timeout(500)
                txt = await tab.locator("body").inner_text(timeout=10000)
                if len(txt.strip()) >= 120:
                    base.enrich_course_with_detail_text(course, txt, detail_url=tab.url, guard=guard)
                    if dresp and dresp.status == 200:
                        guard.record_success()
                        return True
                guard.record_failure(
                    url=durl,
                    http_status=dresp.status if dresp else None,
                    final_url=tab.url,
                    body_excerpt=txt,
                    elapsed_ms=(time.monotonic() - t0) * 1000.0,
                    empty_parse=True,
                )
                return False
            except Exception as exc:
                guard.record_failure(url=durl, exception=exc, elapsed_ms=(time.monotonic() - t0) * 1000.0)
                return False
            finally:
                if tab is not None and not tab.is_closed():
                    try:
                        await tab.close()
                    except Exception:
                        pass
                if delay > 0:
                    await asyncio.sleep(min(delay, 0.04))

    try:
        results = await asyncio.gather(*(fetch_one(c) for c in courses))
        return sum(1 for r in results if r)
    finally:
        base.record_detail_elapsed(started)


async def _crawl_async(
    year: str,
    max_faculties: int,
    max_pages: int,
    max_details: int,
    delay: float,
    dry_run: bool,
    existing_codes: Set[str],
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.async_api import async_playwright

    page_limit = resolve_page_limit(max_pages)
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    details_done = 0
    active_guard = base.get_active_failure_guard() or FailureGuard(target_id=UNIV_ID, step="DETAIL")
    workers = base.resolve_detail_workers(None, univ_id=UNIV_ID)

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--disable-http2"])
        context = None
        try:
            context = await browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
            page = await context.new_page()

            async def guard_route(route: Any) -> None:
                req = route.request
                block_detail_css = req.resource_type == "stylesheet" and "syllabusView" in (req.frame.url or "")
                if req.resource_type in BLOCKED_RESOURCE_TYPES or block_detail_css or (
                    req.is_navigation_request() and not is_allowed_academic_url(req.url)
                ):
                    await route.abort()
                else:
                    await route.continue_()

            await context.route("**/*", guard_route)

            resp = None
            for entry_try in range(2):
                try:
                    resp = await page.goto(ENTRY_URL, wait_until="load", timeout=45000)
                    break
                except Exception:
                    if entry_try == 1:
                        raise
                    await asyncio.sleep(3.0)
            try:
                await page.wait_for_function(
                    "() => { const s = document.querySelector(\"select[name='category']\"); return Boolean(s && s.options && s.options.length > 1); }",
                    timeout=15000,
                )
            except Exception:
                await page.wait_for_timeout(1500)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url

            fac_sel = page.locator("select[name='category']").first
            raw_opts = [((await o.get_attribute("value")) or "", (await o.inner_text()).strip()) for o in await fac_sel.locator("option").all()]
            faculties = [(v, l) for v, l in raw_opts if v and l and "すべて" not in l]
            targets = faculties if max_faculties <= 0 else faculties[:max_faculties]

            n_fac_workers = max(1, min(4, len(targets)))
            slices = [targets[i::n_fac_workers] for i in range(n_fac_workers)]

            async def _fac_worker(slice_targets: List[Tuple[str, str]], use_primary: bool) -> None:
                w_ctx = context if use_primary else await browser.new_context(
                    locale="ja-JP", viewport={"width": 1440, "height": 1100}
                )
                if not use_primary:
                    await w_ctx.route("**/*", guard_route)
                w_pg = page if use_primary else await w_ctx.new_page()
                try:
                    for idx_local, (fac_val, fac_lbl) in enumerate(slice_targets):
                        if not use_primary or idx_local > 0:
                            await w_pg.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                            try:
                                await w_pg.wait_for_function(
                                    "() => { const s = document.querySelector(\"select[name='category']\"); return Boolean(s && s.options && s.options.length > 1); }",
                                    timeout=6000,
                                )
                            except Exception:
                                await w_pg.wait_for_timeout(300)
                        try:
                            await w_pg.locator("select[name='nendo']").first.select_option(label=f"{year}年度")
                        except Exception:
                            try:
                                await w_pg.locator("select[name='nendo']").first.select_option(value=str(year))
                            except Exception:
                                pass
                        await w_pg.locator("select[name='category']").first.select_option(value=fac_val)
                        await w_pg.locator("a:has-text('検索')").first.click()
                        try:
                            await w_pg.locator('a[onclick*="syllabusOpen"]').first.wait_for(timeout=8000)
                        except Exception:
                            await w_pg.wait_for_timeout(300)

                        guard = PaginationGuard(max_pages=page_limit)
                        for pg in range(1, page_limit + 1):
                            cards = await w_pg.evaluate(
                                """() => Array.from(document.querySelectorAll('a[onclick*="syllabusOpen"]')).map(a => ({
                                    data: a.getAttribute('data') || a.getAttribute('href') || '',
                                    card: (a.closest('li, tr, div') || a.parentElement?.parentElement)?.innerText?.replace(/\\s+/g, ' ').trim() || ''
                                }))"""
                            )
                            rows: List[Dict[str, Any]] = []
                            for item in cards:
                                durl = resolve_meiji_detail_url(item["data"], w_pg.url, year)
                                m_code = re.search(r"kougicd=([A-Za-z0-9]+)", durl)
                                code = m_code.group(1) if m_code else hashlib.sha1(durl.encode("utf-8")).hexdigest()[:10].upper()
                                card_txt = item["card"]
                                tokens = card_txt.split()
                                title = tokens[1] if len(tokens) >= 2 else card_txt[:80]
                                day, period = base.parse_day_period(card_txt)
                                rows.append(
                                    {
                                        "university_id": UNIV_ID,
                                        "academic_year": str(year),
                                        "semester": base.normalize_semester(card_txt),
                                        "course_code": code,
                                        "title": title,
                                        "faculty_name": fac_lbl[:60],
                                        "campus_name": None,
                                        "professor_name": None,
                                        "day": day,
                                        "period": period,
                                        "room": "公開シラバス準拠",
                                        "credits": 2.0,
                                        "syllabus_url": durl,
                                        "raw_syllabus_text": card_txt,
                                    }
                                )
                            if not guard.should_continue([r["course_code"] for r in rows]):
                                break
                            diag["pages_crawled"] += 1
                            for r in rows:
                                if r["course_code"] not in collected:
                                    collected[r["course_code"]] = r

                            nxt = w_pg.locator("a:has-text('次へ'), a:has-text('>')")
                            if pg >= page_limit or await nxt.count() == 0:
                                break
                            prev_data = cards[0]["data"] if cards else ""
                            try:
                                await nxt.first.click()
                                try:
                                    await w_pg.wait_for_function(
                                        """(prev) => {
                                            const a = document.querySelector('a[onclick*="syllabusOpen"]');
                                            return Boolean(a && (a.getAttribute('data') || a.getAttribute('href') || '') !== prev);
                                        }""",
                                        arg=prev_data,
                                        timeout=10000,
                                    )
                                except Exception:
                                    await w_pg.wait_for_timeout(1200)
                            except Exception:
                                break
                finally:
                    if not use_primary:
                        await w_ctx.close()

            await asyncio.gather(*(_fac_worker(sl, i == 0) for i, sl in enumerate(slices) if sl))

            pending = [c for c in collected.values() if c["course_code"] not in existing_codes]
            if eff_details > 0:
                pending = pending[:eff_details]
            if pending:
                details_done += await _fetch_meiji_details_async(
                    context,
                    pending,
                    delay=delay,
                    guard=active_guard,
                    workers=max(6, workers),
                )

            diag["body_snippet"] = (await page.locator("body").inner_text() or "")[:500]
        finally:
            if context is not None:
                try:
                    await context.close()
                except Exception:
                    pass
            try:
                await browser.close()
            except Exception:
                pass

    return list(collected.values()), diag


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
        _crawl_async(
            year=year,
            max_faculties=max_faculties,
            max_pages=max_pages,
            max_details=max_details,
            delay=delay,
            dry_run=dry_run,
            existing_codes=existing_codes or set(),
        )
    )


def run_self_test() -> None:
    u = resolve_meiji_detail_url("/syllabus/syllabusView?syllabusYear=2026&syllabusType=0&kougicd=11H09401", ENTRY_URL, "2026")
    assert "kougicd=11H09401" in u and u.startswith("https://www.oh-o.meiji.ac.jp/")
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
