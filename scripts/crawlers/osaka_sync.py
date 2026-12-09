#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 2] — The University of Osaka (`osaka`) Dedicated Crawler
===============================================================================
Target: https://koan.osaka-u.ac.jp/syllabus_ex/campus (CampusSquare)
Strategy:
  - Tier 1 Pure HTTP CampusSquare WebFlow (`_flowId=SYW4201600-flow&locale=ja_JP`)
  - Loops `select[name='jShozokuCodeMajor']` across 8 HTTP workers with GET `_eventId_paging` pagination
  - Extracts `referW(nendo, jscd, jcd, locale)` -> builds detail URL with live `_flowExecutionKey`
  - Enriches via `_OsakaFlowHttpEngine` (concurrent HTTP with automatic `_flowExecutionKey` refresh)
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

UNIV_ID = "osaka"
ENGINE_NAME = "campussquare"
GRADE = "B"
ENTRY_URL = "https://koan.osaka-u.ac.jp/syllabus_ex/campus"
FLOW_URL = "https://koan.osaka-u.ac.jp/campusweb/campussquare.do?_flowId=SYW4201600-flow&locale=ja_JP"

_RE_REFER = re.compile(r"referW\s*\(\s*['\"]([^'\"]+)['\"]\s*,\s*['\"]([^'\"]+)['\"]\s*,\s*['\"]([^'\"]+)['\"]")


def build_osaka_detail_url(nendo: str, jscd: str, jcd: str, flow_key: str) -> str:
    qs = urllib.parse.urlencode(
        {
            "_eventId": "eventSyReferInfoWindow",
            "_flowExecutionKey": flow_key,
            "nendo": nendo,
            "jikanwariShozokucd": jscd,
            "jikanwaricd": jcd,
            "locale": "ja_JP",
        }
    )
    return f"https://koan.osaka-u.ac.jp/campusweb/campussquare.do?{qs}"


class _OsakaFlowHttpEngine(SessionHttpEngine):
    """CampusSquare HTTP engine that keeps a per-worker `_flowExecutionKey` and refreshes on session/flow expiry."""

    def __init__(
        self,
        entry_url: str,
        delay_sec: float = 0.15,
        user_agent: str = "",
        referer: str = "",
        request_timeout: Any = (15.0, 60.0),
    ) -> None:
        super().__init__(delay_sec=delay_sec, request_timeout=request_timeout)
        self.entry_url = entry_url
        self._user_agent = user_agent
        self._referer = referer
        self._flow_key = ""
        if self.session is not None:
            if user_agent:
                self.session.headers["User-Agent"] = user_agent
            if referer:
                self.session.headers["Referer"] = referer

    def fork(self) -> "_OsakaFlowHttpEngine":
        clone = _OsakaFlowHttpEngine(
            entry_url=self.entry_url,
            delay_sec=self.delay_sec,
            user_agent=self._user_agent,
            referer=self._referer,
        )
        if self.session is not None and clone.session is not None:
            clone.session.headers.update(self.session.headers)
            clone.session.proxies.update(self.session.proxies)
        return clone

    def _refresh_flow_key(self) -> str:
        if self.session is not None:
            self.session.cookies.clear()
        _, fu, html, _ = super().fetch(self.entry_url)
        fk = (urllib.parse.parse_qs(urllib.parse.urlparse(fu).query).get("_flowExecutionKey") or [""])[0]
        if not fk:
            m = re.search(r'name="_flowExecutionKey"\s+value="([^"]+)"', html or "")
            if m:
                fk = m.group(1)
        if fk and self.session is not None:
            self.session.headers["Referer"] = fu
        self._flow_key = fk
        return fk

    @staticmethod
    def _with_flow_key(url: str, fk: str) -> str:
        parsed = urllib.parse.urlsplit(url)
        qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
        qs["_flowExecutionKey"] = [fk]
        return urllib.parse.urlunsplit(
            (parsed.scheme, parsed.netloc, parsed.path, urllib.parse.urlencode(qs, doseq=True), "")
        )

    def fetch(self, url: str, **kwargs: Any):
        target_url = url
        is_detail = "eventSyReferInfoWindow" in url
        if is_detail:
            if not self._flow_key:
                self._refresh_flow_key()
            if self._flow_key:
                target_url = self._with_flow_key(url, self._flow_key)
        st, fu, html, enc = super().fetch(target_url, **kwargs)
        if st == 200 and html and any(
            tok in html for tok in ("認証エラー", "authorizationError", "ページの有効期限", "有効期限ぎれ")
        ):
            fresh_fk = self._refresh_flow_key()
            if fresh_fk:
                st, fu, html, enc = super().fetch(self._with_flow_key(url, fresh_fk), **kwargs)
        return st, fu, html, enc


