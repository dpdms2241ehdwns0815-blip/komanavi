#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 1] — Doshisha University (`doshisha`) Dedicated Crawler
=============================================================================
Target: https://syllabus.doshisha.ac.jp/
Strategy:
  - Playwright faculty loop (`select[name='select_bussinessyear']`, `select[name='subjectcd']`)
  - Uses headless Chromium; upstream blocks stay classified as holds.
  - Visits each individual `/html/YYYY/XXXX/NNNN.html` detail page (with HTTP/Playwright fallback)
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
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, PaginationGuard, SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "doshisha"
ENGINE_NAME = "js_botcheck_static_detail"
GRADE = "B"
ENTRY_URL = "https://syllabus.doshisha.ac.jp/"
DESKTOP_CHROME_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)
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


def _run_playwright_doshisha(
    year: str,
    max_faculties: int,
    max_pages: int,
    max_details: int,
    delay: float,
    existing_codes: Set[str],
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.sync_api import sync_playwright

    page_limit = resolve_page_limit(max_pages)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    details_done = 0

    browser = None
    context = None
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(
                locale="ja-JP",
                viewport={"width": 1440, "height": 1100},
                user_agent=DESKTOP_CHROME_UA,
            )
            context.route(
                "**/*",
                lambda r: r.abort() if r.request.resource_type in BLOCKED_RESOURCE_TYPES else r.continue_(),
            )
            page = context.new_page()
            resp = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
            page.wait_for_timeout(3500)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url

            fac_sel = page.locator("select[name='subjectcd']").first
            if fac_sel.count() == 0:
                diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
                return [], diag

            raw_opts = [(o.get_attribute("value") or "", o.inner_text().strip()) for o in fac_sel.locator("option").all()]
            faculties = [
                (val, lbl)
                for val, lbl in raw_opts
                if val and lbl and not lbl.startswith(("（指定なし", "\u3000/", "/"))
            ]
            targets = faculties if max_faculties <= 0 else faculties[:max_faculties]
            http_engine = SessionHttpEngine(delay_sec=delay)
            if http_engine.session is not None:
                http_engine.session.headers["User-Agent"] = DESKTOP_CHROME_UA

            for fac_val, fac_lbl in targets:
                try:
                    page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                except Exception:
                    continue
                page.wait_for_timeout(1500)
                try:
                    page.locator("select[name='select_bussinessyear']").first.select_option(label=str(year))
                except Exception:
                    try:
                        page.locator("select[name='select_bussinessyear']").first.select_option(value=str(year))
                    except Exception:
                        pass
                page.locator("select[name='subjectcd']").first.select_option(value=fac_val)
                page.wait_for_timeout(400)
                sub = page.locator("input[type='submit'], button[type='submit'], input[value*='検索'], button:has-text('検索')")
                if sub.count() > 0:
                    sub.first.click()
                else:
                    page.evaluate("() => { const f = document.querySelector('form'); if (f) f.submit(); }")
                page.wait_for_timeout(3500)

                base.observe_list_page(page.content(), page.url, method="POST",
                                       params={"year": year, "faculty": fac_val}, global_total=False)
                guard = PaginationGuard(max_pages=page_limit)
                fac_courses: List[Dict[str, Any]] = []
                for pg in range(1, page_limit + 1):
                    raw_rows = page.evaluate(
                        """() => {
                            const out = [];
                            for (const tr of document.querySelectorAll('table tr')) {
                                const cells = Array.from(tr.querySelectorAll('th, td')).map(e => (e.innerText || '').trim());
                                const links = Array.from(tr.querySelectorAll('a[href], a[onclick]')).map(a => ({
                                    href: a.getAttribute('href') || '',
                                    onclick: a.getAttribute('onclick') || '',
                                    text: (a.innerText || '').trim()
                                }));
                                if (cells.length >= 2) out.push({ cells, links });
                            }
                            return out;
                        }"""
                    )
                    rows = extract_doshisha_rows(raw_rows, page.url, fac_lbl, year)
                    if not guard.should_continue([r["course_code"] for r in rows]):
                        break
                    diag["pages_crawled"] += 1
                    for r in rows:
                        if r["course_code"] not in collected:
                            collected[r["course_code"]] = r
                            fac_courses.append(r)

                    nxt = page.locator("a:has-text('次へ'), button:has-text('次へ'), a:has-text('次の'), input[value*='次'], a:has-text('>')")
                    if pg >= page_limit or nxt.count() == 0:
                        break
                    try:
                        nxt.first.click()
                        time.sleep(max(delay, 0.8))
                        page.wait_for_timeout(1800)
                    except Exception:
                        break

                if http_engine.session is not None:
                    for ck in context.cookies([ENTRY_URL]):
                        http_engine.session.cookies.set(ck["name"], ck["value"], domain=ck["domain"], path=ck["path"])
                remaining = max(0, max_details - details_done) if max_details > 0 else 0
                if max_details == 0 or remaining > 0:
                    details_done += base.enrich_courses_http(
                        http_engine,
                        fac_courses,
                        delay_sec=delay,
                        existing_codes=existing_codes,
                        max_details=remaining,
                        univ_id=UNIV_ID,
                    )

            diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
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
    existing = existing_codes or set()
    return _run_playwright_doshisha(year, max_faculties, max_pages, max_details, delay, existing)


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
