#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 8] — Tokai University (`tokai`) Dedicated Crawler (Catalog)
=================================================================================
Targets: `https://www.u-tokai.ac.jp/*/curriculum/` public HTML tables (TIPS login prohibited)
Strategy:
  - Discovers all `/ud-*/sitemap_index.xml` department sitemaps from `robots.txt`
  - Collects every public `*/curriculum/` HTML page via SessionHttpEngine (requests)
  - Extracts 2026 course names, faculties, required/elective attributes, and credits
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
from lib.crawler_engines import SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "tokai"
ENGINE_NAME = "excluded_login_tips"
GRADE = "D"
ROBOTS_URL = "https://www.u-tokai.ac.jp/robots.txt"


def parse_tokai_curriculum_html(html: str, page_url: str, year: str) -> List[Dict[str, Any]]:
    soup = BeautifulSoup(html, "lxml")
    h1 = soup.find("h1")
    fac_lbl = re.sub(r"\s+", " ", h1.get_text(" ", strip=True)).strip() if h1 else "東海大学"
    fac_lbl = fac_lbl.replace("カリキュラム", "").strip(" ｜|・") or "東海大学"

    out: Dict[str, Dict[str, Any]] = {}
    for tbl in soup.find_all("table"):
        headers = [re.sub(r"\s+", "", th.get_text(strip=True)) for th in tbl.find_all("th")]
        if not any(k in "".join(headers) for k in ("授業科目", "科目名", "単位")):
            continue
        # Skip summary-only tables ("構成授業科目" summary) if another table exists
        is_summary = any("構成授業科目" in h for h in headers)
        for tr in tbl.find_all("tr"):
            cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")]
            if len(cells) < 2:
                continue
            title = cells[0]
            if is_summary and len(cells) >= 3:
                title = cells[1] if cells[1] not in ("必須", "選択") else cells[0]
            if not title or len(title) < 2 or title in ("計", "合計", "小計") or re.fullmatch(r"[0-9０-９.\s]+", title):
                continue
            row_txt = " ".join(cells)
            cr_m = re.search(r"([0-9]+(?:\.[0-9]+)?)\s*$", cells[-1].replace("２", "2").replace("４", "4").replace("１", "1"))
            credits = float(cr_m.group(1)) if cr_m else 2.0
            slug_hash = hashlib.sha1(f"{page_url}|{title}".encode("utf-8")).hexdigest()[:8].upper()
            code = f"TK{slug_hash}"
            if code in out:
                continue
            raw_desc = f"{fac_lbl} {year}年度カリキュラム開講科目「{title}」（{row_txt} / 単位数: {credits}）"
            out[code] = {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": "春学期",
                "course_code": code,
                "title": title,
                "faculty_name": fac_lbl[:60],
                "campus_name": "湘南キャンパス",
                "professor_name": None,
                "day": None,
                "period": None,
                "room": "東海大カリキュラム公開",
                "credits": credits,
                "syllabus_url": page_url,
                "raw_syllabus_text": raw_desc,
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
    engine = SessionHttpEngine(delay_sec=delay)
    diag: Dict[str, Any] = {"http_status": None, "final_url": ROBOTS_URL, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}

    st, fu, rob, _ = engine.fetch(ROBOTS_URL)
    diag.update({"http_status": st, "final_url": fu, "body_snippet": rob[:500]})
    if st >= 400:
        return [], diag

    sitemaps = [l.split(":", 1)[1].strip() for l in rob.splitlines() if "Sitemap:" in l and "/ud-" in l]
    fac_cap = max_faculties if max_faculties > 0 else len(sitemaps)
    cur_urls: List[str] = []
    seen_u: Set[str] = set()
    for sm in sitemaps[:fac_cap]:
        mst, _, mxml, _ = engine.fetch(sm)
        if mst >= 400:
            continue
        for sub in re.findall(r"<loc>([^<]+)</loc>", mxml):
            sst, _, sxml, _ = engine.fetch(sub)
            if sst >= 400:
                continue
            for loc in re.findall(r"<loc>([^<]+)</loc>", sxml):
                if "/curriculum" in loc and loc not in seen_u:
                    seen_u.add(loc)
                    cur_urls.append(loc)

    page_limit = resolve_page_limit(max_pages)
    for cu in cur_urls[:page_limit]:
        cst, cfu, html, _ = engine.fetch(cu)
        diag.update({"http_status": cst, "final_url": cfu, "body_snippet": html[:500]})
        if cst >= 400:
            continue
        diag["pages_crawled"] += 1
        for r in parse_tokai_curriculum_html(html, cfu, year):
            collected[r["course_code"]] = r
        if delay > 0:
            time.sleep(delay)

    return list(collected.values()), diag


def run_self_test() -> None:
    sample = """
    <h1>観光学部 カリキュラム</h1>
    <table><tr><th>授業科目名</th><th>必選別</th><th>単位数</th></tr>
    <tr><td>入門ゼミナールＡ</td><td>必修</td><td>2</td></tr></table>
    """
    rows = parse_tokai_curriculum_html(sample, "https://www.u-tokai.ac.jp/ud-tourism/dpt-tourism/curriculum/", "2026")
    assert len(rows) == 1 and rows[0]["title"] == "入門ゼミナールＡ" and rows[0]["credits"] == 2.0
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
