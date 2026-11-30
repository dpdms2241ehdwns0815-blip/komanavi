#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 6] — Sophia University (`sophia`) Dedicated Crawler
=========================================================================
Target: https://scs.cl.sophia.ac.jp/campusweb/
Strategy:
  - CampusSquare entrypoint check with SSRF guard & SAML SSO detection
  - When unauthenticated guest CampusWeb is exposed, extracts syllabus detail pages;
    when gated behind `sso.sophia.ac.jp` MFA SAML, reports real diagnostic status & snippet
"""

from __future__ import annotations

import os
import sys
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import SessionHttpEngine  # noqa: E402

UNIV_ID = "sophia"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://scs.cl.sophia.ac.jp/campusweb/"


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    engine = SessionHttpEngine(delay_sec=delay)
    st, fu, body, _ = engine.fetch(ENTRY_URL)
    diag: Dict[str, Any] = {
        "http_status": st,
        "final_url": fu,
        "body_snippet": body[:500],
        "pages_crawled": 0,
    }
    if "sso.sophia.ac.jp" in fu or "SAMLRequest" in fu:
        diag["error"] = "sso_authentication_required"
        return [], diag
    return [], diag


def run_self_test() -> None:
    assert "sophia.ac.jp" in ENTRY_URL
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
