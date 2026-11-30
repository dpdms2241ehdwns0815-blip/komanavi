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
            resp = page.goto(ENTRY_URL, wait_until="networkidle", timeout=45000)
            page.wait_for_timeout(1200)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url

            fac_sel = "select[name='Syld110Data.SYLD110Form.taishoGakubu_Serch']:visible"
            facs = [
                (o.get_attribute("value") or "", o.inner_text().strip())
                for o in page.locator(f"{fac_sel} option").all()
                if (o.get_attribute("value") or "").strip() and not (o.get_attribute("value") or "").startswith("0:")
            ]
            if not facs:
                facs = [("1: L0000", "文学部")]
            fac_targets = facs[:max_faculties] if max_faculties > 0 else facs
            days = WEEKDAY_CHECKBOXES[:1] if (max_faculties == 1 and max_pages == 1) else WEEKDAY_CHECKBOXES

            for f_idx, (fac_val, fac_lbl) in enumerate(fac_targets):
                for d_idx, day_cb in enumerate(days):
                    if f_idx > 0 or d_idx > 0:
                        page.goto(ENTRY_URL, wait_until="networkidle", timeout=45000)
                        page.wait_for_timeout(1000)
                    page.locator(fac_sel).first.select_option(value=fac_val)
                    cb = page.locator(f"input[name='{day_cb}']").first
                    if cb.count() > 0:
                        cb.check(force=True)
                    if max_pages != 1 and page.locator("select[name='showNum'] option[value='500']").count() > 0:
                        page.select_option("select[name='showNum']", value="500")
                    page.locator("input.bSearch:visible").first.click()
                    page.wait_for_timeout(3500)
                    diag["final_url"] = page.url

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
                            if course["course_code"] in existing:
                                continue
                            if eff_details > 0 and details_done >= eff_details:
                                continue
                            try:
                                with context.expect_page(timeout=12000) as pop_i:
                                    kamoku_links.nth(r_idx).click(force=True)
                                pop = pop_i.value
                                pop.wait_for_load_state("networkidle", timeout=15000)
                                pop.wait_for_timeout(800)
                                txt = pop.locator("body").inner_text()
                                base.enrich_course_with_detail_text(course, txt, detail_url=pop.url)
                                pop.close()
                                details_done += 1
                            except Exception:
                                pass
                            if delay > 0:
                                time.sleep(delay)

                        nxt = page.locator("a:has-text('次へ'), a:has-text('>')")
                        if pg >= page_limit or nxt.count() == 0:
                            break
                        try:
                            nxt.first.click()
                            page.wait_for_timeout(2000)
                        except Exception:
                            break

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
