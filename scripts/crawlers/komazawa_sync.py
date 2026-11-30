#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 6] — Komazawa University (`komazawa`) Dedicated Crawler
=============================================================================
Target: https://www.komazawa-u.ac.jp/~kyoumu/syllabus_html2026/
Strategy:
  - Pure static HTML SSR crawler using SessionHttpEngine
  - Parses `list.html` iframe index for `openRightSide('kamoku/<code>.html')` entries
  - Fetches each individual `kamoku/<code>.html` page for 100%-full Japanese syllabus text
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
from lib.crawler_engines import SessionHttpEngine  # noqa: E402

UNIV_ID = "komazawa"
ENGINE_NAME = "static_html"
GRADE = "A"
BASE_DIR = "https://www.komazawa-u.ac.jp/~kyoumu/syllabus_html2026/"
LIST_URL = f"{BASE_DIR}list.html"


def parse_komazawa_category_urls(html: str, base_dir: str = BASE_DIR) -> List[Tuple[str, str]]:
    soup = BeautifulSoup(html, "lxml")
    out: List[Tuple[str, str]] = []
    seen: Set[str] = set()
    for a in soup.find_all("a"):
        oc = a.get("onclick") or ""
        hr = a.get("href") or ""
        m = re.search(r"openRightSide\('([^']*kamoku/[^']+)'\)", oc) or re.search(r"(kamoku/[^'\"#?]+\.html)", hr)
        if not m:
            continue
        u = urllib.parse.urljoin(base_dir, m.group(1).strip())
        if u not in seen:
            seen.add(u)
            out.append((u, re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or "駒澤"))
    return out


def parse_komazawa_list_html(html: str, year: str, list_url: str = BASE_DIR, fac_lbl: str = "") -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a", href=re.compile(r"detail/[A-Za-z0-9_\-]+\.html", re.I)):
        hr = a["href"].split("?")[0]
        durl = urllib.parse.urljoin(list_url, hr)
        code = os.path.splitext(os.path.basename(durl))[0].upper()
        if code in out:
            continue
        raw = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        # Typical: "500101 / 仏教と人間 (熊本 英人 )"
        m_title = re.match(r"^[A-Za-z0-9\-]+\s*/\s*(.+?)(?:\s*\(([^)]+)\)\s*)?$", raw)
        title = m_title.group(1).strip() if m_title else (raw or code)
        prof = m_title.group(2).strip() if (m_title and m_title.group(2)) else None
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": "春学期",
            "course_code": code,
            "title": title,
            "faculty_name": fac_lbl[:60] if fac_lbl else None,
            "campus_name": "駒沢キャンパス",
            "professor_name": prof,
            "day": None,
            "period": None,
            "room": "駒澤シラバス準拠",
            "credits": 2.0,
            "syllabus_url": durl,
            "raw_syllabus_text": raw[:300],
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
    base_dir = f"https://www.komazawa-u.ac.jp/~kyoumu/syllabus_html{year}/"
    list_u = f"{base_dir}list.html"
    diag: Dict[str, Any] = {"http_status": None, "final_url": list_u, "body_snippet": "", "pages_crawled": 0}

    st, fu, h, _ = engine.fetch(list_u)
    diag.update({"http_status": st, "final_url": fu, "body_snippet": h[:500]})
    if st >= 400:
        return [], diag

    cats = parse_komazawa_category_urls(h, base_dir=base_dir)
    fac_cap = max_faculties if max_faculties > 0 else len(cats)
    collected: Dict[str, Dict[str, Any]] = {}
    for cat_u, cat_lbl in cats[:fac_cap]:
        cst, cfu, ch, _ = engine.fetch(cat_u)
        diag.update({"http_status": cst, "final_url": cfu, "body_snippet": ch[:500]})
        if cst >= 400:
            continue
        diag["pages_crawled"] += 1
        for r in parse_komazawa_list_html(ch, year, list_url=cfu, fac_lbl=cat_lbl):
            collected[r["course_code"]] = r
        if max_pages > 0 and diag["pages_crawled"] >= max_pages:
            break
        if delay > 0:
            time.sleep(delay)

    courses = list(collected.values())
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    base.enrich_courses_http(engine, courses, delay_sec=delay, existing_codes=existing_codes or set(), max_details=eff_details)
    return courses, diag


def run_self_test() -> None:
    sample = '<a href="../detail/500101.html">500101 / 仏教と人間 (熊本 英人 )</a>'
    rows = parse_komazawa_list_html(sample, "2026", "https://www.komazawa-u.ac.jp/~kyoumu/syllabus_html2026/kamoku/1BR1_10_10.html", "仏教学部")
    assert len(rows) == 1 and rows[0]["course_code"] == "500101" and rows[0]["professor_name"] == "熊本 英人"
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
