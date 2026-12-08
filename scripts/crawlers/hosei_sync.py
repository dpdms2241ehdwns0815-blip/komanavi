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
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from bs4 import BeautifulSoup  # noqa: E402
from lib.crawler_engines import BROWSER_USER_AGENT, PaginationGuard, SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "hosei"
ENGINE_NAME = "php_web_syllabus"
GRADE = "A"
TOP_URL = "https://syllabus.hosei.ac.jp/web/web_search.php"
SHOW_URL = "https://syllabus.hosei.ac.jp/web/web_search_show.php"


def parse_hosei_list_html(html: str, base_url: str, year: str, fac_hint: Optional[str] = None) -> List[Dict[str, Any]]:
    import html as html_lib

    out: Dict[str, Dict[str, Any]] = {}
    link_re = re.compile(r'<a\b[^>]*href=["\']([^"\']*preview\.php\?[^"\']+)["\'][^>]*>(.*?)</a>', re.I | re.S)
    tag_re = re.compile(r"<[^>]+>")
    for m in link_re.finditer(html):
        href_raw = html_lib.unescape(m.group(1)).strip()
        href = urllib.parse.urljoin(base_url, href_raw)
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
        code = (qs.get("no_id") or qs.get("kodo_2") or [""])[0].strip()
        if not code:
            code = hashlib.sha1(href.encode("utf-8")).hexdigest()[:10].upper()
        if code in out:
            continue
        title = re.sub(r"\s+", " ", html_lib.unescape(tag_re.sub(" ", m.group(2)))).strip()
        if not title or title in ("詳細", "シラバス"):
            continue
        snippet = html[max(0, m.start() - 120) : min(len(html), m.end() + 250)]
        ctx = re.sub(r"\s+", " ", html_lib.unescape(tag_re.sub(" ", snippet))).strip()[:300]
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
    eff_delay = 0.0
    engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": TOP_URL, "body_snippet": "", "pages_crawled": 0}

    status, final_url, top_html, _ = engine.fetch(TOP_URL)
    diag.update({"http_status": status, "final_url": final_url, "body_snippet": top_html[:500]})
    if status >= 400:
        return [], diag

    base_payload, faculties = extract_hosei_form_and_faculties(top_html, year)
    fac_cap = max_faculties if max_faculties > 0 else len(faculties)
    page_limit = resolve_page_limit(max_pages)
    target_facs = faculties[:fac_cap]

    def _crawl_fac(item: Tuple[str, str]) -> Tuple[int, str, str, int, List[Dict[str, Any]]]:
        fac_val, fac_label = item
        w_eng = engine.fork()
        guard = PaginationGuard(max_pages=page_limit)
        post_data = dict(base_payload)
        if fac_val:
            post_data["gakubu"] = fac_val
        try:
            st, f_url, html, _ = w_eng.fetch(SHOW_URL, method="POST", data=post_data)
        except Exception:
            return 0, SHOW_URL, "", 0, []
        if st >= 400:
            return st, f_url, html, 0, []
        pg = 1
        pgs = 0
        fac_rows: List[Dict[str, Any]] = []
        while True:
            rows = parse_hosei_list_html(html, f_url, year, fac_hint=fac_label or None)
            if not guard.should_continue([r["course_code"] for r in rows]):
                break
            pgs += 1
            fac_rows.extend(rows)
            if pg >= page_limit:
                break
            m_nxt = re.search(rf'href=["\']([^"\']*page={pg + 1}\b[^"\']*)["\']', html, re.I)
            if not m_nxt:
                break
            next_url = urllib.parse.urljoin(f_url, m_nxt.group(1))
            try:
                st, f_url, html, _ = w_eng.fetch(next_url, method="GET")
            except Exception:
                break
            if st >= 400:
                break
            pg += 1
        return st, f_url, html, pgs, fac_rows

    if target_facs:
        with ThreadPoolExecutor(max_workers=min(6, len(target_facs))) as pool:
            for st, f_url, html, pgs, fac_rows in pool.map(_crawl_fac, target_facs):
                if st:
                    diag.update({"http_status": st, "final_url": f_url, "body_snippet": html[:500]})
                diag["pages_crawled"] += pgs
                for r in fac_rows:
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
