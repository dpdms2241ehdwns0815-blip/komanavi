#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 8] — Meiji Gakuin University (`meijigakuin`) Dedicated Crawler
=====================================================================================
Target: https://askyomu.meijigakuin.ac.jp/unias/UnSSOLoginControlFree
Strategy:
  - UNIAS Playwright flow (`select[name='selLsnMngPostCd']` -> `input[name='ESearch']`)
  - Builds UNIAS detail URL (`/unias/UnSSOLoginControlFree?REQ_ACTION_DO=/AGA030PVI01Action.do?...&LSN_CD=...&LSN_OPC_FCY=...`)
  - Visits each syllabus detail page in same browser session for 100%-full Japanese text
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

UNIV_ID = "meijigakuin"
ENGINE_NAME = "unias_v2"
GRADE = "B"
ENTRY_URL = "https://askyomu.meijigakuin.ac.jp/unias/UnSSOLoginControlFree"


def resolve_meijigakuin_detail_url(href: str, base_url: str, year: str) -> str:
    m = re.search(r"setEreferIndex\(['\"]([A-Za-z0-9]+)", href)
    if m:
        return (
            "https://askyomu.meijigakuin.ac.jp/unias/UnSSOLoginControlFree"
            f"?REQ_ACTION_DO=/AGA030PVI01Action.do?REQ_FUNCTION_JUMP_START_FLG=1"
            f"&LSN_CD={m.group(1)}&LSN_OPC_FCY={year}&REQ_PRFR_FUNC_ID=AGA030"
        )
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
        faculty_select="select[name='selLsnMngPostCd']",
        skip_prefixes=("未選択",),
        submit_sel="input[name='ESearch'], input[value*='検索']",
        detail_re=r"setEreferIndex\(['\"][A-Za-z0-9]+",
        code_re=r"setEreferIndex\(['\"]([A-Za-z0-9]+)",
        resolve_url_fn=resolve_meijigakuin_detail_url,
        max_faculties=max_faculties,
        max_pages=max_pages,
        max_details=max_details,
        delay=delay,
        existing_codes=existing_codes,
        http_detail_fastpath=True,
    )


def run_self_test() -> None:
    u = resolve_meijigakuin_detail_url("setEreferIndex('1CC0402000\t2026')", ENTRY_URL, "2026")
    assert "AGA030PVI01Action.do" in u and "LSN_CD=1CC0402000" in u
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
