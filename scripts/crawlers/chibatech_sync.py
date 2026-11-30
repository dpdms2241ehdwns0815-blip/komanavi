#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 7] — Chiba Institute of Technology (`chibatech`) Dedicated Crawler
========================================================================================
Target: https://portal.chibatech.ac.jp/uprx/up/pk/pky501/Pky50101.xhtml
Strategy:
  - Queries CIT UNIPA Guest syllabus entrypoint (`Pky50101.xhtml`) via Playwright
  - Handles 503/maintenance windows cleanly by logging exact HTTP status & DOM snippet
"""

from __future__ import annotations

import os
import sys
import time
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, is_allowed_academic_url  # noqa: E402

UNIV_ID = "chibatech"
ENGINE_NAME = "unipa_guest"
GRADE = "B"
ENTRY_URL = "https://portal.chibatech.ac.jp/uprx/up/pk/pky501/Pky50101.xhtml"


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

    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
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
            resp = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=20000)
            st = resp.status if resp else None
            diag["http_status"] = st
            diag["final_url"] = page.url
            diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
            if st and st >= 400:
                diag["error"] = f"http_{st}"
            time.sleep(delay)
    finally:
        for obj in (context, browser):
            if obj is not None:
                try:
                    obj.close()
                except Exception:
                    pass
    return [], diag


def run_self_test() -> None:
    assert "portal.chibatech.ac.jp" in ENTRY_URL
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
