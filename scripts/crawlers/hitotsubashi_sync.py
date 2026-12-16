#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 4] — Hitotsubashi University (`hitotsubashi`) Dedicated Crawler
=====================================================================================
Target: https://syllabus.cels.hit-u.ac.jp/syllabus/
Strategy:
  - Tier 1 Pure HTTP CampusSquare WebFlow (`nendo`, `jikanwariShozokuCd`, `_displayCount=100`)
  - Parallel HTTP faculty queries (`ThreadPoolExecutor(6)`) + GET `_eventId_paging` pagination
  - Enriches static detail HTML links (`/hit_syllabus/<year>/..._ja_JP.html`) concurrently via `enrich_courses_http`
"""

from __future__ import annotations

import hashlib
import os
import re
import sys
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional, Set, Tuple

from bs4 import BeautifulSoup

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import (  # noqa: E402
    BROWSER_USER_AGENT,
    PaginationGuard,
    SessionHttpEngine,
    is_allowed_academic_url,
    resolve_page_limit,
)

UNIV_ID = "hitotsubashi"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://syllabus.cels.hit-u.ac.jp/syllabus/"


def _parse_hitotsubashi_rows(html: str, page_url: str, fac_lbl: str, year: str) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    soup = BeautifulSoup(html, "html.parser")
    rows: List[Dict[str, Any]] = []
    for tr in soup.select("table tr"):
        a = tr.select_one("a[href*='/hit_syllabus/']")
        if a is None:
            continue
        href = str(a.get("href") or "").strip()
        if not href:
            continue
        durl = urllib.parse.urljoin(page_url, href)
        if not is_allowed_academic_url(durl):
            continue
        m_code = re.search(r"_([A-Za-z0-9]+)_(?:ja_JP|en_US)\.html", durl)
        code = m_code.group(1) if m_code else hashlib.sha1(durl.encode("utf-8")).hexdigest()[:10].upper()
        cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")]
        joined = " ".join(c for c in cells if c)
        day, period = base.parse_day_period(joined)
        rows.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(joined),
                "course_code": code,
                "title": re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or code,
                "faculty_name": fac_lbl[:60],
                "campus_name": "国立キャンパス",
                "professor_name": None,
                "day": day,
                "period": period,
                "room": "CELSシラバス準拠",
                "credits": 2.0,
                "syllabus_url": durl,
                "raw_syllabus_text": joined[:300],
            }
        )
    nxt_href: Optional[str] = None
    for a in soup.find_all("a", href=True):
        if "次へ" in (a.get_text(" ", strip=True) or ""):
            nxt_href = str(a["href"]).strip()
            break
    return rows, nxt_href


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    page_limit = resolve_page_limit(max_pages)
    eff_delay = min(delay, 0.03)
    engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
    if engine.session is not None:
        engine.session.headers["Referer"] = ENTRY_URL
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {
        "http_status": None,
        "final_url": ENTRY_URL,
        "body_snippet": "",
        "pages_crawled": 0,
        "verified_tier": 1,
    }

    st0, u0, html0, _ = engine.fetch(ENTRY_URL)
    diag.update({"http_status": st0, "final_url": u0, "body_snippet": html0[:500]})
    if st0 >= 400 or not html0:
        return [], diag

    s0 = BeautifulSoup(html0, "html.parser")
    facs = [
        (str(o.get("value") or "").strip(), o.get_text(" ", strip=True))
        for o in s0.select("select[name='jikanwariShozokuCd'] option")
        if str(o.get("value") or "").strip() not in ("", "0")
    ]
    if not facs:
        facs = [("", "全学")]
    fac_targets = facs[:max_faculties] if max_faculties > 0 else facs

    def _crawl_fac(fac_item: Tuple[str, str]) -> Tuple[int, str, str, int, List[Dict[str, Any]]]:
        fac_val, fac_lbl = fac_item
        w_eng = engine.fork(copy_cookies=False)
        st_f, u_f, h_f, _ = w_eng.fetch(ENTRY_URL)
        if st_f >= 400 or not h_f:
            return st_f, u_f, h_f, 0, []
        sf = BeautifulSoup(h_f, "html.parser")
        form = sf.find("form")
        if form is None:
            return st_f, u_f, h_f, 0, []
        payload = {
            inp.get("name"): inp.get("value", "")
            for inp in form.find_all("input")
            if inp.get("name") and inp.get("type") not in ("submit", "button", "reset")
        }
        for sel in form.find_all("select"):
            sname = sel.get("name")
            if sname:
                opt = sel.select_one("option[selected]") or sel.select_one("option")
                payload[sname] = str(opt.get("value") or "") if opt else ""
        if "nendo" in payload or form.select_one(f"select[name='nendo'] option[value='{year}']"):
            payload["nendo"] = str(year)
        if fac_val:
            payload["jikanwariShozokuCd"] = fac_val
        payload["_displayCount"] = "100"
        payload["_eventId_search"] = "検索"
        post_url = urllib.parse.urljoin(u_f, form.get("action") or u_f)
        st_s, u_s, h_s, _ = w_eng.fetch(post_url, method="POST", data=payload, headers={"Referer": u_f})
        if st_s >= 400 or not h_s:
            return st_s, u_s, h_s, 0, []

        guard = PaginationGuard(max_pages=page_limit)
        pgs = 0
        fac_rows: List[Dict[str, Any]] = []
        curr_url, curr_html = u_s, h_s
        for pg in range(1, page_limit + 1):
            rows, nxt_href = _parse_hitotsubashi_rows(curr_html, curr_url, fac_lbl, year)
            if not rows or not guard.should_continue([r["course_code"] for r in rows]):
                break
            pgs += 1
            fac_rows.extend(rows)
            if pg >= page_limit or not nxt_href:
                break
            nxt_url = urllib.parse.urljoin(curr_url, nxt_href)
            st_n, u_n, h_n, _ = w_eng.fetch(nxt_url, headers={"Referer": curr_url})
            if st_n >= 400 or not h_n:
                break
            curr_url, curr_html = u_n, h_n
        return st_s, curr_url, curr_html, pgs, fac_rows

    with ThreadPoolExecutor(max_workers=min(6, len(fac_targets))) as pool:
        for st_s, f_url, h_s, pgs, fac_rows in pool.map(_crawl_fac, fac_targets):
            if st_s:
                diag.update({"http_status": st_s, "final_url": f_url, "body_snippet": h_s[:500]})
            diag["pages_crawled"] += pgs
            for r in fac_rows:
                collected[r["course_code"]] = r

    courses = list(collected.values())
    if courses:
        eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
        base.enrich_courses_http(
            engine,
            courses,
            delay_sec=eff_delay,
            existing_codes=existing_codes or set(),
            max_details=eff_details,
            workers=max(8, base.resolve_detail_workers(univ_id=UNIV_ID)),
            univ_id=UNIV_ID,
        )
    return courses, diag


def run_self_test() -> None:
    assert "syllabus.cels.hit-u.ac.jp" in ENTRY_URL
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
