#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 7] — Shinshu University (`shinshu`) Dedicated Crawler
===========================================================================
Target: https://lms.ealps.shinshu-u.ac.jp/syllabus/
Strategy:
  - Fetches faculty index pages (`l/index.html`, `e/index.html`, ...) via SessionHttpEngine
  - Extracts individual syllabus PDF links (`L1061100.pdf`, etc.)
  - Downloads each PDF (<=30MB, 30s timeout) and extracts full Japanese syllabus text using `pypdf`
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import redirect_stderr
import io
import logging
import os
import re
import sys
import threading
import time
import urllib.parse
import warnings
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from bs4 import BeautifulSoup  # noqa: E402
from pypdf import PdfReader  # noqa: E402
from lib.crawler_engines import SessionHttpEngine, is_allowed_academic_url, resolve_jp_proxy_url, resolve_page_limit  # noqa: E402

# Silence thousands of harmless pypdf `/90msp-RKSJ-H` CMap warnings that flood logs
for _pname in ("pypdf", "pypdf.generic", "pypdf.generic._data_structures", "pypdf._cmap"):
    _lg = logging.getLogger(_pname)
    _lg.setLevel(logging.CRITICAL)
    _lg.propagate = False
warnings.filterwarnings("ignore", message=".*Advanced encoding.*")

MAX_PDF_BYTES = 30 * 1024 * 1024

UNIV_ID = "shinshu"
ENGINE_NAME = "ealps_js"
GRADE = "B"
ENTRY_URL = "https://lms.ealps.shinshu-u.ac.jp/syllabus/"


def parse_shinshu_fac_html(html: str, fac_url: str, fac_lbl: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a", href=re.compile(r"\.pdf$", re.I)):
        href = a["href"].split("?")[0]
        durl = urllib.parse.urljoin(fac_url, href)
        code = os.path.splitext(os.path.basename(href))[0].upper()
        if not code or code in out:
            continue
        raw = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip().lstrip("📄").strip()
        title = re.sub(r"\([^)]*\)\s*$", "", raw).strip() or code
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": "春学期",
            "course_code": code,
            "title": title,
            "faculty_name": fac_lbl[:60] if fac_lbl else None,
            "campus_name": "松本キャンパス",
            "professor_name": None,
            "day": None,
            "period": None,
            "room": "信州大eALPSシラバス",
            "credits": 2.0,
            "syllabus_url": durl,
            "raw_syllabus_text": raw[:300],
        }
    return list(out.values())


def extract_pdf_text_bytes(raw_bytes: bytes) -> str:
    sink = io.StringIO()
    with redirect_stderr(sink):
        reader = PdfReader(io.BytesIO(raw_bytes))
        parts = [(page.extract_text() or "").strip() for page in reader.pages]
    return "\n".join(p for p in parts if p).strip()


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    engine = SessionHttpEngine(delay_sec=delay)
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}

    st, fu, h0, _ = engine.fetch(ENTRY_URL)
    diag.update({"http_status": st, "final_url": fu, "body_snippet": h0[:500]})
    if st >= 400:
        return [], diag

    s0 = BeautifulSoup(h0, "lxml")
    facs: List[Tuple[str, str]] = []
    seen: Set[str] = set()
    for a in s0.find_all("a", href=re.compile(r"^[a-z0-9_]+/index\.html$", re.I)):
        u = urllib.parse.urljoin(fu, a["href"])
        if u not in seen:
            seen.add(u)
            facs.append((u, re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()))

    fac_cap = max_faculties if max_faculties > 0 else len(facs)
    page_limit = resolve_page_limit(max_pages)
    for fac_u, fac_lbl in facs[:fac_cap]:
        if max_pages > 0 and diag["pages_crawled"] >= page_limit:
            break
        fst, ffu, fh, _ = engine.fetch(fac_u)
        diag.update({"http_status": fst, "final_url": ffu, "body_snippet": fh[:500]})
        if fst >= 400:
            continue
        diag["pages_crawled"] += 1
        for r in parse_shinshu_fac_html(fh, ffu, fac_lbl, year):
            collected[r["course_code"]] = r
        if delay > 0:
            time.sleep(delay)

    courses = list(collected.values())
    existing = existing_codes or set()
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    targets = [c for c in courses if not existing or c["course_code"] not in existing]
    if eff_details > 0:
        targets = targets[:eff_details]

    enrich_lock = threading.Lock()
    stats = {"done": 0, "enriched": 0}
    tls = threading.local()
    jp_px = resolve_jp_proxy_url()

    def _get_sess():
        s = getattr(tls, "sess", None)
        if s is None:
            import requests

            s = requests.Session()
            s.headers.update({"User-Agent": engine.session.headers.get("User-Agent", "Mozilla/5.0")})
            if jp_px:
                s.proxies.update({"http": jp_px, "https": jp_px})
            tls.sess = s
        return s

    def _process_one_pdf(c: Dict[str, Any]) -> None:
        pdf_url = c["syllabus_url"]
        if is_allowed_academic_url(pdf_url):
            for attempt in range(2):
                try:
                    resp = _get_sess().get(pdf_url, timeout=30)
                    if resp.status_code == 200 and len(resp.content) <= MAX_PDF_BYTES:
                        txt = extract_pdf_text_bytes(resp.content)
                        if len(txt) >= 80:
                            with enrich_lock:
                                base.enrich_course_with_detail_text(c, txt, detail_url=resp.url)
                                stats["enriched"] += 1
                        break
                except Exception:
                    if attempt == 0:
                        time.sleep(0.5)
        with enrich_lock:
            stats["done"] += 1
            dn = stats["done"]
            enr = stats["enriched"]
            if dn % 25 == 0 or dn == len(targets):
                print(f"    [SHINSHU-PDF {dn}/{len(targets)}] enriched={enr}", flush=True)

    worker_count = 1 if len(targets) <= 15 else 6
    if targets:
        with ThreadPoolExecutor(max_workers=worker_count) as pool:
            futs = [pool.submit(_process_one_pdf, c) for c in targets]
            for fut in as_completed(futs):
                fut.result()
    return courses, diag


def run_self_test() -> None:
    sample = '<a href="L1061100.pdf">📄法律学Ⅰ(L1061100)</a>'
    rows = parse_shinshu_fac_html(sample, "https://lms.ealps.shinshu-u.ac.jp/syllabus/l/index.html", "人文学部", "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "L1061100" and rows[0]["title"] == "法律学Ⅰ"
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
