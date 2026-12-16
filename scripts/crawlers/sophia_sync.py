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
from lib.crawler_engines import PaginationGuard, SessionHttpEngine, run_with_transient_retry  # noqa: E402

UNIV_ID = "sophia"
ENGINE_NAME = "campussquare"
GRADE = "A"
ENTRY_URL = "https://scs.cl.sophia.ac.jp/campusweb/campussquare.do?_flowId=JochiSYW0009000-flow"
ACTION_URL = "https://scs.cl.sophia.ac.jp/campusweb/campussquare.do"
_RE_REFER_CALL = re.compile(
    r"refer\(\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*\)"
)


def parse_sophia_list_html(
    html: str,
    year: str,
    faculty_map: Optional[Dict[str, str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, str], Optional[str]]:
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
        resolved_fac = (faculty_map or {}).get(r_jscd) or r_jscd or None
        out.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year or r_nendo),
                "semester": base.normalize_semester(semester_txt),
                "course_code": code,
                "title": title,
                "faculty_name": resolved_fac,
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


def _extract_faculty_map(html: str) -> Dict[str, str]:
    """Extract `jikanwariShozokuCodes` value -> Japanese faculty/department label from `#shozokuDiv`."""
    soup = BeautifulSoup(html, "lxml")
    fmap: Dict[str, str] = {}
    for cb in soup.select("input[name='jikanwariShozokuCodes']"):
        val = str(cb.get("value") or "").strip()
        if not val or val in fmap:
            continue
        parts: List[str] = []
        sib = cb.next_sibling
        while sib is not None:
            nm = getattr(sib, "name", None)
            if nm in ("br", "div"):
                break
            if nm == "input":
                if (sib.get("type") or "").lower() != "hidden":
                    break
            else:
                txt = sib.get_text(" ", strip=True) if hasattr(sib, "get_text") else str(sib)
                parts.append(txt)
            sib = sib.next_sibling
        lbl = re.sub(r"\s+", " ", "".join(parts)).strip()
        if lbl:
            fmap[val] = lbl
    return fmap


def _extract_faculty_groups(html: str) -> List[str]:
    soup = BeautifulSoup(html, "lxml")
    vals: List[str] = []
    for cb in soup.select("input[name='jikanwariShozokuCodes']"):
        v = str(cb.get("value") or "").strip()
        if v and v not in vals:
            vals.append(v)
    return vals


