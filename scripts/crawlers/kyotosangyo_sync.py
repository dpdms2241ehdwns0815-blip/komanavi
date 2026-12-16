#!/usr/bin/env python3
"""
KomaNavi v13.10 — Kyoto Sangyo University (`kyotosangyo`) Dedicated Crawler
=============================================================================
Target: https://syllabus.kyoto-su.ac.jp/syllabus_search/
Strategy:
  - Uses PlaywrightFormEngine to submit faculty (`kaikouGakubu`) + year (`rishuuNendo`)
    searches against the JSP syllabus search app, yielding direct links to static detail pages
    (`https://syllabus.kyoto-su.ac.jp/syllabus/html/2026/<id>.html`).
  - Fetches 100%-full Japanese syllabus HTML via `SessionHttpEngine`.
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
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, SessionHttpEngine, is_allowed_academic_url  # noqa: E402

UNIV_ID = "kyotosangyo"
ENGINE_NAME = "jsp_session"
GRADE = "B"
ENTRY_URL = "https://syllabus.kyoto-su.ac.jp/syllabus_search/"


def parse_kyotosangyo_results_html(
    html: str,
    year: str,
    base_url: str = ENTRY_URL,
    faculty_hint: Optional[str] = None,
) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a", href=re.compile(r"/syllabus/html/\d+/|syllabus/html/\d+/", re.I)):
        href = urllib.parse.urljoin(base_url, a["href"])
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not title:
            continue
        code_m = re.search(r"/syllabus/html/(\d+)/([^/.]+)\.html", href)
        code = f"KSU-{code_m.group(1)}-{code_m.group(2)}" if code_m else os.path.basename(href).split(".")[0].upper()[:24]
        if code in out:
            continue
        tr = a.find_parent("tr")
        row_cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")] if tr else []
        row_ctx = " ".join(row_cells) if row_cells else title
        sem_txt = row_cells[0] if len(row_cells) >= 1 else row_ctx
        sched_txt = next(
            (c for c in row_cells if re.search(r"[月火水木金土日]曜|集中", c)),
            row_cells[1] if len(row_cells) >= 2 else row_ctx,
        )
        raw_fac = faculty_hint or (row_cells[2] if len(row_cells) >= 3 else None)
        # Never store weekday/schedule strings in faculty_name
        if raw_fac and re.search(r"[月火水木金土日]曜|^[0-9０-９]+限|^集中", raw_fac):
            raw_fac = None
        prof_txt = row_cells[5] if len(row_cells) >= 6 and not re.fullmatch(r"[0-9０-９]+年次", row_cells[5]) else None
        day, period = base.parse_day_period(sched_txt)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(sem_txt),
            "course_code": code,
            "title": title,
            "faculty_name": raw_fac,
            "campus_name": "神山キャンパス",
            "professor_name": prof_txt,
            "day": day,
            "period": period,
            "room": "京産大シラバス確認",
            "credits": 2.0,
            "syllabus_url": href,
            "raw_syllabus_text": row_ctx[:300],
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
    from playwright.sync_api import sync_playwright

    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}
    browser = None
    context = None
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
            context.route(
                "**/*",
                lambda r: r.abort()
                if (r.request.resource_type in BLOCKED_RESOURCE_TYPES or (r.request.is_navigation_request() and not is_allowed_academic_url(r.request.url)))
                else r.continue_(),
            )
            page = context.new_page()
            resp = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=30000)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url
            page.wait_for_timeout(800)

            fac_opts: List[Tuple[str, str]] = [
                (str(item["v"]).strip(), str(item["t"]).strip())
                for item in page.evaluate(
                    "() => Array.from(document.querySelectorAll(\"select[name='kaikouGakubu'] option\")).map(o => ({v: o.value, t: (o.innerText || '').trim()})).filter(x => x.v && x.v.trim() !== '')"
                )
            ]
            if not fac_opts:
                fac_opts = [("001", ""), ("004", "")]
            cap = max_faculties if max_faculties > 0 else len(fac_opts)

            for idx, (fac_val, fac_lbl) in enumerate(fac_opts[:cap]):
                if idx > 0:
                    page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=25000)
                    page.wait_for_timeout(500)
                if page.locator("select[name='rishuuNendo']").count() > 0:
                    page.select_option("select[name='rishuuNendo']", str(year))
                page.select_option("select[name='kaikouGakubu']", fac_val)
                with page.expect_navigation(timeout=25000):
                    page.click("input[name='search']")
                page.wait_for_load_state("domcontentloaded")
                html = page.content()
                diag.update({"final_url": page.url, "body_snippet": html[:500]})
                rows = parse_kyotosangyo_results_html(html, year, base_url=page.url, faculty_hint=fac_lbl or None)
                if rows:
                    diag["pages_crawled"] += 1
                    for r in rows:
                        collected[r["course_code"]] = r
                if delay > 0:
                    time.sleep(delay)
    finally:
        for obj in (context, browser):
            if obj is not None:
                try:
                    obj.close()
                except Exception:
                    pass

    courses = list(collected.values())
    if courses:
        http_eng = SessionHttpEngine(delay_sec=delay, request_timeout=25.0)
        eff = max_details or (12 if (dry_run and max_pages == 1) else 0)
        base.enrich_courses_http(http_eng, courses, delay_sec=delay, existing_codes=existing_codes or set(), max_details=eff)
    return courses, diag


def run_self_test() -> None:
    sample = (
        '<table><tr><td>通年</td><td>月曜日 ５限</td><td>経済学部</td>'
        '<td><a href="https://syllabus.kyoto-su.ac.jp/syllabus/html/2026/606.html">演習Ⅳ</a></td>'
        '<td>4年次</td><td>八塩 裕之</td></tr></table>'
    )
    rows = parse_kyotosangyo_results_html(sample, "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "KSU-2026-606" and rows[0]["day"] == 0 and rows[0]["period"] == 5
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
