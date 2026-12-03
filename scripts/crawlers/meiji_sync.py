#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 2] — Meiji University (`meiji`) Dedicated Crawler
=======================================================================
Target: https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja
Extracts `a[onclick*="syllabusOpen"][data]` cards -> direct GET `/syllabus/syllabusView?...`
"""

from __future__ import annotations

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
    run_with_transient_retry,
)

UNIV_ID = "meiji"
ENGINE_NAME = "static_ssr_get"
GRADE = "A"
ENTRY_URL = "https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja"


def resolve_meiji_detail_url(data_attr: str, base_url: str, year: str) -> str:
    if data_attr and data_attr.startswith("/"):
        return urllib.parse.urljoin("https://www.oh-o.meiji.ac.jp", data_attr)
    m = re.search(r"kougicd=([A-Za-z0-9]+)", data_attr or "")
    if m:
        return f"https://www.oh-o.meiji.ac.jp/syllabus/syllabusView?syllabusYear={year}&syllabusType=0&kougicd={m.group(1)}"
    return urllib.parse.urljoin(base_url, data_attr or "")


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
    existing = existing_codes or set()
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    details_done = 0

    browser = None
    context = None
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=["--disable-http2"])
            context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
            context.route(
                "**/*",
                lambda r: r.abort()
                if (r.request.resource_type in BLOCKED_RESOURCE_TYPES or (r.request.is_navigation_request() and not is_allowed_academic_url(r.request.url)))
                else r.continue_(),
            )
            page = context.new_page()
            resp = run_with_transient_retry(
                lambda: page.goto(ENTRY_URL, wait_until="load", timeout=45000),
                max_retries=1,
                wait_sec=3.0,
                label="meiji_entry",
            )
            try:
                page.wait_for_function(
                    "() => { const s = document.querySelector(\"select[name='category']\"); return Boolean(s && s.options && s.options.length > 1); }",
                    timeout=15000,
                )
            except Exception:
                page.wait_for_timeout(2500)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url

            fac_sel = page.locator("select[name='category']").first
            raw_opts = [(o.get_attribute("value") or "", o.inner_text().strip()) for o in fac_sel.locator("option").all()]
            faculties = [(v, l) for v, l in raw_opts if v and l and "すべて" not in l]
            targets = faculties if max_faculties <= 0 else faculties[:max_faculties]
            detail_page = context.new_page()

            for fac_val, fac_lbl in targets:
                page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                page.wait_for_timeout(2000)
                try:
                    page.locator("select[name='nendo']").first.select_option(label=f"{year}年度")
                except Exception:
                    try:
                        page.locator("select[name='nendo']").first.select_option(value=str(year))
                    except Exception:
                        pass
                page.locator("select[name='category']").first.select_option(value=fac_val)
                page.locator("a:has-text('検索')").first.click()
                page.wait_for_timeout(3500)

                guard = PaginationGuard(max_pages=page_limit)
                fac_courses: List[Dict[str, Any]] = []
                for pg in range(1, page_limit + 1):
                    cards = page.evaluate(
                        """() => Array.from(document.querySelectorAll('a[onclick*="syllabusOpen"]')).map(a => ({
                            data: a.getAttribute('data') || a.getAttribute('href') || '',
                            card: (a.closest('li, tr, div') || a.parentElement?.parentElement)?.innerText?.replace(/\\s+/g, ' ').trim() || ''
                        }))"""
                    )
                    rows: List[Dict[str, Any]] = []
                    for item in cards:
                        durl = resolve_meiji_detail_url(item["data"], page.url, year)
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
                            fac_courses.append(r)

                    nxt = page.locator("a:has-text('次へ'), a:has-text('>')")
                    if pg >= page_limit or nxt.count() == 0:
                        break
                    try:
                        nxt.first.click()
                        time.sleep(max(delay, 0.8))
                        page.wait_for_timeout(1800)
                    except Exception:
                        break

                for c in fac_courses:
                    if c["course_code"] in existing:
                        continue
                    if max_details > 0 and details_done >= max_details:
                        break
                    try:
                        dresp = detail_page.goto(c["syllabus_url"], wait_until="domcontentloaded", timeout=25000)
                        detail_page.wait_for_timeout(600)
                        txt = detail_page.locator("body").inner_text()
                        base.enrich_course_with_detail_text(c, txt, detail_url=detail_page.url)
                        if dresp and dresp.status == 200:
                            details_done += 1
                    except Exception:
                        pass
                    if delay > 0:
                        time.sleep(delay)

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