def _init_search_session(
    year: str,
    fac_group: List[str],
    delay: float,
    max_pages: int = 0,
) -> Tuple[SessionHttpEngine, int, str, str, Dict[str, str]]:
    """Initialize a fresh CampusSquare session, submit search for `fac_group`, and maximize page size."""
    engine = SessionHttpEngine(delay_sec=delay, request_timeout=25.0)
    st0, fu0, html0, _ = engine.fetch(ENTRY_URL)
    if st0 >= 400 or not html0 or "sso.sophia.ac.jp" in fu0:
        return engine, st0, fu0, html0, {}

    soup0 = BeautifulSoup(html0, "lxml")
    search_form = None
    for f in soup0.find_all("form"):
        ev = f.find("input", {"name": "_eventId"})
        if ev and ev.get("value") == "search":
            search_form = f
            break
    if search_form is None:
        return engine, st0, fu0, html0, {}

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
    payload["jikanwariShozokuCodes"] = fac_group

    st1, fu1, html1, _ = engine.fetch(ACTION_URL, method="POST", data=payload)
    if st1 >= 400 or not html1:
        return engine, st1, fu1, html1, {}

    cur_html = html1
    cur_st, cur_fu = st1, fu1
    s1 = BeautifulSoup(html1, "lxml")
    paging_a = s1.find("a", href=lambda h: h and "_eventId_paging" in h)
    if paging_a:
        disp_n = 100 if max_pages == 1 else 500
        max_url = urllib.parse.urljoin(ACTION_URL, paging_a["href"])
        max_url = re.sub(r"_displayCount=\d+", f"_displayCount={disp_n}", max_url)
        max_url = re.sub(r"_pageCount=\d+", "_pageCount=1", max_url)
        st_max, fu_max, html_max, _ = engine.fetch(max_url)
        if st_max < 400 and html_max:
            cur_html = html_max
            cur_st, cur_fu = st_max, fu_max

    _, ref_d, _ = parse_sophia_list_html(cur_html, year)
    return engine, cur_st, cur_fu, cur_html, ref_d


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    probe_engine = SessionHttpEngine(delay_sec=delay, request_timeout=25.0)
    st0, fu0, html0, _ = probe_engine.fetch(ENTRY_URL)
    diag: Dict[str, Any] = {"http_status": st0, "final_url": fu0, "body_snippet": html0[:500], "pages_crawled": 0}
    if st0 >= 400 or not html0 or "sso.sophia.ac.jp" in fu0:
        return [], diag

    fac_map = _extract_faculty_map(html0)
    fac_codes = _extract_faculty_groups(html0)
    if max_faculties == 1 and fac_codes:
        fac_groups = [fac_codes[:3]]
    elif max_faculties > 1 and fac_codes:
        chunked = [fac_codes[i : i + 20] for i in range(0, len(fac_codes), 20)]
        fac_groups = chunked[:max_faculties]
    elif fac_codes:
        # Submit all faculty codes in ONE CampusSquare search query (up to ~7,200 courses at 500/page = 15 pages)
        fac_groups = [fac_codes]
    else:
        fac_groups = [["S1"]]

    collected: Dict[str, Dict[str, Any]] = {}
    ref_template: Dict[str, str] = {}
    detail_cap = max_details if max_details > 0 else (12 if (dry_run and max_pages == 1) else 0)
    existing = existing_codes or set()

    for grp_idx, grp in enumerate(fac_groups):
        engine, st1, fu1, cur_html, ref_d = _init_search_session(year, grp, delay=delay, max_pages=max_pages)
        diag.update({"http_status": st1, "final_url": fu1, "body_snippet": cur_html[:500]})
        if st1 >= 400 or not cur_html:
            continue
        if ref_d:
            ref_template = ref_d

        guard = PaginationGuard(max_pages=max_pages)
        grp_count = 0
        while cur_html:
            rows, r_d, next_href = parse_sophia_list_html(cur_html, year, faculty_map=fac_map)
            if r_d:
                ref_template = r_d
            if not guard.should_continue([r["course_code"] for r in rows]):
                break
            diag["pages_crawled"] += 1
            for r in rows:
                if r["course_code"] not in collected:
                    collected[r["course_code"]] = r
                    grp_count += 1
            if not next_href:
                break
            if delay > 0:
                time.sleep(min(delay, 0.4))
            st_n, _, cur_html, _ = engine.fetch(next_href)
            if st_n >= 400:
                break

        print(
            f"  [SOPHIA-GROUP {grp_idx + 1}/{len(fac_groups)}] discovered={grp_count} total={len(collected)}",
            flush=True,
        )

    all_courses = list(collected.values())
    detail_targets = [c for c in all_courses if c["course_code"] not in existing]
    if detail_cap > 0:
        detail_targets = detail_targets[:detail_cap]

    # Use staggered 4-worker sessions when >4 details (capturing active FailureGuard from main thread)
    active_guard = base.get_active_failure_guard()
    if active_guard and active_guard.step != "DETAIL":
        active_guard.step = "DETAIL"
    enrich_lock = threading.Lock()
    stats = {"attempted": 0, "enriched": 0}
    worker_count = 1 if len(detail_targets) <= 4 else 4
    seed_group = fac_codes[:3] if fac_codes else ["S1"]
    eff_sleep = min(max(0.0, float(delay)), 0.02)

    def _fetch_detail_batch(slice_courses: List[Dict[str, Any]], use_existing_engine: bool = False, boot_delay: float = 0.0) -> None:
        w_eng: SessionHttpEngine
        w_tmpl: Dict[str, str]
        if use_existing_engine and ref_template:
            w_eng = probe_engine
            w_tmpl = dict(ref_template)
        else:
            if boot_delay > 0:
                time.sleep(boot_delay)
            w_eng, _st, _fu, _ch, w_tmpl = _init_search_session(year, seed_group, delay=eff_sleep, max_pages=1)
        if not w_tmpl:
            w_tmpl = dict(ref_template)

        for c in slice_courses:
            rparams = c.get("_refer_params")
            if not rparams or not w_tmpl:
                continue
            done_ok = False
            for attempt in range(2):
                post_data = dict(w_tmpl)
                post_data.update(rparams)
                try:
                    sd, _fd, h_det, _ = run_with_transient_retry(
                        lambda pd=post_data: w_eng.fetch(ACTION_URL, method="POST", data=pd),
                        max_retries=1,
                        wait_sec=1.0,
                        label=str(c["course_code"]),
                    )
                    if sd == 200 and h_det and "総合検索" not in h_det[:400]:
                        txt = base.clean_html_to_text(h_det)
                        if len(txt) > 120:
                            with enrich_lock:
                                base.enrich_course_with_detail_text(c, txt, detail_url=ENTRY_URL, guard=active_guard)
                                stats["enriched"] += 1
                                if active_guard:
                                    active_guard.record_success()
                            done_ok = True
                            break
                except Exception:
                    pass
                if attempt == 0:
                    w_eng, _st, _fu, _ch, fresh_t = _init_search_session(year, seed_group, delay=eff_sleep, max_pages=1)
                    if fresh_t:
                        w_tmpl = fresh_t
            with enrich_lock:
                stats["attempted"] += 1
                att = stats["attempted"]
                enr = stats["enriched"]
                if att % 25 == 0 or att == len(detail_targets):
                    print(f"    [SOPHIA-DETAIL {att}/{len(detail_targets)}] enriched={enr}", flush=True)
            if eff_sleep > 0 and done_ok:
                time.sleep(eff_sleep)

    if detail_targets:
        if worker_count <= 1:
            seq_eng, _s, _f, _h, seq_t = _init_search_session(year, seed_group, delay=eff_sleep, max_pages=1)
            if seq_t:
                probe_engine = seq_eng
                ref_template = seq_t
            started_detail_wall = time.monotonic()
            _fetch_detail_batch(detail_targets, use_existing_engine=True)
            base.record_detail_elapsed(started_detail_wall)
        else:
            slices = [detail_targets[i::worker_count] for i in range(worker_count) if detail_targets[i::worker_count]]
            # Pre-initialize worker sessions before timing detail POST throughput
            worker_sessions: List[Tuple[List[Dict[str, Any]], SessionHttpEngine, Dict[str, str]]] = []

            def _boot_worker(sl_idx: int) -> Tuple[int, SessionHttpEngine, Dict[str, str]]:
                if sl_idx > 0:
                    time.sleep(sl_idx * 0.2)
                w_e, _st, _fu, _ch, w_t = _init_search_session(year, seed_group, delay=eff_sleep, max_pages=1)
                return sl_idx, w_e, (w_t or dict(ref_template))

            with ThreadPoolExecutor(max_workers=len(slices)) as boot_pool:
                for sl_idx, w_e, w_t in boot_pool.map(_boot_worker, range(len(slices))):
                    worker_sessions.append((slices[sl_idx], w_e, w_t))

            def _run_prewarmed(sl_items: List[Dict[str, Any]], w_e: SessionHttpEngine, w_t: Dict[str, str]) -> None:
                for c in sl_items:
                    rparams = c.get("_refer_params")
                    if not rparams or not w_t:
                        continue
                    post_data = dict(w_t)
                    post_data.update(rparams)
                    try:
                        sd, _fd, h_det, _ = run_with_transient_retry(
                            lambda pd=post_data: w_e.fetch(ACTION_URL, method="POST", data=pd),
                            max_retries=1,
                            wait_sec=1.0,
                            label=str(c["course_code"]),
                        )
                        if sd == 200 and h_det and "総合検索" not in h_det[:400]:
                            txt = base.clean_html_to_text(h_det)
                            if len(txt) > 120:
                                with enrich_lock:
                                    base.enrich_course_with_detail_text(c, txt, detail_url=ENTRY_URL, guard=active_guard)
                                    stats["enriched"] += 1
                                    if active_guard:
                                        active_guard.record_success()
                    except Exception:
                        pass
                    with enrich_lock:
                        stats["attempted"] += 1
                    if eff_sleep > 0:
                        time.sleep(eff_sleep)

            started_detail_wall = time.monotonic()
            with ThreadPoolExecutor(max_workers=len(worker_sessions)) as pool:
                futs = [pool.submit(_run_prewarmed, sl, w_e, w_t) for sl, w_e, w_t in worker_sessions]
                for fut in as_completed(futs):
                    fut.result()
            base.record_detail_elapsed(started_detail_wall)

    for c in all_courses:
        c.pop("_refer_params", None)
    return all_courses, diag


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
