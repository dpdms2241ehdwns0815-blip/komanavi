#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 3] — Tohoku University (`tohoku`) Dedicated Crawler
=========================================================================
Target: https://qsl.cds.tohoku.ac.jp/ (QuickSyllabus)
Strategy:
  - Fetches `/syllabus/find?type={type}&year={year}` to acquire CSRF `_csrf` token & session cookie
  - Submits POST `/syllabus/search?type=...&year=...` (split by `type` categories: zengaku, faculties)
  - Visits `/syllabus/display/<id>-<year>` detail pages for 100%-full Japanese syllabus text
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
from lib.crawler_engines import SessionHttpEngine, resolve_page_limit, run_with_transient_retry  # noqa: E402

UNIV_ID = "tohoku"
ENGINE_NAME = "quicksyllabus_js"
GRADE = "B"
BASE_URL = "https://qsl.cds.tohoku.ac.jp/"
FIND_URL = "https://qsl.cds.tohoku.ac.jp/syllabus/find"


_TOHOKU_SHORT_FAC_MAP: Dict[str, str] = {
    "文": "文学部",
    "教": "教育学部",
    "法": "法学部",
    "経": "経済学部",
    "理": "理学部",
    "医": "医学部",
    "歯": "歯学部",
    "薬": "薬学部",
    "工": "工学部",
    "農": "農学部",
    "全": "全学教育",
    "国文": "国際文化研究科",
    "環境": "環境科学研究科",
    "生命": "生命科学研究科",
    "医工": "医工学研究科",
    "情報": "情報科学研究科",
}
_TOHOKU_CODE_PREFIX_FAC_MAP: Dict[str, str] = {
    "AB": "農学部", "AM": "農学研究科", "AD": "農学研究科",
    "BD": "生命科学研究科", "BM": "生命科学研究科",
    "CB": "全学教育", "CD": "全研究科",
    "DB": "歯学部", "DD": "歯学研究科", "DM": "歯学研究科",
    "EB": "経済学部", "ED": "経済学研究科", "EM": "経済学研究科",
    "GD": "環境科学研究科", "GM": "環境科学研究科",
    "HB": "医学部保健学科",
    "ID": "情報科学研究科", "IM": "情報科学研究科",
    "JB": "法学部", "JM": "法学研究科", "JD": "法学研究科",
    "KD": "国際文化研究科", "KM": "国際文化研究科",
    "LB": "文学部", "LM": "文学研究科", "LD": "文学研究科",
    "MB": "医学部", "MD": "医学系研究科", "MM": "医学系研究科", "M0": "医学系研究科", "M4": "医学系研究科",
    "PB": "教育学部", "PD": "教育学研究科", "PM": "教育学研究科",
    "SB": "理学部", "SD": "理学研究科", "SM": "理学研究科",
    "TB": "工学部", "TD": "工学研究科", "TM": "工学研究科",
    "WD": "医工学研究科", "WM": "医工学研究科",
    "YB": "薬学部", "YD": "薬学研究科", "YM": "薬学研究科",
}


def normalize_tohoku_faculty(raw_school: Optional[str], course_code: str = "") -> Optional[str]:
    s = re.sub(r"\s+", " ", str(raw_school or "")).strip()
    if s:
        if s in _TOHOKU_SHORT_FAC_MAP:
            return _TOHOKU_SHORT_FAC_MAP[s]
        return s[:60]
    p2 = str(course_code or "").strip().upper()[:2]
    return _TOHOKU_CODE_PREFIX_FAC_MAP.get(p2)


