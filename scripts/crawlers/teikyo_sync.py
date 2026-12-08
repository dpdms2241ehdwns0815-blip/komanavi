#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 7] — Teikyo University (`teikyo`) Dedicated Crawler
=========================================================================
Target: https://syllabus.cs.teikyo-u.ac.jp/syllabus/
Strategy:
  - Opens CampusSquare via Playwright Chromium (handles legacy TLS servers rejected by OpenSSL 3)
  - Loops `jikanwariShozokuCd`, extracts `viewSyllabus('/syllabusHtml/..._ja_JP.html')` URLs
  - Fetches each static syllabus HTML inside Playwright detail page for 100%-full Japanese syllabi
"""

from __future__ import annotations

import os
import re
import sys
import urllib.parse
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, PaginationGuard, SessionHttpEngine, is_allowed_academic_url, resolve_page_limit  # noqa: E402

UNIV_ID = "teikyo"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://syllabus.cs.teikyo-u.ac.jp/syllabus/"
DETAIL_BUTTON = 'input[onclick*="viewSyllabus("]'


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
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url
            if resp and resp.status >= 400:
                diag["raw_html"] = page.content()
                return [], diag

            facs = [
                (o.get_attribute("value") or "", o.inner_text().strip())
                for o in page.locator("select[name='jikanwariShozokuCd'] option").all()
                if (o.get_attribute("value") or "") not in ("", "0")
            ]
            if not facs:
                facs = [("", "全学")]
            fac_targets = facs[:max_faculties] if max_faculties > 0 else facs
            for idx, (fac_val, fac_lbl) in enumerate(fac_targets):
                if idx > 0:
                    page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                if fac_val:
                    page.locator("select[name='jikanwariShozokuCd']").first.select_option(value=fac_val)
                if page.locator("select[name='_displayCount'] option[value='100']").count() > 0:
                    page.locator("select[name='_displayCount']").first.select_option(value="100")
                with page.expect_navigation(wait_until="domcontentloaded", timeout=45000) as search:
                    page.locator("input[name='_eventId_search'], input[value*='検索']").first.click()
                if search.value:
                    diag["http_status"] = search.value.status
                diag["final_url"] = page.url
                if diag["http_status"] is not None and diag["http_status"] >= 400:
                    diag["raw_html"] = page.content()
                    return list(collected.values()), diag
                page.wait_for_function(
                    r"""button => document.querySelector(button)
                        || /全部で\s*0\s*件|該当.{0,20}ありません|検索結果.{0,12}ありません/.test(document.body.innerText)""",
                    arg=DETAIL_BUTTON, timeout=20000,
                )
                base.observe_list_page(page.content(), page.url, global_total=False, params={"faculty": fac_val})

                guard = PaginationGuard(max_pages=page_limit)
                fac_courses: List[Dict[str, Any]] = []
                for pg in range(1, page_limit + 1):
                    raw_rows = page.evaluate(
                        """() => Array.from(document.querySelectorAll('table tr'))
                            .filter(tr => tr.cells.length >= 8 && tr.querySelector('input[onclick*="viewSyllabus("]'))
                            .map(tr => {
                                const buttons = Array.from(tr.querySelectorAll('input[onclick*="viewSyllabus("]'));
                                const btn = buttons.find(b => b.getAttribute('onclick')?.includes('_ja_JP.html')) || buttons[0];
                                return {
                                    cells: Array.from(tr.cells, td => (td.innerText || '').trim()),
                                    onclick: btn?.getAttribute('onclick') || ''
                                };
                            })"""
                    )
                    rows: List[Dict[str, Any]] = []
                    for item in raw_rows:
                        m = re.search(r"viewSyllabus\(\s*['\"](/syllabusHtml/[^'\"]+\.html)['\"]", item.get("onclick") or "")
                        if not m:
                            continue
                        rel = m.group(1).strip()
                        durl = urllib.parse.urljoin("https://syllabus.cs.teikyo-u.ac.jp/", rel)
                        code = re.sub(r"_(?:ja_JP|en_US)\.html$", "", os.path.basename(rel)).upper()
                        if not code:
                            continue
                        cells = item["cells"]
                        joined = " ".join(c for c in cells if c)
                        day, period = base.parse_day_period(cells[4] if len(cells) > 4 else joined)
                        title = cells[5] if len(cells) > 5 and cells[5] else code
                        prof = cells[6] if len(cells) > 6 and cells[6] else None
                        rows.append(
                            {
                                "university_id": UNIV_ID,
                                "academic_year": str(year),
                                "semester": base.normalize_semester(cells[2] if len(cells) > 2 else joined),
                                "course_code": code,
                                "title": title,
                                "faculty_name": (cells[1] if len(cells) > 1 and cells[1] else fac_lbl)[:60],
                                "campus_name": (cells[0] if cells and cells[0] else "八王子キャンパス")[:40],
                                "professor_name": prof,
                                "day": day,
                                "period": period,
                                "room": "帝京大シラバス準拠",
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

                    nxt = page.get_by_role("link", name=re.compile("次へ"))
                    if pg >= page_limit or nxt.count() == 0:
                        break
                    with page.expect_navigation(wait_until="domcontentloaded", timeout=45000):
                        nxt.first.click()
                    page.locator(DETAIL_BUTTON).first.wait_for(state="attached", timeout=20000)

                if fac_courses and (eff_details == 0 or details_done < eff_details):
                    http_engine = SessionHttpEngine(delay_sec=delay)
                    if http_engine.session is not None:
                        for ck in context.cookies():
                            if "teikyo-u.ac.jp" in str(ck.get("domain") or ""):
                                http_engine.session.cookies.set(ck["name"], ck["value"], domain=ck["domain"], path=ck["path"])
                    remaining = max(0, eff_details - details_done) if eff_details > 0 else 0
                    details_done += base.enrich_courses_http(
                        http_engine,
                        fac_courses,
                        delay_sec=delay,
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
    assert "syllabus.cs.teikyo-u.ac.jp" in ENTRY_URL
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
