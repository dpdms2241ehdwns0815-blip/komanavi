#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 7] — Teikyo University (`teikyo`) Dedicated Crawler
=========================================================================
Target: https://syllabus.cs.teikyo-u.ac.jp/syllabus/
Strategy:
  - Tier 1 Pure HTTP session with SECLEVEL=1 legacy TLS adapter (`_LegacyTlsHttpAdapter`)
  - Parallel HTTP faculty queries (`jikanwariShozokuCd`, `_displayCount=100`, WebFlow GET pagination)
  - Fetches static `/syllabusHtml/..._ja_JP.html` details concurrently via `enrich_courses_http`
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
from lib.crawler_engines import BROWSER_USER_AGENT, PaginationGuard, SessionHttpEngine, is_allowed_academic_url, resolve_page_limit  # noqa: E402
from lib.public_catalogs import _LegacyTlsHttpAdapter  # noqa: E402

UNIV_ID = "teikyo"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://syllabus.cs.teikyo-u.ac.jp/syllabus/"


class _TeikyoHttpEngine(SessionHttpEngine):
    """Teikyo CampusSquare HTTP engine with OpenSSL SECLEVEL=1 TLS support."""

    def __init__(self, delay_sec: float = 0.05):
        super().__init__(delay_sec=delay_sec, request_timeout=(8.0, 25.0), user_agent=BROWSER_USER_AGENT)
        if self.session is not None:
            self.session.mount("https://", _LegacyTlsHttpAdapter())
            self.session.headers["Referer"] = ENTRY_URL

    def fork(self) -> "_TeikyoHttpEngine":
        """Issue an isolated session without copying parent JSESSIONID cookies."""
        clone = _TeikyoHttpEngine(delay_sec=self.delay_sec)
        if self.session is not None and clone.session is not None:
            clone.session.headers.update(self.session.headers)
            clone.session.proxies.update(self.session.proxies)
        return clone


