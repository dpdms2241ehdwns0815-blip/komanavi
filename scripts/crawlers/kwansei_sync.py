#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 2] — Kwansei Gakuin University (`kwansei`) Dedicated Crawler
==================================================================================
Target: https://syllabus.kwansei.ac.jp/ (UNIAS v2)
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

UNIV_ID = "kwansei"
ENGINE_NAME = "unias_v2"
GRADE = "B"
ENTRY_URL = "https://syllabus.kwansei.ac.jp/"


def normalize_kwansei_faculty(raw: Optional[str]) -> Optional[str]:
    """Normalize Kwansei UNIAS faculty labels (e.g. `22 文学部／School of Humanities` -> `文学部`)."""
    return base.normalize_bilingual_faculty_name(raw)


def resolve_kwansei_detail_url(href: str, base_url: str, year: str) -> str:
    m = re.search(r"(?:LSN_CD=|setEreferIndex\(['\"])(\d{6,10})", href)
    if m:
        return (
            "https://syllabus.kwansei.ac.jp/uniasv2/UnSSOLoginControlFree"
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
    courses, diag = pw.crawl_faculty_playwright(
        univ_id=UNIV_ID,
        url=ENTRY_URL,
        year=year,
        faculty_select="select[name='selLsnMngPostCd']",
        skip_prefixes=("未選択",),
        submit_sel="input[value*='検索'], button:has-text('検索')",
        detail_re=r"setEreferIndex\(['\"]\d+|LSN_CD=\d{6,10}|AGA030PVI01Action",
        code_re=r"(?:LSN_CD=|setEreferIndex\(['\"])(\d{6,10})",
        resolve_url_fn=resolve_kwansei_detail_url,
        max_faculties=max_faculties,
        max_pages=max_pages,
        max_details=max_details,
        delay=min(delay, 0.01),
        existing_codes=existing_codes,
        http_detail_fastpath=True,
    )
    for c in courses:
        if c.get("faculty_name"):
            c["faculty_name"] = normalize_kwansei_faculty(c.get("faculty_name"))
    return courses, diag


def run_self_test() -> None:
    u1 = resolve_kwansei_detail_url("LSN_CD=37806600", ENTRY_URL, "2026")
    u2 = resolve_kwansei_detail_url("setEreferIndex('24001001\t2026\t160009')", ENTRY_URL, "2026")
    assert "AGA030PVI01Action.do" in u1 and "LSN_CD=37806600" in u1
    assert "AGA030PVI01Action.do" in u2 and "LSN_CD=24001001" in u2
    assert normalize_kwansei_faculty("22 文学部／School of Humanities") == "文学部"
    assert normalize_kwansei_faculty("34 国際学部/International Studies／School of International Studie") == "国際学部"
    assert normalize_kwansei_faculty("97 経営戦略研究科/IBA／Institute of Business and Accounting") == "経営戦略研究科"
    assert normalize_kwansei_faculty("46 国際教育・協力センター（CIEC\u3000JEASP）／Center for International Educatio") == "国際教育・協力センター（CIEC JEASP）"
    assert normalize_kwansei_faculty("School of Humanities") == "School of Humanities"
    assert normalize_kwansei_faculty("／School of Humanities") == "／School of Humanities"
    assert normalize_kwansei_faculty("") is None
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
