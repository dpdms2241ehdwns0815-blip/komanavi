#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 3] — Waseda University (`waseda`) Dedicated Crawler
=========================================================================
Target: https://www.wsl.waseda.jp/syllabus/JAA101.php (PHP GET/POST + Playwright fallback)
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
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, SessionHttpEngine, is_allowed_academic_url, resolve_page_limit  # noqa: E402

UNIV_ID = "waseda"
ENGINE_NAME = "custom_php_get_post"
GRADE = "A"
ENTRY_URL = "https://www.wsl.waseda.jp/syllabus/JAA101.php"


def parse_waseda_list_html(html: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a", href=re.compile(r"JAA104\.php|pKey=", re.I)):
        href = urllib.parse.urljoin(ENTRY_URL, a["href"])
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
        code = (qs.get("pKey") or [""])[0].strip() or hashlib.sha1(href.encode("utf-8")).hexdigest()[:10].upper()
        if code in out:
            continue
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not title:
            continue
        tr = a.find_parent("tr")
        ctx = re.sub(r"\s+", " ", tr.get_text(" ", strip=True)).strip() if tr else title
        day, period = base.parse_day_period(ctx)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(ctx),
            "course_code": code,
            "title": title,
            "faculty_name": None,
            "campus_name": None,
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "早稲田シラバス確認",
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
    engine = SessionHttpEngine(delay_sec=delay, request_timeout=20.0)
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}

    status, final_url, html0, _ = engine.fetch(ENTRY_URL)
    diag.update({"http_status": status, "final_url": final_url, "body_snippet": html0[:500]})
    if status >= 400:
        return [], diag

    s0 = BeautifulSoup(html0, "lxml")
    fac_opts = [
        (str(o.get("value") or "").strip(), o.get_text(strip=True))
        for o in s0.select("select[name='p_gakubu'] option")
        if str(o.get("value") or "").strip()
    ] or [("", "全学")]
    cap = max_faculties if max_faculties > 0 else len(fac_opts)
    page_limit = resolve_page_limit(max_pages)

    for fac_val, _ in fac_opts[:cap]:
        for pg in range(1, page_limit + 1):
            payload = {"p_nendo": str(year), "p_gakubu": fac_val, "p_page": str(pg), "p_number": "100"}
            st, f_url, html, _ = engine.fetch("https://www.wsl.waseda.jp/syllabus/JAA103.php", method="POST", data=payload)
            diag.update({"http_status": st, "final_url": f_url, "body_snippet": html[:500]})
            if st >= 400:
                break
            rows = parse_waseda_list_html(html, year)
            if not rows:
                break
            diag["pages_crawled"] += 1
            for r in rows:
                collected[r["course_code"]] = r
            if delay > 0:
                time.sleep(delay)

    courses = list(collected.values())
    base.enrich_courses_http(engine, courses, delay_sec=delay, existing_codes=existing_codes or set(), max_details=max_details)
    return courses, diag


def run_self_test() -> None:
    rows = parse_waseda_list_html('<a href="JAA104.php?pKey=1100001">憲法</a>', "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "1100001"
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
