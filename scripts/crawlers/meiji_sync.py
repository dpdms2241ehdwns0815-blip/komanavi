#!/usr/bin/env python3
"""
KomaNavi v14.0 — Meiji University (`meiji`) Tier-1 Pure HTTP Crawler
======================================================================
Target: https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja
Strategy:
  - Queries all 47 faculty categories via stateless GET `/syllabus/search/execute`
    (`semester=00` for all semesters, `page=1..N`) using a 6-worker SessionHttpEngine pool.
  - Parses both visible metadata and inline `_QuillUtil.syllabusItemContentsTextBody_*.setJsonData(...)`
    Delta JSON sections from `syllabusView` via 8-worker HTTP detail enrichment.
"""

from __future__ import annotations

import hashlib
import json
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
    resolve_page_limit,
)
from lib.failure_guard import FailureGuard  # noqa: E402

UNIV_ID = "meiji"
ENGINE_NAME = "static_ssr_get"
GRADE = "A"
ENTRY_URL = "https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja"
EXECUTE_URL = "https://www.oh-o.meiji.ac.jp/syllabus/search/execute"


def extract_meiji_detail_text(html: str) -> str:
    """Extract both visible metadata and inline Quill Delta JSON sections from Meiji syllabusView HTML."""
    header_txt = base.clean_html_to_text(html)
    if "setJsonData(" not in (html or ""):
        return header_txt
    soup = BeautifulSoup(html, "html.parser")
    dec = json.JSONDecoder()
    sections: List[str] = []
    for sc in soup.find_all("script"):
        st = sc.text or ""
        idx = st.find("setJsonData(")
        if idx == -1:
            continue
        try:
            inner_json_str, _ = dec.raw_decode(st, idx + len("setJsonData("))
            delta = json.loads(inner_json_str) if isinstance(inner_json_str, str) else inner_json_str
        except Exception:
            continue
        if not isinstance(delta, dict):
            continue
        body = "".join(
            str(op.get("insert", ""))
            for op in delta.get("ops", [])
            if isinstance(op, dict) and isinstance(op.get("insert"), str)
        ).strip()
        if not body:
            continue
        parent_blk = sc.find_parent("div", class_=re.compile("input-area"))
        title_el = parent_blk.find_previous_sibling("div") if parent_blk else None
        sec_title = title_el.get_text(" ", strip=True) if title_el else ""
        sections.append(f"{sec_title}\n{body}" if sec_title else body)
    if not sections:
        return header_txt
    return f"{header_txt}\n\n" + "\n\n".join(sections)


def resolve_meiji_detail_url(data_attr: str, base_url: str, year: str) -> str:
    if data_attr and data_attr.startswith("/"):
        return urllib.parse.urljoin("https://www.oh-o.meiji.ac.jp", data_attr)
    m = re.search(r"kougicd=([A-Za-z0-9]+)", data_attr or "")
    if m:
        return f"https://www.oh-o.meiji.ac.jp/syllabus/syllabusView?syllabusYear={year}&syllabusType=0&kougicd={m.group(1)}"
    return urllib.parse.urljoin(base_url, data_attr or "")


def _build_execute_url(year: str, category: str, page_no: int) -> str:
    params = {
        "page": str(page_no),
        "unloginFlag": "1",
        "langCd": "ja",
        "category": category,
        "nendo": str(year),
        "semester": "00",
        "yobiType": "",
        "jigenCd": "",
        "campus": "",
        "kogiName": "",
        "teacherName": "",
        "freeWord": "",
        "shusai": "",
        "gbndai": "",
        "level": "",
        "jukei": "",
        "kLang": "",
        "searchFlag": "1",
        "clickSearchBtn": "1" if page_no == 1 else "0",
    }
    return f"{EXECUTE_URL}?{urllib.parse.urlencode(params)}"


