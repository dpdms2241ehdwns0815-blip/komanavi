#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 1] — Chuo University (`chuo`) Dedicated Crawler
=====================================================================
Target: https://syllabus.chuo-u.ac.jp/syllabus/conditions-result/?search=search&pageID=N
"""

from __future__ import annotations

import hashlib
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
from lib.crawler_engines import PaginationGuard, SessionHttpEngine  # noqa: E402

UNIV_ID = "chuo"
ENGINE_NAME = "static_ssr_get"
GRADE = "A"
ENTRY_URL = "https://syllabus.chuo-u.ac.jp/syllabus/conditions/"


def parse_chuo_list_html(html: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: List[Dict[str, Any]] = []
    for tr in soup.select("table tr"):
        a = tr.find("a", href=re.compile(r"/syllabus/detail/\?id=\d+"))
        if not a:
            continue
        href = urllib.parse.urljoin("https://syllabus.chuo-u.ac.jp", a["href"])
        m_id = re.search(r"id=(\d+)", href)
        code = f"CHUO-{m_id.group(1)}" if m_id else hashlib.sha1(href.encode("utf-8")).hexdigest()[:10].upper()
        cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")]
        link_txt = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        # Live table columns: [0]=学部・研究科, [1]=授業科目名, [2]=学期名称, [3]=授業担当教員, [4]=配当年次, [5]=単位数, [6]=詳細
        if len(cells) >= 6 and link_txt in ("詳細", "シラバス", "表示"):
            fac_txt = cells[0] or None
            title = cells[1] or link_txt
            sem_txt = cells[2]
            prof_txt = cells[3] or None
        else:
            title = link_txt
            fac_txt = cells[0] if (len(cells) > 1 and cells[0] != title) else (cells[1] if len(cells) > 1 and cells[1] != title else None)
            sem_txt = cells[2] if len(cells) > 2 else " ".join(cells)
            prof_txt = cells[3] if len(cells) > 3 else None
        joined = " ".join(cells)
        day, period = base.parse_day_period(joined)
        out.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(sem_txt or joined),
                "course_code": code,
                "title": title,
                "faculty_name": fac_txt,
                "campus_name": None,
                "professor_name": prof_txt,
                "day": day,
                "period": period,
                "room": "公開シラバス準拠",
                "credits": 2.0,
                "syllabus_url": href,
                "raw_syllabus_text": joined,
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
    guard = PaginationGuard(max_pages=max_pages)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}

    # Cookie warm-up GET
    try:
        engine.fetch(ENTRY_URL)
    except Exception:
        pass

    pg = 1
    while True:
        url = f"https://syllabus.chuo-u.ac.jp/syllabus/conditions-result/?search=search&pageID={pg}"
        status, final_url, html, _ = engine.fetch(url)
        diag.update({"http_status": status, "final_url": final_url, "body_snippet": html[:500]})
        if status >= 400:
            break
        rows = parse_chuo_list_html(html, year)
        codes = [r["course_code"] for r in rows]
        if not guard.should_continue(codes):
            break
        diag["pages_crawled"] = guard.pages_seen
        for r in rows:
            collected[r["course_code"]] = r
        if max_details > 0 and len(collected) >= max_details and max_pages == 1:
            break
        pg += 1
        if delay > 0:
            time.sleep(delay)

    courses = list(collected.values())
    base.enrich_courses_http(
        engine,
        courses,
        delay_sec=delay,
        existing_codes=existing_codes or set(),
        max_details=max_details,
    )
    return courses, diag


def run_self_test() -> None:
    rows = parse_chuo_list_html(
        '<table><tr><td><a href="/syllabus/detail/?id=108">憲法</a></td><td>法学部</td><td>春学期</td><td>中央 太郎</td><td>月2</td></tr></table>',
        "2026",
    )
    assert len(rows) == 1 and rows[0]["course_code"] == "CHUO-108" and rows[0]["day"] == 0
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