def parse_tohoku_search_html(html: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a", href=re.compile(r"/syllabus/display/", re.I)):
        href = urllib.parse.urljoin(BASE_URL, a["href"])
        slug = href.rstrip("/").split("/")[-1]
        code = slug.upper()
        if code in out:
            continue
        tr = a.find_parent("tr")
        ctx = re.sub(r"\s+", " ", tr.get_text(" ", strip=True)).strip() if tr else a.get_text(" ", strip=True)
        cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")] if tr else []
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not title and cells:
            title = next((c for c in cells if len(c) >= 2 and not re.fullmatch(r"[A-Za-z0-9\-]+", c)), code)
        if not title:
            title = code
        day, period = base.parse_day_period(ctx)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(ctx),
            "course_code": code,
            "title": title,
            "faculty_name": None,
            "campus_name": "川内キャンパス",
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "QuickSyllabus確認",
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
    engine = SessionHttpEngine(delay_sec=delay)
    diag: Dict[str, Any] = {"http_status": None, "final_url": BASE_URL, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}

    status, final_url, home_html, _ = engine.fetch(BASE_URL)
    diag.update({"http_status": status, "final_url": final_url, "body_snippet": home_html[:500]})
    if status >= 400:
        return [], diag

    s_home = BeautifulSoup(home_html, "lxml")
    find_links = list(
        dict.fromkeys(
            urllib.parse.urljoin(final_url, a["href"])
            for a in s_home.find_all("a", href=re.compile(r"/syllabus/find\?type=", re.I))
        )
    )
    if not find_links:
        find_links = [f"{FIND_URL}?type=bungaku&year={year}", f"{FIND_URL}?type=zengaku&year={year}"]
    else:
        # Put faculty catalogs before zengaku so 1-faculty dry-runs sample full detailed syllabi first
        find_links.sort(key=lambda u: 1 if "type=zengaku" in u else 0)

    page_limit = resolve_page_limit(max_pages)
    cap = max_faculties if max_faculties > 0 else len(find_links)
    details_remaining = max_details
    existing = existing_codes or set()

    for fl in find_links[:cap]:
        try:
            st0, f_url0, f_html, _ = run_with_transient_retry(lambda u=fl: engine.fetch(u), max_retries=1, wait_sec=3.0, label="tohoku_find")
        except Exception:
            continue
        if st0 >= 400:
            continue
        sf = BeautifulSoup(f_html, "lxml")
        qs_parsed = urllib.parse.parse_qs(urllib.parse.urlparse(fl).query)
        t_param = (qs_parsed.get("type") or ["bungaku"])[0]
        form = sf.find("form")
        action = urllib.parse.urljoin(f_url0, form.get("action") or f"/syllabus/search?type={t_param}&year={year}") if form else f"{BASE_URL}syllabus/search?type={t_param}&year={year}"
        csrf_inp = sf.find("input", attrs={"name": "_csrf"})
        csrf_val = str(csrf_inp.get("value") or "") if csrf_inp else ""
        try:
            st, f_url, html, _ = run_with_transient_retry(
                lambda a=action, c=csrf_val: engine.fetch(a, method="POST", data={"_csrf": c, "query_string": ""}),
                max_retries=1,
                wait_sec=3.0,
                label=f"tohoku_{t_param}",
            )
        except Exception:
            continue
        diag.update({"http_status": st, "final_url": f_url, "body_snippet": html[:500]})
        if st >= 400:
            continue
        diag["pages_crawled"] += 1
        fac_new: List[Dict[str, Any]] = []
        first_rows = parse_tohoku_search_html(html, year)
        for r in first_rows:
            if r["course_code"] not in collected:
                collected[r["course_code"]] = r
                fac_new.append(r)

        # Follow infinite-scroll JSON endpoint /syllabus/search_more
        if page_limit > 1:
            from lib.crawler_engines import PaginationGuard  # local import to keep header untouched
            guard = PaginationGuard(max_pages=page_limit)
            guard.should_continue([r["course_code"] for r in first_rows])
            skip = len(first_rows)
            while diag["pages_crawled"] < page_limit:
                more_url = (
                    f"{BASE_URL}syllabus/search_more?skip={skip}&type={urllib.parse.quote(t_param)}"
                    f"&year={urllib.parse.quote(str(year))}&query_string="
                )
                try:
                    mst, _, mbody, _ = run_with_transient_retry(
                        lambda u=more_url: engine.fetch(u),
                        max_retries=1,
                        wait_sec=2.0,
                        label=f"tohoku_more_{skip}",
                    )
                except Exception:
                    break
                if mst >= 400 or not mbody.strip().startswith("{"):
                    break
                import json as _json
                try:
                    payload = _json.loads(mbody)
                except Exception:
                    break
                items = payload.get("syllabus_data") or []
                if not items:
                    break
                page_codes: List[str] = []
                for it in items:
                    src = it.get("_source") or {}
                    pg_slug = str(src.get("page") or "").strip()
                    if not pg_slug:
                        continue
                    code = pg_slug.upper()
                    page_codes.append(code)
                    if code not in collected:
                        day, period = base.parse_day_period(str(src.get("day") or ""))
                        row_obj = {
                            "university_id": UNIV_ID,
                            "academic_year": str(year),
                            "semester": base.normalize_semester(str(src.get("semester") or "")),
                            "course_code": code,
                            "title": str(src.get("title") or code).strip(),
                            "faculty_name": normalize_tohoku_faculty(src.get("school"), code),
                            "campus_name": "川内キャンパス",
                            "professor_name": str(src.get("teacher") or "")[:60] or None,
                            "day": day,
                            "period": period,
                            "room": "QuickSyllabus確認",
                            "credits": 2.0,
                            "syllabus_url": f"{BASE_URL}syllabus/display/{pg_slug}",
                            "raw_syllabus_text": str(src.get("summary") or "")[:300],
                        }
                        collected[code] = row_obj
                        fac_new.append(row_obj)
                if not guard.should_continue(page_codes):
                    break
                diag["pages_crawled"] += 1
                skip += len(items)
                if delay > 0:
                    time.sleep(delay)

        if fac_new and (max_details == 0 or details_remaining > 0):
            batch_cap = details_remaining if max_details > 0 else 0
            base.enrich_courses_http(engine, fac_new, delay_sec=delay, existing_codes=existing, max_details=batch_cap)
            if max_details > 0:
                details_remaining = max(0, details_remaining - len(fac_new))
        if delay > 0:
            time.sleep(delay)

    return list(collected.values()), diag


def run_self_test() -> None:
    rows = parse_tohoku_search_html(
        '<table><tr><td><a href="/syllabus/display/jmp0001-2026">哲学入門</a></td><td>月2</td></tr></table>',
        "2026",
    )
    assert len(rows) == 1 and rows[0]["course_code"] == "JMP0001-2026" and rows[0]["day"] == 0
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
