#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 1] — Kansai University (`kansai`) Dedicated Crawler
=========================================================================
Target: https://syllabus3.jm.kansai-u.ac.jp/syllabus/search/kamoku/KamokuSearchTop.html
Strategy:
  - Cookie warm-up GET on `KamokuSearchTop.html`
  - Extracts `changeKmkPage('...')` department/category URLs from `onclick` / `href`
  - Extracts `openWin('../../ref/.../*.html')` individual detail links and fetches 100% syllabus text
"""

from __future__ import annotations

import hashlib
import os
import re
import sys
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from bs4 import BeautifulSoup  # noqa: E402
from lib.crawler_engines import BROWSER_USER_AGENT, SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "kansai"
ENGINE_NAME = "standard_html_form"
GRADE = "A"
TOP_URL = "https://syllabus3.jm.kansai-u.ac.jp/syllabus/search/kamoku/KamokuSearchTop.html"

_RE_CHANGE_KMK = re.compile(r"changeKmkPage\s*\(\s*['\"]([^'\"]+)['\"]")
_RE_OPEN_WIN = re.compile(r"openWin\s*\(\s*['\"]([^'\"]+)['\"]")


def parse_kansai_cat_html(html: str, base_url: str, year: str, fac_hint: Optional[str] = None) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a"):
        raw_href = a.get("href") or ""
        raw_onclick = a.get("onclick") or ""
        target_rel = ""
        m_ow = _RE_OPEN_WIN.search(raw_onclick) or _RE_OPEN_WIN.search(raw_href)
        if m_ow:
            target_rel = m_ow.group(1)
        elif "/ref/" in raw_href and raw_href.lower().endswith(".html"):
            target_rel = raw_href
        if not target_rel:
            continue

        href = urllib.parse.urljoin(base_url, target_rel)
        m_code = re.search(r"/([A-Za-z0-9_-]{4,16})\.html", href)
        code = m_code.group(1) if m_code else hashlib.sha1(href.encode("utf-8")).hexdigest()[:10].upper()
        if code in out:
            continue
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not title:
            continue
        ctx = (
            re.sub(r"\s+", " ", a.parent.parent.get_text(" ", strip=True)).strip()
            if a.parent and a.parent.parent
            else title
        )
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
            "room": "関大LMS確認",
            "credits": 2.0,
            "syllabus_url": href,
            "raw_syllabus_text": ctx,
        }
    return list(out.values())


def extract_kansai_categories(top_html: str, base_url: str) -> List[Tuple[str, str]]:
    soup = BeautifulSoup(top_html, "lxml")
    seen: Set[str] = set()
    cats: List[Tuple[str, str]] = []
    for a in soup.find_all("a"):
        onclick = a.get("onclick") or ""
        href = a.get("href") or ""
        m = _RE_CHANGE_KMK.search(onclick) or _RE_CHANGE_KMK.search(href)
        rel = m.group(1) if m else (href if href.lower().endswith(".html") and "KamokuSearchTop" not in href else "")
        if not rel or "/ref/" in rel:
            continue
        abs_url = urllib.parse.urljoin(base_url, rel)
        if abs_url not in seen:
            seen.add(abs_url)
            cats.append((abs_url, re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()))
    return cats


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    eff_delay = min(delay, 0.04)
    engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
    diag: Dict[str, Any] = {"http_status": None, "final_url": TOP_URL, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}

    status, final_url, top_html, _ = engine.fetch(TOP_URL)
    diag.update({"http_status": status, "final_url": final_url, "body_snippet": top_html[:500]})
    if status >= 400:
        return [], diag

    cat_links = extract_kansai_categories(top_html, final_url)
    cap = max_faculties if max_faculties > 0 else resolve_page_limit(max_pages)
    target_cats = cat_links[:cap]

    def _fetch_cat(item: Tuple[str, str]) -> Tuple[int, str, str, List[Dict[str, Any]]]:
        cat_url, cat_label = item
        w_eng = engine.fork()
        try:
            st, f_url, html, _ = w_eng.fetch(cat_url)
            if st >= 400:
                return st, f_url, html, []
            rows = parse_kansai_cat_html(html, f_url, year, fac_hint=cat_label or None)
            if not rows:
                for sub_url, _ in extract_kansai_categories(html, f_url):
                    st2, f_url2, html2, _ = w_eng.fetch(sub_url)
                    if st2 < 400:
                        rows.extend(parse_kansai_cat_html(html2, f_url2, year, fac_hint=cat_label or None))
                        if rows and max_faculties == 1 and max_pages == 1:
                            break
            return st, f_url, html, rows
        except Exception:
            return 0, cat_url, "", []

    if target_cats:
        with ThreadPoolExecutor(max_workers=min(6, len(target_cats))) as pool:
            for st, f_url, html, rows in pool.map(_fetch_cat, target_cats):
                if st:
                    diag.update({"http_status": st, "final_url": f_url, "body_snippet": html[:500]})
                if rows:
                    diag["pages_crawled"] += 1
                    for r in rows:
                        collected[r["course_code"]] = r

    courses = list(collected.values())
    base.enrich_courses_http(
        engine,
        courses,
        delay_sec=eff_delay,
        existing_codes=existing_codes or set(),
        max_details=max_details,
        workers=max(8, base.resolve_detail_workers(univ_id=UNIV_ID)),
        univ_id=UNIV_ID,
    )
    return courses, diag


def run_self_test() -> None:
    cats = extract_kansai_categories(
        '<a href="javascript:void(0)" onclick="javascript:changeKmkPage(\'../kamoku/Senmon/Senmon01010030.html\');return false;">法学政治学科</a>',
        TOP_URL,
    )
    assert len(cats) == 1 and cats[0][0].endswith("/Senmon/Senmon01010030.html")
    rows = parse_kansai_cat_html(
        '<tr><td><a href="javascript:void(0)" onclick="javascript:openWin(\'../../ref/1/1/07/110720.html\');return false;">現代政治論１</a></td><td>水4</td></tr>',
        "https://syllabus3.jm.kansai-u.ac.jp/syllabus/search/kamoku/Senmon/Senmon01010030.html",
        "2026",
    )
    assert len(rows) == 1 and rows[0]["course_code"] == "110720"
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
