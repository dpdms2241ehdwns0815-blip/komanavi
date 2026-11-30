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
from lib.crawler_engines import SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "tohoku"
ENGINE_NAME = "quicksyllabus_js"
GRADE = "B"
BASE_URL = "https://qsl.cds.tohoku.ac.jp/"
FIND_URL = "https://qsl.cds.tohoku.ac.jp/syllabus/find"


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
    for fl in find_links[:cap]:
        st0, f_url0, f_html, _ = engine.fetch(fl)
        if st0 >= 400:
            continue
        sf = BeautifulSoup(f_html, "lxml")
        qs_parsed = urllib.parse.parse_qs(urllib.parse.urlparse(fl).query)
        t_param = (qs_parsed.get("type") or ["bungaku"])[0]
        form = sf.find("form")
        action = urllib.parse.urljoin(f_url0, form.get("action") or f"/syllabus/search?type={t_param}&year={year}") if form else f"{BASE_URL}syllabus/search?type={t_param}&year={year}"
        csrf_inp = sf.find("input", attrs={"name": "_csrf"})
        csrf_val = str(csrf_inp.get("value") or "") if csrf_inp else ""
        st, f_url, html, _ = engine.fetch(action, method="POST", data={"_csrf": csrf_val, "query_string": ""})
        diag.update({"http_status": st, "final_url": f_url, "body_snippet": html[:500]})
        if st >= 400:
            continue
        diag["pages_crawled"] += 1
        first_rows = parse_tohoku_search_html(html, year)
        for r in first_rows:
            collected[r["course_code"]] = r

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
                mst, _, mbody, _ = engine.fetch(more_url)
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
                    day, period = base.parse_day_period(str(src.get("day") or ""))
                    collected[code] = {
                        "university_id": UNIV_ID,
                        "academic_year": str(year),
                        "semester": base.normalize_semester(str(src.get("semester") or "")),
                        "course_code": code,
                        "title": str(src.get("title") or code).strip(),
                        "faculty_name": str(src.get("school") or "")[:60] or None,
                        "campus_name": "川内キャンパス",
                        "professor_name": str(src.get("teacher") or "")[:60] or None,
                        "day": day,
                        "period": period,
                        "room": "QuickSyllabus確認",
                        "credits": 2.0,
                        "syllabus_url": f"{BASE_URL}syllabus/display/{pg_slug}",
                        "raw_syllabus_text": str(src.get("summary") or "")[:300],
                    }
                if not guard.should_continue(page_codes):
                    break
                diag["pages_crawled"] += 1
                skip += len(items)
                if delay > 0:
                    time.sleep(delay)
        if delay > 0:
            time.sleep(delay)

    courses = list(collected.values())
    base.enrich_courses_http(engine, courses, delay_sec=delay, existing_codes=existing_codes or set(), max_details=max_details)
    return courses, diag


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
