#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 2] — Rikkyo University (`rikkyo`) Dedicated Crawler
=========================================================================
Target: https://sy.rikkyo.ac.jp/web/web_search_show.php?search=show&nendo={year}&page={pg}&t_mode=sp&template=t1
Detail: https://sy.rikkyo.ac.jp/web/preview.php?nendo=2026&kodo_2=...
"""

from __future__ import annotations

import hashlib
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
from lib.crawler_engines import PaginationGuard, SessionHttpEngine, run_with_transient_retry  # noqa: E402

UNIV_ID = "rikkyo"
ENGINE_NAME = "php_web_syllabus"
GRADE = "A"
TOP_URL = "https://sy.rikkyo.ac.jp/web/web_search.php"


def parse_rikkyo_gakubu_map(html: str) -> Dict[str, str]:
    """Parse `<select name="gakubu">` Japanese faculty labels from the Rikkyo search form."""
    if not html:
        return {}
    soup = BeautifulSoup(html, "lxml")
    mapping: Dict[str, str] = {}
    for sel in soup.select("select[name='gakubu']"):
        for opt in sel.select("option[value]"):
            val = str(opt.get("value") or "").strip()
            txt = re.sub(r"\s+", " ", opt.get_text(" ", strip=True)).strip()
            if not val or not txt:
                continue
            # Prefer Japanese option label over the duplicate English select
            if val not in mapping or re.search(r"[\u3040-\u30ff\u4e00-\u9fff]", txt):
                mapping[val] = txt
    return mapping


def parse_rikkyo_list_html(
    html: str,
    base_url: str,
    year: str,
    gakubu_map: Optional[Dict[str, str]] = None,
) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    gmap = gakubu_map or {}
    for a in soup.find_all("a", href=re.compile(r"preview\.php\?", re.I)):
        href = urllib.parse.urljoin(base_url, a["href"])
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
        code = (qs.get("kodo_2") or qs.get("no_id") or [""])[0].strip()
        if not code:
            code = hashlib.sha1(href.encode("utf-8")).hexdigest()[:10].upper()
        if code in out:
            continue
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not title or title in ("詳細", "シラバス"):
            continue
        ctx = re.sub(r"\s+", " ", a.parent.get_text(" ", strip=True)).strip() if a.parent else title
        day, period = base.parse_day_period(ctx)
        gakubu_id = (qs.get("gakubu_id") or [""])[0].strip()
        faculty_name = gmap.get(gakubu_id) if gakubu_id else None
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(ctx),
            "course_code": code,
            "title": title,
            "faculty_name": faculty_name,
            "campus_name": None,
            "professor_name": None,
            "day": day,
            "period": period,
            "room": "公開シラバス準拠",
            "credits": 2.0,
            "syllabus_url": href,
            "raw_syllabus_text": ctx,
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
    eff_delay = min(delay, 0.03)
    engine = SessionHttpEngine(delay_sec=eff_delay)
    guard = PaginationGuard(max_pages=max_pages)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": TOP_URL, "body_snippet": "", "pages_crawled": 0}

    gakubu_map: Dict[str, str] = {}
    try:
        top_st, _, top_html, _ = engine.fetch(TOP_URL)
        if top_st < 400 and top_html:
            gakubu_map = parse_rikkyo_gakubu_map(top_html)
    except Exception:
        pass

    pg = 1
    existing = existing_codes or set()
    pending_enrich: List[Dict[str, Any]] = []
    details_remaining = max_details

    while True:
        url = f"https://sy.rikkyo.ac.jp/web/web_search_show.php?search=show&nendo={year}&page={pg}&t_mode=sp&template=t1"
        try:
            status, final_url, html, _ = run_with_transient_retry(
                lambda u=url: engine.fetch(u),
                max_retries=1,
                wait_sec=3.0,
                label=f"rikkyo_p{pg}",
            )
        except Exception as exc:
            diag["body_snippet"] = str(exc)[:500]
            break
        diag.update({"http_status": status, "final_url": final_url, "body_snippet": html[:500]})
        if status >= 400:
            break
        rows = parse_rikkyo_list_html(html, final_url, year, gakubu_map=gakubu_map)
        if not guard.should_continue([r["course_code"] for r in rows]):
            break
        diag["pages_crawled"] = guard.pages_seen
        for r in rows:
            if r["course_code"] not in collected:
                collected[r["course_code"]] = r
                if r["course_code"] not in existing:
                    pending_enrich.append(r)

        if len(pending_enrich) >= 100 and (max_details == 0 or details_remaining > 0):
            batch_cap = details_remaining if max_details > 0 else 0
            fetched_now = base.enrich_courses_http(
                engine,
                pending_enrich,
                delay_sec=eff_delay,
                existing_codes=existing,
                max_details=batch_cap,
                univ_id=UNIV_ID,
                workers=max(8, base.resolve_detail_workers(univ_id=UNIV_ID)),
            )
            if max_details > 0:
                details_remaining = max(0, details_remaining - fetched_now)
            pending_enrich.clear()

        pg += 1
        if delay > 0:
            time.sleep(min(delay, 0.03))

    if pending_enrich and (max_details == 0 or details_remaining > 0):
        batch_cap = details_remaining if max_details > 0 else 0
        base.enrich_courses_http(
            engine,
            pending_enrich,
            delay_sec=eff_delay,
            existing_codes=existing,
            max_details=batch_cap,
            univ_id=UNIV_ID,
            workers=max(8, base.resolve_detail_workers(univ_id=UNIV_ID)),
        )

    return list(collected.values()), diag


def run_self_test() -> None:
    rows = parse_rikkyo_list_html(
        '<div><a href="preview.php?nendo=2026&kodo_2=EX494">経済学</a> 火2</div>',
        "https://sy.rikkyo.ac.jp/web/",
        "2026",
    )
    assert len(rows) == 1 and rows[0]["course_code"] == "EX494" and rows[0]["day"] == 1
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
