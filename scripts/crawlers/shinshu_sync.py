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


_HIRAGANA_KATAKANA_RE = re.compile(r"[\u3040-\u309F\u30A0-\u30FF]")


def sanitize_surrogates(text: str) -> str:
    """Strip lone UTF-16 surrogates (U+D800-U+DFFF) so UTF-8 JSON/R2 encoding never crashes."""
    if not text:
        return ""
    return text.encode("utf-8", errors="ignore").decode("utf-8")


def _recover_rksj_mojibake(text: str) -> str:
    """
    Recover Shift_JIS/CP932 Japanese text that pypdf mis-decoded as UTF-16-BE
    for `/90msp-RKSJ-H` CMap PDFs (such as Shinshu University's PDF 1.2 syllabi).
    Always returns valid UTF-8 free of lone surrogates.
    """
    if not text or _HIRAGANA_KATAKANA_RE.search(text):
        return sanitize_surrogates(text)
    non_ascii = sum(1 for ch in text if ord(ch) > 0x7F)
    if non_ascii < 20:
        return sanitize_surrogates(text)
    out: List[str] = []
    buf = bytearray()

    def _flush() -> None:
        if buf:
            cleaned = bytes(b for b in buf if b != 0)
            out.append(cleaned.decode("cp932", errors="replace"))
            buf.clear()

    for ch in text:
        if ord(ch) <= 0x7F:
            _flush()
            out.append(ch)
        else:
            try:
                buf.extend(ch.encode("utf-16-be", errors="surrogatepass"))
            except UnicodeEncodeError:
                buf.extend(ch.encode("utf-16-be", errors="ignore"))
    _flush()
    recovered = sanitize_surrogates("".join(out))
    # Keep recovered text only if it actually restored Japanese kana
    if len(_HIRAGANA_KATAKANA_RE.findall(recovered)) >= 5:
        return recovered
    return sanitize_surrogates(text)


def extract_pdf_text_bytes(raw_bytes: bytes) -> str:
    sink = io.StringIO()
    with redirect_stderr(sink):
        reader = PdfReader(io.BytesIO(raw_bytes))
        parts = [(page.extract_text() or "").strip() for page in reader.pages]
    raw = "\n".join(p for p in parts if p).strip()
    return sanitize_surrogates(_recover_rksj_mojibake(raw))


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
        try:
            fst, ffu, fh, _ = engine.fetch(fac_u)
        except Exception:
            continue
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

    active_guard = base.get_active_failure_guard()
    if active_guard:
        active_guard.step = "DETAIL"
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

    def _fetch_one_pdf(c: Dict[str, Any]) -> Tuple[Dict[str, Any], Optional[str], Optional[str]]:
        pdf_url = c["syllabus_url"]
        if is_allowed_academic_url(pdf_url):
            for attempt in range(2):
                try:
                    resp = _get_sess().get(pdf_url, timeout=30)
                    if resp.status_code == 200 and len(resp.content) <= MAX_PDF_BYTES:
                        txt = extract_pdf_text_bytes(resp.content)
                        if len(txt) >= 80:
                            return c, txt, resp.url
                        break
                except Exception:
                    if attempt == 0:
                        time.sleep(0.5)
        return c, None, None

    worker_count = 1 if len(targets) <= 15 else 6
    started_pdf = time.monotonic()
    if targets:
        with ThreadPoolExecutor(max_workers=worker_count) as pool:
            futs = [pool.submit(_fetch_one_pdf, c) for c in targets]
            for fut in as_completed(futs):
                c, txt, final_pdf_url = fut.result()
                stats["done"] += 1
                if txt:
                    txt = sanitize_surrogates(txt)
                    day, period = base.parse_day_period(txt[:500])
                    if day is not None and c.get("day") is None:
                        c["day"], c["period"] = day, period
                    sem = base.normalize_semester(txt[:500])
                    if sem:
                        c["semester"] = sem
                    base.enrich_course_with_detail_text(c, txt, detail_url=final_pdf_url or c["syllabus_url"], guard=active_guard)
                    stats["enriched"] += 1
                    if active_guard:
                        active_guard.record_success()
                dn = stats["done"]
                enr = stats["enriched"]
                if dn % 25 == 0 or dn == len(targets):
                    print(f"    [SHINSHU-PDF {dn}/{len(targets)}] enriched={enr}", flush=True)
        base.record_detail_elapsed(started_pdf)
    return courses, diag


def run_self_test() -> None:
    sample = '<a href="L1061100.pdf">📄法律学Ⅰ(L1061100)</a>'
    rows = parse_shinshu_fac_html(sample, "https://lms.ealps.shinshu-u.ac.jp/syllabus/l/index.html", "人文学部", "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "L1061100" and rows[0]["title"] == "法律学Ⅰ"
    # Verify lone UTF-16 surrogates (e.g. \ud98e from PDF CMap) never crash recovery or UTF-8 encoding
    dirty_jp = "信州大学シラバス講義概要\ud98e単位数2"
    cleaned_jp = _recover_rksj_mojibake(dirty_jp)
    assert "\ud98e" not in cleaned_jp and "信州大学" in cleaned_jp
    assert cleaned_jp.encode("utf-8")
    dirty_mojibake = ("\u82b1" * 25) + "\ud98e" + ("\u82b2" * 10)
    cleaned_mb = _recover_rksj_mojibake(dirty_mojibake)
    assert "\ud98e" not in cleaned_mb
    assert cleaned_mb.encode("utf-8")
    print(f"[SELF-TEST PASSED] {UNIV_ID} dedicated crawler verified (surrogate_sanitize=OK).")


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
