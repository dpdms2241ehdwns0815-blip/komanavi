#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 1] — Kyoto University (`kyoto`) Dedicated Crawler
=======================================================================
Targets:
  - Primary: https://www.k.kyoto-u.ac.jp/external/open_syllabus/all (CP932/Shift_JIS)
  - Fallback: https://www.z.k.kyoto-u.ac.jp/zenkyo/list
"""

from __future__ import annotations

import hashlib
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

UNIV_ID = "kyoto"
ENGINE_NAME = "kulasis"
GRADE = "B"
ENTRY_URL = "https://www.k.kyoto-u.ac.jp/external/open_syllabus/all"
FALLBACK_URL = "https://www.z.k.kyoto-u.ac.jp/zenkyo/list"


def parse_kyoto_all_html(html: str, year: str, base_url: str = ENTRY_URL) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a", href=re.compile(r"(la_syllabus|department_syllabus|syllabus)\?.*lectureNo=")):
        href = urllib.parse.urljoin(base_url, a["href"])
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
        lec_no = (qs.get("lectureNo") or [""])[0].strip()
        dept_no = (qs.get("departmentNo") or ["LA"])[0].strip()
        code = f"{dept_no}-{lec_no}" if lec_no else hashlib.sha1(href.encode("utf-8")).hexdigest()[:10].upper()
        if code in out:
            continue
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not title:
            continue
        ctx = re.sub(r"\s+", " ", a.parent.parent.get_text(" ", strip=True)).strip() if a.parent and a.parent.parent else title
        day, period = base.parse_day_period(ctx)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(ctx),
            "course_code": code,
            "title": title,
            "faculty_name": "全学共通" if dept_no.upper() == "LA" else None,
            "campus_name": "吉田キャンパス",
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "KULASIS確認",
            "credits": 2.0,
            "syllabus_url": href,
            "raw_syllabus_text": ctx,
        }
    return list(out.values())


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    engine = SessionHttpEngine(delay_sec=delay, request_timeout=45.0)
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 1}

    courses: List[Dict[str, Any]] = []
    for cand_url in (ENTRY_URL, FALLBACK_URL):
        try:
            status, final_url, html, _ = engine.fetch(cand_url)
            diag.update({"http_status": status, "final_url": final_url, "body_snippet": html[:500]})
            if status < 400 and html:
                courses = parse_kyoto_all_html(html, year, base_url=final_url)
                if courses:
                    break
        except Exception as exc:
            diag["body_snippet"] = str(exc)[:500]

    if max_details > 0 and len(courses) > max_details:
        courses = courses[:max_details]

    base.enrich_courses_http(
        engine,
        courses,
        delay_sec=delay,
        existing_codes=existing_codes or set(),
        max_details=max_details,
    )
    return courses, diag


def run_self_test() -> None:
    rows = parse_kyoto_all_html('<a href="la_syllabus?lectureNo=12345">哲学基礎</a>', "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "LA-12345"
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
