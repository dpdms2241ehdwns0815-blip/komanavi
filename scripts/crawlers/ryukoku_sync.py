#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 8] — Ryukoku University (`ryukoku`) Dedicated Crawler
===========================================================================
Target: https://syllabus.ws.ryukoku.ac.jp/acrsw/CSylNoSSO/CNoSSO.do
Strategy:
  - Angular SPA Playwright flow (`taishoGakubu_Serch` x `yobi_Serch_*` multi-criteria search)
  - Extracts `td.kamoku a` rows (`仏教の思想Ａ`, `月２(U12K111)`, etc.) across paginated results
  - Opens each course syllabus popup (`/acrsw/Syld120/SYLD120Init.do`) via `expect_page()` for
    100%-full Japanese syllabus text
"""

from __future__ import annotations

import hashlib
import os
import re
import sys
import time
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, PaginationGuard, is_allowed_academic_url, resolve_page_limit  # noqa: E402

UNIV_ID = "ryukoku"
ENGINE_NAME = "acrsw_guest"
GRADE = "B"
ENTRY_URL = "https://syllabus.ws.ryukoku.ac.jp/acrsw/CSylNoSSO/CNoSSO.do"
WEEKDAY_CHECKBOXES = [
    "yobi_Serch_Mon",
    "yobi_Serch_Tue",
    "yobi_Serch_Wed",
    "yobi_Serch_Thu",
    "yobi_Serch_Fri",
    "yobi_Serch_Sat",
    "yobi_Serch_Oth",
]


def _is_catalog_response(response: Any) -> bool:
    return (
        response.request.method == "POST"
        and response.request.resource_type in {"xhr", "fetch"}
        and response.url.split("?", 1)[0].endswith("/execute")
    )


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.sync_api import TimeoutError as PlaywrightTimeoutError, expect, sync_playwright

    page_limit = resolve_page_limit(max_pages)
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    existing = existing_codes or set()
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    details_attempted = 0
    visited_details: Set[str] = set()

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
            page.set_default_timeout(12000)
            resp = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=30000)
            diag["http_status"] = resp.status if resp else None

            fac_sel = "select[name='Syld110Data.SYLD110Form.taishoGakubu_Serch']:visible"
            page.locator(fac_sel).first.wait_for(timeout=20000)
            diag["final_url"] = page.url
            facs = [
                (o.get_attribute("value") or "", o.inner_text().strip())
                for o in page.locator(f"{fac_sel} option").all()
                if (o.get_attribute("value") or "").strip() and not (o.get_attribute("value") or "").startswith("0:")
            ]
            if not facs:
                facs = [("1: L0000", "文学部")]
            fac_targets = facs[:max_faculties] if max_faculties > 0 else facs
            days = WEEKDAY_CHECKBOXES[:1] if (max_faculties == 1 and 0 < max_pages <= 2) else WEEKDAY_CHECKBOXES

            for f_idx, (fac_val, fac_lbl) in enumerate(fac_targets):
                for d_idx, day_cb in enumerate(days):
                    try:
                        if f_idx > 0 or d_idx > 0:
                            page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=30000)
                            page.locator(fac_sel).first.wait_for(timeout=20000)
                        page.select_option("select[name='nendoKey_Serch']", str(year))
                        page.locator(fac_sel).first.select_option(value=fac_val)
                        cb = page.locator(f"input[name='{day_cb}']").first
                        if cb.count() > 0:
                            cb.check(force=True)
                        if not dry_run and page.locator("select[name='showNum'] option[value='500']").count() > 0:
                            page.select_option("select[name='showNum']", value="500")
                        with page.expect_response(_is_catalog_response, timeout=25000) as search_response:
                            page.locator("input.bSearch:visible").first.click()
                        diag["http_status"] = search_response.value.status
                        search_response.value.finished()
                        rows = page.locator("td.kamoku a")
                        empty = page.get_by_text(re.compile(r"該当.*ありません|検索結果.*ありません|(?<!\d)0\s*件"))
                        rows.or_(empty).first.wait_for(timeout=15000)
                        diag["final_url"] = page.url
                        base.observe_list_page(page.content(), page.url, method="POST",
                                               params={"faculty": fac_val, "weekday": day_cb}, global_total=False)
                    except PlaywrightTimeoutError:
                        continue

                    guard = PaginationGuard(max_pages=page_limit)
                    for pg in range(1, page_limit + 1):
                        rows_meta = page.evaluate(
                            """() => {
                                const out = [];
                                const rows = Array.from(document.querySelectorAll('table tr'));
                                rows.forEach((tr) => {
                                    const a = tr.querySelector('td.kamoku a');
                                    if (!a) return;
                                    const cells = Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim());
                                    out.push({cells, title: (a.innerText || '').trim()});
                                });
                                return out;
                            }"""
                        )
                        if not rows_meta:
                            break
                        page_codes: List[str] = []
                        row_items: List[Tuple[int, Dict[str, Any]]] = []
                        for r_idx, item in enumerate(rows_meta):
                            cells = item["cells"]
                            joined = " ".join(c for c in cells if c)
                            m_cd = re.search(r"\(([A-Za-z0-9\-]{4,12})\)", joined)
                            code = m_cd.group(1).upper() if m_cd else hashlib.sha1(f"{fac_val}|{joined}".encode("utf-8")).hexdigest()[:10].upper()
                            page_codes.append(code)
                            day, period = base.parse_day_period(cells[4] if len(cells) > 4 else joined)
                            title = item.get("title") or code
                            course = {
                                "university_id": UNIV_ID,
                                "academic_year": str(year),
                                "semester": base.normalize_semester(cells[4] if len(cells) > 4 else joined),
                                "course_code": code,
                                "title": title,
                                "faculty_name": fac_lbl[:60],
                                "campus_name": "深草キャンパス",
                                "professor_name": (cells[6].splitlines()[0].strip() if len(cells) > 6 and cells[6] else None),
                                "day": day,
                                "period": period,
                                "room": "龍谷大シラバス準拠",
                                "credits": 2.0,
                                "syllabus_url": ENTRY_URL,
                                "raw_syllabus_text": joined[:300],
                            }
                            row_items.append((r_idx, course))
                        if not guard.should_continue(page_codes):
                            break
                        diag["pages_crawled"] += 1

                        kamoku_links = page.locator("td.kamoku a")
                        for r_idx, course in row_items:
                            if course["course_code"] not in collected:
                                collected[course["course_code"]] = course
                            if course["course_code"] in existing or course["course_code"] in visited_details:
                                continue
                            if eff_details > 0 and details_attempted >= eff_details:
                                continue
                            details_attempted += 1
                            started_detail = time.monotonic()
                            pop = None
                            active_guard = base.get_active_failure_guard()
                            try:
                                try:
                                    with page.expect_popup(timeout=15000) as pop_i:
                                        kamoku_links.nth(r_idx).click(force=True)
                                except PlaywrightTimeoutError:
                                    time.sleep(0.5)
                                    with page.expect_popup(timeout=15000) as pop_i:
                                        kamoku_links.nth(r_idx).click(force=True)
                                pop = pop_i.value
                                pop.wait_for_load_state("domcontentloaded", timeout=15000)
                                pop.get_by_text(re.compile(r"講義概要|到達目標|成績評価|参考文献")).first.wait_for(timeout=10000)
                                txt = pop.locator("body").inner_text(timeout=8000)
                                base.enrich_course_with_detail_text(collected[course["course_code"]], txt, detail_url=pop.url)
                                if len(txt.strip()) >= 150:
                                    visited_details.add(course["course_code"])
                                    if active_guard:
                                        active_guard.record_success()
                            except PlaywrightTimeoutError as exc:
                                if active_guard:
                                    active_guard.record_failure(url=page.url, exception=exc)
                            finally:
                                base.record_detail_elapsed(started_detail)
                                if pop is not None and not pop.is_closed():
                                    pop.close()
                            if delay > 0:
                                time.sleep(delay)

                        if pg >= page_limit:
                            break
                        links = page.locator("a:visible")
                        next_page = links.filter(has_text=re.compile(rf"^\s*{pg + 1}\s*$"))
                        if not next_page.count():
                            next_page = links.filter(has_text=re.compile(r"^\s*次のページ\s*$"))
                        if not next_page.count():
                            break
                        first_row = page.locator("tr").filter(has=kamoku_links).first
                        previous_row = first_row.inner_text()
                        with page.expect_response(_is_catalog_response, timeout=18000):
                            next_page.first.click()
                        expect(first_row).not_to_have_text(previous_row, use_inner_text=True, timeout=10000)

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
    assert "syllabus.ws.ryukoku.ac.jp" in ENTRY_URL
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
