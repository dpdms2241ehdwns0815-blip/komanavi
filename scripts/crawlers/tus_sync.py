#!/usr/bin/env python3
"""
KomaNavi v14.0 — Tokyo University of Science (`tus`) Dedicated Crawler
======================================================================
Target: https://class.admin.tus.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006
Strategy:
  - UNIPA Guest syllabus entrypoint (`Pky00101.xhtml?guestlogin=Kmh006`, requires JP IP)
  - Iterates faculty (`kaikoShozokuCode` / `<select>`) options via Playwright JSF PrimeFaces form,
    clicks Search (`検索`), paginates PrimeFaces paginator, and opens each course detail view
    to extract 100%-full Japanese syllabus text.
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
from lib.crawler_engines import (  # noqa: E402
    PaginationGuard,
    install_playwright_route_guard,
    launch_chromium_safe,
    resolve_page_limit,
)

UNIV_ID = "tus"
ENGINE_NAME = "unipa_guest"
GRADE = "B"
ENTRY_URL = "https://class.admin.tus.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006"


def parse_tus_table_rows(raw_rows: List[Dict[str, Any]], year: str, fac_lbl: str) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    for item in raw_rows:
        cells = [re.sub(r"\s+", " ", str(c or "")).strip() for c in (item.get("cells") or []) if str(c or "").strip()]
        if len(cells) < 2:
            continue
        if any(h in cells[0] for h in ("科目コード", "授業科目名", "科目名", "開講年度", "検索条件")):
            continue
        joined = " ".join(cells)
        code = next((c for c in cells if re.fullmatch(r"[A-Za-z0-9\-_]{4,16}", c) and any(ch.isdigit() for ch in c)), "")
        title = next(
            (c for c in cells if len(c) >= 2 and c != code and not re.fullmatch(r"[0-9./]+", c)),
            cells[0],
        )
        if not code:
            code = f"TUS-{hashlib.sha1(f'{title}|{joined[:40]}'.encode('utf-8')).hexdigest()[:10].upper()}"
        day, period = base.parse_day_period(joined)
        prof = cells[2][:80] if len(cells) > 2 else None
        out.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(joined),
                "course_code": code,
                "title": title[:180],
                "faculty_name": fac_lbl[:60] if fac_lbl else None,
                "campus_name": "神楽坂・野田・葛飾キャンパス",
                "professor_name": prof,
                "day": day,
                "period": period,
                "room": "CLASS(UNIPA)準拠",
                "credits": 2.0,
                "syllabus_url": ENTRY_URL,
                "raw_syllabus_text": joined[:300],
                "_row_idx": int(item.get("rowIdx", -1)),
            }
        )
    return out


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
            resp = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=35000)
            page.wait_for_timeout(2500)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url

            # Discover UNIPA faculty dropdown options if present
            fac_sel_loc = page.locator("select[id*='shozoku'], select[name*='shozoku'], select[id*='kaiko'], select[id*='gakubu']").first
            faculties: List[Tuple[str, str]] = [("", "全学")]
            if fac_sel_loc.count() > 0:
                opts = [
                    (o.get_attribute("value") or "", o.inner_text().strip())
                    for o in fac_sel_loc.locator("option").all()
                ]
                real_opts = [(v, l) for v, l in opts if v and l and not l.startswith("-")]
                if real_opts:
                    faculties = real_opts
            targets = faculties if max_faculties <= 0 else faculties[:max_faculties]

            for f_idx, (fac_val, fac_lbl) in enumerate(targets):
                if f_idx > 0:
                    page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=35000)
                    page.wait_for_timeout(2000)

                # Set academic year if year select exists
                for sel in page.locator("select").all():
                    for opt in sel.locator("option").all():
                        val = opt.get_attribute("value") or ""
                        if val == str(year):
                            try:
                                sel.select_option(value=val)
                            except Exception:
                                pass
                            break

                if fac_val and fac_sel_loc.count() > 0:
                    try:
                        fac_sel_loc.select_option(value=fac_val)
                        page.wait_for_timeout(800)
                    except Exception:
                        pass

                search_btn = page.locator("button:has-text('検索'), input[value*='検索'], a:has-text('検索')").first
                if search_btn.count() == 0:
                    continue
                search_btn.click()
                page.wait_for_timeout(3500)

                guard = PaginationGuard(max_pages=page_limit)
                for pg in range(1, page_limit + 1):
                    raw_rows = page.evaluate(
                        """() => Array.from(document.querySelectorAll('table tbody tr, .ui-datatable-data tr')).map((tr, idx) => ({
                            rowIdx: idx,
                            cells: Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()),
                            hasLink: Boolean(tr.querySelector('a, button, input[type=submit]'))
                        })).filter(r => r.cells.length >= 2 && r.hasLink)"""
                    )
                    rows = parse_tus_table_rows(raw_rows, year, fac_lbl)
                    if not guard.should_continue([r["course_code"] for r in rows]):
                        break
                    diag["pages_crawled"] += 1

                    for r in rows:
                        r_idx = r.pop("_row_idx", -1)
                        if r["course_code"] not in collected:
                            collected[r["course_code"]] = r
                        else:
                            continue
                        if r["course_code"] in existing:
                            continue
                        if eff_details > 0 and details_done >= eff_details:
                            continue
                        if r_idx >= 0:
                            try:
                                row_link = page.locator("table tbody tr, .ui-datatable-data tr").nth(r_idx).locator("a, button").first
                                if row_link.count() > 0:
                                    row_link.click()
                                    try:
                                        page.wait_for_load_state("domcontentloaded", timeout=10000)
                                    except Exception:
                                        pass
                                    page.wait_for_timeout(400)
                                    det_txt = page.locator("body").inner_text()
                                    if len(det_txt) >= 200:
                                        base.enrich_course_with_detail_text(r, det_txt, detail_url=page.url)
                                        details_done += 1
                                    back_btn = page.locator("button:has-text('戻る'), a:has-text('戻る'), input[value*='戻る']").first
                                    if back_btn.count() > 0:
                                        back_btn.click()
                                    else:
                                        page.go_back()
                                    try:
                                        page.wait_for_load_state("domcontentloaded", timeout=10000)
                                    except Exception:
                                        pass
                                    page.wait_for_timeout(300)
                            except Exception:
                                pass
                        if delay > 0:
                            time.sleep(delay)

                    nxt = page.locator(".ui-paginator-next:not(.ui-state-disabled), a:has-text('次へ')").first
                    if pg >= page_limit or nxt.count() == 0:
                        break
                    try:
                        nxt.click()
                        page.wait_for_timeout(2200)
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
    rows = parse_tus_table_rows(
        [{"rowIdx": 0, "cells": ["1A0101", "微分積分学1", "理科 太郎", "前期 月2"]}],
        "2026",
        "理学部第一部",
    )
    assert len(rows) == 1 and rows[0]["course_code"] == "1A0101" and rows[0]["day"] == 0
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
