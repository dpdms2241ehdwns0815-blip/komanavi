#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 1] — The University of Tokyo (`utokyo`) Dedicated Crawler
================================================================================
Target: https://catalog.he.u-tokyo.ac.jp/result?q=&type=all&page=N -> /detail?code=...&year=2026
Strategy:
  - Cookie warm-up GET on `/` before querying `/result`
  - Automatic Playwright fallback if HTTP session returns 0 rows or JS gate
  - Enters `/detail?code=...` for 100%-full Japanese syllabus text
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
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, PaginationGuard, SessionHttpEngine  # noqa: E402

UNIV_ID = "utokyo"
ENGINE_NAME = "static_ssr_get"
GRADE = "A"
BASE_URL = "https://catalog.he.u-tokyo.ac.jp/"


def parse_utokyo_list_html(html: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a", href=re.compile(r"(?:^|/)detail\?code=")):
        href = urllib.parse.urljoin(BASE_URL, a["href"])
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
        code = (qs.get("code") or [""])[0].strip()
        if not code or code in out:
            continue
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not title or title in ("詳細", "Detail"):
            continue
        card_text = (
            re.sub(r"\s+", " ", a.parent.parent.get_text(" ", strip=True)).strip()
            if a.parent and a.parent.parent
            else title
        )
        day, period = base.parse_day_period(card_text)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(card_text),
            "course_code": code,
            "title": title,
            "faculty_name": None,
            "campus_name": None,
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "UTAS確認",
            "credits": 2.0,
            "syllabus_url": href,
            "raw_syllabus_text": card_text,
        }
    return list(out.values())


def _crawl_via_playwright(
    year: str,
    max_pages: int,
    max_details: int,
    delay: float,
    existing_codes: Set[str],
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.sync_api import sync_playwright

    guard = PaginationGuard(max_pages=max_pages)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": BASE_URL, "body_snippet": "", "pages_crawled": 0}
    browser = None
    context = None
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
            context.route(
                "**/*",
                lambda r: r.abort() if r.request.resource_type in BLOCKED_RESOURCE_TYPES else r.continue_(),
            )
            page = context.new_page()
            resp = page.goto(BASE_URL, wait_until="domcontentloaded", timeout=45000)
            page.wait_for_timeout(1500)
            pg = 1
            while True:
                url = f"https://catalog.he.u-tokyo.ac.jp/result?q=&type=all&page={pg}"
                resp = page.goto(url, wait_until="domcontentloaded", timeout=45000)
                page.wait_for_timeout(1500)
                html = page.content()
                diag.update({"http_status": resp.status if resp else None, "final_url": page.url, "body_snippet": html[:500]})
                rows = parse_utokyo_list_html(html, year)
                if not guard.should_continue([r["course_code"] for r in rows]):
                    break
                diag["pages_crawled"] = guard.pages_seen
                for r in rows:
                    collected[r["course_code"]] = r
                pg += 1
                if delay > 0:
                    time.sleep(delay)

            courses = list(collected.values())
            targets = [c for c in courses if c["course_code"] not in existing_codes]
            if max_details > 0:
                targets = targets[:max_details]
            dpage = context.new_page()
            for idx, c in enumerate(targets, 1):
                try:
                    dpage.goto(c["syllabus_url"], wait_until="domcontentloaded", timeout=25000)
                    dpage.wait_for_timeout(600)
                    txt = dpage.locator("body").inner_text()
                    base.enrich_course_with_detail_text(c, txt, detail_url=dpage.url)
                except Exception:
                    pass
                if delay > 0 and idx < len(targets):
                    time.sleep(delay)
    finally:
        for obj in (context, browser):
            if obj is not None:
                try:
                    obj.close()
                except Exception:
                    pass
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
    engine = SessionHttpEngine(delay_sec=delay)
    guard = PaginationGuard(max_pages=max_pages)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": BASE_URL, "body_snippet": "", "pages_crawled": 0}
    existing = existing_codes or set()

    # Cookie warm-up GET on `/`
    try:
        engine.fetch(BASE_URL)
    except Exception:
        pass

    pg = 1
    while True:
        url = f"https://catalog.he.u-tokyo.ac.jp/result?q=&type=all&page={pg}"
        try:
            status, final_url, html, _ = engine.fetch(url)
        except Exception as exc:
            diag["body_snippet"] = str(exc)[:500]
            break
        diag.update({"http_status": status, "final_url": final_url, "body_snippet": html[:500]})
        if status >= 400:
            break
        rows = parse_utokyo_list_html(html, year)
        if not guard.should_continue([r["course_code"] for r in rows]):
            break
        diag["pages_crawled"] = guard.pages_seen
        for r in rows:
            collected[r["course_code"]] = r
        pg += 1
        if delay > 0:
            time.sleep(delay)

    if not collected:
        return _crawl_via_playwright(year, max_pages, max_details, delay, existing)

    courses = list(collected.values())
    base.enrich_courses_http(engine, courses, delay_sec=delay, existing_codes=existing, max_details=max_details)
    return courses, diag


def run_self_test() -> None:
    rows = parse_utokyo_list_html(
        '<div><div><a href="/detail?code=0126955&year=2026">法学入門</a> Sセメスター 月3</div></div>',
        "2026",
    )
    assert len(rows) == 1 and rows[0]["course_code"] == "0126955"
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
