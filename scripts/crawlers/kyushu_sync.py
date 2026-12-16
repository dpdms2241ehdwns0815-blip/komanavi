#!/usr/bin/env python3
"""
KomaNavi v14.0 — Kyushu University (`kyushu`) Dedicated Crawler
===============================================================
Target: https://ku-portal.kyushu-u.ac.jp/campusweb/slbsskgr.do
Strategy:
  - CampusMate syllabus search (`slbsskgr.do`) partitioned by each `values(multiKaikoSyozoku)`
    faculty/graduate-school checkbox so every course gets an accurate `faculty_name`.
  - Switches results to 200 items/page (`maxDispListCount=200`, `buttonName=navigateKougiList`)
    and paginates cleanly via `value(pageCount)`.
  - Visits each `slbssbdr.do` detail page in parallel HTTP workers for 100%-full Japanese syllabus text.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
import os
import re
import sys
import threading
import time
import urllib.parse
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from bs4 import BeautifulSoup  # noqa: E402
from lib.crawler_engines import PaginationGuard, SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "kyushu"
ENGINE_NAME = "campusmate_do"
GRADE = "A"
ENTRY_URL = "https://ku-portal.kyushu-u.ac.jp/campusweb/slbsskgr.do"


def parse_kyushu_faculty_checkboxes(html: str) -> List[Tuple[str, str]]:
    """Extract `(value, label)` pairs for all `values(multiKaikoSyozoku)` checkboxes."""
    soup = BeautifulSoup(html, "lxml")
    form = soup.find("form")
    if form is None:
        return []
    out: List[Tuple[str, str]] = []
    seen: Set[str] = set()
    for cb in form.find_all("input", {"name": "values(multiKaikoSyozoku)"}):
        val = str(cb.get("value") or "").strip()
        if not val or val in seen:
            continue
        seen.add(val)
        parts: List[str] = []
        sib = cb.next_sibling
        while sib is not None:
            if getattr(sib, "name", None) in ("input", "br"):
                break
            txt = sib.get_text(" ", strip=True) if hasattr(sib, "get_text") else str(sib)
            parts.append(txt)
            sib = sib.next_sibling
        lbl = re.sub(r"[\s\xa0]+", " ", "".join(parts)).replace("&nbsp", "").strip()
        out.append((val, lbl or val))
    return out


def _extract_kyushu_search_form(html: str, base_url: str, year: str) -> Tuple[str, Dict[str, str]]:
    soup = BeautifulSoup(html, "lxml")
    form = soup.find("form")
    action = urllib.parse.urljoin(base_url, form.get("action") or base_url) if form else ENTRY_URL
    payload: Dict[str, str] = {}
    if form is not None:
        for inp in form.find_all("input"):
            t = (inp.get("type") or "").lower()
            name = inp.get("name")
            if name and t in ("hidden", "text"):
                payload[name] = inp.get("value") or ""
        for sel in form.find_all("select"):
            name = sel.get("name")
            if name:
                opt = sel.find("option", selected=True) or sel.find("option")
                payload[name] = (opt.get("value") or "") if opt else ""
    payload.update(
        {
            "value(nendo)": str(year),
            "value(methodname)": "sylkougi_search",
            "buttonName": "searchKougi",
        }
    )
    return action, payload


def _extract_kyushu_paging_form(html: str, base_url: str) -> Tuple[str, Dict[str, str]]:
    soup = BeautifulSoup(html, "lxml")
    form = soup.find("form")
    action = urllib.parse.urljoin(base_url, form.get("action") or base_url) if form else base_url
    payload: Dict[str, str] = {}
    if form is not None:
        for inp in form.find_all("input"):
            t = (inp.get("type") or "").lower()
            name = inp.get("name")
            if name and t not in ("submit", "button", "reset"):
                payload[name] = inp.get("value") or ""
    return action, payload


def parse_kyushu_results_html(
    html: str,
    base_url: str,
    year: str,
    faculty_name: Optional[str] = None,
) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a", href=re.compile(r"slbssbdr\.do", re.I)):
        href = urllib.parse.urljoin(base_url, a["href"])
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
        code = (
            (qs.get("value(kougicd)") or qs.get("kougicd") or [""])[0].strip()
            or a.get_text(strip=True)[:16]
        )
        if not code or code in out:
            continue
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or code
        tr = a.find_parent("tr")
        tds = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td", recursive=False)] if tr else []
        # 5-column layout: [No, 講義コード, 講義名, 開講期間+曜日・時限, 担当教員]
        # Fallback for 6-column layout: [No, 講義コード, 講義名, 開講期間, 曜日・時限, 担当教員]
        if len(tds) >= 6:
            sem_txt = tds[3]
            sched_txt = tds[4]
            prof_txt = tds[5] or None
        elif len(tds) == 5:
            sem_txt = tds[3]
            sched_txt = tds[3]
            prof_txt = tds[4] or None
        else:
            sem_txt = ""
            sched_txt = re.sub(r"\s+", " ", tr.get_text(" ", strip=True)) if tr else title
            prof_txt = None
        ctx = " ".join(tds) if tds else title
        day, period = base.parse_day_period(f"{sem_txt} {sched_txt}")
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(sem_txt or ctx),
            "course_code": code,
            "title": title,
            "faculty_name": faculty_name,
            "campus_name": "伊都地区",
            "professor_name": prof_txt or None,
            "day": day,
            "period": period,
            "room": "CampusMateシラバス準拠",
            "credits": 2.0,
            "syllabus_url": href,
            "raw_syllabus_text": ctx[:300],
        }
    return list(out.values())


def _parse_kyushu_total(html: str) -> Optional[int]:
    m = re.search(r"/\s*(\d[\d,]*)\s*件中", html or "")
    if m:
        return int(m.group(1).replace(",", ""))
    return base.parse_site_reported_total(html)


class _KyushuCampusmateEngine(SessionHttpEngine):
    """SessionHttpEngine that re-bootstraps cookies once if CampusMate returns HTTP 500 or session error."""

    def fork(self):
        clone = _KyushuCampusmateEngine(delay_sec=self.delay_sec, request_timeout=self.request_timeout)
        if self.session is not None and clone.session is not None:
            clone.session.headers.update(self.session.headers)
            clone.session.cookies.update(self.session.cookies)
            clone.session.proxies.update(self.session.proxies)
        return clone

    def fetch(self, url, **kwargs):
        method = str(kwargs.get("method") or "GET").upper()
        st, fu, html, enc = super().fetch(url, **kwargs)
        if method == "GET" and (st == 500 or "不正な操作が実行されました" in (html or "")):
            try:
                super().fetch(ENTRY_URL)
                st, fu, html, enc = super().fetch(url, **kwargs)
            except Exception:
                pass
        return st, fu, html, enc


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    eff_delay = min(float(delay or 0.0), 0.05)
    engine = _KyushuCampusmateEngine(delay_sec=eff_delay, request_timeout=(15.0, 25.0))
    diag: Dict[str, Any] = {
        "http_status": None,
        "final_url": ENTRY_URL,
        "body_snippet": "",
        "raw_html": "",
        "pages_crawled": 0,
        "verified_tier": 1,
    }
    collected: Dict[str, Dict[str, Any]] = {}

    st0, fu0, html0, _ = engine.fetch(ENTRY_URL)
    diag.update({"http_status": st0, "final_url": fu0, "body_snippet": html0[:500], "raw_html": html0})
    if st0 >= 400 or not html0:
        return [], diag

    faculties = parse_kyushu_faculty_checkboxes(html0)
    if not faculties:
        return [], diag
    if max_faculties > 0:
        faculties = faculties[:max_faculties]
    elif dry_run and max_pages == 1:
        faculties = faculties[:1]

    page_limit = resolve_page_limit(max_pages)
    tls = threading.local()

    def _crawl_faculty_slice(fac_idx: int, fac_val: str, fac_lbl: str) -> Tuple[List[Dict[str, Any]], int, Dict[str, Any]]:
        if fac_idx == 0:
            slice_eng = engine
            cur_fu, cur_html = fu0, html0
        else:
            if not hasattr(tls, "engine"):
                tls.engine = _KyushuCampusmateEngine(delay_sec=eff_delay, request_timeout=(15.0, 25.0))
            slice_eng = tls.engine
            st_f, cur_fu, cur_html, _ = slice_eng.fetch(ENTRY_URL)
            if st_f >= 400 or not cur_html:
                return [], 0, {"http_status": st_f, "final_url": cur_fu}

        action, search_payload = _extract_kyushu_search_form(cur_html, cur_fu, str(year))
        search_payload["values(multiKaikoSyozoku)"] = fac_val
        pst, pfu, phtml, _ = slice_eng.fetch(action, method="POST", data=search_payload)
        s_diag: Dict[str, Any] = {"http_status": pst, "final_url": pfu, "body_snippet": (phtml or "")[:500], "raw_html": phtml or ""}
        if pst >= 400 or not phtml:
            return [], 0, s_diag

        slice_total = _parse_kyushu_total(phtml)
        if fac_idx == 0:
            base.observe_list_page(
                phtml,
                pfu,
                method="POST",
                params={"value(nendo)": year, "values(multiKaikoSyozoku)": fac_val},
                global_total=(len(faculties) == 1),
            )

        res_html = phtml
        res_url = pfu
        if slice_total is None or slice_total > 10:
            pg_action, pg_data = _extract_kyushu_paging_form(res_html, res_url)
            pg_data.update(
                {
                    "buttonName": "navigateKougiList",
                    "value(pageCount)": "",
                    "value(maxCount)": "200",
                    "maxDispListCount": "200",
                }
            )
            st200, fu200, h200, _ = slice_eng.fetch(pg_action, method="POST", data=pg_data)
            if st200 < 400 and h200 and "slbssbdr.do" in h200:
                res_html, res_url = h200, fu200

        slice_page_cap = page_limit if page_limit < 10_000 else 500
        guard = PaginationGuard(max_pages=slice_page_cap, duplicate_limit=1)
        slice_rows: List[Dict[str, Any]] = []
        slice_seen: Set[str] = set()
        pages_done = 0
        for pg in range(1, slice_page_cap + 1):
            if pg > 1:
                pg_action, pg_data = _extract_kyushu_paging_form(res_html, res_url)
                pg_data.update(
                    {
                        "buttonName": "navigateKougiList",
                        "value(pageCount)": str(pg),
                        "value(maxCount)": "200",
                        "maxDispListCount": "200",
                    }
                )
                st_p, fu_p, h_p, _ = slice_eng.fetch(pg_action, method="POST", data=pg_data)
                s_diag.update({"http_status": st_p, "final_url": fu_p, "body_snippet": (h_p or "")[:500]})
                if st_p >= 400 or not h_p:
                    break
                res_html, res_url = h_p, fu_p

            rows = parse_kyushu_results_html(res_html, res_url, str(year), faculty_name=fac_lbl)
            if not guard.should_continue([r["course_code"] for r in rows]):
                break
            for r in rows:
                slice_seen.add(r["course_code"])
                slice_rows.append(r)
            pages_done += 1
            if slice_total is not None and len(slice_seen) >= slice_total:
                break
            if pg >= slice_page_cap:
                break
            if eff_delay > 0:
                time.sleep(eff_delay)
        return slice_rows, pages_done, s_diag

    def _merge_slice(rows: List[Dict[str, Any]], pages_done: int, s_diag: Dict[str, Any]) -> None:
        diag["pages_crawled"] += pages_done
        if s_diag.get("http_status") is not None:
            diag["http_status"] = s_diag["http_status"]
        if s_diag.get("final_url"):
            diag["final_url"] = s_diag["final_url"]
        if s_diag.get("body_snippet"):
            diag["body_snippet"] = s_diag["body_snippet"]
        if s_diag.get("raw_html"):
            diag["raw_html"] = s_diag["raw_html"]
        for r in rows:
            code = r["course_code"]
            if code in collected:
                collected[code]["faculty_name"] = base.merge_faculty_names(
                    collected[code].get("faculty_name"), r.get("faculty_name")
                )
            else:
                collected[code] = r

    if len(faculties) > 1 and max_pages <= 0:
        # Parallelize the 45 faculty slices (4 persistent sessions) for ~4x faster full listing
        done_slices = 0
        with ThreadPoolExecutor(max_workers=4) as pool:
            futs = [
                pool.submit(_crawl_faculty_slice, idx, fv, fl)
                for idx, (fv, fl) in enumerate(faculties)
            ]
            for fut in as_completed(futs):
                rows, pages_done, s_diag = fut.result()
                _merge_slice(rows, pages_done, s_diag)
                done_slices += 1
                if done_slices % 5 == 0 or done_slices == len(faculties):
                    print(
                        f"    [kyushu] faculties {done_slices}/{len(faculties)} unique_courses={len(collected)} pages={diag['pages_crawled']}",
                        flush=True,
                    )
    else:
        for fac_idx, (fac_val, fac_lbl) in enumerate(faculties):
            if diag["pages_crawled"] >= page_limit:
                break
            rows, pages_done, s_diag = _crawl_faculty_slice(fac_idx, fac_val, fac_lbl)
            _merge_slice(rows, pages_done, s_diag)

    courses = list(collected.values())
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    if eff_details != -1:
        workers = max(8, base.resolve_detail_workers(univ_id=UNIV_ID))
        base.enrich_courses_http(
            engine,
            courses,
            delay_sec=eff_delay,
            existing_codes=existing_codes or set(),
            max_details=eff_details,
            workers=workers,
            univ_id=UNIV_ID,
        )
    return courses, diag


def run_self_test() -> None:
    rows = parse_kyushu_results_html(
        '<table><tr><td>1</td><td>26534442</td><td><a href="slbssbdr.do?value(risyunen)=2026&value(kougicd)=26534442">哲学概論</a></td><td>前期 木曜日 ５時限</td><td>黄 正国</td></tr></table>',
        ENTRY_URL,
        "2026",
        faculty_name="文学部",
    )
    assert len(rows) == 1
    assert rows[0]["course_code"] == "26534442"
    assert rows[0]["day"] == 3 and rows[0]["period"] == 5
    assert rows[0]["faculty_name"] == "文学部"
    assert rows[0]["professor_name"] == "黄 正国"
    print(f"[SELF-TEST PASSED] {UNIV_ID} dedicated crawler verified.")


def main() -> None:
    args = base.build_common_arg_parser(UNIV_ID).parse_args()
    if args.self_test:
        run_self_test()
        return
    os.environ.setdefault("KOMANAVI_R2_DIRECT", "1")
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