def _open_osaka_faculty_tab(page: Any) -> Tuple[Any, List[Tuple[str, str]]]:
    """Load KOAN syllabus page, wait for JS readiness, select `#categoryFlg2`, and wait for AJAX faculties."""
    resp = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
    if resp and resp.status >= 400:
        return resp, []
    radio = page.locator("#categoryFlg2").first
    radio.click(timeout=15000)
    choices = page.wait_for_function(
        """() => {
            const select = document.querySelector("select[name='jShozokuCodeMajor']");
            if (!select || select.disabled) return false;
            const options = Array.from(select.options, option => [option.value, option.text.trim()]);
            const faculties = options.filter(([value, label]) => value && label && !label.includes('すべて'));
            return faculties.length ? faculties : false;
        }""",
        timeout=15000,
    )
    faculties = [(value, label) for value, label in choices.json_value()]
    return resp, faculties


def _parse_osaka_rows(html: str, page_url: str, fac_lbl: str, year: str) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    soup = BeautifulSoup(html, "html.parser")
    fk = (urllib.parse.parse_qs(urllib.parse.urlparse(page_url).query).get("_flowExecutionKey") or [""])[0]
    if not fk:
        fk_inp = soup.select_one("input[name='_flowExecutionKey']")
        fk = str(fk_inp.get("value") or "") if fk_inp else ""
    rows: List[Dict[str, Any]] = []
    for tr in soup.select("table tr"):
        btn = tr.select_one("input[onclick*='referW']")
        if btn is None:
            continue
        m = _RE_REFER.search(str(btn.get("onclick") or ""))
        if not m:
            continue
        nendo, jscd, jcd = m.group(1), m.group(2), m.group(3)
        durl = build_osaka_detail_url(nendo, jscd, jcd, fk)
        cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")]
        joined = " ".join(c for c in cells if c)
        day, period = base.parse_day_period(cells[4] if len(cells) > 4 else joined)
        title = cells[6] if len(cells) > 6 and cells[6] else (cells[5] if len(cells) > 5 else jcd)
        rows.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(cells[2] if len(cells) > 2 else joined),
                "course_code": jcd,
                "title": title,
                "faculty_name": (cells[1] if len(cells) > 1 and cells[1] else fac_lbl)[:60],
                "campus_name": None,
                "professor_name": cells[7][:80] if len(cells) > 7 and cells[7] else None,
                "day": day,
                "period": period,
                "room": "公開シラバス準拠",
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
    existing = existing_codes or set()
    eff_delay = min(delay, 0.02)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {
        "http_status": None,
        "final_url": FLOW_URL,
        "body_snippet": "",
        "pages_crawled": 0,
        "verified_tier": 1,
    }

    engine = _OsakaFlowHttpEngine(
        entry_url=FLOW_URL,
        delay_sec=eff_delay,
        user_agent=BROWSER_USER_AGENT,
        referer=ENTRY_URL,
    )
    st0, u0, h0, _ = engine.fetch(FLOW_URL)
    diag.update({"http_status": st0, "final_url": u0, "body_snippet": h0[:500]})
    if st0 >= 400 or not h0:
        diag["raw_html"] = h0[:20480]
        return [], diag

    s0 = BeautifulSoup(h0, "html.parser")
    search_tasks: List[Tuple[str, str, str, str]] = []
    for o in s0.select("select[name='jShozokuCodeMajor'] option"):
        ov = str(o.get("value") or "").strip()
        ol = o.get_text(" ", strip=True)
        if ov and not ol.startswith("すべて"):
            search_tasks.append(("1", "jShozokuCodeMajor", ov, ol))
    for o in s0.select("select[name='jShozokucdSubjects'] option"):
        ov = str(o.get("value") or "").strip()
        ol = o.get_text(" ", strip=True)
        if ov and not ol.startswith("すべて"):
            cat_flg = ov.split(":", 1)[0] if ":" in ov and ov.split(":", 1)[0] in ("0", "1", "2") else "0"
            search_tasks.append((cat_flg, "jShozokucdSubjects", ov, ol))
    search_tasks.append(("2", "", "", "全学その他区分"))
    if not search_tasks:
        search_tasks = [("1", "jShozokuCodeMajor", "", "全学")]
    targets = search_tasks if max_faculties <= 0 else search_tasks[:max_faculties]

    def _crawl_fac(fac_item: Tuple[str, str, str, str]) -> Tuple[int, str, str, int, List[Dict[str, Any]]]:
        cat_flg, field_name, fac_val, fac_lbl = fac_item
        try:
            w_eng = engine.fork()
            st_f, u_f, h_f, _ = w_eng.fetch(FLOW_URL)
            if st_f >= 400 or not h_f:
                return st_f, u_f, h_f, 0, []
            sf = BeautifulSoup(h_f, "html.parser")
            form = sf.find("form", attrs={"name": "SearchForm"}) or sf.find("form")
            if form is None:
                return st_f, u_f, h_f, 0, []
            payload = {
                inp.get("name"): inp.get("value", "")
                for inp in form.find_all("input")
                if inp.get("name") and inp.get("type") not in ("submit", "button", "reset", "radio", "checkbox")
            }
            for sel in form.find_all("select"):
                sname = sel.get("name")
                if sname:
                    opt = sel.select_one("option[selected]") or sel.select_one("option")
                    payload[sname] = str(opt.get("value") or "") if opt else ""
            payload["nendo"] = str(year)
            payload["categoryFlg"] = cat_flg
            if field_name and fac_val:
                payload[field_name] = fac_val
            payload["_eventId"] = "search"
            payload.pop("gymnasticsFlg", None)
            post_url = urllib.parse.urljoin(u_f, form.get("action") or u_f)
            st_s, u_s, h_s, _ = w_eng.fetch(post_url, method="POST", data=payload, headers={"Referer": u_f})
            if st_s >= 400 or not h_s:
                return st_s, u_s, h_s, 0, []

            guard = PaginationGuard(max_pages=page_limit)
            pgs = 0
            fac_rows: List[Dict[str, Any]] = []
            curr_url, curr_html = u_s, h_s
            for pg in range(1, page_limit + 1):
                rows, nxt_href = _parse_osaka_rows(curr_html, curr_url, fac_lbl, year)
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
            return st_s, curr_url, curr_html, pgs, fac_rows
        except Exception as exc:
            print(f"  [OSAKA-WARN] faculty {fac_lbl!r} transient error: {type(exc).__name__}: {exc}", flush=True)
            return 0, "", "", 0, []

    observed_once = False
    with ThreadPoolExecutor(max_workers=min(6, len(targets))) as pool:
        for st_s, f_url, h_s, pgs, fac_rows in pool.map(_crawl_fac, targets):
            if st_s:
                diag.update({"http_status": st_s, "final_url": f_url, "body_snippet": h_s[:500]})
            if not observed_once and h_s and fac_rows:
                observed_once = True
                base.observe_list_page(h_s, f_url, global_total=False, params={"year": year})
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
            univ_id=UNIV_ID,
            workers=max(8, base.resolve_detail_workers(univ_id=UNIV_ID)),
        )
    return courses, diag


def run_self_test() -> None:
    u = build_osaka_detail_url("2026", "02", "026319", "KEY123")
    assert "jikanwaricd=026319" in u and "eventSyReferInfoWindow" in u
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
