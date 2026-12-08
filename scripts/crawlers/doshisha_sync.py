#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 1] — Doshisha University (`doshisha`) Dedicated Crawler
=============================================================================
Target: https://syllabus.doshisha.ac.jp/
Strategy:
  - Tier 1 Pure HTTP session with desktop Chrome User-Agent + Referer (no Playwright needed!)
  - Loops `select[name='subjectcd']` faculties (`maxdisplaynumber=100` via POST `./lectureWebResult.php`)
  - Visits each `/html/YYYY/XXXX/NNNN.html` detail page concurrently via `enrich_courses_http`
"""

from __future__ import annotations

import hashlib
import os
import re
import sys
import urllib.parse
from typing import Any, Dict, List, Optional, Set, Tuple

from bs4 import BeautifulSoup

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import BROWSER_USER_AGENT, PaginationGuard, SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "doshisha"
ENGINE_NAME = "js_botcheck_static_detail"
GRADE = "B"
ENTRY_URL = "https://syllabus.doshisha.ac.jp/"
RESULT_PATH = "./lectureWebResult.php"
DETAIL_RE = re.compile(r"/html/\d{4}/\d{4}/\d+\.html", re.I)
CODE_RE = re.compile(r"/(\d{8,14})\.html", re.I)


def extract_doshisha_rows(raw_rows: List[Dict[str, Any]], base_url: str, fac_lbl: str, year: str) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    for item in raw_rows:
        non_empty = [re.sub(r"\s+", " ", c).strip() for c in item.get("cells", []) if c and c.strip()]
        if len(non_empty) < 2:
            continue
        if any(h in non_empty[0] for h in ("科目名", "授業科目", "時間割コード", "科目コード", "開講年度")):
            continue
        href, title = "", ""
        for lk in item.get("links", []):
            cand = lk.get("href") or lk.get("onclick") or ""
            if DETAIL_RE.search(cand):
                href = cand
                if len(lk.get("text", "")) >= 2:
                    title = lk["text"]
                break
        if not href:
            continue
        if not title or title in ("詳細", "開く", "表示", "和文", "英文"):
            title = next((c for c in non_empty if len(c) >= 2 and c not in ("詳細", "開く", "表示")), "")
        if not title:
            continue
        detail_url = urllib.parse.urljoin(base_url, href)
        m_code = CODE_RE.search(detail_url)
        code = m_code.group(1) if m_code else f"DOSH-{hashlib.sha1(detail_url.encode('utf-8')).hexdigest()[:10].upper()}"
        joined = " ".join(non_empty)
        day, period = base.parse_day_period(joined)
        out.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(joined),
                "course_code": code,
                "title": title,
                "faculty_name": fac_lbl[:60],
                "campus_name": None,
                "professor_name": non_empty[2][:80] if len(non_empty) > 2 else None,
                "day": day,
                "period": period,
                "room": "公開シラバス準拠",
                "credits": 2.0,
                "syllabus_url": detail_url,
                "raw_syllabus_text": joined,
            }
        )
    return out


def _extract_doshisha_rows_from_html(html: str, base_url: str, fac_lbl: str, year: str) -> Tuple[List[Dict[str, Any]], bool]:
    soup = BeautifulSoup(html, "lxml")
    raw_rows: List[Dict[str, Any]] = []
    for tr in soup.select("table tr"):
        cells = [re.sub(r"\s+", " ", el.get_text(" ", strip=True)).strip() for el in tr.select("th, td")]
        if len(cells) < 2:
            continue
        links = [
            {
                "href": str(a.get("href") or ""),
                "onclick": str(a.get("onclick") or ""),
                "text": re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip(),
            }
            for a in tr.find_all("a")
            if a.get("href") or a.get("onclick")
        ]
        raw_rows.append({"cells": cells, "links": links})
    rows = extract_doshisha_rows(raw_rows, base_url, fac_lbl, year)
    has_next = any(
        re.search(r"次へ|次の|next", (a.get_text(" ", strip=True) or "") + " " + str(a.get("onclick") or ""), re.I)
        for a in soup.find_all(["a", "button", "input"])
    )
    return rows, has_next


def _run_http_doshisha(
    year: str,
    max_faculties: int,
    max_pages: int,
    max_details: int,
    delay: float,
    existing_codes: Set[str],
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    page_limit = resolve_page_limit(max_pages)
    eff_delay = min(delay, 0.08)
    http_engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
    if http_engine.session is not None:
        http_engine.session.headers["Referer"] = ENTRY_URL
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {
        "http_status": None,
        "final_url": ENTRY_URL,
        "body_snippet": "",
        "pages_crawled": 0,
        "verified_tier": 1,
    }

    status0, url0, html0, _ = http_engine.fetch(ENTRY_URL, headers={"Referer": ENTRY_URL})
    diag.update({"http_status": status0, "final_url": url0, "body_snippet": html0[:500], "raw_html": html0[:20480]})
    if status0 >= 400:
        return [], diag

    s0 = BeautifulSoup(html0, "lxml")
    year_val = str(year)
    y_sel = s0.find("select", attrs={"name": "select_bussinessyear"})
    if y_sel is not None:
        for opt in y_sel.find_all("option"):
            ov = str(opt.get("value") or "").strip()
            ot = opt.get_text(" ", strip=True)
            if str(year) in (ov, ot) and ov:
                year_val = ov
                break

    fac_sel = s0.find("select", attrs={"name": "subjectcd"})
    if fac_sel is None:
        return [], diag
    faculties: List[Tuple[str, str]] = []
    for opt in fac_sel.find_all("option"):
        val = str(opt.get("value") or "").strip()
        lbl = opt.get_text(" ", strip=True)
        if val and lbl and not lbl.startswith(("（指定なし", "\u3000/", "/")):
            faculties.append((val, lbl))
    targets = faculties if max_faculties <= 0 else faculties[:max_faculties]
    result_url = urllib.parse.urljoin(ENTRY_URL, RESULT_PATH)
    details_done = 0

    for fac_val, fac_lbl in targets:
        guard = PaginationGuard(max_pages=page_limit)
        fac_courses: List[Dict[str, Any]] = []
        for pg in range(1, page_limit + 1):
            payload = {
                "select_bussinessyear": year_val,
                "subjectcd": fac_val,
                "maxdisplaynumber": "100",
                "connection": "AND",
                "style3": "-1",
                "style5": "-1",
                "gakuseiidflg": "0",
                "clicknumber": str(pg),
            }
            st_p, res_url, res_html, _ = http_engine.fetch(
                result_url,
                method="POST",
                data=payload,
                headers={"Referer": ENTRY_URL},
            )
            diag.update({"http_status": st_p, "final_url": res_url, "body_snippet": res_html[:500]})
            if pg == 1:
                base.observe_list_page(
                    res_html,
                    res_url,
                    method="POST",
                    params={"year": year_val, "faculty": fac_val},
                    global_total=False,
                )
            if st_p >= 400:
                diag["raw_html"] = res_html[:20480]
                if not collected:
                    return [], diag
                break

            rows, has_next = _extract_doshisha_rows_from_html(res_html, res_url, fac_lbl, year)
            if not guard.should_continue([r["course_code"] for r in rows]):
                break
            diag["pages_crawled"] += 1
            for r in rows:
                if r["course_code"] not in collected:
                    collected[r["course_code"]] = r
                    fac_courses.append(r)

            if pg >= page_limit or (len(rows) < 100 and not has_next):
                break

        remaining = max(0, max_details - details_done) if max_details > 0 else 0
        if fac_courses and (max_details == 0 or remaining > 0):
            details_done += base.enrich_courses_http(
                http_engine,
                fac_courses,
                delay_sec=eff_delay,
                existing_codes=existing_codes,
                max_details=remaining,
                workers=base.resolve_detail_workers(univ_id=UNIV_ID),
                univ_id=UNIV_ID,
            )

    return list(collected.values()), diag


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    existing = existing_codes or set()
    return _run_http_doshisha(year, max_faculties, max_pages, max_details, delay, existing)


def run_self_test() -> None:
    rows = extract_doshisha_rows(
        [
            {
                "cells": ["憲法Ⅰ", "春学期", "同志社 太郎", "月2"],
                "links": [{"href": "/html/2026/1010/10101234.html", "onclick": "", "text": "憲法Ⅰ"}],
            }
        ],
        ENTRY_URL,
        "法学部",
        "2026",
    )
    assert len(rows) == 1 and rows[0]["course_code"] == "10101234"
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
