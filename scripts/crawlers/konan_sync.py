#!/usr/bin/env python3
"""
KomaNavi v14.0 — Konan University (`konan`) Dedicated High-Speed UNIPA Crawler
=============================================================================
Target: https://spoon.adm.konan-u.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006
Strategy:
  - Opens the official unauthenticated UNIPA Guest Syllabus portal (`guestlogin=Kmh006`).
  - Runs 2 concurrent Playwright contexts with adaptive `jbushoCd` / `kaikoGakki` / `yobiList`
    partitioning (staying strictly below the 1,000-row cap) and reuses the search form
    across partitions without redundant full-page reloads.
  - Skips cancelled `(休講)` courses before detail fetch and batch-fetches full Japanese
    syllabi via chained PrimeFaces JSF `ViewState` + `rx-token` `fetch()`.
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
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, is_allowed_academic_url  # noqa: E402

UNIV_ID = "konan"
ENGINE_NAME = "unipa_guest"
GRADE = "B"
ENTRY_URL = "https://spoon.adm.konan-u.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006"


_KONAN_CODE_PREFIX_FAC_MAP: Dict[str, str] = {
    "01": "全学共通", "C1": "全学共通", "Q1": "全学共通",
    "11": "文学部", "12": "文学部", "13": "文学部", "14": "文学部", "15": "文学部", "19": "文学部",
    "21": "理工学部", "22": "理工学部", "23": "理工学部", "27": "理工学部", "29": "理工学部",
    "31": "経済学部",
    "41": "法学部",
    "51": "経営学部", "52": "経営学部",
    "71": "知能情報学部", "J1": "知能情報学部", "J2": "知能情報学部", "J3": "知能情報学部", "J4": "知能情報学部", "J5": "知能情報学部",
    "81": "マネジメント創造学部",
    "91": "フロンティアサイエンス学部",
    "W1": "人文科学研究科", "W2": "人文科学研究科", "WA": "人文科学研究科",
    "W5": "自然科学研究科", "W6": "自然科学研究科", "W7": "自然科学研究科", "W8": "自然科学研究科",
    "X5": "自然科学研究科", "X6": "自然科学研究科",
    "WF": "フロンティアサイエンス研究科",
    "Z9": "法学研究科",
}


def infer_konan_faculty(course_code: str) -> Optional[str]:
    p2 = str(course_code or "").strip().upper()[:2]
    return _KONAN_CODE_PREFIX_FAC_MAP.get(p2)


def parse_konan_unipa_row(
    row_text: str,
    link_text: str,
    link_id: str,
    year: str,
    faculty_name: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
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
    resolved_fac = faculty_name or infer_konan_faculty(code)
    return {
        "university_id": UNIV_ID,
        "academic_year": str(year),
        "semester": base.normalize_semester(norm),
        "course_code": code,
        "title": title,
        "faculty_name": resolved_fac,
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


def _is_unipa_post(response: Any) -> bool:
    return response.request.method == "POST" and response.request.resource_type in {"document", "xhr", "fetch"}


async def _crawl_konan_async(
    year: str,
    max_faculties: int,
    max_pages: int,
    max_details: int,
    delay: float,
    dry_run: bool,
    existing_codes: Optional[Set[str]],
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.async_api import Error as PlaywrightError, TimeoutError as PlaywrightTimeoutError, async_playwright
    from lib.public_catalogs import _UNIPA_JSF_FETCH_SCRIPT, extract_unipa_faculty_options

    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}
    details_attempted = 0
    detail_cap = max_details if max_details > 0 else (12 if (dry_run and max_pages == 1) else 0)
    queue: asyncio.Queue[Tuple[str, str, str, Optional[str], Optional[int]]] = asyncio.Queue()
    seen_queries: Set[Tuple[str, str, str, Optional[str], Optional[int]]] = set()

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        primary_ctx = None
        try:
            primary_ctx = await browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})

            async def _install_routes(ctx: Any) -> None:
                await ctx.route(
                    "**/*",
                    lambda r: r.abort()
                    if (
                        r.request.resource_type in BLOCKED_RESOURCE_TYPES
                        or (r.request.is_navigation_request() and not is_allowed_academic_url(r.request.url))
                    )
                    else r.continue_(),
                )

            await _install_routes(primary_ctx)
            boot_page = await primary_ctx.new_page()
            boot_page.set_default_timeout(25000)

            for boot_try in range(2):
                resp = await boot_page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                diag["http_status"] = resp.status if resp else None
                diag["final_url"] = boot_page.url
                diag["body_snippet"] = (await boot_page.locator("body").inner_text() or "")[:500]
                if "maintenance" in boot_page.url.lower():
                    diag["error"] = "site_maintenance_page"
                    return [], diag
                try:
                    await boot_page.locator("[id='funcForm:search']").wait_for(timeout=45000)
                    break
                except (PlaywrightTimeoutError, PlaywrightError):
                    if boot_try == 1:
                        raise
                    await asyncio.sleep(2.0)

            raw_cgks = await boot_page.evaluate(
                """() => Array.from(document.querySelectorAll("select[id='funcForm:cgksSearchType0_input'] option"))
                    .map(o => [(o.value || '').trim(), (o.textContent || '').replace(/\\s+/g, ' ').trim()])"""
            )
            gakki_vals: List[str] = await boot_page.evaluate(
                """() => Array.from(document.querySelectorAll("select[id='funcForm:kaikoGakki_input'] option"))
                    .map(o => (o.value || '').trim()).filter(Boolean)"""
            ) or ["01", "02"]
            jugyo_ids: List[int] = await boot_page.evaluate(
                """() => Array.from(document.querySelectorAll("input[id^='funcForm:jugyoKbnList:']"))
                    .map(el => {
                        const m = (el.id || '').match(/:(\\d+)$/);
                        return m ? parseInt(m[1], 10) : null;
                    }).filter(v => v !== null)"""
            ) or [5, 6]
            faculty_opts = extract_unipa_faculty_options(raw_cgks, univ_id=UNIV_ID)
            faculty_label_map: Dict[str, str] = {val: lbl for val, lbl in faculty_opts}

            if faculty_opts:
                if max_faculties == 1:
                    init_tasks = [(faculty_opts[0][0], "", "", None, None)]
                else:
                    init_tasks = [(val, "", "", None, None) for val, _ in faculty_opts]
            else:
                jb_vals = await boot_page.evaluate(
                    """() => Array.from(document.querySelectorAll("select[id='funcForm:jbushoCd_input'] option"))
                        .map(o => (o.value || '').trim()).filter(Boolean)"""
                )
                if max_faculties == 1:
                    init_tasks = [("", jb_vals[0], "", None, None)] if jb_vals else [("", "", "", "yobi", 0)]
                elif jb_vals:
                    init_tasks = [("", jb, "", None, None) for jb in jb_vals]
                else:
                    init_tasks = [("", "", "", "yobi", yi) for yi in range(7)] + [("", "", "", "jugyoKbn", ji) for ji in jugyo_ids]

            for item in init_tasks:
                if item not in seen_queries:
                    seen_queries.add(item)
                    queue.put_nowait(item)

            worker_count = 1 if len(init_tasks) <= 1 or max_pages > 0 else min(2, len(init_tasks))
            observed_once = False
            in_flight = 0

            async def _new_worker_session() -> Tuple[Any, Any]:
                ctx = await browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
                await _install_routes(ctx)
                pg = await ctx.new_page()
                pg.set_default_timeout(30000)
                return ctx, pg

            async def _worker(worker_id: int) -> None:
                nonlocal details_attempted, observed_once, in_flight
                owns_ctx = worker_id != 0
                if worker_id == 0:
                    w_ctx, w_pg = primary_ctx, boot_page
                else:
                    w_ctx, w_pg = await _new_worker_session()
                w_pg.set_default_timeout(30000)
                need_reload = worker_id != 0

                try:
                    while True:
                        try:
                            cgks_val, jb_val, gk_val, extra_kind, extra_val = queue.get_nowait()
                        except asyncio.QueueEmpty:
                            if in_flight > 0:
                                await asyncio.sleep(0.25)
                                continue
                            break
                        in_flight += 1
                        try:
                            q_key = (cgks_val, jb_val, gk_val, extra_kind, extra_val)
                            fac_label = faculty_label_map.get(cgks_val) if cgks_val else None
                            search_ok = False
                            hit_over_1000 = False
                            for s_try in range(3):
                                try:
                                    if need_reload or s_try > 0:
                                        if s_try > 0:
                                            # Full BrowserContext reboot clears corrupted UNIPA JSESSIONID / rx-loginKey
                                            if owns_ctx and w_ctx is not None:
                                                try:
                                                    await w_ctx.close()
                                                except Exception:
                                                    pass
                                            w_ctx, w_pg = await _new_worker_session()
                                            owns_ctx = True
                                        await w_pg.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                                        await w_pg.locator("[id='funcForm:search']").wait_for(timeout=45000)
                                    need_reload = False
                                    cb_id = (
                                        f"funcForm:yobiList:{extra_val}"
                                        if extra_kind == "yobi" and extra_val is not None
                                        else (
                                            f"funcForm:jugyoKbnList:{extra_val}"
                                            if extra_kind == "jugyoKbn" and extra_val is not None
                                            else ""
                                        )
                                    )
                                    await w_pg.evaluate(
                                        """([yr, cgks, jb, gk, cbId]) => {
                                            const inp = document.getElementById('funcForm:kaikoNendo_input');
                                            if (inp) inp.value = yr;
                                            const cEl = document.getElementById('funcForm:cgksSearchType0_input');
                                            if (cEl && cgks !== undefined) {
                                                cEl.value = cgks;
                                            }
                                            const jEl = document.getElementById('funcForm:jbushoCd_input');
                                            if (jEl && jb !== undefined) {
                                                jEl.value = jb;
                                            }
                                            const gEl = document.getElementById('funcForm:kaikoGakki_input');
                                            if (gEl && gk !== undefined) {
                                                gEl.value = gk;
                                            }
                                            document.querySelectorAll("input[id^='funcForm:yobiList:'], input[id^='funcForm:jugyoKbnList:']").forEach(cb => {
                                                const want = Boolean(cbId && cb.id === cbId);
                                                if (Boolean(cb.checked) !== want) {
                                                    const box = cb.closest('.ui-chkbox')?.querySelector('.ui-chkbox-box');
                                                    if (box) box.click(); else cb.click();
                                                }
                                            });
                                        }""",
                                        [str(year), cgks_val, jb_val, gk_val, cb_id],
                                    )
                                    async with w_pg.expect_response(_is_unipa_post, timeout=45000):
                                        await w_pg.locator("[id='funcForm:search']").click()
                                    await w_pg.wait_for_load_state("domcontentloaded", timeout=30000)
                                    await w_pg.wait_for_function(
                                        "() => !window.PrimeFaces?.ajax?.Queue || PrimeFaces.ajax.Queue.isEmpty()",
                                        timeout=25000,
                                    )
                                    body_txt = await w_pg.locator("body").inner_text() or ""
                                    if any(tok in body_txt for tok in ("1000件を超えた", "上限を超え")):
                                        hit_over_1000 = True
                                        break
                                    if "通信中にエラー" in body_txt or "セッション" in body_txt:
                                        raise PlaywrightError("konan_primefaces_comm_error")
                                    if not observed_once:
                                        observed_once = True
                                        base.observe_list_page(
                                            await w_pg.content(), w_pg.url, method="POST",
                                            params={"year": year, "cgks": cgks_val, "jbusho": jb_val, "gakki": gk_val, "extra": cb_id or "ALL"},
                                            global_total=False,
                                        )
                                    search_ok = True
                                    break
                                except (PlaywrightTimeoutError, PlaywrightError):
                                    need_reload = True
                                    if s_try < 2:
                                        await asyncio.sleep(1.5 * (s_try + 1))
                                    else:
                                        print(f"  [KONAN-WARN] partition={q_key} failed after 3 attempts", flush=True)

                            if hit_over_1000:
                                sub_tasks: List[Tuple[str, str, str, Optional[str], Optional[int]]] = []
                                if not gk_val:
                                    sub_tasks = [(cgks_val, jb_val, gk_sub, extra_kind, extra_val) for gk_sub in gakki_vals]
                                elif extra_kind is None:
                                    sub_tasks = [(cgks_val, jb_val, gk_val, "yobi", yi) for yi in range(7)] + [
                                        (cgks_val, jb_val, gk_val, "jugyoKbn", kb) for kb in jugyo_ids
                                    ]
                                for st_item in sub_tasks:
                                    if st_item not in seen_queries:
                                        seen_queries.add(st_item)
                                        queue.put_nowait(st_item)
                                continue
                            if not search_ok:
                                continue

                            pg_no = 1
                            seen_page_sigs: Set[str] = set()
                            while True:
                                row_items = await w_pg.evaluate(
                                    """() => Array.from(document.querySelectorAll("div.ui-datatable table tr")).map(tr => {
                                        const a = tr.querySelector("a[id$=':jugyoKmkName']");
                                        if (!a) return null;
                                        return {id: a.id, link_text: a.innerText || '', row_text: tr.innerText || ''};
                                    }).filter(Boolean)"""
                                )
                                if not row_items:
                                    break
                                p_sig = f"{row_items[0]['id']}:{row_items[0]['link_text']}:{len(row_items)}"
                                if p_sig in seen_page_sigs:
                                    break
                                seen_page_sigs.add(p_sig)
                                diag["pages_crawled"] += 1

                                pending_konan: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
                                for item in row_items:
                                    parsed = parse_konan_unipa_row(
                                        item["row_text"], item["link_text"], item["id"], year, faculty_name=fac_label
                                    )
                                    if not parsed or base.v8.is_cancelled_course(parsed["title"]):
                                        continue
                                    code = parsed["course_code"]
                                    if code in collected:
                                        if fac_label:
                                            collected[code]["faculty_name"] = base.merge_faculty_names(
                                                collected[code].get("faculty_name"), fac_label
                                            )
                                        continue
                                    collected[code] = parsed
                                    if existing_codes and code in existing_codes:
                                        continue
                                    if detail_cap == 0 or details_attempted < detail_cap:
                                        details_attempted += 1
                                        pending_konan.append((item, collected[code]))

                                # Batch-fetch details in safe 40-course JSF chunks
                                for off in range(0, len(pending_konan), 40):
                                    chunk_konan = pending_konan[off : off + 40]
                                    started_batch = time.monotonic()
                                    try:
                                        jsf_texts = await w_pg.evaluate(
                                            _UNIPA_JSF_FETCH_SCRIPT, [it["id"] for it, _ in chunk_konan]
                                        ) or {}
                                    except Exception:
                                        jsf_texts = {}
                                    for item, parsed_course in chunk_konan:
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
                                        dialog = w_pg.locator("[id='pkx02301:dialog']")
                                        try:
                                            await w_pg.locator(f"[id='{item['id']}']").click()
                                            await dialog.wait_for(state="visible")
                                            await w_pg.wait_for_function(
                                                "() => { const d = document.getElementById('pkx02301:dialog'); return d && (d.innerText || '').length > 150; }",
                                                timeout=12000,
                                            )
                                            dlg_txt = await w_pg.evaluate(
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
                                                guard.record_failure(url=w_pg.url, exception=exc)
                                        finally:
                                            base.record_detail_elapsed(started_detail)
                                            try:
                                                if await dialog.is_visible():
                                                    await dialog.locator("a.ui-dialog-titlebar-close").first.click()
                                                    await dialog.wait_for(state="hidden", timeout=8000)
                                            except Exception:
                                                pass
                                if max_pages > 0 and pg_no >= max_pages:
                                    break
                                next_btn = w_pg.locator(".ui-paginator-next:not(.ui-state-disabled):visible").first
                                if await next_btn.count() == 0:
                                    break
                                old_pag = ""
                                pag_loc = w_pg.locator(".ui-paginator-current:visible").first
                                if await pag_loc.count() > 0:
                                    try:
                                        old_pag = (await pag_loc.inner_text() or "").strip()
                                    except Exception:
                                        old_pag = ""
                                try:
                                    async with w_pg.expect_response(_is_unipa_post, timeout=35000):
                                        await next_btn.click()
                                    await w_pg.wait_for_function(
                                        "() => !window.PrimeFaces?.ajax?.Queue || PrimeFaces.ajax.Queue.isEmpty()",
                                        timeout=25000,
                                    )
                                    if old_pag:
                                        try:
                                            await w_pg.wait_for_function(
                                                "(old) => { const el = document.querySelector('.ui-paginator-current'); return el && el.textContent.trim() !== old; }",
                                                arg=old_pag,
                                                timeout=10000,
                                            )
                                        except PlaywrightTimeoutError:
                                            pass
                                except (PlaywrightTimeoutError, PlaywrightError):
                                    break
                                pg_no += 1
                                if delay > 0:
                                    await asyncio.sleep(min(delay, 0.25))
                        finally:
                            in_flight -= 1
                            queue.task_done()
                finally:
                    if owns_ctx and w_ctx is not None:
                        try:
                            await w_ctx.close()
                        except Exception:
                            pass

            await asyncio.gather(*(_worker(wid) for wid in range(worker_count)))
        finally:
            if primary_ctx is not None:
                try:
                    await primary_ctx.close()
                except Exception:
                    pass
            try:
                await browser.close()
            except Exception:
                pass

    courses = list(collected.values())
    for c in courses:
        c.pop("_link_id", None)
    return courses, diag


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
        _crawl_konan_async(
            year=year,
            max_faculties=max_faculties,
            max_pages=max_pages,
            max_details=max_details,
            delay=delay,
            dry_run=dry_run,
            existing_codes=existing_codes,
        )
    )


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
