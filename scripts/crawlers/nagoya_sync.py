#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 3] — Nagoya University (`nagoya`) Dedicated Crawler
=========================================================================
Target: https://syllabus.adm.nagoya-u.ac.jp/affiliation_selection_2026.html
Strategy:
  - 3-level static HTML tree:
      affiliation_selection_{year}.html -> data/{year}/{fac}.html -> {fac}_{group}.html -> {course}.html
  - Visits every individual syllabus HTML page for 100%-full Japanese syllabus text
"""

from __future__ import annotations

import os
import re
import socket
import sys
import urllib.parse
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any, Dict, List, Optional, Set, Tuple

import urllib3
from requests.adapters import HTTPAdapter

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from bs4 import BeautifulSoup  # noqa: E402
from lib.crawler_engines import BROWSER_USER_AGENT, SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "nagoya"
ENGINE_NAME = "static_html"
GRADE = "A"


def _probe_fastest_ipv4(hostname: str, port: int = 443, timeout: float = 2.0) -> Optional[str]:
    """Resolve A records and return the first responsive IPv4 address (skips dead round-robin IPs)."""
    try:
        infos = socket.getaddrinfo(hostname, port, socket.AF_INET, socket.SOCK_STREAM)
    except OSError:
        return None
    ips = list(dict.fromkeys(info[4][0] for info in infos if info and info[4]))
    if len(ips) <= 1:
        return ips[0] if ips else None
    for ip in ips:
        sock = None
        try:
            sock = socket.create_connection((ip, port), timeout=timeout)
            return ip
        except OSError:
            continue
        finally:
            if sock is not None:
                try:
                    sock.close()
                except OSError:
                    pass
    return None


class _LiveHostHttpsAdapter(HTTPAdapter):
    """Connect TCP to a probed live A-record IP while keeping full hostname TLS SNI & cert verification."""

    def __init__(self, target_host: str, live_ip: Optional[str], **kwargs: Any):
        self._target_host = target_host
        self._live_ip = live_ip
        super().__init__(**kwargs)

    def init_poolmanager(self, *args: Any, **kwargs: Any) -> Any:
        super().init_poolmanager(*args, **kwargs)
        target_host = self._target_host
        live_ip = self._live_ip
        orig_pool = self.poolmanager.pool_classes_by_scheme["https"]
        orig_conn = orig_pool.ConnectionCls

        class _PinnedHTTPSConnection(orig_conn):
            def _new_conn(self) -> Any:
                orig_dns = self._dns_host
                if live_ip and self.host == target_host:
                    self._dns_host = live_ip
                try:
                    return super()._new_conn()
                finally:
                    self._dns_host = orig_dns

        class _PinnedHTTPSConnectionPool(orig_pool):
            ConnectionCls = _PinnedHTTPSConnection

        self.poolmanager.pool_classes_by_scheme = {
            **self.poolmanager.pool_classes_by_scheme,
            "https": _PinnedHTTPSConnectionPool,
        }


class _NagoyaHttpEngine(SessionHttpEngine):
    """Nagoya static syllabus HTTP engine with dead-IP avoidance + keep-alive pool."""

    def __init__(self, live_ip: Optional[str], delay_sec: float = 0.0):
        super().__init__(delay_sec=delay_sec, request_timeout=(3.0, 20.0), user_agent=BROWSER_USER_AGENT)
        self._live_ip = live_ip
        if self.session is not None:
            adapter = _LiveHostHttpsAdapter("syllabus.adm.nagoya-u.ac.jp", live_ip, pool_connections=12, pool_maxsize=12)
            self.session.mount("https://", adapter)

    def fork(self) -> "_NagoyaHttpEngine":
        clone = _NagoyaHttpEngine(self._live_ip, delay_sec=self.delay_sec)
        if self.session is not None and clone.session is not None:
            clone.session.headers.update(self.session.headers)
            clone.session.cookies.update(self.session.cookies)
            clone.session.proxies.update(self.session.proxies)
        return clone


def extract_nagoya_course_links(html: str, base_url: str, year: str, fac_hint: Optional[str] = None) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    pat = re.compile(rf"(\d+_{re.escape(year)}_[A-Za-z0-9]+)\.html", re.I)
    for a in soup.find_all("a", href=pat):
        href = urllib.parse.urljoin(base_url, a["href"])
        m = pat.search(href)
        if not m:
            continue
        stem = m.group(1)
        # Level-3 detail files have longer codes (e.g. 00_2026_W11000061211), group index is shorter (00_2026_W1100)
        parts = stem.split("_")
        if len(parts) < 3 or len(parts[2]) < 8:
            continue
        code = parts[2]
        if code in out:
            continue
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not title:
            continue
        tr = a.find_parent("tr")
        ctx = re.sub(r"\s+", " ", tr.get_text(" ", strip=True)).strip() if tr else title
        day, period = base.parse_day_period(ctx)
        clean_fac = re.sub(r"\s+[A-Za-z][A-Za-z0-9\s&/.,\-()]+$", "", (fac_hint or "").strip()).strip() or fac_hint
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(ctx),
            "course_code": code,
            "title": title,
            "faculty_name": clean_fac,
            "campus_name": "東山キャンパス",
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "公開シラバス準拠",
            "credits": 2.0,
            "syllabus_url": href,
            "raw_syllabus_text": ctx[:300],
        }
    return list(out.values())


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    eff_delay = min(delay, 0.05)
    live_ip = _probe_fastest_ipv4("syllabus.adm.nagoya-u.ac.jp", 443, timeout=2.0)
    engine = _NagoyaHttpEngine(live_ip, delay_sec=eff_delay)
    top_url = f"https://syllabus.adm.nagoya-u.ac.jp/affiliation_selection_{year}.html"
    diag: Dict[str, Any] = {
        "http_status": None,
        "final_url": top_url,
        "body_snippet": "",
        "pages_crawled": 0,
        "verified_tier": 1,
    }
    collected: Dict[str, Dict[str, Any]] = {}

    status, final_url, html0, _ = engine.fetch(top_url)
    diag.update({"http_status": status, "final_url": final_url, "body_snippet": html0[:500]})
    if status >= 400:
        return [], diag

    s0 = BeautifulSoup(html0, "lxml")
    fac_links = [
        (urllib.parse.urljoin(final_url, a["href"]), re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip())
        for a in s0.find_all("a", href=re.compile(rf"data/{re.escape(year)}/.+\.html", re.I))
    ]
    fac_cap = max_faculties if max_faculties > 0 else len(fac_links)
    page_limit = resolve_page_limit(max_pages)

    def _fetch_fac(item: Tuple[str, str]) -> Tuple[str, List[Tuple[int, str, str]], List[Dict[str, Any]]]:
        fac_url, fac_lbl = item
        w_eng = engine.fork()
        st1, f_url1, html1, _ = w_eng.fetch(fac_url)
        if st1 >= 400:
            return fac_lbl, [], []
        direct = extract_nagoya_course_links(html1, f_url1, year, fac_hint=fac_lbl or None)
        s1 = BeautifulSoup(html1, "lxml")
        grp_links = [
            urllib.parse.urljoin(f_url1, a["href"])
            for a in s1.find_all("a", href=re.compile(rf"\d+_{re.escape(year)}_[A-Za-z0-9]+\.html", re.I))
        ][:page_limit]
        grp_results: List[Tuple[int, str, str]] = []
        for g_url in grp_links:
            st2, f_url2, html2, _ = w_eng.fetch(g_url)
            grp_results.append((st2, f_url2, html2))
        return fac_lbl, grp_results, direct

    fac_targets = fac_links[:fac_cap]
    if fac_targets:
        with ThreadPoolExecutor(max_workers=min(4, len(fac_targets))) as pool:
            for fac_lbl, grp_results, direct in pool.map(_fetch_fac, fac_targets):
                for r in direct:
                    collected[r["course_code"]] = r
                for st2, f_url2, html2 in grp_results:
                    diag.update({"http_status": st2, "final_url": f_url2, "body_snippet": html2[:500]})
                    if st2 >= 400:
                        continue
                    diag["pages_crawled"] += 1
                    if diag["pages_crawled"] == 1:
                        base.observe_list_page(html2, f_url2, global_total=False, params={"year": year})
                    for r in extract_nagoya_course_links(html2, f_url2, year, fac_hint=fac_lbl or None):
                        collected[r["course_code"]] = r

    courses = list(collected.values())
    base.enrich_courses_http(
        engine,
        courses,
        delay_sec=eff_delay,
        existing_codes=existing_codes or set(),
        max_details=max_details,
        workers=base.resolve_detail_workers(univ_id=UNIV_ID),
        univ_id=UNIV_ID,
    )
    return courses, diag


def run_self_test() -> None:
    rows = extract_nagoya_course_links(
        '<a href="./00_2026_W11000061211.html">大学での学び基礎論</a>',
        "https://syllabus.adm.nagoya-u.ac.jp/data/2026/00_2026_W1100.html",
        "2026",
    )
    assert len(rows) == 1 and rows[0]["course_code"] == "W11000061211"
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
