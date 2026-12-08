#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 5] — Hiroshima University (`hiroshima`) Dedicated Crawler
================================================================================
Target: https://momiji.hiroshima-u.ac.jp/syllabusHtml/
Strategy:
  - Pure static HTML SSR crawler using SessionHttpEngine
  - Parses faculty index links `<year>_<fac>.html` from entry page
  - Extracts individual detail links `<year>_<fac>_<code>.html` (avoiding English `_en.html`)
  - Visits every individual detail page for 100%-full Japanese syllabus text
"""

from __future__ import annotations

import os
import re
import sys
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from bs4 import BeautifulSoup  # noqa: E402
from lib.crawler_engines import BROWSER_USER_AGENT, SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "hiroshima"
ENGINE_NAME = "static_html"
GRADE = "A"
ENTRY_URL = "https://momiji.hiroshima-u.ac.jp/syllabusHtml/"


def parse_hiroshima_fac_html(html: str, base_url: str, fac_lbl: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    pat = re.compile(rf"{re.escape(str(year))}_[A-Za-z0-9]+_([A-Za-z0-9\-]+)\.html$", re.I)
    for a in soup.find_all("a", href=True):
        href = a["href"].split("?")[0]
        if "_en.html" in href.lower():
            continue
        m = pat.search(href)
        if not m:
            continue
        code = m.group(1).upper()
        if code in out:
            continue
        durl = urllib.parse.urljoin(base_url, href)
        tr = a.find_parent("tr")
        ctx = re.sub(r"\s+", " ", tr.get_text(" ", strip=True)).strip() if tr else ""
        cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")] if tr else []
        title = next((c for c in cells if len(c) >= 2 and c.upper() != code and not re.fullmatch(r"[0-9.]+", c)), "") or re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or code
        day, period = base.parse_day_period(ctx)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(ctx),
            "course_code": code,
            "title": title,
            "faculty_name": fac_lbl[:60] if fac_lbl else None,
            "campus_name": "東広島キャンパス",
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "もみじシラバス準拠",
            "credits": 2.0,
            "syllabus_url": durl,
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
    eff_delay = min(delay, 0.04)
    engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}

    st, fu, h0, _ = engine.fetch(ENTRY_URL)
    diag.update({"http_status": st, "final_url": fu, "body_snippet": h0[:500]})
    if st >= 400:
        return [], diag

    s0 = BeautifulSoup(h0, "lxml")
    fac_pat = re.compile(rf"^{re.escape(str(year))}_([A-Za-z0-9]+)\.html$", re.I)
    fac_links: List[Tuple[str, str]] = []
    seen: Set[str] = set()
    for a in s0.find_all("a", href=True):
        href = a["href"].split("?")[0]
        if fac_pat.match(href):
            u = urllib.parse.urljoin(fu, href)
            if u not in seen:
                seen.add(u)
                fac_links.append((u, re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or href))

    fac_cap = max_faculties if max_faculties > 0 else len(fac_links)
    page_limit = resolve_page_limit(max_pages)
    target_facs = fac_links[:fac_cap][:page_limit]

    def _fetch_fac(item: Tuple[str, str]) -> Tuple[int, str, str, str]:
        fac_url, fac_lbl = item
        fst, ffu, fh, _ = engine.fork().fetch(fac_url)
        return fst, ffu, fh, fac_lbl

    if target_facs:
        with ThreadPoolExecutor(max_workers=min(6, len(target_facs))) as pool:
            for fst, ffu, fh, fac_lbl in pool.map(_fetch_fac, target_facs):
                diag.update({"http_status": fst, "final_url": ffu, "body_snippet": fh[:500]})
                if fst >= 400:
                    continue
                diag["pages_crawled"] += 1
                for r in parse_hiroshima_fac_html(fh, ffu, fac_lbl, year):
                    collected[r["course_code"]] = r

    courses = list(collected.values())
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    base.enrich_courses_http(
        engine,
        courses,
        delay_sec=eff_delay,
        existing_codes=existing_codes or set(),
        max_details=eff_details,
        workers=base.resolve_detail_workers(univ_id=UNIV_ID),
        univ_id=UNIV_ID,
    )
    return courses, diag


def run_self_test() -> None:
    sample = '<table><tr><td><a href="2026_02_B1000001.html">B1000001</a></td><td>言語学概論</td><td>月1</td></tr></table>'
    rows = parse_hiroshima_fac_html(sample, ENTRY_URL, "文学部", "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "B1000001" and rows[0]["day"] == 0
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
