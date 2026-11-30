#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 1] — Ritsumeikan University (`ritsumeikan`) Dedicated Crawler
===================================================================================
Target: https://syllabus.ritsumei.ac.jp/syllabus/s/?language=ja (Salesforce LWC SPA)
Strategy:
  - Faculty x Weekday matrix splitting to bypass Salesforce list pagination caps
  - Opens up to 5 detail tabs concurrently via Playwright async API (`finally` teardown)
  - Extracts 100% full Japanese syllabus text + room + eval_breakdown
"""

from __future__ import annotations

import asyncio
import hashlib
import os
import re
import sys
import time
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, resolve_page_limit  # noqa: E402

UNIV_ID = "ritsumeikan"
ENGINE_NAME = "salesforce_spa"
GRADE = "B"
ENTRY_URL = "https://syllabus.ritsumei.ac.jp/syllabus/s/?language=ja"
ALL_WEEKDAYS = ["月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日", "日曜日"]

_RE_CODE_TITLE = re.compile(r"^([A-Za-z0-9\-_]+)\s*[:：]\s*(.+)$")
_CAMPUS_MAP = {
    "衣笠": "衣笠キャンパス",
    "びわこ・くさつ": "びわこ・くさつキャンパス",
    "BKC": "びわこ・くさつキャンパス",
    "大阪いばらき": "大阪いばらきキャンパス",
    "OIC": "大阪いばらきキャンパス",
    "朱雀": "朱雀キャンパス",
}


def parse_ritsumei_row(cells: List[str], year: str, fac_fallback: str) -> Optional[Dict[str, Any]]:
    non_empty = [re.sub(r"\s+", " ", c).strip() for c in cells if c and c.strip()]
    if len(non_empty) < 5 or non_empty[0] in ("授業科目名", "科目名") or "並び替え:" in non_empty[0]:
        return None
    m = _RE_CODE_TITLE.match(non_empty[0])
    code, title = (
        (m.group(1).strip(), m.group(2).strip())
        if m
        else (hashlib.sha1(non_empty[0].encode("utf-8")).hexdigest()[:10].upper(), non_empty[0])
    )
    sem_raw = non_empty[2]
    day, period = base.parse_day_period(non_empty[3])
    campus = next((v for k, v in _CAMPUS_MAP.items() if k in non_empty[4]), non_empty[4])
    cr_m = re.search(r"(\d+(?:\.\d+)?)", non_empty[7] if len(non_empty) > 7 else "2")
    return {
        "university_id": UNIV_ID,
        "academic_year": str(year),
        "semester": base.normalize_semester(sem_raw),
        "course_code": code,
        "title": title,
        "faculty_name": non_empty[1] or fac_fallback,
        "campus_name": campus,
        "professor_name": non_empty[5] if len(non_empty) > 5 else None,
        "day": day,
        "period": period,
        "room": "公開シラバス準拠",
        "credits": float(cr_m.group(1)) if cr_m else 2.0,
        "syllabus_url": ENTRY_URL,
        "raw_syllabus_text": " / ".join(non_empty),
        "_language": non_empty[6] if len(non_empty) > 6 else "日本語",
    }


async def _fetch_details_async(
    context: Any,
    page: Any,
    courses: List[Dict[str, Any]],
    concurrency: int = 5,
    delay: float = 0.6,
) -> int:
    fetched = 0
    for i in range(0, len(courses), concurrency):
        batch = courses[i : i + concurrency]
        opened: List[Tuple[Dict[str, Any], Any]] = []
        for c in batch:
            prev_n = len(context.pages)
            loc = page.get_by_text(f"{c['course_code']}:", exact=False).first
            if await loc.count() == 0:
                continue
            await loc.click()
            for _ in range(14):
                if len(context.pages) > prev_n:
                    opened.append((c, context.pages[-1]))
                    break
                await asyncio.sleep(0.25)

        async def _read_tab(course_obj: Dict[str, Any], tab: Any) -> bool:
            try:
                await tab.wait_for_load_state("domcontentloaded", timeout=20000)
                body = ""
                for _ in range(18):
                    await asyncio.sleep(0.3)
                    body = await tab.locator("body").inner_text()
                    if "成績評価方法" in body or "授業の概要" in body or len(body) > 800:
                        break
                anchor = body.find("授業科目名")
                if anchor != -1:
                    body = body[anchor:]
                cleaned = re.sub(r"\n{3,}", "\n\n", body).strip()
                base.enrich_course_with_detail_text(course_obj, cleaned, detail_url=tab.url)
                return len(cleaned) >= 200
            except Exception:
                return False
            finally:
                try:
                    await tab.close()
                except Exception:
                    pass

        results = await asyncio.gather(*(_read_tab(c, t) for c, t in opened))
        fetched += sum(1 for ok in results if ok)
        await asyncio.sleep(max(delay, 0.35))
    return fetched


async def _crawl_async(
    year: str,
    max_faculties: int,
    max_pages: int,
    max_details: int,
    delay: float,
    existing_codes: Set[str],
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.async_api import async_playwright

    page_limit = resolve_page_limit(max_pages)
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    details_done = 0

    browser = None
    context = None
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            context = await browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1200})
            await context.route(
                "**/*",
                lambda r: r.abort() if r.request.resource_type in BLOCKED_RESOURCE_TYPES else r.continue_(),
            )
            page = await context.new_page()
            resp = await page.goto(ENTRY_URL, wait_until="networkidle", timeout=60000)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url
            await asyncio.sleep(2.0)

            for sel in await page.locator("select").all():
                opts = [o.strip() for o in await sel.locator("option").all_inner_texts()]
                if "50" in opts:
                    await sel.select_option(label="50")

            combos = page.locator("button[role='combobox']")
            fac_combo = None
            for i in range(await combos.count()):
                txt = (await combos.nth(i).inner_text()).strip()
                if "すべて" in txt:
                    fac_combo = combos.nth(i)
                    break
            if fac_combo is None:
                diag["body_snippet"] = (await page.locator("body").inner_text())[:500]
                return [], diag

            await fac_combo.click()
            await asyncio.sleep(0.6)
            faculties = [
                re.sub(r"\s+", " ", t).strip()
                for t in await page.locator("lightning-base-combobox-item, [role='option']").all_inner_texts()
                if t.strip() and t.strip() != "すべて"
            ]
            await page.keyboard.press("Escape")

            targets = faculties if max_faculties <= 0 else faculties[:max_faculties]
            weekdays = ALL_WEEKDAYS[:1] if (max_faculties == 1 and max_pages == 1) else ALL_WEEKDAYS

            first = True
            for fac in targets:
                for day_lbl in weekdays:
                    if not first:
                        cb = page.get_by_role("button", name="クリア")
                        if await cb.count() > 0:
                            await cb.first.click()
                            await asyncio.sleep(0.5)
                    first = False

                    await fac_combo.click()
                    await asyncio.sleep(0.5)
                    await page.locator("lightning-base-combobox-item, [role='option']").filter(has_text=fac).first.click()
                    await page.get_by_text(day_lbl, exact=True).first.click()
                    await page.get_by_role("button", name="検索").first.click()

                    for _ in range(40):
                        await asyncio.sleep(0.5)
                        body = await page.locator("body").inner_text()
                        if re.search(r"全\s*\d+\s*件", body) or "検索結果が多すぎるため" in body or "ありません" in body:
                            await asyncio.sleep(0.5)
                            break

                    prev_codes: Optional[frozenset] = None
                    repeat_cnt = 0
                    for pg in range(1, page_limit + 1):
                        diag["pages_crawled"] += 1
                        raw_rows = await page.evaluate(
                            """() => {
                                const out = [];
                                function walk(root) {
                                    for (const tr of root.querySelectorAll('table tbody tr, tr[data-row-key-value]')) {
                                        const cells = Array.from(tr.querySelectorAll('th, td')).map(e => (e.innerText || '').trim());
                                        if (cells.length >= 5) out.push(cells);
                                    }
                                    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot);
                                }
                                walk(document); return out;
                            }"""
                        )
                        page_courses: List[Dict[str, Any]] = []
                        cur_codes = []
                        for cells in raw_rows:
                            c = parse_ritsumei_row(cells, year, fac)
                            if c:
                                cur_codes.append(c["course_code"])
                                if c["course_code"] not in collected:
                                    collected[c["course_code"]] = c
                                    if not (existing_codes and c["course_code"] in existing_codes):
                                        if max_details <= 0 or details_done + len(page_courses) < max_details:
                                            page_courses.append(c)
                        cur_set = frozenset(cur_codes)
                        if not cur_set:
                            break
                        if prev_codes is not None and cur_set == prev_codes:
                            repeat_cnt += 1
                            if repeat_cnt >= 2:
                                break
                        else:
                            repeat_cnt = 0
                            prev_codes = cur_set

                        if page_courses:
                            details_done += await _fetch_details_async(context, page, page_courses, concurrency=5, delay=delay)
                        if max_details > 0 and details_done >= max_details:
                            break

                        nxt = page.get_by_role("button", name="次へ")
                        if pg >= page_limit or await nxt.count() == 0 or await nxt.first.is_disabled():
                            break
                        await nxt.first.click()
                        await asyncio.sleep(1.2)
            diag["body_snippet"] = (await page.locator("body").inner_text())[:500]
    finally:
        for obj in (context, browser):
            if obj is not None:
                try:
                    await obj.close()
                except Exception:
                    pass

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
    return asyncio.run(
        _crawl_async(
            year=year,
            max_faculties=max_faculties,
            max_pages=max_pages,
            max_details=max_details,
            delay=delay,
            existing_codes=existing_codes or set(),
        )
    )


def run_self_test() -> None:
    row = parse_ritsumei_row(
        ["11849:専門演習Ⅰ(A1)", "法学部", "春セメスター", "月4", "衣笠", "吉原 雅人", "日本語", "2"],
        "2026",
        "法学部",
    )
    assert row and row["course_code"] == "11849" and row["day"] == 0 and row["period"] == 4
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
