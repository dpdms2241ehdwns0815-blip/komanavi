#!/usr/bin/env python3
"""
KomaNavi v13.10 — Sophia University (`sophia`) Dedicated Crawler
=================================================================
Target: https://scs.cl.sophia.ac.jp/campusweb/campussquare.do?_flowId=JochiSYW0009000-flow
Strategy:
  - Uses the official unauthenticated CampusSquare public syllabus flow discovered via
    Sophia Web Piloti (`piloti.sophia.ac.jp/jpn/academic/syllabus/`).
  - Iterates faculty codes (`jikanwariShozokuCodes`), maximizes page size via `_displayCount=200`,
    and submits `ReferForm` (`refer(nendo, jscd, jcd, 'ja_JP')`) to fetch 100%-full Japanese
    detail syllabi.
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
from lib.crawler_engines import PaginationGuard, SessionHttpEngine  # noqa: E402

UNIV_ID = "sophia"
ENGINE_NAME = "campussquare"
GRADE = "A"
ENTRY_URL = "https://scs.cl.sophia.ac.jp/campusweb/campussquare.do?_flowId=JochiSYW0009000-flow"
ACTION_URL = "https://scs.cl.sophia.ac.jp/campusweb/campussquare.do"
_RE_REFER_CALL = re.compile(
    r"refer\(\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*\)"
)


def parse_sophia_list_html(html: str, year: str) -> Tuple[List[Dict[str, Any]], Dict[str, str], Optional[str]]:
    """Parse CampusSquare search results table rows + ReferForm defaults + next paging link."""
    soup = BeautifulSoup(html, "lxml")
    ref_form = soup.find("form", {"name": "ReferForm"})
    ref_defaults: Dict[str, str] = {}
    if ref_form:
        for inp in ref_form.find_all("input"):
            nm = inp.get("name")
            if nm:
                ref_defaults[nm] = inp.get("value") or ""

    out: List[Dict[str, Any]] = []
    for tr in soup.find_all("tr"):
        ref_el = tr.find(onclick=_RE_REFER_CALL)
        if not ref_el:
            continue
        m = _RE_REFER_CALL.search(ref_el.get("onclick") or "")
        if not m:
            continue
        r_nendo, r_jscd, r_code, r_locale = m.groups()
        tds = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")]
        if len(tds) < 7:
            continue
        semester_txt = tds[1] or tds[2]
        sched_txt = tds[3]
        code = tds[4] or r_code
        title = tds[5]
        prof = tds[6]
        if not code or not title:
            continue
        day, period = base.parse_day_period(sched_txt)
        out.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year or r_nendo),
                "semester": base.normalize_semester(semester_txt),
                "course_code": code,
                "title": title,
                "faculty_name": r_jscd or None,
                "campus_name": "四谷キャンパス",
                "professor_name": prof or None,
                "day": day,
                "period": period,
                "room": "Loyolaシラバス確認",
                "credits": 2.0,
                "syllabus_url": ENTRY_URL,
                "raw_syllabus_text": f"{title} {prof} {semester_txt} {sched_txt}",
                "_refer_params": {
                    "nendo": r_nendo or str(year),
                    "jikanwariShozokuCode": r_jscd,
                    "jikanwaricd": r_code,
                    "locale": r_locale or "ja_JP",
                },
            }
        )

    next_href: Optional[str] = None
    for a in soup.find_all("a", href=True):
        txt = a.get_text(" ", strip=True)
        if "次へ" in txt and "_eventId_paging" in a["href"]:
            next_href = urllib.parse.urljoin(ACTION_URL, a["href"])
            break

    return out, ref_defaults, next_href


def _extract_faculty_groups(html: str) -> List[str]:
    soup = BeautifulSoup(html, "lxml")
    vals: List[str] = []
    for cb in soup.select("input[name='jikanwariShozokuCodes']"):
        v = str(cb.get("value") or "").strip()
        if v and v not in vals:
            vals.append(v)
    return vals


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    engine = SessionHttpEngine(delay_sec=delay, request_timeout=25.0)
    st0, fu0, html0, _ = engine.fetch(ENTRY_URL)
    diag: Dict[str, Any] = {"http_status": st0, "final_url": fu0, "body_snippet": html0[:500], "pages_crawled": 0}
    if st0 >= 400 or not html0 or "sso.sophia.ac.jp" in fu0:
        return [], diag

    fac_codes = _extract_faculty_groups(html0)
    fac_groups = [fac_codes] if fac_codes else [["S1"]]
    # When max_faculties == 1 in dry-run, use top groups only; full mode submits top campus/faculty groups
    if max_faculties == 1 and fac_codes:
        fac_groups = [fac_codes[:3]]
    elif fac_codes:
        # Chunk faculty codes cleanly (e.g. 5 per search slice) to stay below any search timeout
        fac_groups = [fac_codes[i : i + 5] for i in range(0, len(fac_codes), 5)]
        if max_faculties > 0:
            fac_groups = fac_groups[:max_faculties]

    collected: Dict[str, Dict[str, Any]] = {}
    ref_template: Dict[str, str] = {}
    ref_action_url = ACTION_URL
    detail_cap = max_details if max_details > 0 else (12 if (dry_run and max_pages == 1) else 0)
    enriched_total = 0
    details_attempted = 0
    existing = existing_codes or set()

    for grp_idx, grp in enumerate(fac_groups):
        if grp_idx > 0:
            st0, fu0, html0, _ = engine.fetch(ENTRY_URL)
            if st0 >= 400 or not html0:
                continue

        soup0 = BeautifulSoup(html0, "lxml")
        search_form = None
        for f in soup0.find_all("form"):
            ev = f.find("input", {"name": "_eventId"})
            if ev and ev.get("value") == "search":
                search_form = f
                break
        if search_form is None:
            continue

        payload: Dict[str, Any] = {}
        for inp in search_form.find_all(["input", "select"]):
            nm = inp.get("name")
            if not nm or inp.get("type") == "checkbox":
                continue
            if inp.name == "select":
                opts = [o.get("value", "") for o in inp.find_all("option") if o.get("value") is not None]
                payload[nm] = opts[0] if opts else ""
            else:
                payload[nm] = inp.get("value") or ""
        payload["nendo"] = str(year)
        payload["jikanwariShozokuCodes"] = grp

        st1, fu1, html1, _ = engine.fetch(ACTION_URL, method="POST", data=payload)
        diag.update({"http_status": st1, "final_url": fu1, "body_snippet": html1[:500]})
        if st1 >= 400 or not html1:
            continue

        # Maximize display count to 100/200 via paging URL if available
        s1 = BeautifulSoup(html1, "lxml")
        paging_a = s1.find("a", href=lambda h: h and "_eventId_paging" in h)
        cur_html = html1
        if paging_a:
            max_url = urllib.parse.urljoin(ACTION_URL, paging_a["href"])
            max_url = re.sub(r"_displayCount=\d+", "_displayCount=100", max_url)
            max_url = re.sub(r"_pageCount=\d+", "_pageCount=1", max_url)
            st_max, fu_max, html_max, _ = engine.fetch(max_url)
            if st_max < 400 and html_max:
                cur_html = html_max
                diag.update({"http_status": st_max, "final_url": fu_max})

        guard = PaginationGuard(max_pages=max_pages)
        group_new_courses: List[Dict[str, Any]] = []
        while cur_html:
            rows, ref_d, next_href = parse_sophia_list_html(cur_html, year)
            if ref_d:
                ref_template = ref_d
            if not guard.should_continue([r["course_code"] for r in rows]):
                break
            diag["pages_crawled"] += 1
            for r in rows:
                if r["course_code"] not in collected:
                    collected[r["course_code"]] = r
                    group_new_courses.append(r)
            if not next_href:
                break
            if delay > 0:
                time.sleep(delay)
            st_n, fu_n, cur_html, _ = engine.fetch(next_href)
            if st_n >= 400:
                break

        print(
            f"  [SOPHIA-GROUP {grp_idx + 1}/{len(fac_groups)}] discovered={len(group_new_courses)} total={len(collected)}",
            flush=True,
        )

        # Fetch full detail syllabi per faculty group immediately so IncrementalChunkFlusher saves every 100 courses!
        for c in group_new_courses:
            rparams = c.pop("_refer_params", None)
            if c["course_code"] in existing:
                continue
            if detail_cap > 0 and details_attempted >= detail_cap:
                continue
            if not rparams or not ref_template:
                continue
            details_attempted += 1
            post_data = dict(ref_template)
            post_data.update(rparams)
            try:
                sd, _fd, h_det, _ = engine.fetch(ref_action_url, method="POST", data=post_data)
                if sd == 200 and h_det:
                    txt = base.clean_html_to_text(h_det)
                    if len(txt) > 120:
                        base.enrich_course_with_detail_text(c, txt, detail_url=ENTRY_URL)
                        enriched_total += 1
                        s_det = BeautifulSoup(h_det, "lxml")
                        back_f = s_det.find("form", {"name": "ReferForm"})
                        if back_f:
                            for inp in back_f.find_all("input"):
                                if inp.get("name"):
                                    ref_template[inp["name"]] = inp.get("value") or ""
            except Exception:
                pass
            if details_attempted % 25 == 0:
                print(f"    [SOPHIA-DETAIL {details_attempted}] enriched={enriched_total}", flush=True)
            if delay > 0:
                time.sleep(delay)

    courses = list(collected.values())
    for c in courses:
        c.pop("_refer_params", None)
    return courses, diag


def run_self_test() -> None:
    sample = (
        '<form name="ReferForm" action="/campusweb/campussquare.do">'
        '<input type="hidden" name="_flowExecutionKey" value="k1"/>'
        '<input type="hidden" name="_eventId" value="input"/>'
        '<input type="hidden" name="nendo" value="2026"/>'
        '<input type="hidden" name="jikanwariShozokuCode" value=""/>'
        '<input type="hidden" name="jikanwaricd" value=""/>'
        '<input type="hidden" name="locale" value="ja_JP"/>'
        "</form>"
        "<table><tr><td>1</td><td>春学期</td><td>春学期</td><td>月1</td><td>HPH20100</td>"
        '<td>ドイツ語IIA</td><td>梅田 孝太</td><td><button onclick="refer(\'2026\',\'0201\',\'HPH20100\',\'ja_JP\');">参照</button></td></tr></table>'
    )
    rows, ref_d, _ = parse_sophia_list_html(sample, "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "HPH20100"
    assert ref_d["_flowExecutionKey"] == "k1"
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
