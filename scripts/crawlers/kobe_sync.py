#!/usr/bin/env python3
"""
KomaNavi v14.2 — Kobe University (`kobe`) Dedicated Pure-HTTP Crawler
=====================================================================
Target: https://kym22-web.ofc.kobe-u.ac.jp/campussy/
Strategy:
  - Pure HTTP POST crawler via SessionHttpEngine (zero browser needed — eliminates
    Playwright `Execution context was destroyed` navigation races on SelectSearchCall / SelectYobiCall).
  - Loads CampusSquare entry (`_flowId=SYW4502500-flow&locale=ja_JP`), extracts all
    `SelectSearchCall('<year>/<fac_code>')` undergraduate & graduate faculties.
  - Concurrently POSTs `TopForm` (`_eventId=shozokuSearch`) and traverses every weekday
    tab (`KeywordForm`, `_eventId=search`, `sortFilter=2..9`) while refreshing `_flowExecutionKey`.
  - Builds static detail URLs `/kobe_syllabus/<nendo>/<jscd>/data/<nendo>_<jcd>.html`
    and enriches full Japanese syllabi in parallel via SessionHttpEngine.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import os
import re
import sys
import threading
import time
import urllib.parse
from typing import Any, Dict, List, Optional, Set, Tuple

from bs4 import BeautifulSoup  # noqa: E402

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import (  # noqa: E402
    BROWSER_USER_AGENT,
    PaginationGuard,
    SessionHttpEngine,
    resolve_page_limit,
    run_with_transient_retry,
)

UNIV_ID = "kobe"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://kym22-web.ofc.kobe-u.ac.jp/campussy/campussquare.do?_flowId=SYW4502500-flow&locale=ja_JP"
ROOT_HOST = "https://kym22-web.ofc.kobe-u.ac.jp"


def build_kobe_detail_url(nendo: str, jscd: str, jcd: str) -> str:
    return f"{ROOT_HOST}/kobe_syllabus/{nendo}/{jscd}/data/{nendo}_{jcd}.html"


def _extract_form_inputs(form: Any) -> Dict[str, str]:
    if form is None:
        return {}
    return {
        str(inp.get("name")): str(inp.get("value") or "")
        for inp in form.find_all("input")
        if inp.get("name")
    }


def parse_kobe_faculty_links(html: str, year: str) -> List[Tuple[str, str]]:
    soup = BeautifulSoup(html or "", "lxml")
    fac_calls: List[Tuple[str, str]] = []
    seen: Set[str] = set()
    for a in soup.select('a[onclick*="SelectSearchCall"]'):
        oc = str(a.get("onclick") or "")
        m = re.search(r"SelectSearchCall\('([^']+)'\)", oc)
        if m and m.group(1) not in seen:
            seen.add(m.group(1))
            lbl = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
            fac_calls.append((m.group(1), lbl))
    year_prefix = f"{year}/"
    matched = [f for f in fac_calls if f[0].startswith(year_prefix)]
    return matched or fac_calls


def parse_kobe_yobi_tabs(html: str) -> List[str]:
    soup = BeautifulSoup(html or "", "lxml")
    tabs: List[str] = []
    seen: Set[str] = set()
    for a in soup.select('a[onclick*="SelectYobiCall"]'):
        oc = str(a.get("onclick") or "")
        m = re.search(r"SelectYobiCall\('([^']*)'\)", oc)
        if m:
            val = m.group(1).strip()
            if val and val != "1" and val not in seen:
                seen.add(val)
                tabs.append(val)
    return tabs or ["2", "3", "4", "5", "6", "7", "9"]


def _is_kobe_system_error(html: str) -> bool:
    text = html or ""
    if not text.strip():
        return True
    if "SYSTEM ERROR" in text or "システムエラーが発生しました" in text:
        return True
    return 'name="KeywordForm"' not in text and "name='KeywordForm'" not in text


def parse_kobe_result_rows(html: str, year: str, fac_lbl: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html or "", "lxml")
    rows: List[Dict[str, Any]] = []
    seen_codes: Set[str] = set()
    for a in soup.select('a[onclick*="refer("]'):
        tr = a.find_parent("tr")
        if tr is None:
            continue
        onclick = str(a.get("onclick") or "")
        m = re.search(r"refer\('([^']*)','([^']*)','([^']*)','([^']*)'\)", onclick)
        if not m:
            continue
        _, nendo, jscd, jcd = m.groups()
        if jcd in seen_codes:
            continue
        seen_codes.add(jcd)
        durl = build_kobe_detail_url(nendo, jscd, jcd)
        cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td", recursive=False)]
        if not cells:
            cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")]
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip() or jcd
        joined = " ".join(c for c in cells if c)
        day, period = base.parse_day_period(cells[6] if len(cells) > 6 else joined)
        rows.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(cells[2] if len(cells) > 2 else joined),
                "course_code": jcd,
                "title": title[:180],
                "faculty_name": (cells[3] if len(cells) > 3 and cells[3] and not cells[3].isdigit() else fac_lbl)[:60],
                "campus_name": "六甲台キャンパス",
                "professor_name": (cells[5][:80] if len(cells) > 5 and cells[5] else None),
                "day": day,
                "period": period,
                "room": "うりぼーネットシラバス準拠",
                "credits": 2.0,
                "syllabus_url": durl,
                "raw_syllabus_text": joined[:300],
            }
        )
    return rows


def _crawl_kobe_http(
    year: str,
    max_faculties: int,
    max_pages: int,
    delay: float,
) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, Any]]:
    page_limit = resolve_page_limit(max_pages)
    eff_delay = max(min(delay, 0.08), 0.04)
    boot_engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
    diag: Dict[str, Any] = {
        "http_status": None,
        "final_url": ENTRY_URL,
        "body_snippet": "",
        "raw_html": "",
        "pages_crawled": 0,
    }

    st0, fu0, html0, _ = boot_engine.fetch(ENTRY_URL, list_total_is_global=False)
    diag["http_status"] = st0
    diag["final_url"] = fu0
    diag["body_snippet"] = base.clean_html_to_text(html0)[:500]
    diag["raw_html"] = (html0 or "")[:20480]
    if st0 >= 400 or not html0:
        return {}, diag

    fac_targets = parse_kobe_faculty_links(html0, year)
    if max_faculties > 0:
        fac_targets = fac_targets[:max_faculties]
    if not fac_targets:
        return {}, diag

    collected: Dict[str, Dict[str, Any]] = {}
    lock = threading.Lock()
    observed_list = False
    # CampusSquare returns HTTP 200 "SYSTEM ERROR" under 6-way bursts; keep concurrency conservative.
    worker_count = min(2, len(fac_targets))
    slices = [fac_targets[i::worker_count] for i in range(worker_count)]

    def _worker(slice_facs: List[Tuple[str, str]], grab_snippet: bool) -> None:
        nonlocal observed_list
        eng = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
        last_html = ""
        last_url = ENTRY_URL
        for call_arg, fac_lbl in slice_facs:
            parts = call_arg.split("/", 1)
            if len(parts) != 2:
                continue
            nendo, shozoku = parts[0].strip(), parts[1].strip()
            for attempt in range(3):
                try:
                    if attempt > 0:
                        time.sleep(0.6 * attempt)
                        eng = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
                    s_ent, u_ent, h_ent, _ = eng.fetch(ENTRY_URL, list_total_is_global=False)
                    if s_ent >= 400 or not h_ent:
                        continue
                    soup_ent = BeautifulSoup(h_ent, "lxml")
                    top_form = soup_ent.find("form", attrs={"name": "TopForm"}) or soup_ent.find("form")
                    if top_form is None:
                        continue
                    action_url = urllib.parse.urljoin(u_ent, str(top_form.get("action") or "/campussy/campussquare.do"))
                    post_data = _extract_form_inputs(top_form)
                    post_data.update(
                        {
                            "_eventId": "shozokuSearch",
                            "nendo": nendo,
                            "jikanwariShozokuCode": shozoku,
                            "selectShozokuCode": shozoku,
                            "sortType": "1",
                            "sortFilter": "1",
                        }
                    )
                    s_res, u_res, h_res, _ = eng.fetch(
                        action_url,
                        method="POST",
                        data=post_data,
                        headers={"Referer": u_ent},
                        list_total_is_global=False,
                    )
                    if s_res >= 400 or not h_res or _is_kobe_system_error(h_res):
                        if attempt == 2:
                            print(f"  [KOBE-WARN] faculty={call_arg} ({fac_lbl}) returned error page after 3 attempts", flush=True)
                        continue
                    last_html = h_res
                    last_url = u_res

                    guard = PaginationGuard(max_pages=page_limit)
                    rows0 = parse_kobe_result_rows(h_res, year, fac_lbl)
                    if rows0 and not observed_list:
                        with lock:
                            if not observed_list:
                                observed_list = True
                                base.observe_list_page(
                                    h_res, u_res, method="POST",
                                    params={"nendo": nendo, "shozoku": shozoku, "yobi": "1"},
                                    global_total=False,
                                )
                    if rows0 and guard.should_continue([r["course_code"] for r in rows0]):
                        with lock:
                            diag["pages_crawled"] += 1
                            for r in rows0:
                                collected[r["course_code"]] = r
                    elif not rows0:
                        with lock:
                            diag["pages_crawled"] += 1

                    if page_limit <= 1:
                        break

                    yobi_tabs = parse_kobe_yobi_tabs(h_res)
                    curr_html = h_res
                    curr_url = u_res
                    for tab_idx, yobi_val in enumerate(yobi_tabs, start=1):
                        if tab_idx >= page_limit:
                            break
                        tab_ok = False
                        for tab_try in range(2):
                            soup_cur = BeautifulSoup(curr_html, "lxml")
                            kw_form = soup_cur.find("form", attrs={"name": "KeywordForm"}) or soup_cur.find("form")
                            if kw_form is None:
                                break
                            kw_action = urllib.parse.urljoin(curr_url, str(kw_form.get("action") or "/campussy/campussquare.do"))
                            kw_data = _extract_form_inputs(kw_form)
                            kw_data.update(
                                {
                                    "_eventId": "search",
                                    "sortType": "1",
                                    "sortFilter": yobi_val,
                                }
                            )
                            s_tab, u_tab, h_tab, _ = eng.fetch(
                                kw_action,
                                method="POST",
                                data=kw_data,
                                headers={"Referer": curr_url},
                                list_total_is_global=False,
                            )
                            if s_tab >= 400 or not h_tab or _is_kobe_system_error(h_tab):
                                time.sleep(0.5 * (tab_try + 1))
                                continue
                            curr_html = h_tab
                            curr_url = u_tab
                            last_html = h_tab
                            last_url = u_tab
                            tab_ok = True
                            break
                        if not tab_ok:
                            print(f"  [KOBE-WARN] faculty={call_arg} yobi={yobi_val} failed", flush=True)
                            continue
                        rows_tab = parse_kobe_result_rows(curr_html, year, fac_lbl)
                        if not rows_tab:
                            continue
                        if not guard.should_continue([r["course_code"] for r in rows_tab]):
                            continue
                        with lock:
                            diag["pages_crawled"] += 1
                            for r in rows_tab:
                                collected[r["course_code"]] = r
                    break
                except Exception as exc:
                    if attempt == 2:
                        print(f"  [KOBE-WARN] faculty={call_arg} exception={type(exc).__name__}", flush=True)
        if grab_snippet and last_html:
            with lock:
                diag["final_url"] = last_url
                diag["body_snippet"] = base.clean_html_to_text(last_html)[:500]
                diag["raw_html"] = last_html[:20480]

    with ThreadPoolExecutor(max_workers=worker_count) as pool:
        futs = [pool.submit(_worker, sl, idx == 0) for idx, sl in enumerate(slices) if sl]
        for fut in futs:
            fut.result()

    return collected, diag


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    collected, diag = run_with_transient_retry(
        lambda: _crawl_kobe_http(year, max_faculties, max_pages, delay),
        max_retries=1,
        wait_sec=5.0,
        label=UNIV_ID,
    )

    courses = list(collected.values())
    if courses:
        eff_delay = min(delay, 0.02)
        http_engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
        eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
        base.enrich_courses_http(
            http_engine,
            courses,
            delay_sec=eff_delay,
            existing_codes=existing_codes or set(),
            max_details=eff_details,
            workers=max(10, base.resolve_detail_workers(univ_id=UNIV_ID)),
            univ_id=UNIV_ID,
        )
    return courses, diag


def run_self_test() -> None:
    u = build_kobe_detail_url("2026", "01", "1L001")
    assert u.endswith("/kobe_syllabus/2026/01/data/2026_1L001.html")
    sample_entry = '<a onclick="return SelectSearchCall(\'2026/01\');">文学部</a>'
    assert parse_kobe_faculty_links(sample_entry, "2026") == [("2026/01", "文学部")]
    sample_tabs = '<a onclick="return SelectYobiCall(\'2\');">火</a><a onclick="return SelectYobiCall(\'9\');">他</a>'
    assert parse_kobe_yobi_tabs(sample_tabs) == ["2", "9"]
    sample_rows = (
        '<table><tr><td>1</td><td>1L001</td><td>前期</td><td>文学部</td>'
        '<td><a onclick="return refer(\'1\',\'2026\',\'01\',\'1L001\');">哲学概論</a></td>'
        '<td>山田 太郎</td><td>月2</td></tr></table>'
    )
    parsed = parse_kobe_result_rows(sample_rows, "2026", "文学部")
    assert len(parsed) == 1 and parsed[0]["course_code"] == "1L001" and parsed[0]["day"] == 0 and parsed[0]["period"] == 2
    assert _is_kobe_system_error("<html><body>SYSTEM ERROR システムエラーが発生しました。</body></html>") is True
    assert _is_kobe_system_error('<html><form name="KeywordForm"></form></html>') is False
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
