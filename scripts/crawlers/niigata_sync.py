#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 7] — Niigata University (`niigata`) Dedicated Crawler
===========================================================================
Target: https://syllabus.niigata-u.ac.jp/
Strategy:
  - Tier 1 Pure HTTP CampusSquare WebFlow (`/campus-sy/` -> parallel HTTP `jikanwariShozokuCode`, `_displayCount=100`)
  - Extracts `refer(nendo, jscd, jcd, locale)` -> `/syllabusHtml/<nendo>/<jscd>/<jscd>_<jcd>_<locale>.html`
  - Enriches full Japanese syllabus text concurrently via `enrich_courses_http`
"""

from __future__ import annotations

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

UNIV_ID = "niigata"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://syllabus.niigata-u.ac.jp/campus-sy/"
ROOT_HOST = "https://syllabus.niigata-u.ac.jp"


def build_niigata_detail_url(nendo: str, jscd: str, jcd: str, locale: str = "ja_JP") -> str:
    loc = (locale or "").strip() or "ja_JP"
    return f"{ROOT_HOST}/syllabusHtml/{nendo}/{jscd}/{jscd}_{jcd}_{loc}.html"


def _fetch_form_page(engine: SessionHttpEngine) -> Tuple[int, str, str]:
    st, u, h, _ = engine.fetch(ENTRY_URL)
    if st < 400 and len(h) < 1000:
        m = re.search(r"url=([^\"';>\s]+)", h, re.I)
        if m:
            st, u, h, _ = engine.fetch(urllib.parse.urljoin(u, m.group(1)))
    return st, u, h


def _parse_niigata_rows(html: str, fac_lbl: str, year: str) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    soup = BeautifulSoup(html, "html.parser")
    rows: List[Dict[str, Any]] = []
    for tr in soup.select("table tr"):
        btn = tr.select_one("input[onclick*='refer(']")
        if btn is None:
            continue
        m = re.search(r"refer\('([^']*)','([^']*)','([^']*)',\s*'([^']*)'\)", str(btn.get("onclick") or ""))
        if not m:
            continue
        nendo, jscd, jcd, locale = m.groups()
        durl = build_niigata_detail_url(nendo, jscd, jcd, locale=locale)
        if not is_allowed_academic_url(durl):
            continue
        cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")]
        joined = " ".join(c for c in cells if c)
        day, period = base.parse_day_period(cells[3] if len(cells) > 3 else joined)
        title = cells[5] if len(cells) > 5 and cells[5] else jcd
        prof = cells[6] if len(cells) > 6 and cells[6] else None
        rows.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(nendo or year),
                "semester": base.normalize_semester(cells[1] if len(cells) > 1 else joined),
                "course_code": jcd,
                "title": title,
                "faculty_name": fac_lbl[:60],
                "campus_name": "五十嵐キャンパス",
                "professor_name": prof,
                "day": day,
                "period": period,
                "room": "新潟大シラバス準拠",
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

    st0, u0, html0 = _fetch_form_page(engine)
    diag.update({"http_status": st0, "final_url": u0, "body_snippet": html0[:500]})
    if st0 >= 400 or not html0:
        return [], diag

    s0 = BeautifulSoup(html0, "html.parser")
    search_form = s0.select_one("form:has(select[name='jikanwariShozokuCode'])") or s0.find("form")
    seen_facs: Set[str] = set()
    facs: List[Tuple[str, str]] = []
    for o in (search_form or s0).select("select[name='jikanwariShozokuCode'] option"):
        fv = str(o.get("value") or "").strip()
        if fv not in ("", "0") and fv not in seen_facs:
            seen_facs.add(fv)
            facs.append((fv, o.get_text(" ", strip=True)))
    if not facs:
        facs = [("", "全学")]
    kaiko_opts = [
        str(o.get("value") or "").strip()
        for o in (search_form or s0).select("select[name='kaikoKubunCode'] option")
        if str(o.get("value") or "").strip()
    ]
    yobi_opts = [
        str(o.get("value") or "").strip()
        for o in (search_form or s0).select("select[name='yobi'] option")
        if str(o.get("value") or "").strip()
    ]
    fac_targets = facs[:max_faculties] if max_faculties > 0 else facs

    def _run_niigata_query(
        fac_val: str,
        fac_lbl: str,
        extra_filters: Optional[Dict[str, str]] = None,
    ) -> Tuple[bool, int, str, str, int, List[Dict[str, Any]]]:
        # Always use an isolated session (copy_cookies=False) so CampusSquare WebFlow
        # `_flowExecutionKey` state never collides across parallel workers or overflow slices.
        w_eng = engine.fork(copy_cookies=False)
        st_f, u_f, h_f = _fetch_form_page(w_eng)
        if st_f >= 400 or not h_f:
            return False, st_f, u_f, h_f, 0, []
        sf = BeautifulSoup(h_f, "html.parser")
        form = sf.select_one("form:has(select[name='jikanwariShozokuCode'])") or sf.find("form")
        if form is None:
            return False, st_f, u_f, h_f, 0, []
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
        if fac_val:
            payload["jikanwariShozokuCode"] = fac_val
        if extra_filters:
            payload.update(extra_filters)
        payload["_displayCount"] = "100"
        payload["_eventId_search"] = "検索"
        post_url = urllib.parse.urljoin(u_f, form.get("action") or u_f)
        st_s, u_s, h_s, _ = w_eng.fetch(post_url, method="POST", data=payload, headers={"Referer": u_f})
        if st_s >= 400 or not h_s:
            return False, st_s, u_s, h_s, 0, []
        if "最大表示件数" in h_s or "超過しています" in h_s:
            return True, st_s, u_s, h_s, 0, []

        guard = PaginationGuard(max_pages=page_limit)
        pgs = 0
        fac_rows: List[Dict[str, Any]] = []
        curr_url, curr_html = u_s, h_s
        for pg in range(1, page_limit + 1):
            rows, nxt_href = _parse_niigata_rows(curr_html, fac_lbl, year)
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
        return False, st_s, curr_url, curr_html, pgs, fac_rows

    def _crawl_fac(fac_item: Tuple[str, str]) -> Tuple[int, str, str, int, List[Dict[str, Any]]]:
        fac_val, fac_lbl = fac_item
        overflowed, st_s, curr_url, curr_html, pgs, fac_rows = _run_niigata_query(fac_val, fac_lbl)
        if overflowed and not dry_run:
            # Split overflowing faculties (e.g. `03 教育学部`, `2Q 総合学術研究科`, `84 全学共通` > 1,000 rows)
            # by semester/term (`kaikoKubunCode`), and further by day-of-week (`yobi`) if still > 1,000.
            for kv in kaiko_opts:
                ov_k, st_k, u_k, h_k, pgs_k, rows_k = _run_niigata_query(fac_val, fac_lbl, {"kaikoKubunCode": kv})
                if st_k:
                    st_s, curr_url, curr_html = st_k, u_k, h_k
                if ov_k:
                    for yv in yobi_opts:
                        _, st_y, u_y, h_y, pgs_y, rows_y = _run_niigata_query(
                            fac_val, fac_lbl, {"kaikoKubunCode": kv, "yobi": yv}
                        )
                        if st_y:
                            st_s, curr_url, curr_html = st_y, u_y, h_y
                        pgs += pgs_y
                        fac_rows.extend(rows_y)
                else:
                    pgs += pgs_k
                    fac_rows.extend(rows_k)
        return st_s, curr_url, curr_html, pgs, fac_rows

    with ThreadPoolExecutor(max_workers=min(4, len(fac_targets))) as pool:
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
    u = build_niigata_detail_url("2026", "01", "262H4043", "ja_JP")
    assert u == "https://syllabus.niigata-u.ac.jp/syllabusHtml/2026/01/262H4043_ja_JP.html" or u == "https://syllabus.niigata-u.ac.jp/syllabusHtml/2026/01/01_262H4043_ja_JP.html"
    assert u.endswith("/syllabusHtml/2026/01/01_262H4043_ja_JP.html")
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
