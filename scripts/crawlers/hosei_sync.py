#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 2] — Hosei University (`hosei`) Dedicated Crawler
=======================================================================
Target: https://syllabus.hosei.ac.jp/web/web_search.php -> POST web_search_show.php -> preview.php?no_id=...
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
from lib.crawler_engines import PaginationGuard, SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "hosei"
ENGINE_NAME = "php_web_syllabus"
GRADE = "A"
TOP_URL = "https://syllabus.hosei.ac.jp/web/web_search.php"
SHOW_URL = "https://syllabus.hosei.ac.jp/web/web_search_show.php"


def parse_hosei_list_html(html: str, base_url: str, year: str, fac_hint: Optional[str] = None) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a", href=re.compile(r"preview\.php\?", re.I)):
        href = urllib.parse.urljoin(base_url, a["href"])
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
        code = (qs.get("no_id") or qs.get("kodo_2") or [""])[0].strip()
        if not code:
            code = hashlib.sha1(href.encode("utf-8")).hexdigest()[:10].upper()
        if code in out:
            continue
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not title or title in ("詳細", "シラバス"):
            continue
        ctx = re.sub(r"\s+", " ", a.parent.parent.get_text(" ", strip=True)).strip()[:300] if a.parent and a.parent.parent else title
        day, period = base.parse_day_period(ctx)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(ctx),
            "course_code": code,
            "title": title,
            "faculty_name": fac_hint,
            "campus_name": None,
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "公開シラバス準拠",
            "credits": 2.0,
            "syllabus_url": href,
            "raw_syllabus_text": ctx,
        }
    return list(out.values())


def extract_hosei_form_and_faculties(top_html: str, year: str) -> Tuple[Dict[str, str], List[Tuple[str, str]]]:
    soup = BeautifulSoup(top_html, "lxml")
    form = soup.find("form")
    payload: Dict[str, str] = {}
    faculties: List[Tuple[str, str]] = []
    if form:
        for inp in form.find_all("input"):
            nm = (inp.get("name") or "").strip()
            if nm and inp.get("type", "text").lower() in ("hidden", "text"):
                payload[nm] = str(inp.get("value") or "")
        sel = form.find("select", attrs={"name": "gakubu"})
        if sel:
            for opt in sel.find_all("option"):
                val = str(opt.get("value") or "").strip()
                lbl = opt.get_text(strip=True)
                if val and lbl and "選択" not in lbl:
                    faculties.append((val, lbl))
    payload["nendo"] = str(year)
    payload["-find"] = "検索"
    if not faculties:
        faculties = [("", "全学")]
    return payload, faculties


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
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": TOP_URL, "body_snippet": "", "pages_crawled": 0}

    status, final_url, top_html, _ = engine.fetch(TOP_URL)
    diag.update({"http_status": status, "final_url": final_url, "body_snippet": top_html[:500]})
    if status >= 400:
        return [], diag

    base_payload, faculties = extract_hosei_form_and_faculties(top_html, year)
    fac_cap = max_faculties if max_faculties > 0 else len(faculties)
    page_limit = resolve_page_limit(max_pages)

    for fac_val, fac_label in faculties[:fac_cap]:
        guard = PaginationGuard(max_pages=page_limit)
        post_data = dict(base_payload)
        if fac_val:
            post_data["gakubu"] = fac_val

        # Page 1: POST search form (maintains server session state)
        try:
            st, f_url, html, _ = engine.fetch(SHOW_URL, method="POST", data=post_data)
        except Exception:
            continue
        diag.update({"http_status": st, "final_url": f_url, "body_snippet": html[:500]})
        if st >= 400:
            continue

        pg = 1
        while True:
            rows = parse_hosei_list_html(html, f_url, year, fac_hint=fac_label or None)
            if not guard.should_continue([r["course_code"] for r in rows]):
                break
            diag["pages_crawled"] += 1
            for r in rows:
                collected[r["course_code"]] = r
            if pg >= page_limit:
                break
            # Find next page link in result HTML
            soup = BeautifulSoup(html, "lxml")
            next_a = soup.find("a", href=re.compile(rf"page={pg + 1}\b"))
            if not next_a:
                break
            next_url = urllib.parse.urljoin(f_url, next_a["href"])
            try:
                st, f_url, html, _ = engine.fetch(next_url, method="GET")
            except Exception:
                break
            if st >= 400:
                break
            pg += 1
            if delay > 0:
                time.sleep(delay)

    courses = list(collected.values())
    base.enrich_courses_http(engine, courses, delay_sec=delay, existing_codes=existing_codes or set(), max_details=max_details)
    return courses, diag


def run_self_test() -> None:
    rows = parse_hosei_list_html(
        '<div><div><a href="preview.php?no_id=123456">国際政治学</a> 水3</div></div>',
        TOP_URL,
        "2026",
        "法学部",
    )
    assert len(rows) == 1 and rows[0]["course_code"] == "123456"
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
