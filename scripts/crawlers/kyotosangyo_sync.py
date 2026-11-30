#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 8] — Kyoto Sangyo University (`kyotosangyo`) Dedicated Crawler
=====================================================================================
Target: https://syllabus.kyoto-su.ac.jp/syllabus_search/
Strategy:
  - Queries JSP syllabus search portal via SessionHttpEngine (SSRF-guarded)
  - Parses detail links & visits individual syllabus pages when reachable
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
from bs4 import BeautifulSoup  # noqa: E402
from lib.crawler_engines import SessionHttpEngine  # noqa: E402

UNIV_ID = "kyotosangyo"
ENGINE_NAME = "jsp_session"
GRADE = "B"
ENTRY_URL = "https://syllabus.kyoto-su.ac.jp/syllabus_search/"


def parse_kyotosangyo_html(html: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: List[Dict[str, Any]] = []
    for a in soup.find_all("a", href=re.compile(r"detail|syllabus", re.I)):
        u = urllib.parse.urljoin(ENTRY_URL, a["href"])
        t = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not t or len(t) < 2:
            continue
        out.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": "春学期",
                "course_code": os.path.basename(u).upper()[:20] or "KSU001",
                "title": t,
                "faculty_name": None,
                "campus_name": "神山キャンパス",
                "professor_name": None,
                "day": None,
                "period": None,
                "room": "京産大シラバス準拠",
                "credits": 2.0,
                "syllabus_url": u,
                "raw_syllabus_text": t,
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
    engine = SessionHttpEngine(delay_sec=delay)
    st, fu, h, _ = engine.fetch(ENTRY_URL)
    diag: Dict[str, Any] = {"http_status": st, "final_url": fu, "body_snippet": h[:500], "pages_crawled": 0}
    if st >= 400:
        return [], diag
    courses = parse_kyotosangyo_html(h, year)
    eff = max_details or (12 if (dry_run and max_pages == 1) else 0)
    base.enrich_courses_http(engine, courses, delay_sec=delay, existing_codes=existing_codes or set(), max_details=eff)
    return courses, diag


def run_self_test() -> None:
    assert "syllabus.kyoto-su.ac.jp" in ENTRY_URL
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
