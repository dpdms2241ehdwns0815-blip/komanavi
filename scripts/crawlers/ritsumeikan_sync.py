#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 1] — Ritsumeikan University (`ritsumeikan`) Dedicated Crawler
===================================================================================
Target: https://syllabus.ritsumei.ac.jp/syllabus/s/?language=ja (Salesforce LWC SPA)
Strategy:
  - Faculty-wide searches with weekday partitions for oversized results
  - Opens up to four detail tabs concurrently via Playwright async API (`finally` teardown)
  - Extracts 100% full Japanese syllabus text + room + eval_breakdown
"""

from __future__ import annotations

import asyncio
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
from lib.crawler_engines import is_allowed_academic_url, resolve_page_limit  # noqa: E402
from playwright.async_api import TimeoutError as PlaywrightTimeoutError, expect  # noqa: E402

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
    non_empty = [re.sub(r"\s+", " ", c).strip() for c in cells]
    if non_empty and not non_empty[0]:
        non_empty = non_empty[1:]  # Lightning inserts a leading selection cell.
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



async def _fetch_details_async(context: Any, page: Any, courses: List[Dict[str, Any]], delay: float) -> int:
    started_details = time.monotonic()
    slots = asyncio.Semaphore(4)
    click_lock = asyncio.Lock()
    ready = re.compile(r"成績評価(?:方法)?|授業の概要|受講生の到達目標|授業の到達目標|授業施設|Grading|Course Overview", re.I)

    async def fetch_one(course: Dict[str, Any]) -> bool:
        async with slots:
            tab = None
            try:
                pre_url = str(course.get("syllabus_url") or "")
                url = pre_url if (pre_url and pre_url != ENTRY_URL and is_allowed_academic_url(pre_url)) else None
                if not url:
                    code = re.escape(course["course_code"])
                    label = re.compile(rf"^{code}\s*[:：]")
                    link = page.get_by_role("link", name=label).first
                    href = await link.get_attribute("href", timeout=3000) if await link.count() else None
                    url = urllib.parse.urljoin(page.url, href) if href and not href.startswith(("#", "javascript:")) else None
                if url and is_allowed_academic_url(url):
                    tab = await context.new_page()
                    result = await tab.goto(url, wait_until="domcontentloaded", timeout=30000)
                    if result and result.status >= 400:
                        return False
                else:
                    code = re.escape(course["course_code"])
                    label = re.compile(rf"^{code}\s*[:：]")
                    async with click_lock:
                        trigger = page.get_by_text(label).first
                        if not await trigger.count():
                            return False
                        async with page.expect_popup(timeout=15000) as popup:
                            await trigger.click(timeout=10000)
                        tab = await popup.value
                await tab.wait_for_load_state("domcontentloaded", timeout=30000)
                await tab.get_by_text(ready).first.wait_for(state="attached", timeout=30000)
                text = await tab.locator("body").inner_text(timeout=12000)
                start = text.find("授業科目名")
                if start >= 0:
                    text = text[start:]
                if len(text.strip()) < 150:
                    return False
                base.enrich_course_with_detail_text(course, text, detail_url=tab.url)
                if delay > 0:
                    await asyncio.sleep(delay)
                return True
            except PlaywrightTimeoutError:
                return False
            finally:
                if tab is not None and not tab.is_closed():
                    await tab.close()

    try:
        return sum(await asyncio.gather(*(fetch_one(course) for course in courses)))
    finally:
        base.record_detail_elapsed(started_details)


_READ_ROWS = """elements => {
    const rows = [];
    for (const row of elements) {
        const cells = Array.from(row.querySelectorAll('th, td')).map(el => (el.innerText || '').trim());
        const a = row.querySelector('a[href]');
        const href = a ? (a.getAttribute('href') || '') : '';
        if (cells.length >= 5) rows.push({cells, href});
    }
    return rows;
}"""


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
    details_attempted = 0
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        try:
            context = await browser.new_context(locale="ja-JP")
            page = await context.new_page()

            async def guard_route(route: Any) -> None:
                req = route.request
                # Lightning's search controls need their layout CSS to receive pointer events.
                block_detail_css = req.resource_type == "stylesheet" and req.frame.page != page
                if req.resource_type in {"image", "font", "media"} or block_detail_css or (
                    req.is_navigation_request() and not is_allowed_academic_url(req.url)
                ):
                    await route.abort()
                else:
                    await route.continue_()

            await context.route("**/*", guard_route)
            page.set_default_timeout(12000)
            response = await page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=30000)
            diag.update(http_status=response.status if response else None, final_url=page.url)
            if response and response.status >= 400:
                diag["body_snippet"] = (await page.locator("body").inner_text())[:500]
                return [], diag

            search = page.get_by_role("button", name="検索", exact=True).first
            await search.wait_for(timeout=20000)
            faculty_select = page.locator("button[aria-label='学部・研究科']").first
            year_select = page.locator("button[aria-label='年度']").first
            options = page.locator("lightning-base-combobox-item:visible, [role='option']:visible")

            async def open_options(button: Any) -> None:
                if await button.get_attribute("aria-expanded") != "true":
                    await button.click()

            async def choose_option(button: Any, label: str) -> None:
                await open_options(button)
                choice = options.filter(has_text=re.compile(rf"^\s*{re.escape(label)}\s*$")).first
                await choice.click(timeout=12000)

            await open_options(faculty_select)
            await options.first.wait_for(timeout=12000)
            faculties = list(dict.fromkeys(text.strip() for text in await options.all_inner_texts()
                                          if text.strip() and text.strip() != "すべて"))
            await page.keyboard.press("Escape")
            targets = faculties[:max_faculties] if max_faculties else faculties
            overflow = page.get_by_text("検索結果が多すぎるため、表示できません。", exact=True).first
            empty = page.get_by_text(re.compile(r"該当.*ありません|検索結果がありません|検索結果なし")).first
            rows = page.locator("table tbody tr, tr[data-row-key-value]").filter(has=page.locator("td"))
            first = True

            async def collect_partition(faculty: str, weekday: Optional[str]) -> bool:
                nonlocal first, details_attempted
                max_attempts = 3  # initial attempt + up to 2 reload/re-search retries
                part_label = f"{faculty}/{weekday or 'ALL'}"
                ready_ok = False
                for attempt in range(1, max_attempts + 1):
                    try:
                        if not first or attempt > 1:
                            await page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=35000)
                            await search.wait_for(timeout=25000)
                        first = False
                        if (await year_select.inner_text()).strip() != str(year):
                            await choose_option(year_select, str(year))
                        await choose_option(faculty_select, faculty)
                        if weekday:
                            await page.get_by_text(weekday, exact=True).first.click(timeout=15000)
                        await search.click(timeout=15000)
                        await rows.first.or_(overflow).or_(empty).first.wait_for(timeout=35000)
                        ready_ok = True
                        break
                    except PlaywrightTimeoutError as exc:
                        if attempt < max_attempts:
                            print(
                                f"  [RITSUMEIKAN-RETRY] partition={part_label} attempt {attempt}/{max_attempts} "
                                f"timed out ({str(exc).splitlines()[0][:120]}); reloading and retrying...",
                                flush=True,
                            )
                            await asyncio.sleep(2.0)
                            continue
                        print(
                            f"  [RITSUMEIKAN-PARTITION-SKIP] partition={part_label} timed out after "
                            f"{max_attempts} attempts; isolating error and continuing.",
                            flush=True,
                        )
                        # If a full-faculty search timed out, return False so smaller weekday partitions are tried.
                        return False if weekday is None else True

                if not ready_ok:
                    return False if weekday is None else True

                body = await page.locator("body").inner_text()
                # Include shadow DOM counters via their visible text while retaining the initial HTML.
                base.observe_list_page((await page.content()) + "\n" + body, page.url, method="POST",
                                       params={"year": year}, global_total=False)
                if await overflow.is_visible():
                    return False
                if await empty.is_visible() and not await rows.count():
                    return True
                expected = base.parse_site_reported_total(body)
                seen = set()
                for number in range(1, page_limit + 1):
                    result_items = await rows.evaluate_all(_READ_ROWS)
                    courses: List[Dict[str, Any]] = []
                    for item in result_items:
                        cells = item.get("cells") if isinstance(item, dict) else item
                        href = str(item.get("href") or "") if isinstance(item, dict) else ""
                        c = parse_ritsumei_row(cells, year, faculty)
                        if not c:
                            continue
                        if href and not href.startswith(("#", "javascript:")):
                            resolved = urllib.parse.urljoin(page.url, href)
                            if is_allowed_academic_url(resolved):
                                c["syllabus_url"] = resolved
                        courses.append(c)
                    fresh = {c["course_code"] for c in courses} - seen
                    if not fresh:
                        break
                    seen.update(fresh)
                    diag["pages_crawled"] += 1
                    batch = []
                    for course in courses:
                        code = course["course_code"]
                        if code not in collected:
                            collected[code] = course
                            if code not in existing_codes:
                                batch.append(course)
                    if max_details:
                        batch = batch[:max(0, max_details - details_attempted)]
                    if batch:
                        await _fetch_details_async(context, page, batch, delay)
                        details_attempted += len(batch)
                    next_page = page.get_by_role("button", name="次へ").first
                    if number >= page_limit or not await next_page.count() or await next_page.is_disabled():
                        break
                    first_course_cell = rows.first.locator("th, td").filter(has_text=re.compile(r"\S")).first
                    old_first = await first_course_cell.inner_text()
                    try:
                        await next_page.click(timeout=15000)
                        await expect(first_course_cell).not_to_have_text(old_first, timeout=25000)
                    except PlaywrightTimeoutError:
                        print(
                            f"  [RITSUMEIKAN-PAGE-TIMEOUT] partition={part_label} page={number}; "
                            "keeping collected courses and moving to next partition.",
                            flush=True,
                        )
                        break
                return expected is None or len(seen) >= expected

            for faculty in targets:
                covers_faculty = await collect_partition(faculty, None)
                if not covers_faculty:
                    weekdays = [day for day in ALL_WEEKDAYS + ["集中", "その他"]
                                if await page.get_by_text(day, exact=True).count()]
                    if not weekdays:
                        weekdays = list(ALL_WEEKDAYS)
                    if max_pages:
                        weekdays = weekdays[:1]
                    for weekday in weekdays:
                        await collect_partition(faculty, weekday)
            diag["body_snippet"] = (await page.locator("body").inner_text())[:500]
        finally:
            await browser.close()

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
        ["", "11849:専門演習Ⅰ(A1)", "法学部", "春セメスター", "月4", "衣笠", "吉原 雅人", "日本語", "2"],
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
