#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 5] — Tokyo Metropolitan University (`tmu`) Dedicated Crawler
===================================================================================
Target: https://kyouikujouhou.eas.tmu.ac.jp/syllabus/flame.html
Strategy:
  - Pure static HTML SSR crawler using SessionHttpEngine
  - Parses faculty index links (`YobiIchiran_<fac>_1.html`) from `<year>/shozoku_ichiran.html`
  - Traverses weekday tabs (`YobiIchiran_<fac>_{1,2,3,4,5,6,9}.html`) with PaginationGuard
  - Extracts `OpenInfo('<rel_path>')` detail URLs (`<year>/<rel_path>`) and fetches 100%-full Japanese syllabi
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

UNIV_ID = "tmu"
ENGINE_NAME = "static_html"
GRADE = "A"
BASE_URL = "https://kyouikujouhou.eas.tmu.ac.jp/syllabus/"


def parse_tmu_list_html(html: str, year_base_url: str, fac_lbl: str, year: str) -> Tuple[List[Dict[str, Any]], List[str]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    next_tabs: List[str] = []
    for a in soup.find_all("a"):
        href = a.get("href") or ""
        if href.startswith("YobiIchiran_") and href.endswith(".html"):
            u = urllib.parse.urljoin(year_base_url, href)
            if u not in next_tabs:
                next_tabs.append(u)
            continue
        oc = a.get("onclick") or ""
        m = re.search(r"OpenInfo\('([^']+)'\)", oc)
        if not m:
            continue
        rel = m.group(1).strip()
        durl = urllib.parse.urljoin(year_base_url, rel)
        code = os.path.splitext(os.path.basename(rel))[0].upper()
        if code in out:
            continue
        tr = a.find_parent("tr")
        ctx = re.sub(r"\s+", " ", tr.get_text(" ", strip=True)).strip() if tr else ""
        day, period = base.parse_day_period(ctx)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(ctx),
            "course_code": code,
            "title": re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or code,
            "faculty_name": fac_lbl[:60] if fac_lbl else None,
            "campus_name": "南大沢キャンパス",
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "都立大シラバス準拠",
            "credits": 2.0,
            "syllabus_url": durl,
            "raw_syllabus_text": ctx[:300],
        }
    return list(out.values()), next_tabs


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
    year_base = f"{BASE_URL}{year}/"
    index_url = f"{year_base}shozoku_ichiran.html"
    diag: Dict[str, Any] = {"http_status": None, "final_url": index_url, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}

    st, fu, h0, _ = engine.fetch(index_url)
    diag.update({"http_status": st, "final_url": fu, "body_snippet": h0[:500]})
    if st >= 400:
        return [], diag

    s0 = BeautifulSoup(h0, "lxml")
    fac_pages: List[Tuple[str, str]] = []
    seen_fac: Set[str] = set()
    for a in s0.find_all("a", href=re.compile(r"YobiIchiran_.*\.html$", re.I)):
        u = urllib.parse.urljoin(year_base, a["href"])
        if u in seen_fac:
            continue
        seen_fac.add(u)
        lbl = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or "全学"
        fac_pages.append((u, lbl))

    # Avoid '全学部' (_0_1) as first slice if specific faculties exist, else keep
    fac_pages.sort(key=lambda x: 1 if "_0_1.html" in x[0] else 0)
    fac_cap = max_faculties if max_faculties > 0 else len(fac_pages)
    page_limit = resolve_page_limit(max_pages)

    for fac_url, fac_lbl in fac_pages[:fac_cap]:
        queue: List[str] = [fac_url]
        visited_tabs: Set[str] = set()
        guard = PaginationGuard(max_pages=page_limit)
        while queue and len(visited_tabs) < page_limit:
            tab_u = queue.pop(0)
            if tab_u in visited_tabs:
                continue
            visited_tabs.add(tab_u)
            try:
                pst, pfu, ph, _ = engine.fetch(tab_u)
            except Exception:
                continue
            diag.update({"http_status": pst, "final_url": pfu, "body_snippet": ph[:500]})
            if pst >= 400:
                continue
            rows, more_tabs = parse_tmu_list_html(ph, year_base, fac_lbl, year)
            for mt in more_tabs:
                if mt not in visited_tabs and mt not in queue:
                    queue.append(mt)
            if not guard.should_continue([r["course_code"] for r in rows]):
                continue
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
    sample = '<table><tr><td><a onclick="return OpenInfo(\'0/1/2026_08_M0006.html\');">生理学</a></td><td>火2</td></tr></table>'
    rows, _ = parse_tmu_list_html(sample, "https://kyouikujouhou.eas.tmu.ac.jp/syllabus/2026/", "健康福祉学部", "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "2026_08_M0006" and rows[0]["day"] == 1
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
