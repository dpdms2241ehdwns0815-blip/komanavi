#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 3] — Aoyama Gakuin University (`aoyama`) Dedicated Crawler
================================================================================
Target: https://syllabus.aoyama.ac.jp/
Strategy:
  - Queries by division (`BU1`..`BU5`) x weekday (`YB1`..`YB6`, `YBN`) via pure HTTP GET
  - Paginates via `PG=1..N` (auto-stops on last page or 2x duplicate code sets)
  - Visits `shousai.ashx?YR=...&FN=...` for 100%-full Japanese syllabus text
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
from lib.crawler_engines import PaginationGuard, SessionHttpEngine, resolve_page_limit  # noqa: E402

UNIV_ID = "aoyama"
ENGINE_NAME = "aspnet_get_query"
GRADE = "A"
ENTRY_URL = "https://syllabus.aoyama.ac.jp/"
WEEKDAY_KEYS = ["YB1", "YB2", "YB3", "YB4", "YB5", "YB6", "YBN"]
DIVISIONS = ["BU1", "BU2", "BU3", "BU4", "BU5"]


def parse_aoyama_table_html(html: str, year: str) -> Tuple[List[Dict[str, Any]], bool]:
    soup = BeautifulSoup(html, "lxml")
    tbl = soup.select_one("#CPH1_gvw_kensaku")
    if not tbl:
        return [], False
    out: List[Dict[str, Any]] = []
    for tr in tbl.select("tbody tr"):
        a = tr.find("a", href=re.compile(r"shousai\.ashx", re.I))
        if not a:
            continue
        href = urllib.parse.urljoin(ENTRY_URL, a["href"])
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
        code = (qs.get("FN") or [""])[0].strip() or hashlib.sha1(href.encode("utf-8")).hexdigest()[:10].upper()
        cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")]
        joined = " ".join(c for c in cells if c)
        # Live `#CPH1_gvw_kensaku` columns: [0]=時限([青山] 月１ （前期）), [1]=科目, [2]=教員名, [3]=単位, [4]=開講学部・学科, [5]=学年クラス, [6]=科目メッセージ
        sched_cell = cells[0] if len(cells) > 0 else joined
        day, period = base.parse_day_period(sched_cell if base.parse_day_period(sched_cell) != (None, None) else joined)
        title = cells[1] if len(cells) > 1 and cells[1] else code
        prof = cells[2] if len(cells) > 2 and cells[2] else None
        cr_m = re.search(r"(\d+(?:\.\d+)?)", cells[3] if len(cells) > 3 else "2")
        fac_cell = cells[4][:60] if len(cells) > 4 and cells[4] else None
        campus = "相模原キャンパス" if "相模原" in joined else ("青山キャンパス" if "青山" in joined else None)
        out.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(sched_cell or joined),
                "course_code": code,
                "title": title,
                "faculty_name": fac_cell,
                "campus_name": campus,
                "professor_name": prof,
                "day": day,
                "period": period,
                "room": "公開シラバス準拠",
                "credits": float(cr_m.group(1)) if cr_m else 2.0,
                "syllabus_url": href,
                "raw_syllabus_text": joined[:300],
            }
        )
    has_next = soup.select_one("#CPH1_rptPagerT_lnkNext") is not None
    return out, has_next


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

    status, final_url, html0, _ = engine.fetch(ENTRY_URL)
    diag.update({"http_status": status, "final_url": final_url, "body_snippet": html0[:500]})
    if status >= 400:
        return [], diag

    s0 = BeautifulSoup(html0, "lxml")
    vsg_inp = s0.find("input", attrs={"name": "__VIEWSTATEGENERATOR"})
    vsg = str(vsg_inp.get("value") or "309A73F1") if vsg_inp else "309A73F1"

    divs = list(dict.fromkeys(str(field["value"]) for field in s0.select("input[value]")
                             if re.fullmatch(r"BU\d+", str(field["value"])))) or DIVISIONS
    if max_faculties > 0:
        divs = divs[:max_faculties]
    days = WEEKDAY_KEYS[:1] if (max_faculties == 1 and max_pages == 1) else WEEKDAY_KEYS
    page_limit = resolve_page_limit(max_pages)

    for bu in divs:
        for yb in days:
            guard = PaginationGuard(max_pages=page_limit)
            pg = 1
            pc_val = ""
            pi_val = ""
            while True:
                if pg == 1:
                    params = {
                        "__EVENTTARGET": "",
                        "__EVENTARGUMENT": "",
                        "__VIEWSTATEGENERATOR": vsg,
                        "YR": str(year),
                        "BU": bu,
                        "KW": "",
                        "KM": "",
                        "KI": "",
                        yb: "on",
                        "GKB": "",
                        "DL": "ja",
                        "ctl00$CPH1$btnKensaku": "検索/Search",
                        "ST": "",
                        "PG": "",
                        "PC": "",
                        "PI": "",
                    }
                else:
                    params = {
                        "__EVENTTARGET": "ctl00$CPH1$rptPagerT$ctl02$lnkPage",
                        "__EVENTARGUMENT": "",
                        "__VIEWSTATEGENERATOR": vsg,
                        "YR": str(year),
                        "BU": bu,
                        "KW": "",
                        "KM": "",
                        "KI": "",
                        yb: "on",
                        "GKB": "",
                        "DL": "ja",
                        "ST": "",
                        "PG": str(pg),
                        "PC": pc_val or "100",
                        "PI": pi_val or "0",
                    }
                try:
                    st, f_url, html, _ = engine.fetch(
                        ENTRY_URL, method="GET", params=params, list_total_is_global=False if pg == 1 else None,
                    )
                except Exception:
                    break
                diag.update({"http_status": st, "final_url": f_url, "body_snippet": html[:500]})
                if st >= 400:
                    break
                rows, has_next = parse_aoyama_table_html(html, year)
                if not guard.should_continue([r["course_code"] for r in rows]):
                    break
                diag["pages_crawled"] += 1
                for r in rows:
                    collected[r["course_code"]] = r
                # Read server-computed page count (PC) & pager block index (PI) for page >= 2
                psoup = BeautifulSoup(html, "lxml")
                pc_el = psoup.find("input", attrs={"id": "CPH1_PC"}) or psoup.find("input", attrs={"name": "ctl00$CPH1$PC"})
                pi_el = psoup.find("input", attrs={"id": "CPH1_PI"}) or psoup.find("input", attrs={"name": "ctl00$CPH1$PI"})
                if pc_el and pc_el.get("value"):
                    pc_val = str(pc_el.get("value"))
                if pi_el and pi_el.get("value") is not None:
                    pi_val = str(pi_el.get("value"))
                if not has_next or pg >= page_limit:
                    break
                pg += 1
                if delay > 0:
                    time.sleep(delay)

    courses = list(collected.values())
    base.enrich_courses_http(engine, courses, delay_sec=delay, existing_codes=existing_codes or set(), max_details=max_details)
    return courses, diag


def run_self_test() -> None:
    html = """
    <table id="CPH1_gvw_kensaku"><tbody><tr>
      <td>[青山]</td><td>月１</td><td>（前期）</td><td>フレッシャーズ・セミナー</td>
      <td>楠 由記子</td><td>2</td><td>青山スタンダード科目</td>
      <td><a href="shousai.ashx?YR=2026&FN=1611020-0001">▶</a></td>
    </tr></tbody></table>
    """
    rows, has_next = parse_aoyama_table_html(html, "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "1611020-0001" and rows[0]["day"] == 0
    assert has_next is False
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