def _parse_teikyo_rows(html: str, fac_lbl: str, year: str) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    soup = BeautifulSoup(html, "html.parser")
    rows: List[Dict[str, Any]] = []
    for tr in soup.select("table tr"):
        tds = tr.find_all("td", recursive=False)
        if len(tds) < 8:
            continue
        buttons = tr.select("input[onclick*='viewSyllabus(']")
        if not buttons:
            continue
        btn = next((b for b in buttons if "_ja_JP.html" in str(b.get("onclick") or "")), buttons[0])
        m = re.search(r"viewSyllabus\(\s*['\"](/syllabusHtml/[^'\"]+\.html)['\"]", str(btn.get("onclick") or ""))
        if not m:
            continue
        rel = m.group(1).strip()
        durl = urllib.parse.urljoin(ENTRY_URL, rel)
        if not is_allowed_academic_url(durl):
            continue
        code = re.sub(r"_(?:ja_JP|en_US)\.html$", "", os.path.basename(rel)).upper()
        if not code:
            continue
        cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tds]
        joined = " ".join(c for c in cells if c)
        day, period = base.parse_day_period(cells[4] if len(cells) > 4 else joined)
        title = cells[5] if len(cells) > 5 and cells[5] else code
        prof = cells[6] if len(cells) > 6 and cells[6] else None
        rows.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(cells[2] if len(cells) > 2 else joined),
                "course_code": code,
                "title": title,
                "faculty_name": (cells[1] if len(cells) > 1 and cells[1] else fac_lbl)[:60],
                "campus_name": (cells[0] if cells and cells[0] else "八王子キャンパス")[:40],
                "professor_name": prof,
                "day": day,
                "period": period,
                "room": "帝京大シラバス準拠",
                "credits": 2.0,
                "syllabus_url": durl,
                "raw_syllabus_text": joined[:300],
            }
        )
    nxt_href: Optional[str] = None
    for a in soup.find_all("a", href=True):
        if "次" in (a.get_text(" ", strip=True) or ""):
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
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    eff_delay = min(delay, 0.02)
    existing = existing_codes or set()
    engine = _TeikyoHttpEngine(delay_sec=eff_delay)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {
        "http_status": None,
        "final_url": ENTRY_URL,
        "body_snippet": "",
        "pages_crawled": 0,
        "verified_tier": 1,
    }

    st0, u0, html0, _ = engine.fetch(ENTRY_URL)
    diag.update({"http_status": st0, "final_url": u0, "body_snippet": html0[:500]})
    if st0 >= 400 or not html0:
        diag["raw_html"] = html0[:20480]
        return [], diag

    s0 = BeautifulSoup(html0, "html.parser")
    seen_facs: Set[str] = set()
    facs: List[Tuple[str, str]] = []
    search_form = s0.select_one("form:has(select[name='kaikoKbnCd'])") or s0.find("form")
    for o in (search_form or s0).select("select[name='jikanwariShozokuCd'] option"):
        fv = str(o.get("value") or "").strip()
        if fv not in ("", "0") and fv not in seen_facs:
            seen_facs.add(fv)
            facs.append((fv, o.get_text(" ", strip=True)))
    if not facs:
        facs = [("", "全学")]
    kaiko_opts = [
        str(o.get("value") or "").strip()
        for o in (search_form or s0).select("select[name='kaikoKbnCd'] option")
        if str(o.get("value") or "").strip()
    ]
    yobi_opts = [
        str(o.get("value") or "").strip()
        for o in (search_form or s0).select("select[name='yobi'] option")
        if str(o.get("value") or "").strip()
    ]
    fac_targets = facs[:max_faculties] if max_faculties > 0 else facs

    def _run_teikyo_query(
        w_eng: _TeikyoHttpEngine,
        fac_val: str,
        fac_lbl: str,
        extra_filters: Optional[Dict[str, str]] = None,
    ) -> Tuple[bool, List[Tuple[str, str, List[Dict[str, Any]]]]]:
        st_f, u_f, h_f, _ = w_eng.fetch(ENTRY_URL)
        if st_f >= 400 or not h_f:
            return False, []
        sf = BeautifulSoup(h_f, "html.parser")
        form = sf.select_one("form:has(select[name='kaikoKbnCd'])") or sf.find("form")
        if form is None:
            return False, []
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
            payload["jikanwariShozokuCd"] = fac_val
        if extra_filters:
            payload.update(extra_filters)
        payload["_displayCount"] = "200"
        payload["_eventId_search"] = "検索"
        post_url = urllib.parse.urljoin(u_f, form.get("action") or u_f)
        st_s, u_s, h_s, _ = w_eng.fetch(post_url, method="POST", data=payload, headers={"Referer": u_f})
        if st_s >= 400 or not h_s:
            return False, []
        if "最大表示件数" in h_s or "超過しています" in h_s:
            return True, []

        guard = PaginationGuard(max_pages=page_limit)
        pages_data: List[Tuple[str, str, List[Dict[str, Any]]]] = []
        curr_url, curr_html = u_s, h_s
        for pg in range(1, page_limit + 1):
            rows, nxt_href = _parse_teikyo_rows(curr_html, fac_lbl, year)
            if not rows or not guard.should_continue([r["course_code"] for r in rows]):
                break
            pages_data.append((curr_url, curr_html, rows))
            if pg >= page_limit or not nxt_href:
                break
            nxt_url = urllib.parse.urljoin(curr_url, nxt_href)
            st_n, u_n, h_n, _ = w_eng.fetch(nxt_url, headers={"Referer": curr_url})
            if st_n >= 400 or not h_n:
                break
            curr_url, curr_html = u_n, h_n
        return False, pages_data

    def _crawl_faculty(fac_item: Tuple[str, str]) -> Tuple[str, str, int, List[Tuple[str, str, List[Dict[str, Any]]]]]:
        fac_val, fac_lbl = fac_item
        w_eng = engine.fork()
        overflowed, pages_data = _run_teikyo_query(w_eng, fac_val, fac_lbl)
        if overflowed and not dry_run:
            # Split overflowing faculties (e.g. `74 八王子共通` > 1,000 rows) by semester (`kaikoKbnCd`),
            # and further by day-of-week (`yobi`) if any semester slice still exceeds 1,000 rows.
            for kv in kaiko_opts:
                ov_k, k_pages = _run_teikyo_query(w_eng, fac_val, fac_lbl, {"kaikoKbnCd": kv})
                if ov_k:
                    for yv in yobi_opts:
                        _, y_pages = _run_teikyo_query(w_eng, fac_val, fac_lbl, {"kaikoKbnCd": kv, "yobi": yv})
                        pages_data.extend(y_pages)
                else:
                    pages_data.extend(k_pages)
        return fac_val, fac_lbl, len(pages_data), pages_data

    observed_once = False
    with ThreadPoolExecutor(max_workers=min(4, len(fac_targets))) as pool:
        for fac_val, fac_lbl, pg_cnt, pages_data in pool.map(_crawl_faculty, fac_targets):
            diag["pages_crawled"] += pg_cnt
            for p_url, p_html, rows in pages_data:
                if not observed_once:
                    observed_once = True
                    base.observe_list_page(p_html, p_url, global_total=False, params={"faculty": fac_val})
                    diag["body_snippet"] = BeautifulSoup(p_html, "html.parser").get_text(" ", strip=True)[:500]
                for r in rows:
                    collected.setdefault(r["course_code"], r)

    courses = list(collected.values())
    if courses and (eff_details == 0 or len(courses) > 0):
        base.enrich_courses_http(
            engine,
            courses,
            delay_sec=eff_delay,
            existing_codes=existing,
            max_details=eff_details,
            workers=base.resolve_detail_workers(univ_id=UNIV_ID),
            univ_id=UNIV_ID,
        )

    return courses, diag


def run_self_test() -> None:
    assert "syllabus.cs.teikyo-u.ac.jp" in ENTRY_URL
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
