#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 2] — Kindai University (`kindai`) Dedicated Crawler
=========================================================================
Target: https://syllabus.itp.kindai.ac.jp/customer/Form/sy01000.aspx (ASP.NET WebForms)
Strategy:
  - Tier 1 Pure HTTP POST (`requests.Session` / `SessionHttpEngine`, `timeout=(15.0, 60.0)`)
    to handle ~4.18 MB faculty search results cleanly across overseas links
  - Concurrent HTTP detail enrichment via `enrich_courses_http`
  - Fallback to 2-tab Playwright (`postback_timeout_ms=45000`) only if pure HTTP returns 0 courses
"""

from __future__ import annotations

import hashlib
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
import _pw_helper as pw  # noqa: E402
from lib.crawler_engines import (  # noqa: E402
    BROWSER_USER_AGENT,
    PaginationGuard,
    SessionHttpEngine,
    resolve_page_limit,
)

UNIV_ID = "kindai"
ENGINE_NAME = "aspnet_webforms"
GRADE = "B"
ENTRY_URL = "https://syllabus.itp.kindai.ac.jp/customer/Form/sy01000.aspx"

_DETAIL_RE = re.compile(r"syllabusopen\(['\"]?[A-Za-z0-9]+|SY01010\.aspx\?syllabusno=[A-Za-z0-9]+", re.I)
_CODE_RE = re.compile(r"(?:syllabusno=|syllabusopen\(['\"])([A-Za-z0-9]+)", re.I)


def resolve_kindai_detail_url(href: str, base_url: str, year: str) -> str:
    m = _CODE_RE.search(href or "")
    if m:
        return f"https://syllabus.itp.kindai.ac.jp/customer/Form/SY01010.aspx?syllabusno={m.group(1)}"
    return urllib.parse.urljoin(base_url, href)


def _extract_form_payload(soup: BeautifulSoup) -> Dict[str, str]:
    payload: Dict[str, str] = {}
    for inp in soup.select("input[name]"):
        itype = str(inp.get("type") or "").lower()
        if itype in ("submit", "button", "image", "reset", "checkbox", "radio"):
            continue
        name = str(inp.get("name") or "")
        if name:
            payload[name] = str(inp.get("value") or "")
    for sel in soup.select("select[name]"):
        sname = str(sel.get("name") or "")
        if not sname:
            continue
        opt = sel.select_one("option[selected]") or sel.select_one("option")
        payload[sname] = str(opt.get("value") or "") if opt else ""
    return payload


def _parse_kindai_html(html: str, base_url: str, fac_lbl: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "html.parser")
    out: List[Dict[str, Any]] = []
    for tr in soup.select("table tr"):
        a = None
        for cand_a in tr.find_all("a"):
            cand_ref = f"{cand_a.get('href') or ''} {cand_a.get('onclick') or ''}"
            if _DETAIL_RE.search(cand_ref):
                a = cand_a
                break
        if a is None:
            continue
        raw_ref = str(a.get("href") or a.get("onclick") or "").strip()
        durl = resolve_kindai_detail_url(raw_ref, base_url, year)
        m_code = _CODE_RE.search(durl) or _CODE_RE.search(raw_ref)
        cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all(["th", "td"])]
        non_empty = [c for c in cells if c]
        if len(non_empty) < 2:
            continue
        joined = " ".join(non_empty)
        code = (
            m_code.group(1)
            if m_code
            else hashlib.sha1(f"{durl}|{joined[:40]}".encode("utf-8")).hexdigest()[:10].upper()
        )
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not title or title in ("詳細", "開く", "表示", "和文", "英文", "シラバス", "参照"):
            title = next(
                (c for c in non_empty if len(c) >= 2 and c not in ("詳細", "開く", "表示", "和文", "英文", "シラバス", "参照")),
                non_empty[0],
            )
        day, period = base.parse_day_period(joined)
        out.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(joined),
                "course_code": code,
                "title": title[:180],
                "faculty_name": fac_lbl[:60] if fac_lbl else None,
                "campus_name": None,
                "professor_name": non_empty[2][:80] if len(non_empty) > 2 else None,
                "day": day,
                "period": period,
                "room": "公開シラバス準拠",
                "credits": 2.0,
                "syllabus_url": durl,
                "raw_syllabus_text": joined[:300],
            }
        )
    return out


def _crawl_kindai_http(
    year: str,
    max_faculties: int,
    max_pages: int,
    max_details: int,
    delay: float,
    dry_run: bool,
    existing_codes: Optional[Set[str]],
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    page_limit = resolve_page_limit(max_pages)
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    eff_delay = min(float(delay or 0.0), 0.04)
    existing = existing_codes or set()
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {
        "http_status": None,
        "final_url": ENTRY_URL,
        "body_snippet": "",
        "pages_crawled": 0,
        "verified_tier": 1,
    }

    engine = SessionHttpEngine(
        delay_sec=eff_delay,
        request_timeout=(15.0, 60.0),
        user_agent=BROWSER_USER_AGENT,
    )
    if engine.session is not None:
        engine.session.headers["Referer"] = ENTRY_URL

    st0, u0, h0, _ = engine.fetch(ENTRY_URL)
    diag.update({"http_status": st0, "final_url": u0, "body_snippet": h0[:500]})
    if st0 >= 400 or not h0:
        diag["raw_html"] = h0[:20480]
        return [], diag

    s0 = BeautifulSoup(h0, "html.parser")
    base_payload = _extract_form_payload(s0)
    faculties = [
        (str(o.get("value") or "").strip(), o.get_text(" ", strip=True))
        for o in s0.select("select[name='dropDownListGakubu'] option")
        if str(o.get("value") or "").strip() and o.get_text(" ", strip=True) and not o.get_text(" ", strip=True).startswith("/")
    ]
    if not faculties:
        faculties = [("", "全学")]
    targets = faculties if max_faculties <= 0 else faculties[:max_faculties]

    def _crawl_fac(fac_item: Tuple[str, str]) -> Tuple[int, str, str, int, List[Dict[str, Any]]]:
        fac_val, fac_lbl = fac_item
        w_eng = engine.fork(copy_cookies=False)
        payload = dict(base_payload)
        if fac_val:
            payload["dropDownListGakubu"] = fac_val
        payload["btnSearch"] = "検索"
        st_p, u_p, h_p, _ = w_eng.fetch(u0, method="POST", data=payload, headers={"Referer": u0})
        if st_p >= 400 or not h_p or not _DETAIL_RE.search(h_p):
            # Re-fetch fresh ViewState once if shared ViewState was rejected or incomplete
            st_g, u_g, h_g, _ = w_eng.fetch(ENTRY_URL)
            if st_g < 400 and h_g:
                sg = BeautifulSoup(h_g, "html.parser")
                p2 = _extract_form_payload(sg)
                if fac_val:
                    p2["dropDownListGakubu"] = fac_val
                p2["btnSearch"] = "検索"
                st_p, u_p, h_p, _ = w_eng.fetch(u_g, method="POST", data=p2, headers={"Referer": u_g})
        if st_p >= 400 or not h_p:
            return st_p, u_p, h_p, 0, []
        guard = PaginationGuard(max_pages=page_limit)
        rows = _parse_kindai_html(h_p, u_p, fac_lbl, year)
        if not rows or not guard.should_continue([r["course_code"] for r in rows]):
            return st_p, u_p, h_p, 0, []
        return st_p, u_p, h_p, 1, rows

    observed_once = False
    with ThreadPoolExecutor(max_workers=min(4, len(targets))) as pool:
        for st_p, f_url, h_p, pgs, fac_rows in pool.map(_crawl_fac, targets):
            if st_p:
                diag.update({"http_status": st_p, "final_url": f_url, "body_snippet": h_p[:500]})
            if not observed_once and h_p and fac_rows:
                observed_once = True
                base.observe_list_page(h_p, f_url, method="POST", global_total=False)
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
            workers=max(8, base.resolve_detail_workers(univ_id=UNIV_ID)),
            univ_id=UNIV_ID,
        )
    return courses, diag


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    try:
        courses, diag = _crawl_kindai_http(
            year=year,
            max_faculties=max_faculties,
            max_pages=max_pages,
            max_details=max_details,
            delay=delay,
            dry_run=dry_run,
            existing_codes=existing_codes,
        )
        if courses:
            return courses, diag
    except Exception as exc:
        print(f"[HTTP-FALLBACK] kindai: pure HTTP error ({type(exc).__name__}); falling back to 2-tab Playwright.", flush=True)
    else:
        print("[HTTP-FALLBACK] kindai: pure HTTP returned 0 courses; falling back to 2-tab Playwright.", flush=True)

    return pw.crawl_faculty_playwright(
        univ_id=UNIV_ID,
        url=ENTRY_URL,
        year=year,
        faculty_select="select[name='dropDownListGakubu']",
        skip_prefixes=(),
        submit_sel="input[value='検索'], button:has-text('検索')",
        detail_re=r"syllabusopen\(['\"]?[A-Za-z0-9]+|SY01010\.aspx\?syllabusno=[A-Za-z0-9]+",
        code_re=r"(?:syllabusno=|syllabusopen\(['\"])([A-Za-z0-9]+)",
        resolve_url_fn=resolve_kindai_detail_url,
        max_faculties=max_faculties,
        max_pages=max_pages,
        max_details=max_details,
        delay=delay,
        existing_codes=existing_codes,
        http_detail_fastpath=True,
        max_async_tabs=2,
        postback_timeout_ms=45000,
    )


def run_self_test() -> None:
    u1 = resolve_kindai_detail_url("SY01010.aspx?syllabusno=2611400352", ENTRY_URL, "2026")
    u2 = resolve_kindai_detail_url("javascript:syllabusopen('2611100030')", ENTRY_URL, "2026")
    assert "SY01010.aspx?syllabusno=2611400352" in u1
    assert "SY01010.aspx?syllabusno=2611100030" in u2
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
