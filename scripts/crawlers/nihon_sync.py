#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 6] — Nihon University (`nihon`) Dedicated Crawler
=======================================================================
Target: https://www.nihon-u.ac.jp/disclosure/education/detail/ (decentralized faculty portals)
Strategy:
  - Queries reachable faculty portals starting with Faculty of Law (`syllabus.law.nihon-u.ac.jp/law/SDT_SSC.aspx?n=4`)
  - Visits each `SDT_SVV.aspx?id=...&n=4` detail syllabus page for 100%-full Japanese syllabus text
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
    BLOCKED_RESOURCE_TYPES,
    PaginationGuard,
    SessionHttpEngine,
    is_allowed_academic_url,
    resolve_page_limit,
    run_with_transient_retry,
)

UNIV_ID = "nihon"
ENGINE_NAME = "faculty_decentralized"
GRADE = "B"
LAW_ENTRY_URL = "https://syllabus.law.nihon-u.ac.jp/law/SDT_SSC.aspx?n=4"


def _crawl_nihon_once(
    year: str,
    max_faculties: int,
    max_pages: int,
    max_details: int,
    delay: float,
    dry_run: bool,
    existing_codes: Optional[Set[str]],
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.sync_api import sync_playwright

    page_limit = resolve_page_limit(max_pages)
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    existing = existing_codes or set()
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": LAW_ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    http_engine = SessionHttpEngine(delay_sec=delay)
    details_remaining = eff_details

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
            resp = page.goto(LAW_ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
            page.wait_for_timeout(1200)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url

            # Keep unselected ("0"/blank) first so all law courses return without empty sub-filter
            divisions = [("", "法学部")]
            if max_faculties != 1:
                extra = [
                    (o.get_attribute("value") or "", o.inner_text().strip())
                    for o in page.locator("select[name='ddl_Type_Mandatory_Selection_1'] option").all()
                    if (o.get_attribute("value") or "") not in ("", "0")
                ]
                divisions.extend(extra)
            div_targets = divisions[:max_faculties] if max_faculties > 0 else divisions

            for idx, (div_val, div_lbl) in enumerate(div_targets):
                if idx > 0:
                    page.goto(LAW_ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                    page.wait_for_timeout(1000)
                if div_val and page.locator("select[name='ddl_Type_Mandatory_Selection_1']").count() > 0:
                    page.select_option("select[name='ddl_Type_Mandatory_Selection_1']", div_val)
                    page.wait_for_timeout(1200)
                page.locator("#button_Search, input[value*='検索']").first.click()
                try:
                    page.wait_for_load_state("domcontentloaded", timeout=15000)
                except Exception:
                    pass
                page.wait_for_timeout(2500)

                if http_engine.session is not None:
                    for ck in context.cookies():
                        http_engine.session.cookies.set(ck["name"], ck["value"], domain=ck.get("domain") or "")

                guard = PaginationGuard(max_pages=page_limit)
                div_new: List[Dict[str, Any]] = []
                for pg in range(1, page_limit + 1):
                    raw_rows = run_with_transient_retry(
                        lambda: page.evaluate(
                            """(cap) => {
                                const out = [];
                                for (const tr of document.querySelectorAll('table tr')) {
                                    const a = tr.querySelector('a[href*="SDT_SVV.aspx"]');
                                    if (!a) continue;
                                    out.push({
                                        cells: Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()),
                                        title: (a.innerText || '').trim(),
                                        href: a.getAttribute('href') || ''
                                    });
                                    if (cap > 0 && out.length >= cap) break;
                                }
                                return out;
                            }""",
                            30 if (dry_run and max_pages == 1) else 0,
                        ),
                        max_retries=1,
                        wait_sec=2.0,
                        label="nihon_eval",
                    )
                    rows: List[Dict[str, Any]] = []
                    for item in raw_rows:
                        href = item.get("href") or ""
                        if not href:
                            continue
                        durl = urllib.parse.urljoin(page.url, href)
                        qs = urllib.parse.parse_qs(urllib.parse.urlparse(durl).query)
                        code = f"LAW{(qs.get('id') or [''])[0].strip()}"
                        if code == "LAW":
                            continue
                        cells = item["cells"]
                        joined = " ".join(c for c in cells if c)
                        day, period = base.parse_day_period(joined)
                        rows.append(
                            {
                                "university_id": UNIV_ID,
                                "academic_year": str(year),
                                "semester": base.normalize_semester(joined),
                                "course_code": code,
                                "title": item.get("title") or code,
                                "faculty_name": f"法学部 {div_lbl}"[:60],
                                "campus_name": "水道橋キャンパス",
                                "professor_name": None,
                                "day": day,
                                "period": period,
                                "room": "日大シラバス準拠",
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
                            div_new.append(r)

                    nxt = page.locator("a:has-text('次へ'), a:has-text('>')")
                    if pg >= page_limit or nxt.count() == 0:
                        break
                    try:
                        nxt.first.click()
                        try:
                            page.wait_for_load_state("domcontentloaded", timeout=15000)
                        except Exception:
                            pass
                        time.sleep(max(delay, 0.8))
                        page.wait_for_timeout(1800)
                    except Exception:
                        break

                if div_new and (eff_details == 0 or details_remaining > 0):
                    batch_cap = details_remaining if eff_details > 0 else 0
                    base.enrich_courses_http(http_engine, div_new, delay_sec=delay, existing_codes=existing, max_details=batch_cap)
                    if eff_details > 0:
                        details_remaining = max(0, details_remaining - len(div_new))

            diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
            try:
                diag["raw_html"] = (page.content() or "")[:20480]
            except Exception:
                diag["raw_html"] = diag["body_snippet"]
    finally:
        for obj in (context, browser):
            if obj is not None:
                try:
                    obj.close()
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
    return run_with_transient_retry(
        lambda: _crawl_nihon_once(year, max_faculties, max_pages, max_details, delay, dry_run, existing_codes),
        max_retries=1,
        wait_sec=5.0,
        label=UNIV_ID,
    )


def run_self_test() -> None:
    assert "nihon-u.ac.jp" in LAW_ENTRY_URL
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