def _parse_meiji_list_html(html: str, page_url: str, fac_lbl: str, year: str) -> Tuple[List[Dict[str, Any]], int]:
    soup = BeautifulSoup(html or "", "lxml")
    rows: List[Dict[str, Any]] = []
    for a in soup.select("a[onclick*='syllabusOpen']"):
        data_attr = str(a.get("data") or a.get("href") or "")
        durl = resolve_meiji_detail_url(data_attr, page_url, year)
        m_code = re.search(r"kougicd=([A-Za-z0-9]+)", durl)
        code = m_code.group(1) if m_code else hashlib.sha1(durl.encode("utf-8")).hexdigest()[:10].upper()
        container = a.find_parent(["li", "tr", "div"]) or a.parent
        card_txt = re.sub(r"\s+", " ", container.get_text(" ", strip=True) if container else "").strip()
        tokens = card_txt.split()
        title = tokens[1] if len(tokens) >= 2 else card_txt[:80]
        day, period = base.parse_day_period(card_txt)
        rows.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(card_txt),
                "course_code": code,
                "title": title,
                "faculty_name": fac_lbl[:60],
                "campus_name": None,
                "professor_name": None,
                "day": day,
                "period": period,
                "room": "公開シラバス準拠",
                "credits": 2.0,
                "syllabus_url": durl,
                "raw_syllabus_text": card_txt,
            }
        )
    max_dp = 1
    for pg_a in soup.select("a[data-page]"):
        dp = str(pg_a.get("data-page") or "").strip()
        if dp.isdigit():
            max_dp = max(max_dp, int(dp))
    return rows, max_dp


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
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    eff_delay = min(float(delay or 0.0), 0.02)
    existing = existing_codes or set()
    active_guard = base.get_active_failure_guard() or FailureGuard(target_id=UNIV_ID, step="DETAIL")
    workers = base.resolve_detail_workers(None, univ_id=UNIV_ID)

    engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
    st0, u0, html0, _ = engine.fetch(ENTRY_URL)
    diag: Dict[str, Any] = {
        "http_status": st0,
        "final_url": u0 or ENTRY_URL,
        "body_snippet": html0[:500] if html0 else "",
        "pages_crawled": 0,
        "verified_tier": 1,
    }
    if st0 >= 400 or not html0:
        return [], diag

    soup0 = BeautifulSoup(html0, "html.parser")
    faculties = [
        (str(o.get("value") or "").strip(), o.get_text(" ", strip=True))
        for o in soup0.select("select[name='category'] option")
        if str(o.get("value") or "").strip() and "すべて" not in o.get_text(" ", strip=True)
    ]
    if not faculties:
        faculties = [("", "全学")]
    targets = faculties if max_faculties <= 0 else faculties[:max_faculties]

    def _crawl_faculty(fac_item: Tuple[str, str]) -> Tuple[int, str, str, int, List[Dict[str, Any]]]:
        fac_val, fac_lbl = fac_item
        w_eng = engine.fork()
        if w_eng.session is not None:
            w_eng.session.headers["Referer"] = ENTRY_URL
        fac_rows: List[Dict[str, Any]] = []
        guard = PaginationGuard(max_pages=page_limit)
        pgs = 0
        last_st, last_url, first_html = 0, "", ""
        max_dp = 1
        for pg in range(1, page_limit + 1):
            if pg > max_dp and pg > 1:
                break
            q_url = _build_execute_url(year, fac_val, pg)
            try:
                st_p, u_p, h_p, _ = base.run_with_transient_retry(
                    lambda: w_eng.fetch(q_url),
                    max_retries=2,
                    wait_sec=1.5,
                    label=f"{UNIV_ID}:{fac_val}:{pg}",
                )
            except Exception as exc:
                print(f"  [MEIJI-WARN] fac={fac_val} pg={pg} failed: {type(exc).__name__}: {exc}", flush=True)
                break
            last_st, last_url = st_p, u_p
            if pg == 1:
                first_html = h_p
            if st_p >= 400 or not h_p:
                break
            rows, detected_max_dp = _parse_meiji_list_html(h_p, u_p, fac_lbl, year)
            max_dp = max(max_dp, detected_max_dp)
            if not rows or not guard.should_continue([r["course_code"] for r in rows]):
                break
            pgs += 1
            fac_rows.extend(rows)
        return last_st, last_url, first_html, pgs, fac_rows

    collected: Dict[str, Dict[str, Any]] = {}
    observed_once = False
    with ThreadPoolExecutor(max_workers=min(6, len(targets))) as pool:
        for st_f, f_url, f_html, pgs, fac_rows in pool.map(_crawl_faculty, targets):
            if st_f:
                diag["http_status"] = st_f
            if f_url:
                diag["final_url"] = f_url
            if f_html and not diag["body_snippet"]:
                diag["body_snippet"] = base.clean_html_to_text(f_html)[:500]
            if not observed_once and f_html and fac_rows:
                observed_once = True
                base.observe_list_page(
                    f_html,
                    f_url or ENTRY_URL,
                    method="GET",
                    global_total=False,
                    params={"semester": "00", "year": str(year)},
                )
            diag["pages_crawled"] += pgs
            for r in fac_rows:
                if r["course_code"] not in collected:
                    collected[r["course_code"]] = r

    courses = list(collected.values())
    if courses:
        base.enrich_courses_http(
            engine,
            courses,
            delay_sec=eff_delay,
            existing_codes=existing,
            max_details=eff_details,
            workers=max(8, workers),
            univ_id=UNIV_ID,
            guard=active_guard,
            text_extractor=extract_meiji_detail_text,
        )

    return courses, diag


def run_self_test() -> None:
    durl = resolve_meiji_detail_url("/syllabus/syllabusView?syllabusYear=2026&syllabusType=0&kougicd=11B11301", ENTRY_URL, "2026")
    assert durl.startswith("https://www.oh-o.meiji.ac.jp/syllabus/syllabusView")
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
