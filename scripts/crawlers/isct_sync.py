#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 4] — Institute of Science Tokyo (`isct`) Dedicated Crawler
================================================================================
Target: https://syllabus.s.isct.ac.jp/
Strategy:
  - Fetches department/school course index links (`/courses/<year>/<unit>/<org>`) from entry HTML
  - Collects course detail links (`/courses/<year>/<unit>/<org>/<id>`) via SessionHttpEngine
  - Visits each detail page (`hl=ja`) for 100%-full Japanese syllabus text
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
from lib.crawler_engines import SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "isct"
ENGINE_NAME = "static_ssr_get"
GRADE = "A"
ENTRY_URL = "https://syllabus.s.isct.ac.jp/"


def parse_isct_dept_html(html: str, dept_url: str, dept_name: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    pat = re.compile(rf"/courses/{re.escape(str(year))}/[^/]+/[^/]+/(\d+)")
    for a in soup.find_all("a", href=pat):
        href = urllib.parse.urljoin(dept_url, a["href"]).split("?")[0]
        m = pat.search(href)
        if not m:
            continue
        code = m.group(1)
        if code in out:
            continue
        tr = a.find_parent("tr") or a.find_parent("li") or a.find_parent("div")
        ctx = re.sub(r"\s+", " ", tr.get_text(" ", strip=True)).strip() if tr else ""
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or code
        day, period = base.parse_day_period(ctx)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(ctx),
            "course_code": code,
            "title": title,
            "faculty_name": dept_name[:60] if dept_name else None,
            "campus_name": "大岡山キャンパス",
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "TOKYO TECH OCW準拠",
            "credits": 2.0,
            "syllabus_url": f"{href}?hl=ja",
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
    engine = SessionHttpEngine(delay_sec=delay, request_timeout=50.0)
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}

    def _fetch_with_backoff(target_url: str) -> Tuple[int, str, str, str]:
        last_exc: Optional[Exception] = None
        for attempt in range(3):
            try:
                return engine.fetch(target_url)
            except Exception as exc:
                last_exc = exc
                if attempt < 2:
                    time.sleep(2.0 * (2**attempt))
        assert last_exc is not None
        raise last_exc

    status, final_url, html0, _ = _fetch_with_backoff(f"{ENTRY_URL}?hl=ja")
    diag.update({"http_status": status, "final_url": final_url, "body_snippet": html0[:500]})
    if status >= 400:
        return [], diag

    s0 = BeautifulSoup(html0, "lxml")
    dept_pat = re.compile(rf"^https?://syllabus\.s\.isct\.ac\.jp/courses/{re.escape(str(year))}/[^/]+/[^/?#]+$|^/courses/{re.escape(str(year))}/[^/]+/[^/?#]+$")
    depts: List[Tuple[str, str]] = []
    seen_urls: Set[str] = set()
    for a in s0.find_all("a", href=True):
        href_raw = a["href"].split("?")[0]
        if not dept_pat.match(href_raw):
            continue
        full_u = urllib.parse.urljoin(ENTRY_URL, href_raw)
        if full_u in seen_urls:
            continue
        seen_urls.add(full_u)
        lbl = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or "Science Tokyo"
        depts.append((full_u, lbl))

    fac_cap = max_faculties if max_faculties > 0 else len(depts)
    page_limit = resolve_page_limit(max_pages)
    for durl, dlbl in depts[:fac_cap]:
        if diag["pages_crawled"] >= page_limit and max_pages > 0:
            break
        try:
            st, fu, h, _ = _fetch_with_backoff(f"{durl}?hl=ja")
        except Exception:
            continue
        diag.update({"http_status": st, "final_url": fu, "body_snippet": h[:500]})
        if st >= 400:
            continue
        diag["pages_crawled"] += 1
        rows = parse_isct_dept_html(h, fu, dlbl, year)
        for r in rows:
            collected[r["course_code"]] = r
        if delay > 0:
            time.sleep(delay)

    courses = list(collected.values())
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    base.enrich_courses_http(engine, courses, delay_sec=delay, existing_codes=existing_codes or set(), max_details=eff_details)
    return courses, diag


def run_self_test() -> None:
    sample = '<a href="/courses/2026/1/0-901-311100-0-0/202607009">線形代数学第一 月1</a>'
    rows = parse_isct_dept_html(sample, "https://syllabus.s.isct.ac.jp/courses/2026/1/0-901-311100-0-0", "数学系", "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "202607009" and rows[0]["faculty_name"] == "数学系"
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
