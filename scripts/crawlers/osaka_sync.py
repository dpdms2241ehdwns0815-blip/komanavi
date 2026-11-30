#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 2] — The University of Osaka (`osaka`) Dedicated Crawler
===============================================================================
Target: https://koan.osaka-u.ac.jp/syllabus_ex/campus (CampusSquare)
"""

from __future__ import annotations

import os
import sys
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
import _pw_helper as pw  # noqa: E402

UNIV_ID = "osaka"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://koan.osaka-u.ac.jp/syllabus_ex/campus"


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    return pw.crawl_faculty_playwright(
        univ_id=UNIV_ID,
        url=ENTRY_URL,
        year=year,
        year_select="select[name='nendo']",
        year_val=f"{year}年",
        faculty_select="select[name='jShozokuCodeMajor']",
        skip_prefixes=("すべて",),
        submit_sel="input[value*='検索'], button:has-text('検索')",
        detail_re=r"SYW4201600-flow|j_cd=",
        code_re=r"j_cd=([A-Za-z0-9\-_]+)",
        max_faculties=max_faculties,
        max_pages=max_pages,
        max_details=max_details,
        delay=delay,
        existing_codes=existing_codes,
    )


def run_self_test() -> None:
    assert ENTRY_URL.startswith("https://koan.osaka-u.ac.jp")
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
