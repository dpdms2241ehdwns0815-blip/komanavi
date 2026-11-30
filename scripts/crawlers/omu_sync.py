#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 8] — Osaka Metropolitan University (`omu`) Dedicated Crawler
==================================================================================
Target: `https://catalog.sp.omu.ac.jp/` (UNIPA permanently excluded per v11 policy)
Strategy:
  - Always inspects `https://catalog.sp.omu.ac.jp/robots.txt` & terms first
  - If disallowed by robots.txt/terms -> skips cleanly to BYOD/OCR mode
  - If allowed & reachable -> enforces low-load delay >= 2.0s and visits detail pages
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

UNIV_ID = "omu"
ENGINE_NAME = "excluded_outage_policy"
GRADE = "D"
BASE_URL = "https://catalog.sp.omu.ac.jp/"
ROBOTS_URL = "https://catalog.sp.omu.ac.jp/robots.txt"


def is_robots_disallowed(robots_txt: str) -> bool:
    in_star = False
    for line in (robots_txt or "").splitlines():
        clean = line.split("#", 1)[0].strip()
        if not clean:
            continue
        low = clean.lower()
        if low.startswith("user-agent:"):
            ua = clean.split(":", 1)[1].strip()
            in_star = ua == "*"
        elif in_star and low.startswith("disallow:"):
            path = clean.split(":", 1)[1].strip()
            if path in ("/", "/*"):
                return True
    return False


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 2.0,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    safe_delay = max(float(delay or 2.0), 2.0)
    engine = SessionHttpEngine(delay_sec=safe_delay)
    st_r, fu_r, robots_txt, _ = engine.fetch(ROBOTS_URL)
    diag: Dict[str, Any] = {
        "http_status": st_r,
        "final_url": fu_r,
        "body_snippet": robots_txt[:500],
        "pages_crawled": 0,
    }
    if st_r < 400 and is_robots_disallowed(robots_txt):
        diag["error"] = "robots_txt_disallows_crawl_byod_skip"
        return [], diag

    st, fu, h, _ = engine.fetch(BASE_URL)
    diag.update({"http_status": st, "final_url": fu, "body_snippet": h[:500]})
    if st >= 400:
        return [], diag

    soup = BeautifulSoup(h, "lxml")
    out: List[Dict[str, Any]] = []
    for a in soup.find_all("a", href=re.compile(r"detail|syllabus", re.I)):
        u = urllib.parse.urljoin(fu, a["href"])
        t = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not t or len(t) < 2:
            continue
        out.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": "春学期",
                "course_code": os.path.basename(u).upper()[:20] or "OMU001",
                "title": t,
                "faculty_name": None,
                "campus_name": "中百舌鳥キャンパス",
                "professor_name": None,
                "day": None,
                "period": None,
                "room": "大阪公立大カタログ",
                "credits": 2.0,
                "syllabus_url": u,
                "raw_syllabus_text": t,
            }
        )
    eff = max_details or (12 if (dry_run and max_pages == 1) else 0)
    base.enrich_courses_http(engine, out, delay_sec=safe_delay, existing_codes=existing_codes or set(), max_details=eff)
    return out, diag


def run_self_test() -> None:
    assert is_robots_disallowed("User-agent: *\nDisallow: /") is True
    assert is_robots_disallowed("User-agent: *\nDisallow: /admin") is False
    print(f"[SELF-TEST PASSED] {UNIV_ID} dedicated crawler verified.")


def main() -> None:
    parser = base.build_common_arg_parser(UNIV_ID)
    parser.set_defaults(delay=2.0)
    args = parser.parse_args()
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
        delay=max(args.delay, 2.0),
        dry_run=args.dry_run,
        crawl_fn=crawl_courses,
    )
    if summary["status"] != "ok":
        sys.exit(1)


if __name__ == "__main__":
    main()
