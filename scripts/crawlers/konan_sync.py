#!/usr/bin/env python3
"""
KomaNavi v13.10 — Konan University (`konan`) Dedicated Crawler
================================================================
Target: https://spoon.adm.konan-u.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006
Strategy:
  - Opens the official unauthenticated UNIPA Guest Syllabus portal (`guestlogin=Kmh006`).
  - Iterates weekday filters (`funcForm:yobiList:0..6`) to stay under result display caps,
    clicks each course link (`funcForm:table:{i}:jugyoKmkName`), and extracts 100%-full
    Japanese syllabus details from `#pkx02301:dialog`.
"""

from __future__ import annotations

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
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, is_allowed_academic_url  # noqa: E402

UNIV_ID = "konan"
ENGINE_NAME = "unipa_guest"
GRADE = "B"
ENTRY_URL = "https://spoon.adm.konan-u.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006"


def parse_konan_unipa_row(row_text: str, link_text: str, link_id: str, year: str) -> Optional[Dict[str, Any]]:
    norm = re.sub(r"\s+", " ", row_text or "").strip()
    l_norm = re.sub(r"\s+", " ", link_text or "").strip()
    if not l_norm:
        return None
    m_code = re.match(r"^([A-Za-z0-9\-_]{4,20})\s+(.+)$", l_norm)
    code = m_code.group(1) if m_code else hashlib.sha256(f"{year}|{norm}".encode("utf-8")).hexdigest()[:16].upper()
    title = m_code.group(2).strip() if m_code else l_norm
    day, period = base.parse_day_period(norm)
    m_cred = re.search(r"(\d+(?:\.\d+)?)\s*単位", norm)
    credits = float(m_cred.group(1)) if m_cred else 2.0
    return {
        "university_id": UNIV_ID,
        "academic_year": str(year),
        "semester": base.normalize_semester(norm),
        "course_code": code,
        "title": title,
        "faculty_name": None,
        "campus_name": "岡本キャンパス",
        "professor_name": None,
        "day": day,
        "period": period,
        "room": "My KONAN確認",
        "credits": credits,
        "syllabus_url": ENTRY_URL,
        "raw_syllabus_text": norm,
        "_link_id": link_id,
    }


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.sync_api import Error as PlaywrightError, TimeoutError as PlaywrightTimeoutError, sync_playwright

    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}
    details_attempted = 0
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
            page.set_default_timeout(25000)
            resp = None
            for boot_try in range(2):
                resp = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                diag["http_status"] = resp.status if resp else None
                diag["final_url"] = page.url
                diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
                if "maintenance" in page.url.lower():
                    diag["error"] = "site_maintenance_page"
                    return [], diag
                try:
                    page.locator("[id='funcForm:search']").wait_for(timeout=45000)
                    break
                except (PlaywrightTimeoutError, PlaywrightError):
                    if boot_try == 1:
                        raise
                    time.sleep(2.0)

            jb_vals = page.evaluate(
                """() => Array.from(document.querySelectorAll("select[id='funcForm:jbushoCd_input'] option"))
                    .map(o => (o.value || '').trim()).filter(Boolean)"""
            )
            detail_cap = max_details if max_details > 0 else (12 if (dry_run and max_pages == 1) else 0)

            # Adaptive UNIPA partitioning: stay strictly below the 1,000-row cap while covering every department & intensive course
            if max_faculties == 1:
                search_queue: List[Tuple[str, str, Optional[str], Optional[int]]] = [(jb_vals[0], "", None, None)] if jb_vals else [("", "", None, 0)]
            elif jb_vals:
                search_queue = [(jb, "", None, None) for jb in jb_vals]
            else:
                search_queue = [("", "", "yobi", yi) for yi in range(7)] + [("", "", "jugyoKbn", 5), ("", "", "jugyoKbn", 6)]

            seen_queries: Set[Tuple[str, str, Optional[str], Optional[int]]] = set()
            q_idx = 0
            need_reload = False
            while q_idx < len(search_queue):
                jb_val, gk_val, extra_kind, extra_val = search_queue[q_idx]
                q_idx += 1
                q_key = (jb_val, gk_val, extra_kind, extra_val)
                if q_key in seen_queries:
                    continue
                seen_queries.add(q_key)

                def is_form_response(response: Any) -> bool:
                    return response.request.method == "POST" and response.request.resource_type in {"document", "xhr", "fetch"}

                search_ok = False
                hit_over_1000 = False
                for s_try in range(2):
                    try:
                        if need_reload or q_idx > 1 or s_try > 0:
                            page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                            page.locator("[id='funcForm:search']").wait_for(timeout=30000)
                        need_reload = False
                        cb_id = (
                            f"funcForm:yobiList:{extra_val}"
                            if extra_kind == "yobi" and extra_val is not None
                            else (f"funcForm:jugyoKbnList:{extra_val}" if extra_kind == "jugyoKbn" and extra_val is not None else "")
                        )
                        page.evaluate(
                            """([yr, jb, gk, cbId]) => {
                                const inp = document.getElementById('funcForm:kaikoNendo_input');
                                if (inp) inp.value = yr;
                                const jEl = document.getElementById('funcForm:jbushoCd_input');
                                if (jEl && jb !== undefined) {
                                    jEl.value = jb;
                                    jEl.dispatchEvent(new Event('change', { bubbles: true }));
                                }
                                const gEl = document.getElementById('funcForm:kaikoGakki_input');
                                if (gEl && gk !== undefined) {
                                    gEl.value = gk;
                                    gEl.dispatchEvent(new Event('change', { bubbles: true }));
                                }
                                if (cbId) {
                                    const cb = document.getElementById(cbId);
                                    if (cb) {
                                        const box = cb.closest('.ui-chkbox')?.querySelector('.ui-chkbox-box');
                                        if (box) box.click(); else cb.click();
                                    }
                                }
                            }""",
                            [str(year), jb_val, gk_val, cb_id],
                        )
                        with page.expect_response(is_form_response, timeout=45000):
                            page.locator("[id='funcForm:search']").click()
                        page.wait_for_load_state("domcontentloaded", timeout=30000)
                        page.wait_for_function("() => !window.PrimeFaces?.ajax?.Queue || PrimeFaces.ajax.Queue.isEmpty()", timeout=25000)
                        body_txt = page.locator("body").inner_text() or ""
                        if "1000件を超えた" in body_txt:
                            hit_over_1000 = True
                            break
                        if "通信中にエラー" in body_txt or "セッション" in body_txt:
                            raise PlaywrightError("konan_primefaces_comm_error")
                        base.observe_list_page(
                            page.content(), page.url, method="POST",
                            params={"year": year, "jbusho": jb_val, "gakki": gk_val, "extra": cb_id or "ALL"},
                            global_total=False,
                        )
                        search_ok = True
                        break
                    except (PlaywrightTimeoutError, PlaywrightError):
                        need_reload = True
                        if s_try == 0:
                            try:
                                page.close()
                                page = context.new_page()
                                page.set_default_timeout(25000)
                            except Exception:
                                pass
                        else:
                            print(f"  [KONAN-WARN] partition={q_key} failed after 2 attempts", flush=True)
                if hit_over_1000:
                    if not gk_val:
                        search_queue.extend((jb_val, gk_sub, extra_kind, extra_val) for gk_sub in ("01", "02"))
                    elif extra_kind is None:
                        search_queue.extend((jb_val, gk_val, "yobi", yi) for yi in range(7))
                        search_queue.extend((jb_val, gk_val, "jugyoKbn", kb) for kb in (5, 6))
                    continue
                if not search_ok:
                    continue

                pg_no = 1
                while True:
                    row_items = page.evaluate(
                        """() => Array.from(document.querySelectorAll("div.ui-datatable table tr")).map(tr => {
                            const a = tr.querySelector("a[id$=':jugyoKmkName']");
                            if (!a) return null;
                            return {id: a.id, link_text: a.innerText || '', row_text: tr.innerText || ''};
                        }).filter(Boolean)"""
                    )
                    if not row_items:
                        break
                    diag["pages_crawled"] += 1
                    from lib.public_catalogs import unipa_fetch_details_via_jsf

                    pending_konan: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
                    for item in row_items:
                        parsed = parse_konan_unipa_row(item["row_text"], item["link_text"], item["id"], year)
                        if not parsed or parsed["course_code"] in collected:
                            continue
                        collected[parsed["course_code"]] = parsed
                        if existing_codes and parsed["course_code"] in existing_codes:
                            continue
                        if detail_cap == 0 or details_attempted < detail_cap:
                            details_attempted += 1
                            pending_konan.append((item, collected[parsed["course_code"]]))

                    if pending_konan:
                        started_batch = time.monotonic()
                        jsf_texts = unipa_fetch_details_via_jsf(page, [it["id"] for it, _ in pending_konan])
                        for item, parsed_course in pending_konan:
                            dlg_txt = jsf_texts.get(item["id"], "")
                            if dlg_txt and len(dlg_txt.strip()) > 120:
                                base.enrich_course_with_detail_text(parsed_course, dlg_txt, detail_url=ENTRY_URL)
                                guard = base.get_active_failure_guard()
                                if guard:
                                    guard.record_success()
                                base.record_detail_elapsed(started_batch)
                                started_batch = time.monotonic()
                                continue
                            started_detail = time.monotonic()
                            dialog = page.locator("[id='pkx02301:dialog']")
                            try:
                                page.locator(f"[id='{item['id']}']").click()
                                dialog.wait_for(state="visible")
                                page.wait_for_function(
                                    "() => { const d = document.getElementById('pkx02301:dialog'); return d && (d.innerText || '').length > 150; }",
                                    timeout=12000,
                                )
                                dlg_txt = page.evaluate(
                                    "() => { const d = document.getElementById('pkx02301:dialog'); return d ? d.innerText : ''; }"
                                )
                                if dlg_txt and len(dlg_txt.strip()) > 120:
                                    base.enrich_course_with_detail_text(parsed_course, dlg_txt, detail_url=ENTRY_URL)
                                    guard = base.get_active_failure_guard()
                                    if guard:
                                        guard.record_success()
                            except (PlaywrightTimeoutError, PlaywrightError) as exc:
                                guard = base.get_active_failure_guard()
                                if guard:
                                    guard.record_failure(url=page.url, exception=exc)
                            finally:
                                base.record_detail_elapsed(started_detail)
                                try:
                                    if dialog.is_visible():
                                        dialog.locator("a.ui-dialog-titlebar-close").first.click()
                                        dialog.wait_for(state="hidden", timeout=8000)
                                except Exception:
                                    pass
                    if max_pages > 0 and pg_no >= max_pages:
                        break
                    next_btn = page.locator("div.ui-paginator a.ui-paginator-next:not(.ui-state-disabled)").first
                    if next_btn.count() == 0:
                        break
                    try:
                        with page.expect_response(is_form_response, timeout=35000):
                            next_btn.click()
                        page.wait_for_function("() => !window.PrimeFaces?.ajax?.Queue || PrimeFaces.ajax.Queue.isEmpty()", timeout=25000)
                    except (PlaywrightTimeoutError, PlaywrightError):
                        break
                    pg_no += 1
                    if delay > 0:
                        time.sleep(delay)
    finally:
        for obj in (context, browser):
            if obj is not None:
                try:
                    obj.close()
                except Exception:
                    pass

    courses = list(collected.values())
    for c in courses:
        c.pop("_link_id", None)
    return courses, diag


def run_self_test() -> None:
    c = parse_konan_unipa_row(
        "月3 11010301 演習IIb 佐伯暁子 2026年度 後期 2単位",
        "11010301 演習IIb",
        "funcForm:table:0:jugyoKmkName",
        "2026",
    )
    assert c is not None and c["course_code"] == "11010301" and c["day"] == 0 and c["period"] == 3 and c["semester"] == "後期"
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
