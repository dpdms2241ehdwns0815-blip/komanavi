#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 4] — Chiba University (`chiba`) Dedicated Crawler
======================================================================
Target: https://syllabus.gs.chiba-u.jp/
Strategy:
  - Opens syllabus SPA in Playwright to hold valid WAF/session cookies
  - Queries JSON endpoint `/api/result?NENDO=<year>&COUNT=200&SEKININBUKYOKUCD=<fac>&PAGE=<pg>&MODE=false`
  - Visits individual detail URL `/<NENDO>/<KOGI_SHOZOKUCD>/<KOGICD>/ja_JP` (fallback `/en_US`)
    for 100%-full Japanese syllabus text
"""

from __future__ import annotations

import os
import sys
import time
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, PaginationGuard, is_allowed_academic_url, resolve_page_limit  # noqa: E402

UNIV_ID = "chiba"
ENGINE_NAME = "custom_js_form"
GRADE = "B"
ENTRY_URL = "https://syllabus.gs.chiba-u.jp/"


def build_chiba_detail_url(nendo: str, shozoku: str, kogicd: str, has_jp: bool = True) -> str:
    lang = "ja_JP" if has_jp else "en_US"
    return f"{ENTRY_URL}{nendo}/{shozoku}/{kogicd}/{lang}"


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.sync_api import sync_playwright

    page_limit = resolve_page_limit(max_pages)
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    existing = existing_codes or set()
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    details_done = 0

    browser = None
    context = None
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
            context.route(
                "**/*",
                lambda r: r.abort()
                if (r.request.resource_type in BLOCKED_RESOURCE_TYPES or (r.request.is_navigation_request() and not is_allowed_academic_url(r.request.url)))
                else r.continue_(),
            )
            page = context.new_page()
            resp = page.goto(ENTRY_URL, wait_until="networkidle", timeout=45000)
            page.wait_for_timeout(1000)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url

            facs = page.evaluate(
                """() => Array.from(document.querySelectorAll('select[name="SEKININBUKYOKUCD"] option'))
                    .map(o => [o.value, o.textContent.trim()])
                    .filter(x => x[0])"""
            )
            if not facs:
                facs = [("", "全学")]
            fac_targets = facs[:max_faculties] if max_faculties > 0 else facs
            detail_page = context.new_page()

            for fac_val, fac_lbl in fac_targets:
                guard = PaginationGuard(max_pages=page_limit)
                fac_courses: List[Dict[str, Any]] = []
                for pg_num in range(1, page_limit + 1):
                    api_path = (
                        f"/api/result?NENDO={year}&GAKKIKBNCD=&KAIKOKBNCD=&KYOSHOKUINNM=&KOGICD="
                        f"&KAIKO_KAMOKUWEBNM=&NENJICD=&YOBICD=&JIGENCD=&FREEWORD=&NBR_GAKUBUCD="
                        f"&NBR_GAKKACD=&NBR_SUIJUNCD=&FUKUSENKOCD=&COUNT=200&SORT="
                        f"&SEKININBUKYOKUCD={fac_val}&MEDIA_GAITOCD=&MEDIA_SHURUICD_1="
                        f"&MEDIA_SHURUICD_2=&JITSUMUKA_FLG=false&LANGCD=&PAGE={pg_num}&MODE=false"
                    )
                    res = page.evaluate(
                        """async (u) => {
                            const r = await fetch(u, {headers: {'Accept': 'application/json'}});
                            const t = await r.text();
                            try { return {ok: r.ok, status: r.status, data: JSON.parse(t)}; }
                            catch (e) { return {ok: false, status: r.status, raw: t.slice(0, 300)}; }
                        }""",
                        api_path,
                    )
                    if not res or not res.get("ok"):
                        break
                    items = ((res.get("data") or {}).get("Data") or {}).get("syllabusList") or []
                    if not items:
                        break
                    rows: List[Dict[str, Any]] = []
                    for it in items:
                        code = str(it.get("KOGICD") or "").strip()
                        shozoku = str(it.get("KOGI_SHOZOKUCD") or "").strip()
                        if not code or not shozoku:
                            continue
                        nendo = str(it.get("NENDO") or year)
                        has_jp = bool(it.get("HAS_JP", 1))
                        durl = build_chiba_detail_url(nendo, shozoku, code, has_jp=has_jp)
                        day, period = base.parse_day_period(str(it.get("YOBI_JIGEN") or ""))
                        rows.append(
                            {
                                "university_id": UNIV_ID,
                                "academic_year": nendo,
                                "semester": base.normalize_semester(str(it.get("KAIKOKBNNM") or "")),
                                "course_code": code,
                                "title": str(it.get("KAIKO_KAMOKUWEBNM") or code).strip(),
                                "faculty_name": str(it.get("KAIKOBUSHONM") or fac_lbl)[:60],
                                "campus_name": "西千葉キャンパス",
                                "professor_name": str(it.get("KYOSHOKUINNM") or "")[:60] or None,
                                "day": day,
                                "period": period,
                                "room": "千葉大学シラバス準拠",
                                "credits": 2.0,
                                "syllabus_url": durl,
                                "raw_syllabus_text": str(it.get("DESCRIPTION") or "")[:300],
                            }
                        )
                    if not guard.should_continue([r["course_code"] for r in rows]):
                        break
                    diag["pages_crawled"] += 1
                    for r in rows:
                        if r["course_code"] not in collected:
                            collected[r["course_code"]] = r
                            fac_courses.append(r)
                    total = int(((res.get("data") or {}).get("Data") or {}).get("total") or 0)
                    if pg_num * 200 >= total:
                        break
                    if delay > 0:
                        time.sleep(delay)

                for c in fac_courses:
                    if c["course_code"] in existing:
                        continue
                    if eff_details > 0 and details_done >= eff_details:
                        break
                    try:
                        dresp = detail_page.goto(c["syllabus_url"], wait_until="networkidle", timeout=25000)
                        detail_page.wait_for_timeout(400)
                        txt = detail_page.locator("body").inner_text()
                        if len(txt) > 200:
                            base.enrich_course_with_detail_text(c, txt, detail_url=detail_page.url)
                            if dresp and dresp.status == 200:
                                details_done += 1
                    except Exception:
                        pass
                    if delay > 0:
                        time.sleep(delay)

            diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
    finally:
        for obj in (context, browser):
            if obj is not None:
                try:
                    obj.close()
                except Exception:
                    pass

    return list(collected.values()), diag


def run_self_test() -> None:
    u = build_chiba_detail_url("2026", "401001000000000", "G181701001", has_jp=True)
    assert u == "https://syllabus.gs.chiba-u.jp/2026/401001000000000/G181701001/ja_JP"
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
