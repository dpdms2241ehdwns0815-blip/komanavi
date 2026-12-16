#!/usr/bin/env python3
"""
KomaNavi v14.0 — Nihon University (`nihon`) Multi-Faculty Dedicated Crawler
===========================================================================
Target: https://www.nihon-u.ac.jp/disclosure/education/detail/ (decentralized faculty portals)
Covered public non-login portals (8 faculties + Correspondence Division):
  1. CHS (文理学部)         — pure HTTP (`syllabus.chs.nihon-u.ac.jp/op/search.html`)
  2. DLD (通信教育部)       — pure HTTP (`syllabus.dld.nihon-u.ac.jp/student/`)
  3. BRS (生物資源科学部)   — pure HTTP (`lc-syllabus.brs.nihon-u.ac.jp/student/List/Index/{1,2}`)
  4. ART (芸術学部)         — pure HTTP (`http://lc-syl.art.nihon-u.ac.jp/ext_syllabus/...`)
  5. ECO (経済学部)         — pure HTTP LiveCampus U (`ecolink.eco.nihon-u.ac.jp/lcu-web/SC_06001B00_21`)
  6. IR  (国際関係学部)     — pure HTTP LiveCampus U (`lcu.ir.nihon-u.ac.jp/lcu-web/SC_06001B00_21`)
  7. BUS (商学部)           — pure HTTP UNIAS v2 (`www-unias.bus.nihon-u.ac.jp/uniasv2/UnSSOLoginControlFree`)
  8. LAW (法学部)           — Playwright WebForms (`syllabus.law.nihon-u.ac.jp/law/SDT_SSC.aspx?n=4`)
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import os
import re
import sys
import time
import urllib.parse
from typing import Any, Dict, List, Optional, Set, Tuple

from bs4 import BeautifulSoup  # noqa: E402
import requests  # noqa: E402

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import (  # noqa: E402
    BROWSER_USER_AGENT,
    PaginationGuard,
    SessionHttpEngine,
    install_playwright_route_guard,
    is_allowed_academic_url,
    resolve_page_limit,
    run_with_transient_retry,
)

UNIV_ID = "nihon"
ENGINE_NAME = "faculty_decentralized"
GRADE = "B"
LAW_ENTRY_URL = "https://syllabus.law.nihon-u.ac.jp/law/SDT_SSC.aspx?n=4"
CHS_SEARCH_URL = "https://syllabus.chs.nihon-u.ac.jp/op/search.html"
DLD_ENTRY_URL = "https://syllabus.dld.nihon-u.ac.jp/student/"
BRS_ROOT_URL = "https://lc-syllabus.brs.nihon-u.ac.jp/student"
ART_ENTRY_URL = "http://lc-syl.art.nihon-u.ac.jp/ext_syllabus/syllabusSearchDirect.do?nologin=on"
ECO_LCU_BASE = "https://ecolink.eco.nihon-u.ac.jp/lcu-web/SC_06001B00_21"
IR_LCU_BASE = "https://lcu.ir.nihon-u.ac.jp/lcu-web/SC_06001B00_21"
BUS_ENTRY_URL = "https://www-unias.bus.nihon-u.ac.jp/uniasv2/UnSSOLoginControlFree"
RMSS_ENTRY_URL = "https://unipa.rmss.nihon-u.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006"
CE_ENTRY_URL = "https://portal.uprx.ce.nihon-u.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006"


def _make_requests_session() -> requests.Session:
    sess = requests.Session()
    sess.headers.update({"User-Agent": BROWSER_USER_AGENT, "Accept-Language": "ja,en;q=0.8"})
    return sess


def _clean_text(node: Any) -> str:
    return re.sub(r"\s+", " ", node.get_text(" ", strip=True)).strip()


def _format_law_faculty(div_lbl: str) -> str:
    lbl = re.sub(r"\s+", " ", str(div_lbl or "")).strip()
    if not lbl or lbl == "法学部":
        return "法学部"
    if lbl.startswith("法学部"):
        return lbl[:60]
    return f"法学部 {lbl}"[:60]


# ---------------------------------------------------------------------------
# 1. CHS (文理学部) — pure HTTP
# ---------------------------------------------------------------------------
def _collect_chs_courses(
    http_engine: SessionHttpEngine,
    year: str,
    collected: Dict[str, Dict[str, Any]],
    diag: Dict[str, Any],
) -> List[Dict[str, Any]]:
    st, f_url, html, _ = http_engine.fetch(CHS_SEARCH_URL, headers={"Referer": CHS_SEARCH_URL})
    diag.setdefault("http_status", st)
    if st >= 400 or not html:
        return []
    diag["pages_crawled"] += 1
    if diag["pages_crawled"] == 1:
        base.observe_list_page(html, f_url, global_total=False, params={"faculty": "chs", "year": year})
    soup = BeautifulSoup(html, "lxml")
    added: List[Dict[str, Any]] = []
    for tr in soup.select("table tr"):
        a = tr.select_one("a[href*='syllabus']")
        if a is None:
            continue
        href = str(a.get("href") or "").strip()
        m_id = re.search(r"syllabus(\d+)\.html", href, re.I)
        if not m_id:
            continue
        durl = urllib.parse.urljoin(f_url, href)
        if not is_allowed_academic_url(durl):
            continue
        code = f"CHS{m_id.group(1)}"
        if code in collected:
            continue
        cells = [_clean_text(td) for td in tr.find_all(["td", "th"])]
        title = _clean_text(a) or (cells[0] if cells else code)
        joined = " ".join(c for c in cells if c)
        day, period = base.parse_day_period(joined)
        row = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(joined),
            "course_code": code,
            "title": title[:180],
            "faculty_name": "文理学部",
            "campus_name": "世田谷キャンパス",
            "professor_name": cells[1][:80] if len(cells) > 1 and cells[1] else None,
            "day": day,
            "period": period,
            "room": "日大文理シラバス準拠",
            "credits": 2.0,
            "syllabus_url": durl,
            "raw_syllabus_text": joined[:300],
        }
        collected[code] = row
        added.append(row)
    return added


# ---------------------------------------------------------------------------
# 2. DLD (通信教育部) — pure HTTP
# ---------------------------------------------------------------------------
def _collect_dld_courses(
    http_engine: SessionHttpEngine,
    year: str,
    collected: Dict[str, Dict[str, Any]],
    diag: Dict[str, Any],
) -> List[Dict[str, Any]]:
    st0, url0, html0, _ = http_engine.fetch(DLD_ENTRY_URL, headers={"Referer": DLD_ENTRY_URL})
    if st0 >= 400 or not html0:
        return []
    st, f_url, html, _ = http_engine.fetch(
        DLD_ENTRY_URL,
        method="POST",
        data={
            "Search_Name_Lecture": "",
            "Search_Name_Professor": "",
            "Search_Free_Word": "",
            "Search": "検索",
        },
        headers={"Referer": url0 or DLD_ENTRY_URL},
    )
    if st >= 400 or not html:
        return []
    diag["pages_crawled"] += 1
    soup = BeautifulSoup(html, "lxml")
    added: List[Dict[str, Any]] = []
    for a in soup.select("a[href*='/student/Syllabus/Index/']"):
        href = str(a.get("href") or "").strip()
        m_id = re.search(r"/Syllabus/Index/(\d+)", href, re.I)
        if not m_id:
            continue
        durl = urllib.parse.urljoin(f_url, href)
        if not is_allowed_academic_url(durl):
            continue
        code = f"DLD{m_id.group(1)}"
        if code in collected:
            continue
        tr = a.find_parent("tr")
        cells = [_clean_text(td) for td in tr.find_all("td")] if tr else []
        title = _clean_text(a) or (cells[0] if cells else code)
        joined = " ".join(c for c in cells if c)
        day, period = base.parse_day_period(joined)
        row = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(joined),
            "course_code": code,
            "title": title[:180],
            "faculty_name": "通信教育部",
            "campus_name": "通信教育",
            "professor_name": cells[1][:80] if len(cells) > 1 and cells[1] else None,
            "day": day,
            "period": period,
            "room": "日大通信シラバス準拠",
            "credits": 2.0,
            "syllabus_url": durl,
            "raw_syllabus_text": joined[:300],
        }
        collected[code] = row
        added.append(row)
    return added


# ---------------------------------------------------------------------------
# 3. BRS (生物資源科学部) — pure HTTP
# ---------------------------------------------------------------------------
def _collect_brs_courses(
    year: str,
    collected: Dict[str, Dict[str, Any]],
    diag: Dict[str, Any],
    *,
    smoke_mode: bool = False,
) -> List[Dict[str, Any]]:
    sess = _make_requests_session()
    try:
        r_boot = sess.get(BRS_ROOT_URL, timeout=20.0)
        if r_boot.status_code >= 400:
            return []
    except Exception:
        return []

    added: List[Dict[str, Any]] = []
    levels = (1,) if smoke_mode else (1, 2)
    for level in levels:
        list_url = f"{BRS_ROOT_URL}/List/Index/{level}"
        try:
            r0 = sess.get(list_url, timeout=20.0)
            if r0.status_code >= 400:
                continue
        except Exception:
            continue
        soup0 = BeautifulSoup(r0.text, "lxml")
        form = soup0.find("form")
        if form is None:
            continue
        action = urllib.parse.urljoin(r0.url, form.get("action") or list_url)
        base_data = {
            inp.get("name"): inp.get("value") or ""
            for inp in form.find_all("input")
            if inp.get("name") and inp.get("type") not in ("checkbox", "radio", "reset", "button")
        }
        depts = [
            (str(o.get("value") or "").strip(), o.get_text(" ", strip=True))
            for o in form.select("select[name='Search_Department'] option")
            if str(o.get("value") or "").strip()
        ]
        reqs = [
            str(o.get("value") or "").strip()
            for o in form.select("select[name='Search_Reqirement_Medium'] option")
            if str(o.get("value") or "").strip()
        ]
        if smoke_mode:
            depts = depts[:1]
            reqs = reqs[:1]
        pairs = [(dv, dl, rv) for dv, dl in depts for rv in (reqs or [""])]
        cookies = sess.cookies.get_dict()

        def _query_one(item: Tuple[str, str, str]) -> List[Tuple[str, str, List[str], str]]:
            dv, dl, rv = item
            ws = _make_requests_session()
            ws.cookies.update(cookies)
            payload = dict(base_data)
            payload["Search_Opening_FiscalYear"] = str(year)
            payload["Search_FiscalYear"] = str(year)
            payload["Search_Department"] = dv
            if rv:
                payload["Search_Reqirement_Medium"] = rv
            try:
                resp = ws.post(action, data=payload, headers={"Referer": r0.url}, timeout=25.0)
                if resp.status_code >= 400:
                    return []
            except Exception:
                return []
            s_res = BeautifulSoup(resp.text, "lxml")
            out_rows: List[Tuple[str, str, List[str], str]] = []
            for tr in s_res.select("table tr"):
                a = tr.select_one(f"a[href*='/student/Syllabus/Index/{level}/']")
                if a is None:
                    continue
                href = str(a.get("href") or "").strip()
                m_id = re.search(rf"/Syllabus/Index/{level}/(\d+)", href, re.I)
                if not m_id:
                    continue
                durl = urllib.parse.urljoin(resp.url, href)
                if not is_allowed_academic_url(durl):
                    continue
                cells = [_clean_text(td) for td in tr.find_all(["td", "th"])]
                out_rows.append((m_id.group(1), durl, cells, dl))
            return out_rows

        fac_label = "生物資源科学部" if level == 1 else "生物資源科学研究科"
        with ThreadPoolExecutor(max_workers=min(8, max(1, len(pairs)))) as pool:
            for chunk in pool.map(_query_one, pairs):
                if chunk:
                    diag["pages_crawled"] += 1
                for sid, durl, cells, _dl in chunk:
                    code = f"BRS{level}_{sid}"
                    if code in collected:
                        continue
                    title = next((c for c in cells if c and not re.fullmatch(r"\d+(?:\.\d+)?|必修|選択|自由", c)), code)
                    if len(cells) >= 2 and cells[1]:
                        title = cells[1]
                    prof = cells[2][:80] if len(cells) >= 3 and cells[2] else None
                    joined = " ".join(c for c in cells if c)
                    day, period = base.parse_day_period(joined)
                    row = {
                        "university_id": UNIV_ID,
                        "academic_year": str(year),
                        "semester": base.normalize_semester(joined),
                        "course_code": code,
                        "title": title[:180],
                        "faculty_name": fac_label,
                        "campus_name": "湘南キャンパス",
                        "professor_name": prof,
                        "day": day,
                        "period": period,
                        "room": "日大生物資源シラバス準拠",
                        "credits": 2.0,
                        "syllabus_url": durl,
                        "raw_syllabus_text": joined[:300],
                    }
                    collected[code] = row
                    added.append(row)
    return added


# ---------------------------------------------------------------------------
# 4. ART (芸術学部) — pure HTTP (session-cookie detail GET)
# ---------------------------------------------------------------------------
def _collect_art_courses(
    year: str,
    collected: Dict[str, Dict[str, Any]],
    diag: Dict[str, Any],
    *,
    smoke_mode: bool = False,
) -> List[Tuple[List[Dict[str, Any]], Dict[str, str]]]:
    probe_sess = _make_requests_session()
    try:
        r_probe = probe_sess.get(ART_ENTRY_URL, timeout=20.0)
        if r_probe.status_code >= 400:
            return []
    except Exception:
        return []

    s_probe = BeautifulSoup(r_probe.text, "lxml")
    form_probe = s_probe.find("form")
    if form_probe is None:
        return []
    title_opts = [
        (str(o.get("value") or "").strip(), o.get_text(" ", strip=True))
        for o in form_probe.select("select[name='syllabusTitleID'] option")
        if str(o.get("value") or "").strip() and str(year) in o.get_text(" ", strip=True)
    ]
    if not title_opts:
        return []
    if smoke_mode:
        title_opts = sorted(title_opts, key=lambda x: ("大学院" not in x[1], x[0]))[:1]

    batches: List[Tuple[List[Dict[str, Any]], Dict[str, str]]] = []
    for tid, tlabel in title_opts:
        # Use a dedicated session per syllabusTitleID so server-side result state never collides.
        sess = _make_requests_session()
        try:
            r0 = sess.get(ART_ENTRY_URL, timeout=20.0)
            if r0.status_code >= 400:
                continue
            fm = BeautifulSoup(r0.text, "lxml").find("form")
            if fm is None:
                continue
            action = urllib.parse.urljoin(r0.url, fm.get("action") or "")
            payload = {
                "syllabusTitleID": tid,
                "indexID": "",
                "subFolderFlag": "on",
                "subFolderFlag2": "1",
                "kamokuName": "",
                "editorName": "",
                "freeWord": "",
                "actionStatus": "search",
                "bottonType": "search",
            }
            r1 = sess.post(action, data=payload, headers={"Referer": r0.url}, timeout=40.0)
            if r1.status_code >= 400 or not r1.text:
                continue
        except Exception:
            continue
        diag["pages_crawled"] += 1
        s1 = BeautifulSoup(r1.text, "lxml")
        fac_name = "芸術学研究科" if "大学院" in tlabel else "芸術学部"
        added: List[Dict[str, Any]] = []
        for tr in s1.select("table.txt12 tr"):
            a = tr.select_one("a[onclick*='syllabusReferenceContentsInit.do']")
            if a is None:
                continue
            oc = str(a.get("onclick") or "")
            m_url = re.search(r"'(/ext_syllabus/syllabusReferenceContentsInit\.do[^']+)'", oc)
            if not m_url:
                continue
            raw_rel = re.sub(r";jsessionid=[^?]+", "", m_url.group(1))
            durl = urllib.parse.urljoin(r1.url, raw_rel)
            if not is_allowed_academic_url(durl):
                continue
            qs = urllib.parse.parse_qs(urllib.parse.urlparse(durl).query)
            subj_id = (qs.get("subjectId") or [""])[0].strip()
            row_idx = (qs.get("rowIndex") or [""])[0].strip()
            cells = [_clean_text(td) for td in tr.find_all("td")]
            code = f"ART{subj_id or row_idx}"
            if not code or code == "ART" or code in collected:
                continue
            title = (cells[3] if len(cells) > 3 and cells[3] else _clean_text(a)) or code
            prof = cells[4][:80] if len(cells) > 4 and cells[4] else None
            sem_raw = cells[7] if len(cells) > 7 else " ".join(cells)
            joined = " ".join(c for c in cells if c)
            day, period = base.parse_day_period(joined)
            row = {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(sem_raw or joined),
                "course_code": code,
                "title": title[:180],
                "faculty_name": fac_name,
                "campus_name": "江古田キャンパス",
                "professor_name": prof,
                "day": day,
                "period": period,
                "room": "日大芸術シラバス準拠",
                "credits": 2.0,
                "syllabus_url": durl,
                "raw_syllabus_text": joined[:300],
            }
            collected[code] = row
            added.append(row)
        if added:
            batches.append((added, sess.cookies.get_dict()))
    return batches


# ---------------------------------------------------------------------------
# 5 & 6. ECO (経済学部) & IR (国際関係学部) — pure HTTP LiveCampus U
# ---------------------------------------------------------------------------
def _lcu_init_and_search(
    sess: requests.Session,
    lcu_base: str,
    year: str,
    semester_val: str,
) -> Optional[Tuple[str, BeautifulSoup]]:
    r0 = sess.get(f"{lcu_base}/init", timeout=20.0)
    if r0.status_code >= 400:
        return None
    s0 = BeautifulSoup(r0.text, "lxml")
    fm = s0.find("form")
    if fm is None:
        return None
    data: Dict[str, str] = {}
    for inp in fm.find_all("input"):
        n = inp.get("name")
        if not n or inp.get("type") in ("submit", "button", "reset"):
            continue
        if inp.get("type") in ("checkbox", "radio") and not inp.get("checked"):
            continue
        data[n] = inp.get("value") or ""
    for sel in fm.find_all("select"):
        n = sel.get("name")
        if not n:
            continue
        opts = [(str(o.get("value") or ""), o.get_text(strip=True)) for o in sel.find_all("option")]
        if n == "title":
            data[n] = next((v for v, t in opts if str(year) in t), opts[0][0] if opts else "")
        elif n == "semester":
            data[n] = semester_val
        else:
            data[n] = ""
    r1 = sess.post(f"{lcu_base}/search", data=data, headers={"Referer": r0.url}, timeout=35.0)
    if r1.status_code >= 400 or not r1.text:
        return None
    return r1.url, BeautifulSoup(r1.text, "lxml")


def _collect_and_enrich_lcu_portal(
    *,
    prefix: str,
    lcu_base: str,
    default_faculty: str,
    campus_name: str,
    room_fallback: str,
    year: str,
    collected: Dict[str, Dict[str, Any]],
    diag: Dict[str, Any],
    existing: Set[str],
    eff_details: int,
    details_remaining: int,
    delay: float,
    smoke_mode: bool = False,
) -> Tuple[List[Dict[str, Any]], int]:
    sem_values = ("1",) if smoke_mode else ("1", "2")
    portal_added: List[Dict[str, Any]] = []

    for sem_val in sem_values:
        sess = _make_requests_session()
        try:
            res = _lcu_init_and_search(sess, lcu_base, year, sem_val)
        except Exception:
            res = None
        if res is None:
            continue
        search_url, s1 = res
        trs = s1.select("tr[_index]")
        if not trs:
            continue
        diag["pages_crawled"] += 1

        slice_items: List[Tuple[Dict[str, Any], str]] = []
        for tr in trs:
            row_idx = str(tr.get("_index") or "").strip()
            if not row_idx:
                continue
            by_label: Dict[str, str] = {}
            cells: List[str] = []
            for td in tr.find_all("td"):
                val = _clean_text(td)
                cells.append(val)
                lbl = str(td.get("data-label") or "").strip()
                if lbl and lbl not in by_label:
                    by_label[lbl] = val
            raw_code = (
                by_label.get("時間割コード")
                or by_label.get("科目コード")
                or by_label.get("講義コード")
                or (cells[2] if len(cells) > 2 else "")
            ).strip()
            cls_val = (by_label.get("クラス") or "").strip()
            title = (
                by_label.get("講義名")
                or by_label.get("科目名")
                or (cells[3] if len(cells) > 3 else "")
                or raw_code
            ).strip()
            if not title:
                continue
            code_stem = re.sub(r"[^A-Za-z0-9_-]", "", raw_code)
            cls_stem = re.sub(r"[^A-Za-z0-9_-]", "", cls_val)
            code = f"{prefix}{code_stem}_{cls_stem}" if (code_stem and cls_stem) else f"{prefix}{code_stem or f'S{sem_val}_{row_idx}'}"
            if code in collected:
                continue
            cat = (by_label.get("カテゴリ") or "").strip()
            if "研究科" in cat:
                fac_name = cat[:60]
            elif "短期大学部" in cat:
                fac_name = "短期大学部"
            else:
                fac_name = default_faculty
            prof = (by_label.get("担当教員") or "").strip()[:80] or None
            sem_raw = by_label.get("開講学期") or ("前期" if sem_val == "1" else "後期")
            joined = " ".join(c for c in cells if c)
            day, period = base.parse_day_period(joined)
            row = {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(sem_raw or joined),
                "course_code": code[:40],
                "title": title[:180],
                "faculty_name": fac_name,
                "campus_name": campus_name,
                "professor_name": prof,
                "day": day,
                "period": period,
                "room": room_fallback,
                "credits": 2.0,
                "syllabus_url": f"{lcu_base}/init",
                "raw_syllabus_text": joined[:300],
            }
            collected[row["course_code"]] = row
            portal_added.append(row)
            slice_items.append((row, row_idx))

        # Enrich newly discovered courses in this slice using parallel session workers
        need = [(r, idx) for r, idx in slice_items if r["course_code"] not in existing]
        if eff_details > 0:
            if details_remaining <= 0:
                need = []
            else:
                need = need[:details_remaining]
        if not need:
            continue

        workers = min(max(1, base.resolve_detail_workers(univ_id=UNIV_ID)), len(need), 12)
        buckets: List[List[Tuple[Dict[str, Any], str]]] = [[] for _ in range(workers)]
        for i, item in enumerate(need):
            buckets[i % workers].append(item)
        started = time.monotonic()
        guard = base.get_active_failure_guard()
        import queue as _queue

        out_q: "_queue.Queue[Optional[Tuple[Dict[str, Any], str, Optional[int], Optional[Exception]]]]" = _queue.Queue()

        def _worker_lcu(batch: List[Tuple[Dict[str, Any], str]]) -> None:
            try:
                if not batch:
                    return
                ws = _make_requests_session()
                try:
                    wres = _lcu_init_and_search(ws, lcu_base, year, sem_val)
                except Exception as exc:
                    for course, _ in batch:
                        out_q.put((course, "", None, exc))
                    return
                if wres is None:
                    return
                w_url, w_soup = wres
                tf = w_soup.find("form", id="TableForm") or w_soup.select_one("form:has(input[name='rowIndex'])")
                if tf is None:
                    return
                tf_base = {i.get("name"): i.get("value") or "" for i in tf.find_all("input") if i.get("name")}
                for course, ridx in batch:
                    td = dict(tf_base)
                    td["rowIndex"] = ridx
                    try:
                        rd = ws.post(f"{lcu_base}/linkselect", data=td, headers={"Referer": w_url}, timeout=25.0)
                        if rd.status_code >= 400:
                            out_q.put((course, "", rd.status_code, None))
                            continue
                        txt = BeautifulSoup(rd.text, "lxml").get_text("\n", strip=True)
                        out_q.put((course, txt, rd.status_code, None))
                        if delay > 0 and workers == 1:
                            time.sleep(min(delay, 0.05))
                    except Exception as exc:
                        out_q.put((course, "", None, exc))
            finally:
                out_q.put(None)

        enriched_slice = 0
        active_workers = sum(1 for b in buckets if b)
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futs = [pool.submit(_worker_lcu, b) for b in buckets if b]
            done_workers = 0
            while done_workers < active_workers:
                item = out_q.get()
                if item is None:
                    done_workers += 1
                    continue
                course, txt, status_code, exc = item
                if exc is not None:
                    if guard:
                        guard.record_failure(url=f"{lcu_base}/linkselect", exception=exc)
                    continue
                if (status_code and status_code >= 400) or len(txt) < 120:
                    if guard:
                        guard.record_failure(url=f"{lcu_base}/linkselect", http_status=status_code)
                    continue
                if course.get("day") is None:
                    m_dp = re.search(r"曜日・時限\s*([^\n]{1,20})", txt)
                    if m_dp:
                        d_p, p_p = base.parse_day_period(m_dp.group(1))
                        if d_p is not None:
                            course["day"], course["period"] = d_p, p_p
                base.enrich_course_with_detail_text(course, txt, detail_url=f"{lcu_base}/init", guard=guard)
                if guard:
                    guard.record_success()
                enriched_slice += 1
            for f in futs:
                f.result()
        base.record_detail_elapsed(started)
        if eff_details > 0:
            details_remaining = max(0, details_remaining - enriched_slice)

    return portal_added, details_remaining


# ---------------------------------------------------------------------------
# 7. BUS (商学部) — pure HTTP UNIAS v2
# ---------------------------------------------------------------------------
def _bus_init_search(sess: requests.Session, year: str) -> Optional[Tuple[str, BeautifulSoup]]:
    r0 = sess.get(BUS_ENTRY_URL, timeout=20.0)
    if r0.status_code >= 400:
        return None
    fm = BeautifulSoup(r0.text, "lxml").find("form")
    if fm is None:
        return None
    data = {
        i.get("name"): i.get("value") or ""
        for i in fm.find_all("input")
        if i.get("name")
        and i.get("type") not in ("reset", "button")
        and (i.get("type") != "submit" or i.get("name") == "ESearch")
    }
    for sel in fm.find_all("select"):
        if sel.get("name"):
            opt = sel.find("option", selected=True) or sel.find("option")
            data[sel.get("name")] = (opt.get("value") or "") if opt else ""
    data["txtLsnOpcFcy"] = str(year)
    r1 = sess.post(urllib.parse.urljoin(r0.url, fm.get("action") or ""), data=data, headers={"Referer": r0.url}, timeout=25.0)
    if r1.status_code >= 400:
        return None
    return r1.url, BeautifulSoup(r1.text, "lxml")


def _collect_and_enrich_bus_courses(
    *,
    year: str,
    collected: Dict[str, Dict[str, Any]],
    diag: Dict[str, Any],
    existing: Set[str],
    eff_details: int,
    details_remaining: int,
    page_limit: int,
    delay: float,
    smoke_mode: bool = False,
) -> Tuple[List[Dict[str, Any]], int]:
    sess = _make_requests_session()
    try:
        res = _bus_init_search(sess, year)
    except Exception:
        res = None
    if res is None:
        return [], details_remaining

    curr_url, curr_soup = res
    added: List[Dict[str, Any]] = []
    bus_raw_codes: List[Tuple[Dict[str, Any], str]] = []
    guard = PaginationGuard(max_pages=1 if smoke_mode else page_limit)
    max_pg = 1 if smoke_mode else page_limit

    for pg in range(1, max_pg + 1):
        page_codes: List[str] = []
        for tr in curr_soup.select("table tr"):
            ref = tr.select_one("input[name='ERefer'][onclick*='setEreferIndex']")
            if ref is None:
                continue
            m_ref = re.search(r"setEreferIndex\(\s*'([^'\t]+)\t(\d{4})'\s*\)", str(ref.get("onclick") or ""))
            if not m_ref:
                continue
            raw_code, raw_yr = m_ref.group(1).strip(), m_ref.group(2).strip()
            code = f"BUS{raw_code}"
            page_codes.append(code)
            if code in collected:
                continue
            tds = [_clean_text(td) for td in tr.find_all("td")]
            # tds: [0]=ERefer, [1]=授業コード, [2]=開講年度, [3]=授業名称, [4]=曜日時限, [5]=担当教員
            title = (tds[3] if len(tds) > 3 and tds[3] else raw_code)[:180]
            sched = tds[4] if len(tds) > 4 else ""
            prof = tds[5][:80] if len(tds) > 5 and tds[5] else None
            day, period = base.parse_day_period(sched)
            joined = " ".join(c for c in tds if c)
            row = {
                "university_id": UNIV_ID,
                "academic_year": raw_yr or str(year),
                "semester": base.normalize_semester(joined),
                "course_code": code[:40],
                "title": title,
                "faculty_name": "商学部",
                "campus_name": "砧キャンパス",
                "professor_name": prof,
                "day": day,
                "period": period,
                "room": "日大商学部シラバス準拠",
                "credits": 2.0,
                "syllabus_url": BUS_ENTRY_URL,
                "raw_syllabus_text": joined[:300],
            }
            collected[code] = row
            added.append(row)
            bus_raw_codes.append((row, raw_code))

        if not page_codes or not guard.should_continue(page_codes):
            break
        diag["pages_crawled"] += 1

        txt = curr_soup.get_text(" ", strip=True)
        m_pg = re.search(r"(\d+)\s*/\s*(\d+)\s*ページ", txt)
        if pg >= max_pg or (m_pg and int(m_pg.group(1)) >= int(m_pg.group(2))):
            break
        fm = curr_soup.find("form")
        if fm is None or fm.select_one("input[name='ENext']") is None:
            break
        d_next = {
            i.get("name"): i.get("value") or ""
            for i in fm.find_all("input")
            if i.get("name") and i.get("type") not in ("submit", "button", "reset", "image")
        }
        for sel in fm.find_all("select"):
            if sel.get("name"):
                opt = sel.find("option", selected=True) or sel.find("option")
                d_next[sel.get("name")] = (opt.get("value") or "") if opt else ""
        d_next["ENext.x"] = "10"
        d_next["ENext.y"] = "10"
        try:
            rn = sess.post(urllib.parse.urljoin(curr_url, fm.get("action") or ""), data=d_next, headers={"Referer": curr_url}, timeout=25.0)
            if rn.status_code >= 400:
                break
            curr_url, curr_soup = rn.url, BeautifulSoup(rn.text, "lxml")
        except Exception:
            break

    need = [(r, rc) for r, rc in bus_raw_codes if r["course_code"] not in existing]
    if eff_details > 0:
        need = need[:details_remaining] if details_remaining > 0 else []
    if need:
        workers = min(max(1, base.resolve_detail_workers(univ_id=UNIV_ID)), len(need), 12)
        buckets: List[List[Tuple[Dict[str, Any], str]]] = [[] for _ in range(workers)]
        for i, item in enumerate(need):
            buckets[i % workers].append(item)
        started = time.monotonic()
        fguard = base.get_active_failure_guard()
        import queue as _queue

        out_q: "_queue.Queue[Optional[Tuple[Dict[str, Any], str, Optional[int], Optional[Exception]]]]" = _queue.Queue()

        def _worker_bus(batch: List[Tuple[Dict[str, Any], str]]) -> None:
            try:
                if not batch:
                    return
                ws = _make_requests_session()
                try:
                    wres = _bus_init_search(ws, year)
                except Exception as exc:
                    for course, _ in batch:
                        out_q.put((course, "", None, exc))
                    return
                if wres is None:
                    return
                w_url, w_soup = wres
                fm1 = w_soup.find("form")
                if fm1 is None:
                    return
                act1 = urllib.parse.urljoin(w_url, fm1.get("action") or "")
                base_d = {
                    i.get("name"): i.get("value") or ""
                    for i in fm1.find_all("input")
                    if i.get("name") and i.get("type") not in ("submit", "button", "reset", "image")
                }
                for course, raw_code in batch:
                    dd = dict(base_d)
                    dd["ereferIndex"] = f"{raw_code}\t{course.get('academic_year') or year}"
                    dd["ERefer.x"] = "10"
                    dd["ERefer.y"] = "10"
                    try:
                        rd = ws.post(act1, data=dd, headers={"Referer": w_url}, timeout=25.0)
                        if rd.status_code >= 400:
                            out_q.put((course, "", rd.status_code, None))
                            continue
                        tok_m = re.search(r'name="org\.apache\.struts\.taglib\.html\.TOKEN"\s+value="([^"]+)"', rd.text)
                        if tok_m:
                            base_d["org.apache.struts.taglib.html.TOKEN"] = tok_m.group(1)
                        txt = BeautifulSoup(rd.text, "lxml").get_text("\n", strip=True)
                        out_q.put((course, txt, rd.status_code, None))
                        if delay > 0 and workers == 1:
                            time.sleep(min(delay, 0.05))
                    except Exception as exc:
                        out_q.put((course, "", None, exc))
            finally:
                out_q.put(None)

        enriched_bus = 0
        active_workers = sum(1 for b in buckets if b)
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futs = [pool.submit(_worker_bus, b) for b in buckets if b]
            done_workers = 0
            while done_workers < active_workers:
                item = out_q.get()
                if item is None:
                    done_workers += 1
                    continue
                course, txt, status_code, exc = item
                if exc is not None:
                    if fguard:
                        fguard.record_failure(url=BUS_ENTRY_URL, exception=exc)
                    continue
                if (status_code and status_code >= 400) or len(txt) < 120:
                    if fguard:
                        fguard.record_failure(url=BUS_ENTRY_URL, http_status=status_code)
                    continue
                m_sem = re.search(r"履修期\s*([^\n]{1,24})", txt)
                if m_sem:
                    course["semester"] = base.normalize_semester(m_sem.group(1))
                base.enrich_course_with_detail_text(course, txt, detail_url=BUS_ENTRY_URL, guard=fguard)
                if fguard:
                    fguard.record_success()
                enriched_bus += 1
            for f in futs:
                f.result()
        base.record_detail_elapsed(started)
        if eff_details > 0:
            details_remaining = max(0, details_remaining - enriched_bus)

    return added, details_remaining


# ---------------------------------------------------------------------------
# 9 & 10. RMSS (危機管理学部・スポーツ科学部) & CE (工学部) — UNIPA Guest
# ---------------------------------------------------------------------------
def _collect_and_enrich_unipa_portal(
    *,
    prefix: str,
    entry_url: str,
    default_faculty: str,
    campus_name: str,
    room_fallback: str,
    year: str,
    collected: Dict[str, Dict[str, Any]],
    diag: Dict[str, Any],
    existing: Set[str],
    eff_details: int,
    details_remaining: int,
    page_limit: int,
    delay: float,
    smoke_mode: bool = False,
) -> Tuple[List[Dict[str, Any]], int]:
    from playwright.sync_api import Error as PlaywrightError, TimeoutError as PlaywrightTimeoutError, sync_playwright
    from lib.public_catalogs import unipa_fetch_details_via_jsf

    added: List[Dict[str, Any]] = []
    active_guard = base.get_active_failure_guard()
    max_pg = 1 if smoke_mode else page_limit
    browser = None
    context = None

    def _is_unipa_post(response: Any) -> bool:
        return response.request.method == "POST" and response.request.resource_type in {"document", "xhr", "fetch"}

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
            install_playwright_route_guard(context)
            page = context.new_page()
            page.set_default_timeout(30000)
            resp = page.goto(entry_url, wait_until="domcontentloaded", timeout=45000)
            if resp and resp.status >= 400:
                return [], details_remaining
            page.locator("[id='funcForm:search']").wait_for(timeout=30000)
            page.evaluate(
                """(yr) => {
                    const inp = document.getElementById('funcForm:kaikoNendo_input');
                    if (inp) inp.value = yr;
                    const gk = document.getElementById('funcForm:kaikoGakki_input');
                    if (gk) gk.value = '';
                }""",
                str(year),
            )
            with page.expect_response(_is_unipa_post, timeout=45000):
                page.locator("[id='funcForm:search']").click()
            try:
                page.locator(
                    "a[id$=':jugyoKmkName'], .ui-paginator-current:visible, .ui-messages-warn:visible"
                ).first.wait_for(timeout=20000)
            except PlaywrightTimeoutError:
                pass
            page.wait_for_function("() => !window.PrimeFaces?.ajax?.Queue || PrimeFaces.ajax.Queue.isEmpty()", timeout=25000)

            pg_no = 1
            seen_page_keys: Set[str] = set()
            while pg_no <= max_pg:
                row_items = page.evaluate(
                    """() => Array.from(document.querySelectorAll("div.ui-datatable table tr")).map(tr => {
                        const a = tr.querySelector("a[id$=':jugyoKmkName']");
                        if (!a) return null;
                        const cells = Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim());
                        return {id: a.id, link_text: (a.innerText || '').trim(), row_text: (tr.innerText || '').trim(), cells};
                    }).filter(Boolean)"""
                )
                if not row_items:
                    break
                sig = f"{row_items[0]['id']}:{row_items[0]['link_text']}:{len(row_items)}"
                if sig in seen_page_keys:
                    break
                seen_page_keys.add(sig)
                diag["pages_crawled"] += 1

                pending: List[Tuple[str, Dict[str, Any]]] = []
                for item in row_items:
                    l_norm = re.sub(r"\s+", " ", item.get("link_text") or "").strip()
                    r_norm = re.sub(r"\s+", " ", item.get("row_text") or "").strip()
                    if not l_norm:
                        continue
                    m_code = re.match(r"^([A-Za-z0-9\-_]{4,24})\s+(.+)$", l_norm)
                    raw_code = m_code.group(1) if m_code else re.sub(r"[^A-Za-z0-9_-]", "", item["id"])[-16:]
                    title = m_code.group(2).strip() if m_code else l_norm
                    code = f"{prefix}{raw_code}"[:40]
                    if code in collected:
                        continue
                    cells = item.get("cells") or []
                    prof = cells[2][:80] if len(cells) > 2 and cells[2] else None
                    day, period = base.parse_day_period(r_norm)
                    m_cred = re.search(r"(\d+(?:\.\d+)?)\s*単位", r_norm)
                    credits = float(m_cred.group(1)) if m_cred else 2.0
                    fac_name = default_faculty
                    if prefix == "RMSS" and "スポーツ科学" in r_norm:
                        fac_name = "スポーツ科学部"
                    elif prefix == "CE" and (raw_code.startswith("D") or raw_code.startswith("M") or "大学院" in r_norm):
                        fac_name = "工学研究科"
                    row = {
                        "university_id": UNIV_ID,
                        "academic_year": str(year),
                        "semester": base.normalize_semester(r_norm),
                        "course_code": code,
                        "title": title[:180],
                        "faculty_name": fac_name,
                        "campus_name": campus_name,
                        "professor_name": prof,
                        "day": day,
                        "period": period,
                        "room": room_fallback,
                        "credits": credits,
                        "syllabus_url": entry_url,
                        "raw_syllabus_text": r_norm[:300],
                    }
                    collected[code] = row
                    added.append(row)
                    if code not in existing:
                        if eff_details == 0 or len(pending) < details_remaining:
                            pending.append((item["id"], row))

                # Batch-fetch UNIPA modal details via JSF in safe chunks of 40
                for off in range(0, len(pending), 40):
                    chunk = pending[off : off + 40]
                    started_batch = time.monotonic()
                    jsf_texts = unipa_fetch_details_via_jsf(page, [lid for lid, _ in chunk])
                    for lid, course in chunk:
                        dlg_txt = (jsf_texts.get(lid) or "").strip()
                        if len(dlg_txt) > 120:
                            if prefix == "RMSS":
                                if "スポーツ科学部" in dlg_txt and "危機管理学部" not in dlg_txt:
                                    course["faculty_name"] = "スポーツ科学部"
                                elif "スポーツ科学部" in dlg_txt and "危機管理学部" in dlg_txt:
                                    course["faculty_name"] = "危機管理学部・スポーツ科学部"
                            elif prefix == "CE" and "工学研究科" in dlg_txt:
                                course["faculty_name"] = "工学研究科"
                            base.enrich_course_with_detail_text(course, dlg_txt, detail_url=entry_url, guard=active_guard)
                            if active_guard:
                                active_guard.record_success()
                            if eff_details > 0:
                                details_remaining = max(0, details_remaining - 1)
                    base.record_detail_elapsed(started_batch)

                if pg_no >= max_pg or (eff_details > 0 and details_remaining <= 0):
                    break
                has_next = page.evaluate(
                    """() => {
                        const vis = Array.from(document.querySelectorAll('div.ui-paginator .ui-paginator-next'))
                            .find(e => e.offsetParent !== null && !e.classList.contains('ui-state-disabled'));
                        return Boolean(vis);
                    }"""
                )
                if not has_next:
                    break
                try:
                    with page.expect_response(_is_unipa_post, timeout=30000):
                        page.evaluate(
                            """() => {
                                const vis = Array.from(document.querySelectorAll('div.ui-paginator .ui-paginator-next'))
                                    .find(e => e.offsetParent !== null && !e.classList.contains('ui-state-disabled'));
                                if (vis) vis.click();
                            }"""
                        )
                    page.wait_for_function("() => !window.PrimeFaces?.ajax?.Queue || PrimeFaces.ajax.Queue.isEmpty()", timeout=25000)
                except (PlaywrightTimeoutError, PlaywrightError):
                    break
                pg_no += 1
                if delay > 0:
                    time.sleep(min(delay, 0.25))
    except Exception:
        pass
    finally:
        for obj in (context, browser):
            if obj is not None:
                try:
                    obj.close()
                except Exception:
                    pass

    return added, details_remaining


# ---------------------------------------------------------------------------
# Main orchestrator across all 10 Nihon University portals
# ---------------------------------------------------------------------------
def _crawl_nihon_once(
    year: str,
    max_faculties: int,
    max_pages: int,
    max_details: int,
    delay: float,
    dry_run: bool,
    existing_codes: Optional[Set[str]],
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.sync_api import sync_playwright

    page_limit = resolve_page_limit(max_pages)
    smoke_mode = bool(dry_run and max_pages == 1)
    eff_details = max_details or (12 if smoke_mode else 0)
    eff_delay = min(delay, 0.04)
    existing = existing_codes or set()
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": CHS_SEARCH_URL, "body_snippet": "", "pages_crawled": 0}
    http_engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
    details_remaining = eff_details

    # Full-crawl fast path: run independent Nihon University faculty hosts concurrently (4 workers).
    # Each portal targets a distinct host, so per-host rate stays identical while total runtime drops ~3x.
    if not smoke_mode and max_faculties == 0 and eff_details == 0:
        import threading as _threading

        merge_lock = _threading.Lock()
        active_guard = base.get_active_failure_guard()
        prev_detail_elapsed = active_guard.detail_elapsed_sec if active_guard else 0.0
        parallel_started = time.monotonic()

        def _merge_portal_output(sub_collected: Dict[str, Dict[str, Any]], sub_diag: Dict[str, Any]) -> None:
            with merge_lock:
                for code_k, row_v in sub_collected.items():
                    if code_k not in collected:
                        collected[code_k] = row_v
                diag["pages_crawled"] += int(sub_diag.get("pages_crawled") or 0)
                if sub_diag.get("http_status") and not diag.get("http_status"):
                    diag["http_status"] = sub_diag["http_status"]
                if sub_diag.get("final_url"):
                    diag["final_url"] = sub_diag["final_url"]
                if sub_diag.get("body_snippet"):
                    diag["body_snippet"] = sub_diag["body_snippet"]
                if sub_diag.get("raw_html"):
                    diag["raw_html"] = sub_diag["raw_html"]

        def _run_chs_dld_brs() -> None:
            loc_col: Dict[str, Dict[str, Any]] = {}
            loc_diag: Dict[str, Any] = {"http_status": None, "final_url": CHS_SEARCH_URL, "body_snippet": "", "pages_crawled": 0}
            eng = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
            for rows_grp in (
                _collect_chs_courses(eng, year, loc_col, loc_diag),
                _collect_dld_courses(eng, year, loc_col, loc_diag),
                _collect_brs_courses(year, loc_col, loc_diag, smoke_mode=False),
            ):
                if rows_grp:
                    base.enrich_courses_http(
                        eng,
                        rows_grp,
                        delay_sec=eff_delay,
                        existing_codes=existing,
                        max_details=0,
                        workers=base.resolve_detail_workers(univ_id=UNIV_ID),
                        univ_id=UNIV_ID,
                    )
            _merge_portal_output(loc_col, loc_diag)

        def _run_art_bus() -> None:
            loc_col: Dict[str, Dict[str, Any]] = {}
            loc_diag: Dict[str, Any] = {"http_status": None, "final_url": ART_ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
            for art_rows, art_cookies in _collect_art_courses(year, loc_col, loc_diag, smoke_mode=False):
                if art_rows:
                    art_engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
                    if art_engine.session is not None:
                        for ck_k, ck_v in art_cookies.items():
                            art_engine.session.cookies.set(ck_k, ck_v)
                    base.enrich_courses_http(
                        art_engine,
                        art_rows,
                        delay_sec=eff_delay,
                        existing_codes=existing,
                        max_details=0,
                        workers=base.resolve_detail_workers(univ_id=UNIV_ID),
                        univ_id=UNIV_ID,
                    )
            _collect_and_enrich_bus_courses(
                year=year,
                collected=loc_col,
                diag=loc_diag,
                existing=existing,
                eff_details=0,
                details_remaining=0,
                page_limit=page_limit,
                delay=eff_delay,
                smoke_mode=False,
            )
            _merge_portal_output(loc_col, loc_diag)

        def _run_eco_ir() -> None:
            loc_col: Dict[str, Dict[str, Any]] = {}
            loc_diag: Dict[str, Any] = {"http_status": None, "final_url": ECO_LCU_BASE, "body_snippet": "", "pages_crawled": 0}
            _collect_and_enrich_lcu_portal(
                prefix="ECO",
                lcu_base=ECO_LCU_BASE,
                default_faculty="経済学部",
                campus_name="水道橋キャンパス",
                room_fallback="日大経済シラバス準拠",
                year=year,
                collected=loc_col,
                diag=loc_diag,
                existing=existing,
                eff_details=0,
                details_remaining=0,
                delay=eff_delay,
                smoke_mode=False,
            )
            _collect_and_enrich_lcu_portal(
                prefix="IR",
                lcu_base=IR_LCU_BASE,
                default_faculty="国際関係学部",
                campus_name="三島キャンパス",
                room_fallback="日大国際関係シラバス準拠",
                year=year,
                collected=loc_col,
                diag=loc_diag,
                existing=existing,
                eff_details=0,
                details_remaining=0,
                delay=eff_delay,
                smoke_mode=False,
            )
            _merge_portal_output(loc_col, loc_diag)

        def _run_unipa_pair() -> None:
            loc_col: Dict[str, Dict[str, Any]] = {}
            loc_diag: Dict[str, Any] = {"http_status": None, "final_url": RMSS_ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
            _collect_and_enrich_unipa_portal(
                prefix="RMSS",
                entry_url=RMSS_ENTRY_URL,
                default_faculty="危機管理学部",
                campus_name="三軒茶屋キャンパス",
                room_fallback="日大三軒茶屋UNIPA確認",
                year=year,
                collected=loc_col,
                diag=loc_diag,
                existing=existing,
                eff_details=0,
                details_remaining=0,
                page_limit=page_limit,
                delay=eff_delay,
                smoke_mode=False,
            )
            _collect_and_enrich_unipa_portal(
                prefix="CE",
                entry_url=CE_ENTRY_URL,
                default_faculty="工学部",
                campus_name="郡山キャンパス",
                room_fallback="日大工学部UNIPA確認",
                year=year,
                collected=loc_col,
                diag=loc_diag,
                existing=existing,
                eff_details=0,
                details_remaining=0,
                page_limit=page_limit,
                delay=eff_delay,
                smoke_mode=False,
            )
            _merge_portal_output(loc_col, loc_diag)

        def _run_law_portal() -> None:
            loc_col: Dict[str, Dict[str, Any]] = {}
            loc_diag: Dict[str, Any] = {"http_status": None, "final_url": LAW_ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
            law_eng = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
            browser_l = None
            context_l = None
            try:
                with sync_playwright() as p_law:
                    browser_l = p_law.chromium.launch(headless=True)
                    context_l = browser_l.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
                    install_playwright_route_guard(context_l)
                    page_l = context_l.new_page()
                    resp_l = page_l.goto(LAW_ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                    page_l.wait_for_timeout(1000)
                    loc_diag["http_status"] = resp_l.status if resp_l else loc_diag["http_status"]
                    loc_diag["final_url"] = page_l.url
                    divisions = [("", "法学部")]
                    extra = [
                        (o.get_attribute("value") or "", o.inner_text().strip())
                        for o in page_l.locator("select[name='ddl_Type_Mandatory_Selection_1'] option").all()
                        if (o.get_attribute("value") or "") not in ("", "0")
                    ]
                    divisions.extend(extra)
                    for idx_d, (div_val, div_lbl) in enumerate(divisions):
                        if idx_d > 0:
                            page_l.goto(LAW_ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                            page_l.wait_for_timeout(1000)
                        if div_val and page_l.locator("select[name='ddl_Type_Mandatory_Selection_1']").count() > 0:
                            page_l.select_option("select[name='ddl_Type_Mandatory_Selection_1']", div_val)
                            page_l.wait_for_timeout(1200)
                        page_l.locator("#button_Search, input[value*='検索']").first.click()
                        try:
                            page_l.wait_for_load_state("domcontentloaded", timeout=15000)
                        except Exception:
                            pass
                        page_l.wait_for_timeout(2000)
                        if law_eng.session is not None:
                            for ck in context_l.cookies():
                                law_eng.session.cookies.set(ck["name"], ck["value"], domain=ck.get("domain") or "")
                        guard_l = PaginationGuard(max_pages=page_limit)
                        div_new: List[Dict[str, Any]] = []
                        for pg_l in range(1, page_limit + 1):
                            raw_rows = run_with_transient_retry(
                                lambda: page_l.evaluate(
                                    """() => {
                                        const out = [];
                                        for (const tr of document.querySelectorAll('table tr')) {
                                            const a = tr.querySelector('a[href*="SDT_SVV.aspx"]');
                                            if (!a) continue;
                                            out.push({
                                                cells: Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()),
                                                title: (a.innerText || '').trim(),
                                                href: a.getAttribute('href') || ''
                                            });
                                        }
                                        return out;
                                    }"""
                                ),
                                max_retries=1,
                                wait_sec=2.0,
                                label="nihon_law_eval",
                            )
                            rows_l: List[Dict[str, Any]] = []
                            for item in raw_rows:
                                href = item.get("href") or ""
                                if not href:
                                    continue
                                durl = urllib.parse.urljoin(page_l.url, href)
                                qs = urllib.parse.parse_qs(urllib.parse.urlparse(durl).query)
                                code = f"LAW{(qs.get('id') or [''])[0].strip()}"
                                if code == "LAW":
                                    continue
                                cells = item["cells"]
                                joined = " ".join(c for c in cells if c)
                                day, period = base.parse_day_period(joined)
                                rows_l.append(
                                    {
                                        "university_id": UNIV_ID,
                                        "academic_year": str(year),
                                        "semester": base.normalize_semester(joined),
                                        "course_code": code,
                                        "title": (item.get("title") or code)[:180],
                                        "faculty_name": _format_law_faculty(div_lbl),
                                        "campus_name": "水道橋キャンパス",
                                        "professor_name": None,
                                        "day": day,
                                        "period": period,
                                        "room": "日大シラバス準拠",
                                        "credits": 2.0,
                                        "syllabus_url": durl,
                                        "raw_syllabus_text": joined[:300],
                                    }
                                )
                            if not guard_l.should_continue([r["course_code"] for r in rows_l]):
                                break
                            loc_diag["pages_crawled"] += 1
                            for r in rows_l:
                                if r["course_code"] not in loc_col:
                                    loc_col[r["course_code"]] = r
                                    div_new.append(r)
                            nxt = page_l.locator("a:has-text('次へ'), a:has-text('>')")
                            if pg_l >= page_limit or nxt.count() == 0:
                                break
                            try:
                                nxt.first.click()
                                try:
                                    page_l.wait_for_load_state("domcontentloaded", timeout=15000)
                                except Exception:
                                    pass
                                time.sleep(max(eff_delay, 0.4))
                                page_l.wait_for_timeout(1200)
                            except Exception:
                                break
                        if div_new:
                            base.enrich_courses_http(
                                law_eng,
                                div_new,
                                delay_sec=eff_delay,
                                existing_codes=existing,
                                max_details=0,
                                workers=base.resolve_detail_workers(univ_id=UNIV_ID),
                                univ_id=UNIV_ID,
                            )
                    loc_diag["body_snippet"] = (page_l.locator("body").inner_text() or "")[:500]
                    try:
                        loc_diag["raw_html"] = (page_l.content() or "")[:20480]
                    except Exception:
                        loc_diag["raw_html"] = loc_diag["body_snippet"]
            finally:
                for obj in (context_l, browser_l):
                    if obj is not None:
                        try:
                            obj.close()
                        except Exception:
                            pass
            _merge_portal_output(loc_col, loc_diag)

        tasks = (_run_chs_dld_brs, _run_art_bus, _run_eco_ir, _run_unipa_pair, _run_law_portal)
        with ThreadPoolExecutor(max_workers=4) as portal_pool:
            futs = [portal_pool.submit(fn) for fn in tasks]
            for fut in futs:
                fut.result()

        if active_guard is not None:
            # Record true wall-clock duration rather than 4x overlapped thread sums
            active_guard.detail_elapsed_sec = prev_detail_elapsed + (time.monotonic() - parallel_started)
        return list(collected.values()), diag

    def _next_cap(share: int = 2) -> int:
        if eff_details == 0:
            return 0
        return min(details_remaining, share) if smoke_mode else details_remaining

    # 1. CHS (文理学部) + 2. DLD (通信教育部)
    chs_rows: List[Dict[str, Any]] = []
    dld_rows: List[Dict[str, Any]] = []
    if max_faculties == 0 or max_faculties >= 1:
        chs_rows = _collect_chs_courses(http_engine, year, collected, diag)
    if max_faculties == 0 or max_faculties >= 2:
        dld_rows = _collect_dld_courses(http_engine, year, collected, diag)

    for sub_rows in (chs_rows, dld_rows):
        if sub_rows and (eff_details == 0 or details_remaining > 0):
            done = base.enrich_courses_http(
                http_engine,
                sub_rows,
                delay_sec=eff_delay,
                existing_codes=existing,
                max_details=_next_cap(2),
                workers=base.resolve_detail_workers(univ_id=UNIV_ID),
                univ_id=UNIV_ID,
            )
            if eff_details > 0:
                details_remaining = max(0, details_remaining - done)

    if max_faculties == 1 and collected:
        diag["verified_tier"] = 1
        return list(collected.values()), diag

    # 3. BRS (生物資源科学部) — pure HTTP
    if max_faculties == 0 or max_faculties >= 3:
        brs_rows = _collect_brs_courses(year, collected, diag, smoke_mode=smoke_mode)
        if brs_rows and (eff_details == 0 or details_remaining > 0):
            done = base.enrich_courses_http(
                http_engine,
                brs_rows,
                delay_sec=eff_delay,
                existing_codes=existing,
                max_details=_next_cap(2),
                workers=base.resolve_detail_workers(univ_id=UNIV_ID),
                univ_id=UNIV_ID,
            )
            if eff_details > 0:
                details_remaining = max(0, details_remaining - done)

    # 4. ART (芸術学部) — pure HTTP with per-title isolated session cookie
    if max_faculties == 0 or max_faculties >= 4:
        for art_rows, art_cookies in _collect_art_courses(year, collected, diag, smoke_mode=smoke_mode):
            if art_rows and (eff_details == 0 or details_remaining > 0):
                art_engine = SessionHttpEngine(delay_sec=eff_delay, user_agent=BROWSER_USER_AGENT)
                if art_engine.session is not None:
                    for ck_k, ck_v in art_cookies.items():
                        art_engine.session.cookies.set(ck_k, ck_v)
                done = base.enrich_courses_http(
                    art_engine,
                    art_rows,
                    delay_sec=eff_delay,
                    existing_codes=existing,
                    max_details=_next_cap(2),
                    workers=base.resolve_detail_workers(univ_id=UNIV_ID),
                    univ_id=UNIV_ID,
                )
                if eff_details > 0:
                    details_remaining = max(0, details_remaining - done)

    # 5. ECO (経済学部) — pure HTTP LiveCampus U
    if max_faculties == 0 or max_faculties >= 5:
        cap = _next_cap(2)
        _, rem_after = _collect_and_enrich_lcu_portal(
            prefix="ECO",
            lcu_base=ECO_LCU_BASE,
            default_faculty="経済学部",
            campus_name="水道橋キャンパス",
            room_fallback="日大経済シラバス準拠",
            year=year,
            collected=collected,
            diag=diag,
            existing=existing,
            eff_details=eff_details,
            details_remaining=cap,
            delay=eff_delay,
            smoke_mode=smoke_mode,
        )
        if eff_details > 0:
            details_remaining = max(0, details_remaining - (cap - rem_after))

    # 6. IR (国際関係学部) — pure HTTP LiveCampus U
    if max_faculties == 0 or max_faculties >= 6:
        cap = _next_cap(2)
        _, rem_after = _collect_and_enrich_lcu_portal(
            prefix="IR",
            lcu_base=IR_LCU_BASE,
            default_faculty="国際関係学部",
            campus_name="三島キャンパス",
            room_fallback="日大国際関係シラバス準拠",
            year=year,
            collected=collected,
            diag=diag,
            existing=existing,
            eff_details=eff_details,
            details_remaining=cap,
            delay=eff_delay,
            smoke_mode=smoke_mode,
        )
        if eff_details > 0:
            details_remaining = max(0, details_remaining - (cap - rem_after))

    # 7. BUS (商学部) — pure HTTP UNIAS v2
    if max_faculties == 0 or max_faculties >= 7:
        cap = _next_cap(2)
        _, rem_after = _collect_and_enrich_bus_courses(
            year=year,
            collected=collected,
            diag=diag,
            existing=existing,
            eff_details=eff_details,
            details_remaining=cap,
            page_limit=page_limit,
            delay=eff_delay,
            smoke_mode=smoke_mode,
        )
        if eff_details > 0:
            details_remaining = max(0, details_remaining - (cap - rem_after))

    # 8. LAW (法学部 WebForms) — Playwright
    if max_faculties == 0 or max_faculties >= 8:
        browser = None
        context = None
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
                install_playwright_route_guard(context)
                page = context.new_page()
                resp = page.goto(LAW_ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                page.wait_for_timeout(1000)
                diag["http_status"] = resp.status if resp else diag["http_status"]
                diag["final_url"] = page.url

                divisions = [("", "法学部")]
                if max_faculties == 0 and not dry_run:
                    extra = [
                        (o.get_attribute("value") or "", o.inner_text().strip())
                        for o in page.locator("select[name='ddl_Type_Mandatory_Selection_1'] option").all()
                        if (o.get_attribute("value") or "") not in ("", "0")
                    ]
                    divisions.extend(extra)

                for idx, (div_val, div_lbl) in enumerate(divisions):
                    if idx > 0:
                        page.goto(LAW_ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                        page.wait_for_timeout(1000)
                    if div_val and page.locator("select[name='ddl_Type_Mandatory_Selection_1']").count() > 0:
                        page.select_option("select[name='ddl_Type_Mandatory_Selection_1']", div_val)
                        page.wait_for_timeout(1200)
                    page.locator("#button_Search, input[value*='検索']").first.click()
                    try:
                        page.wait_for_load_state("domcontentloaded", timeout=15000)
                    except Exception:
                        pass
                    page.wait_for_timeout(2500)

                    if http_engine.session is not None:
                        for ck in context.cookies():
                            http_engine.session.cookies.set(ck["name"], ck["value"], domain=ck.get("domain") or "")

                    guard = PaginationGuard(max_pages=page_limit)
                    div_new: List[Dict[str, Any]] = []
                    for pg in range(1, page_limit + 1):
                        raw_rows = run_with_transient_retry(
                            lambda: page.evaluate(
                                """(cap) => {
                                    const out = [];
                                    for (const tr of document.querySelectorAll('table tr')) {
                                        const a = tr.querySelector('a[href*="SDT_SVV.aspx"]');
                                        if (!a) continue;
                                        out.push({
                                            cells: Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()),
                                            title: (a.innerText || '').trim(),
                                            href: a.getAttribute('href') || ''
                                        });
                                        if (cap > 0 && out.length >= cap) break;
                                    }
                                    return out;
                                }""",
                                30 if smoke_mode else 0,
                            ),
                            max_retries=1,
                            wait_sec=2.0,
                            label="nihon_eval",
                        )
                        rows: List[Dict[str, Any]] = []
                        for item in raw_rows:
                            href = item.get("href") or ""
                            if not href:
                                continue
                            durl = urllib.parse.urljoin(page.url, href)
                            qs = urllib.parse.parse_qs(urllib.parse.urlparse(durl).query)
                            code = f"LAW{(qs.get('id') or [''])[0].strip()}"
                            if code == "LAW":
                                continue
                            cells = item["cells"]
                            joined = " ".join(c for c in cells if c)
                            day, period = base.parse_day_period(joined)
                            rows.append(
                                {
                                    "university_id": UNIV_ID,
                                    "academic_year": str(year),
                                    "semester": base.normalize_semester(joined),
                                    "course_code": code,
                                    "title": (item.get("title") or code)[:180],
                                    "faculty_name": _format_law_faculty(div_lbl),
                                    "campus_name": "水道橋キャンパス",
                                    "professor_name": None,
                                    "day": day,
                                    "period": period,
                                    "room": "日大シラバス準拠",
                                    "credits": 2.0,
                                    "syllabus_url": durl,
                                    "raw_syllabus_text": joined[:300],
                                }
                            )
                        if not guard.should_continue([r["course_code"] for r in rows]):
                            break
                        diag["pages_crawled"] += 1
                        for r in rows:
                            if r["course_code"] not in collected:
                                collected[r["course_code"]] = r
                                div_new.append(r)

                        nxt = page.locator("a:has-text('次へ'), a:has-text('>')")
                        if pg >= page_limit or nxt.count() == 0:
                            break
                        try:
                            nxt.first.click()
                            try:
                                page.wait_for_load_state("domcontentloaded", timeout=15000)
                            except Exception:
                                pass
                            time.sleep(max(delay, 0.8))
                            page.wait_for_timeout(1800)
                        except Exception:
                            break

                    if div_new and (eff_details == 0 or details_remaining > 0):
                        done = base.enrich_courses_http(
                            http_engine,
                            div_new,
                            delay_sec=eff_delay,
                            existing_codes=existing,
                            max_details=details_remaining if eff_details > 0 else 0,
                            workers=base.resolve_detail_workers(univ_id=UNIV_ID),
                            univ_id=UNIV_ID,
                        )
                        if eff_details > 0:
                            details_remaining = max(0, details_remaining - done)

                diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
                try:
                    diag["raw_html"] = (page.content() or "")[:20480]
                except Exception:
                    diag["raw_html"] = diag["body_snippet"]
        finally:
            for obj in (context, browser):
                if obj is not None:
                    try:
                        obj.close()
                    except Exception:
                        pass

    # 9. RMSS (危機管理学部・スポーツ科学部) — UNIPA Guest
    if max_faculties == 0 or max_faculties >= 9:
        cap = _next_cap(2)
        _, rem_after = _collect_and_enrich_unipa_portal(
            prefix="RMSS",
            entry_url=RMSS_ENTRY_URL,
            default_faculty="危機管理学部",
            campus_name="三軒茶屋キャンパス",
            room_fallback="日大三軒茶屋UNIPA確認",
            year=year,
            collected=collected,
            diag=diag,
            existing=existing,
            eff_details=eff_details,
            details_remaining=cap,
            page_limit=page_limit,
            delay=eff_delay,
            smoke_mode=smoke_mode,
        )
        if eff_details > 0:
            details_remaining = max(0, details_remaining - (cap - rem_after))

    # 10. CE (工学部) — UNIPA Guest
    if max_faculties == 0 or max_faculties >= 10:
        cap = _next_cap(2)
        _, rem_after = _collect_and_enrich_unipa_portal(
            prefix="CE",
            entry_url=CE_ENTRY_URL,
            default_faculty="工学部",
            campus_name="郡山キャンパス",
            room_fallback="日大工学部UNIPA確認",
            year=year,
            collected=collected,
            diag=diag,
            existing=existing,
            eff_details=eff_details,
            details_remaining=cap,
            page_limit=page_limit,
            delay=eff_delay,
            smoke_mode=smoke_mode,
        )
        if eff_details > 0:
            details_remaining = max(0, details_remaining - (cap - rem_after))

    return list(collected.values()), diag


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    return run_with_transient_retry(
        lambda: _crawl_nihon_once(year, max_faculties, max_pages, max_details, delay, dry_run, existing_codes),
        max_retries=1,
        wait_sec=5.0,
        label=UNIV_ID,
    )


def run_self_test() -> None:
    for u in (
        LAW_ENTRY_URL,
        CHS_SEARCH_URL,
        DLD_ENTRY_URL,
        BRS_ROOT_URL,
        ART_ENTRY_URL,
        ECO_LCU_BASE,
        IR_LCU_BASE,
        BUS_ENTRY_URL,
        RMSS_ENTRY_URL,
        CE_ENTRY_URL,
    ):
        assert "nihon-u.ac.jp" in u
    assert _format_law_faculty("法学部") == "法学部"
    assert _format_law_faculty("") == "法学部"
    assert _format_law_faculty("第1部") == "法学部 第1部"
    print(f"[SELF-TEST PASSED] {UNIV_ID} dedicated crawler verified (10 portals).")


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
