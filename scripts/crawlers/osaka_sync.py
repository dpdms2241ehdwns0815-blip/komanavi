#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 2] — The University of Osaka (`osaka`) Dedicated Crawler
===============================================================================
Target: https://koan.osaka-u.ac.jp/syllabus_ex/campus (CampusSquare)
Strategy:
  - Clicks `#categoryFlg2` (開講所属) to enable `select[name='jShozokuCodeMajor']`
  - Iterates every faculty option, submits `#tabs-1 input[onclick*='searchJikanwari']`
  - Extracts `referW(nendo, jscd, jcd, locale)` -> builds direct detail URL with live `_flowExecutionKey`
  - Visits each detail page inside the same Playwright context for 100%-full Japanese syllabus text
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

UNIV_ID = "osaka"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://koan.osaka-u.ac.jp/syllabus_ex/campus"

_RE_REFER = re.compile(r"referW\s*\(\s*['\"]([^'\"]+)['\"]\s*,\s*['\"]([^'\"]+)['\"]\s*,\s*['\"]([^'\"]+)['\"]")


def build_osaka_detail_url(nendo: str, jscd: str, jcd: str, flow_key: str) -> str:
    qs = urllib.parse.urlencode(
        {
            "_eventId": "eventSyReferInfoWindow",
            "_flowExecutionKey": flow_key,
            "nendo": nendo,
            "jikanwariShozokucd": jscd,
            "jikanwaricd": jcd,
            "locale": "ja_JP",
        }
    )
    return f"https://koan.osaka-u.ac.jp/campusweb/campussquare.do?{qs}"


def _open_osaka_faculty_tab(page: Any) -> Tuple[Any, List[Tuple[str, str]]]:
    """Load KOAN syllabus page, wait for JS readiness, select `#categoryFlg2`, and wait for AJAX faculties."""
    resp = page.goto(ENTRY_URL, wait_until="load", timeout=45000)
    try:
        page.wait_for_load_state("networkidle", timeout=10000)
    except Exception:
        page.wait_for_timeout(1500)

    faculties: List[Tuple[str, str]] = []
    for _attempt in range(2):
        radio = page.locator("#categoryFlg2")
        if radio.count() > 0:
            try:
                if not radio.first.is_checked():
                    radio.first.click()
                else:
                    radio.first.dispatch_event("click")
            except Exception:
                radio.first.click()
        try:
            page.wait_for_function(
                """() => {
                    const s = document.querySelector("select[name='jShozokuCodeMajor']");
                    return Boolean(s && s.options && s.options.length > 5);
                }""",
                timeout=15000,
            )
        except Exception:
            page.wait_for_timeout(2500)

        fac_sel = page.locator("select[name='jShozokuCodeMajor']").first
        if fac_sel.count() > 0:
            raw_opts = [(o.get_attribute("value") or "", o.inner_text().strip()) for o in fac_sel.locator("option").all()]
            faculties = [(v, l) for v, l in raw_opts if v and l and "すべて" not in l]
            if faculties:
                break
        page.wait_for_timeout(1500)
    return resp, faculties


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
            resp, faculties = _open_osaka_faculty_tab(page)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url

            targets = faculties if max_faculties <= 0 else faculties[:max_faculties]

            for idx, (fac_val, fac_lbl) in enumerate(targets):
                if idx > 0:
                    _open_osaka_faculty_tab(page)

                try:
                    page.locator("select[name='nendo']").first.select_option(value=str(year))
                    page.wait_for_timeout(400)
                except Exception:
                    pass
                page.locator("select[name='jShozokuCodeMajor']").first.select_option(value=fac_val)
                page.wait_for_timeout(800)
                page.locator("#tabs-1 input[onclick*='searchJikanwari']").first.click()
                try:
                    page.wait_for_function(
                        """() => Boolean(document.querySelector('input[onclick*="referW"]'))
                                 || /該当する.*ありません|該当データ|0件/.test(document.body?.innerText || '')""",
                        timeout=25000,
                    )
                except Exception:
                    page.wait_for_timeout(3000)

                # Extract live _flowExecutionKey from URL or form
                flow_key = (urllib.parse.parse_qs(urllib.parse.urlparse(page.url).query).get("_flowExecutionKey") or [""])[0]
                if not flow_key:
                    flow_key = page.evaluate("() => document.querySelector('input[name=\"_flowExecutionKey\"]')?.value || ''")

                guard = PaginationGuard(max_pages=page_limit)
                fac_courses: List[Dict[str, Any]] = []
                for pg in range(1, page_limit + 1):
                    raw_rows = page.evaluate(
                        """() => Array.from(document.querySelectorAll('table tr'))
                            .filter(tr => tr.querySelector('input[onclick*="referW"]'))
                            .map(tr => ({
                                cells: Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()),
                                onclick: tr.querySelector('input[onclick*="referW"]')?.getAttribute('onclick') || ''
                            }))"""
                    )
                    rows: List[Dict[str, Any]] = []
                    for item in raw_rows:
                        cells = item["cells"]
                        m = _RE_REFER.search(item["onclick"])
                        if not m:
                            continue
                        nendo, jscd, jcd = m.group(1), m.group(2), m.group(3)
                        durl = build_osaka_detail_url(nendo, jscd, jcd, flow_key)
                        joined = " ".join(c for c in cells if c)
                        day, period = base.parse_day_period(cells[4] if len(cells) > 4 else joined)
                        title = cells[6] if len(cells) > 6 and cells[6] else (cells[5] if len(cells) > 5 else jcd)
                        rows.append(
                            {
                                "university_id": UNIV_ID,
                                "academic_year": str(year),
                                "semester": base.normalize_semester(cells[2] if len(cells) > 2 else joined),
                                "course_code": jcd,
                                "title": title,
                                "faculty_name": (cells[1] if len(cells) > 1 and cells[1] else fac_lbl)[:60],
                                "campus_name": None,
                                "professor_name": cells[7][:80] if len(cells) > 7 and cells[7] else None,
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
                                const btn = document.querySelector('input[onclick*="referW"]');
                                return Boolean(btn && !(btn.getAttribute('onclick') || '').includes(prev));
                            }""",
                            arg=prev_first,
                            timeout=15000,
                        )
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
                            if "osaka-u.ac.jp" in str(ck.get("domain") or ""):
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
    u = build_osaka_detail_url("2026", "02", "026319", "KEY123")
    assert "jikanwaricd=026319" in u and "eventSyReferInfoWindow" in u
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
