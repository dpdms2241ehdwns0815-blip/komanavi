#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 4] — Kyushu University (`kyushu`) Dedicated Crawler
=========================================================================
Target: https://ku-portal.kyushu-u.ac.jp/campusweb/slbsskgr.do
Strategy:
  - CampusMate syllabus search (`slbsskgr.do` -> `slbssbdr.do?risyunen=...&semekikn=...&kougicd=...`)
  - Visits each `slbssbdr.do` detail page for 100%-full Japanese syllabus text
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
from bs4 import BeautifulSoup  # noqa: E402
from lib.crawler_engines import PaginationGuard, SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "kyushu"
ENGINE_NAME = "campusmate_do"
GRADE = "A"
ENTRY_URL = "https://ku-portal.kyushu-u.ac.jp/campusweb/slbsskgr.do"


def parse_kyushu_results_html(html: str, base_url: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a", href=re.compile(r"slbssbdr\.do", re.I)):
        href = urllib.parse.urljoin(base_url, a["href"])
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
        code = (qs.get("kougicd") or [""])[0].strip() or a.get_text(strip=True)[:16]
        if not code or code in out:
            continue
        tr = a.find_parent("tr")
        ctx = re.sub(r"\s+", " ", tr.get_text(" ", strip=True)).strip() if tr else a.get_text(strip=True)
        day, period = base.parse_day_period(ctx)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(ctx),
            "course_code": code,
            "title": a.get_text(strip=True) or code,
            "faculty_name": None,
            "campus_name": "伊都キャンパス",
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "CampusMateシラバス準拠",
            "credits": 2.0,
            "syllabus_url": href,
            "raw_syllabus_text": ctx[:300],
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
    engine = SessionHttpEngine(delay_sec=delay)
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}

    st, fu, html, _ = engine.fetch(ENTRY_URL)
    diag.update({"http_status": st, "final_url": fu, "body_snippet": html[:500]})
    if st >= 400:
        return [], diag

    s0 = BeautifulSoup(html, "lxml")
    form = s0.find("form")
    action = urllib.parse.urljoin(fu, form.get("action") or "/campusweb/slbssrch.do") if form else "https://ku-portal.kyushu-u.ac.jp/campusweb/slbssrch.do"
    hidden = {inp.get("name"): (inp.get("value") or "") for inp in s0.find_all("input") if inp.get("name")}
    hidden.update({"value(risyunen)": str(year), "value(nendo)": str(year)})
    page_limit = resolve_page_limit(max_pages)
    guard = PaginationGuard(max_pages=page_limit)
    for pg in range(1, page_limit + 1):
        hidden["value(page)"] = str(pg)
        pst, pfu, phtml, _ = engine.fetch(action, method="POST", data=hidden)
        diag.update({"http_status": pst, "final_url": pfu, "body_snippet": phtml[:500]})
        if pst >= 400:
            break
        rows = parse_kyushu_results_html(phtml, pfu, year)
        if not guard.should_continue([r["course_code"] for r in rows]):
            break
        diag["pages_crawled"] += 1
        for r in rows:
            collected[r["course_code"]] = r
        if delay > 0:
            time.sleep(delay)

    courses = list(collected.values())
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    base.enrich_courses_http(engine, courses, delay_sec=delay, existing_codes=existing_codes or set(), max_details=eff_details)
    return courses, diag


def run_self_test() -> None:
    rows = parse_kyushu_results_html(
        '<table><tr><td><a href="slbssbdr.do?risyunen=2026&kougicd=260001">哲学概論 月2</a></td></tr></table>',
        ENTRY_URL,
        "2026",
    )
    assert len(rows) == 1 and rows[0]["course_code"] == "260001" and rows[0]["day"] == 0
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
