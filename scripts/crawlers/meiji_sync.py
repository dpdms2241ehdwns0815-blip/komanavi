#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 2] — Meiji University (`meiji`) Dedicated Crawler
=======================================================================
Target: https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja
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
import _pw_helper as pw  # noqa: E402

UNIV_ID = "meiji"
ENGINE_NAME = "static_ssr_get"
GRADE = "A"
ENTRY_URL = "https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja"


def resolve_meiji_detail_url(href: str, base_url: str, year: str) -> str:
    m = re.search(r"kougicd=([A-Za-z0-9]+)", href)
    if m:
        return f"https://www.oh-o.meiji.ac.jp/syllabus/syllabusView?syllabusYear={year}&syllabusType=0&kougicd={m.group(1)}"
    return urllib.parse.urljoin(base_url, href)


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
        year_val=f"{year}年度",
        faculty_select="select[name='category']",
        skip_prefixes=("すべての学部",),
        submit_sel="a:has-text('検索'), input[type='submit'], button:has-text('検索'), input[type='image']",
        detail_re=r"syllabusView\?.*kougicd=[A-Za-z0-9]+",
        code_re=r"kougicd=([A-Za-z0-9]+)",
        resolve_url_fn=resolve_meiji_detail_url,
        max_faculties=max_faculties,
        max_pages=max_pages,
        max_details=max_details,
        delay=delay,
        existing_codes=existing_codes,
    )


def run_self_test() -> None:
    u = resolve_meiji_detail_url("syllabusView?kougicd=ABC1234", ENTRY_URL, "2026")
    assert "kougicd=ABC1234" in u and "syllabusYear=2026" in u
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
