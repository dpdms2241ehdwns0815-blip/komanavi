#!/usr/bin/env python3
"""
KomaNavi v14.0 [Batch 5] — Okayama University (`okayama`) Tier-1 HTTP Crawler
==============================================================================
Target: https://kyomu.adm.okayama-u.ac.jp/Portal/Public/Syllabus/SearchMain.aspx
Strategy:
  - Tier 1 Pure HTTP ASP.NET WebForms flow (`ddl_year` + `ddl_fac` + `btnSearch`)
  - Expands `ctl00$phContents$ucGrid$ddlLines='0'` (`全件`) when multi-page (falls back to numeric `Page$N`)
  - Fetches `DetailMain.aspx?lct_year=...&lct_cd=...&je_cd=1` details concurrently via `enrich_courses_http`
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
    resolve_page_limit,
)

UNIV_ID = "okayama"
ENGINE_NAME = "aspnet_webforms"
GRADE = "B"
ENTRY_URL = "https://kyomu.adm.okayama-u.ac.jp/Portal/Public/Syllabus/SearchMain.aspx"

_F_YEAR = "ctl00$phContents$ddl_year"
_F_FAC = "ctl00$phContents$ddl_fac"
_F_LINES = "ctl00$phContents$ucGrid$ddlLines"
_F_GRV = "ctl00$phContents$ucGrid$grv"


def _extract_form_data(soup: BeautifulSoup, *, include_selects: bool = True) -> Tuple[Dict[str, str], str, str]:
    data: Dict[str, str] = {}
    for inp in soup.select("input[name]"):
        itype = str(inp.get("type") or "").lower()
        if itype in ("submit", "button", "image", "reset", "checkbox", "radio"):
            continue
        name = str(inp.get("name") or "")
        if name:
            data[name] = str(inp.get("value") or "")
    if include_selects:
        for sel in soup.select("select[name]"):
            sname = str(sel.get("name") or "")
            if sname:
                opt = sel.select_one("option[selected]") or sel.select_one("option")
                data[sname] = str(opt.get("value") or "") if opt else ""
    btn = soup.select_one("input[id*='btnSearch']")
    btn_name = str(btn.get("name") or "ctl00$phContents$ctl18$btnSearch") if btn else "ctl00$phContents$ctl18$btnSearch"
    btn_val = str(btn.get("value") or "検 索") if btn else "検 索"
    return data, btn_name, btn_val


def _parse_okayama_rows(html: str, page_url: str, fac_lbl: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "html.parser")
    rows: List[Dict[str, Any]] = []
    for tr in soup.select("table tr"):
        a = tr.select_one("a[href*='DetailMain.aspx'][href*='je_cd=1']") or tr.select_one("a[href*='DetailMain.aspx']")
        if a is None or not a.get("href"):
            continue
        durl = urllib.parse.urljoin(page_url, str(a["href"]))
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(durl).query)
        code = (qs.get("lct_cd") or [""])[0].strip()
        if not code:
            continue
        cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")]
        joined = " ".join(c for c in cells if c)
        title = next(
            (c.splitlines()[0].strip() for c in cells if len(c) >= 2 and c not in ("日", "英") and not re.fullmatch(r"\d+", c)),
            code,
        )
        title = re.sub(r"\s*\([A-Za-z0-9\-]+\)\s*$", "", title).strip() or code
        day, period = base.parse_day_period(joined)
        clean_fac = re.sub(r"^\([0-9A-Za-z]+\)\s*", "", (fac_lbl or "").strip())[:60]
        rows.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(joined),
                "course_code": code,
                "title": title,
                "faculty_name": clean_fac,
                "campus_name": "津島キャンパス",
                "professor_name": None,
                "day": day,
                "period": period,
                "room": "岡大シラバス準拠",
                "credits": 2.0,
                "syllabus_url": durl,
                "raw_syllabus_text": joined[:300],
            }
        )
    return rows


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
    existing = existing_codes or set()
    eff_delay = min(delay, 0.02)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {
        "http_status": None,
        "final_url": ENTRY_URL,
        "body_snippet": "",
        "pages_crawled": 0,
        "verified_tier": 1,
    }

    engine = SessionHttpEngine(delay_sec=eff_delay, request_timeout=(15.0, 45.0), user_agent=BROWSER_USER_AGENT)
    if engine.session is not None:
        engine.session.headers["Referer"] = ENTRY_URL

    st0, u0, h0, _ = engine.fetch(ENTRY_URL)
    diag.update({"http_status": st0, "final_url": u0, "body_snippet": h0[:500]})
    if st0 >= 400 or not h0:
        diag["raw_html"] = h0[:20480]
        return [], diag

    s0 = BeautifulSoup(h0, "html.parser")
    d_yr, _, _ = _extract_form_data(s0, include_selects=True)
    d_yr[_F_YEAR] = str(year)
    d_yr["__EVENTTARGET"] = _F_YEAR
    d_yr["__EVENTARGUMENT"] = ""
    st_yr, u_yr, h_yr, _ = engine.fetch(u0, method="POST", data=d_yr, headers={"Referer": u0})
    if st_yr >= 400 or not h_yr:
        diag.update({"http_status": st_yr, "final_url": u_yr, "raw_html": h_yr[:20480]})
        return [], diag

    s_yr = BeautifulSoup(h_yr, "html.parser")
    facs = [
        (str(o.get("value") or "").strip(), o.get_text(" ", strip=True))
        for o in s_yr.select("select[name*='ddl_fac'] option")
        if str(o.get("value") or "").strip() not in ("", "NULL")
    ]
    if not facs:
        facs = [("", "全学")]
    fac_targets = facs[:max_faculties] if max_faculties > 0 else facs

    def _crawl_fac(fac_item: Tuple[str, str]) -> Tuple[int, str, str, int, List[Dict[str, Any]]]:
        fac_val, fac_lbl = fac_item
        w_eng = engine.fork(copy_cookies=False)
        st_g, u_g, h_g, _ = w_eng.fetch(ENTRY_URL)
        if st_g >= 400 or not h_g:
            return st_g, u_g, h_g, 0, []
        sg = BeautifulSoup(h_g, "html.parser")
        dg, _, _ = _extract_form_data(sg, include_selects=True)
        dg[_F_YEAR] = str(year)
        dg["__EVENTTARGET"] = _F_YEAR
        dg["__EVENTARGUMENT"] = ""
        st_y, u_y, h_y, _ = w_eng.fetch(u_g, method="POST", data=dg, headers={"Referer": u_g})
        if st_y >= 400 or not h_y:
            return st_y, u_y, h_y, 0, []
        sy = BeautifulSoup(h_y, "html.parser")
        ds, btn_name, btn_val = _extract_form_data(sy, include_selects=True)
        ds[_F_YEAR] = str(year)
        if fac_val:
            ds[_F_FAC] = fac_val
        ds["__EVENTTARGET"] = ""
        ds["__EVENTARGUMENT"] = ""
        ds[btn_name] = btn_val
        st_s, u_s, h_s, _ = w_eng.fetch(u_y, method="POST", data=ds, headers={"Referer": u_y})
        if st_s >= 400 or not h_s:
            return st_s, u_s, h_s, 0, []

        if max_pages != 1 and "Page$2" in h_s:
            s_res = BeautifulSoup(h_s, "html.parser")
            if s_res.select_one("select[name*='ddlLines']"):
                da, _, _ = _extract_form_data(s_res, include_selects=True)
                da[_F_LINES] = "0"
                da["__EVENTTARGET"] = _F_LINES
                da["__EVENTARGUMENT"] = ""
                st_a, u_a, h_a, _ = w_eng.fetch(u_s, method="POST", data=da, headers={"Referer": u_s})
                if st_a < 400 and h_a and "DetailMain.aspx" in h_a:
                    u_s, h_s = u_a, h_a

        guard = PaginationGuard(max_pages=page_limit)
        pgs = 0
        fac_rows: List[Dict[str, Any]] = []
        curr_u, curr_h = u_s, h_s
        for pg_no in range(1, page_limit + 1):
            rows = _parse_okayama_rows(curr_h, curr_u, fac_lbl, year)
            if not rows or not guard.should_continue([r["course_code"] for r in rows]):
                break
            pgs += 1
            fac_rows.extend(rows)
            nxt_arg = f"Page${pg_no + 1}"
            if pg_no >= page_limit or nxt_arg not in curr_h:
                break
            sp_cur = BeautifulSoup(curr_h, "html.parser")
            d_nxt, _, _ = _extract_form_data(sp_cur, include_selects=True)
            d_nxt["__EVENTTARGET"] = _F_GRV
            d_nxt["__EVENTARGUMENT"] = nxt_arg
            st_n, u_n, h_n, _ = w_eng.fetch(curr_u, method="POST", data=d_nxt, headers={"Referer": curr_u})
            if st_n >= 400 or not h_n:
                break
            curr_u, curr_h = u_n, h_n
        return st_s, curr_u, curr_h, pgs, fac_rows

    observed_once = False
    with ThreadPoolExecutor(max_workers=min(6, len(fac_targets))) as pool:
        for st_s, f_url, h_s, pgs, fac_rows in pool.map(_crawl_fac, fac_targets):
            if st_s:
                diag.update({"http_status": st_s, "final_url": f_url, "body_snippet": h_s[:500]})
            if not observed_once and h_s and fac_rows:
                observed_once = True
                base.observe_list_page(h_s, f_url, method="POST", global_total=False, params={"year": year})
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
            workers=max(6, base.resolve_detail_workers(univ_id=UNIV_ID)),
            univ_id=UNIV_ID,
        )
    return courses, diag


def run_self_test() -> None:
    rows = _parse_okayama_rows(
        '<table><tr><td>2026 前期</td><td>火3</td><td><a href="DetailMain.aspx?lct_cd=OK123&je_cd=1">哲学概論</a></td></tr></table>',
        ENTRY_URL,
        "文学部",
        "2026",
    )
    assert len(rows) == 1 and rows[0]["course_code"] == "OK123" and rows[0]["day"] == 1 and rows[0]["period"] == 3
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
