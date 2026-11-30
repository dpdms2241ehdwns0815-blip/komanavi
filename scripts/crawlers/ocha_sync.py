#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 5] — Ochanomizu University (`ocha`) Dedicated Crawler
===========================================================================
Target: https://tw.ao.ocha.ac.jp/Syllabus/
Strategy:
  - Pure HTTP ColdFusion flow via SessionHttpEngine (CP932 auto-decoded)
  - Traverses `index_kamoku.cfm` (`fnc_jump_bunrui` -> `?bunrui=...` -> `fnc_jump_bunya` -> `?bunya=...`)
  - Visits each individual course detail page `?jugyo=<code>` for 100%-full Japanese syllabus text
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

UNIV_ID = "ocha"
ENGINE_NAME = "coldfusion_get"
GRADE = "A"
ENTRY_URL = "https://tw.ao.ocha.ac.jp/Syllabus/index_kamoku.cfm"


def parse_ocha_bunya_html(html: str, fac_lbl: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a"):
        oc = a.get("onclick") or ""
        m = re.search(r"fnc_jump_jugyo\('([^']+)'\)", oc)
        if not m:
            continue
        code = m.group(1).strip().upper()
        if code in out:
            continue
        raw_title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        title = re.sub(r"\s*\[[A-Za-z0-9\-]+\]\s*$", "", raw_title).strip() or code
        tr = a.find_parent("tr")
        ctx = re.sub(r"\s+", " ", tr.get_text(" ", strip=True)).strip() if tr else raw_title
        day, period = base.parse_day_period(ctx)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(ctx),
            "course_code": code,
            "title": title,
            "faculty_name": fac_lbl[:60] if fac_lbl else None,
            "campus_name": "大塚キャンパス",
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "お茶大シラバス準拠",
            "credits": 2.0,
            "syllabus_url": f"{ENTRY_URL}?jugyo={urllib.parse.quote(code)}",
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

    st, fu, h0, _ = engine.fetch(ENTRY_URL)
    diag.update({"http_status": st, "final_url": fu, "body_snippet": h0[:500]})
    if st >= 400:
        return [], diag

    s0 = BeautifulSoup(h0, "lxml")
    bunrui_list: List[Tuple[str, str]] = []
    for a in s0.find_all("a"):
        m = re.search(r"fnc_jump_bunrui\('([^']+)'\)", a.get("onclick") or "")
        if m:
            bunrui_list.append((m.group(1), re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()))
    # Prefer main undergraduate faculties (001101 文教育学部, 001201 理学部, 001301 生活科学部...) first
    bunrui_list.sort(key=lambda x: 0 if x[0] in ("001101", "001201", "001301", "001601") else 1)

    fac_cap = max_faculties if max_faculties > 0 else len(bunrui_list)
    page_limit = resolve_page_limit(max_pages)

    for br_code, br_lbl in bunrui_list[:fac_cap]:
        st_br, u_br, h_br, _ = engine.fetch(f"{ENTRY_URL}?bunrui={urllib.parse.quote(br_code)}")
        if st_br >= 400:
            continue
        s_br = BeautifulSoup(h_br, "lxml")
        bunya_list: List[Tuple[str, str]] = []
        for a in s_br.find_all("a"):
            m = re.search(r"fnc_jump_bunya\('([^']+)'\)", a.get("onclick") or "")
            if m:
                bunya_list.append((m.group(1), re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()))

        for by_code, by_lbl in bunya_list:
            if max_pages > 0 and diag["pages_crawled"] >= page_limit and len(collected) >= 10:
                break
            st_by, u_by, h_by, _ = engine.fetch(f"{ENTRY_URL}?bunya={urllib.parse.quote(by_code)}")
            diag.update({"http_status": st_by, "final_url": u_by, "body_snippet": h_by[:500]})
            if st_by >= 400:
                continue
            rows = parse_ocha_bunya_html(h_by, f"{br_lbl} {by_lbl}", year)
            if rows:
                diag["pages_crawled"] += 1
                for r in rows:
                    collected[r["course_code"]] = r
                if dry_run and max_pages == 1 and len(collected) >= 12:
                    break
            if delay > 0:
                time.sleep(delay)

    courses = list(collected.values())
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    base.enrich_courses_http(engine, courses, delay_sec=delay, existing_codes=existing_codes or set(), max_details=eff_details)
    return courses, diag


def run_self_test() -> None:
    sample = '<table><tr><td><a onclick="fnc_jump_jugyo(\'26B0190\');return false;">形象分析学演習Ⅱ [26B0190]</a> 金2</td></tr></table>'
    rows = parse_ocha_bunya_html(sample, "文教育学部", "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "26B0190" and rows[0]["day"] == 4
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
