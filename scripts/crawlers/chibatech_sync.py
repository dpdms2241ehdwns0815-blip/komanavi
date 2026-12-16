#!/usr/bin/env python3
"""
KomaNavi v14.2 — Chiba Institute of Technology (`chibatech`) Dedicated UNIPA Crawler
====================================================================================
Target: https://portal.chibatech.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006
Strategy:
  - Opens the official unauthenticated UNIPA Guest Syllabus portal (`guestlogin=Kmh006`).
  - Uses adaptive partitioning (weekday + intensive/practicum, splitting by live
    `kaikoGakki` options & `cgksSearchType0_input` whenever UNIPA hits the 1,000-row cap).
  - Paginates reliably via visible `.ui-paginator-next:not(.ui-state-disabled):visible`
    with paginator-text advance verification and fresh BrowserContext session recovery.
  - Batch-fetches 100%-full Japanese syllabi in 40-course JSF chunks.
"""

from __future__ import annotations

import os
import re
import sys
import time
from collections import deque
from typing import Any, Deque, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import install_playwright_route_guard  # noqa: E402

UNIV_ID = "chibatech"
ENGINE_NAME = "unipa_guest"
GRADE = "B"
ENTRY_URL = "https://portal.chibatech.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006"


_CHIBATECH_DEPT_HINTS: Tuple[Tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"(?:宇宙半導体|\bSS\b|宇宙|半導体)"), "宇宙半導体工学部"),
    (re.compile(r"(?:情報変革|情工|認知|高度)"), "情報変革科学部"),
    (re.compile(r"(?:未来変革|デジ|デジタル変革)"), "未来変革科学部"),
    (re.compile(r"(?:社会システム|経情|経デ|経P|マネジメント|\bPM\b|プロジェクトマネジメント|会計システム|金融)"), "社会システム科学部"),
    (re.compile(r"(?:情報科学|情報工|情報ネット|\bNS\b|情報\d年|コンピュータ工学|情報メディア)"), "情報科学部"),
    (re.compile(r"(?:創造工|建築|都市|デザイン科学|インテリア|建設|測量|土質)"), "創造工学部"),
    (re.compile(r"(?:先進工|未ロ|未来ロボ|ロボット|生命|知能メディア|微生物|生化学)"), "先進工学部"),
    (re.compile(r"(?:機械|電情|電気|電子|応化|応用化学|材料|ものづくり|量子化学)"), "工学部"),
)


def infer_chibatech_faculty(course_code: str, title: str, row_text: str = "") -> Optional[str]:
    """Infer Chiba Institute of Technology faculty from official course number & title/department tags."""
    code = (course_code or "").strip()
    prefix2 = code[:2]
    if prefix2 in ("11", "12", "13"):
        return "全学共通"
    if prefix2 == "31":
        return "教職課程"
    combined = f"{title} {row_text}"
    if prefix2.startswith("8"):
        if re.search(r"建築|都市|デザイン|創造", combined):
            return "創造工学研究科"
        if re.search(r"ロボット|生命|知能|先進", combined):
            return "先進工学研究科"
        if re.search(r"情報|ネットワーク|データ|コンピュータ", combined):
            return "情報科学研究科"
        if re.search(r"経営|マネジメント|金融|社会|会計", combined):
            return "社会システム科学研究科"
        return "工学研究科"
    matched: List[str] = []
    for pat, fac in _CHIBATECH_DEPT_HINTS:
        if pat.search(title):
            matched.append(fac)
    if matched:
        return base.merge_faculty_names(None, ",".join(matched))
    if prefix2 in ("21", "22", "23", "25", "29"):
        return "工学部"
    return None


def parse_chibatech_unipa_row(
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
    code = m_code.group(1) if m_code else link_id
    title = m_code.group(2).strip() if m_code else l_norm
    day, period = base.parse_day_period(norm)
    m_cred = re.search(r"(\d+(?:\.\d+)?)\s*単位", norm)
    credits = float(m_cred.group(1)) if m_cred else 2.0
    resolved_faculty = faculty_name or infer_chibatech_faculty(code, title, norm)
    return {
        "university_id": UNIV_ID,
        "academic_year": str(year),
        "semester": base.normalize_semester(norm),
        "course_code": code,
        "title": title,
        "faculty_name": resolved_faculty,
        "campus_name": "津田沼キャンパス" if "津田沼" in norm else "新習志野キャンパス",
        "professor_name": None,
        "day": day,
        "period": period,
        "room": "CITポータル確認",
        "credits": credits,
        "syllabus_url": ENTRY_URL,
        "raw_syllabus_text": norm,
        "_link_id": link_id,
    }


def _find_visible_paginator_next(page: Any) -> Any:
    return page.locator(".ui-paginator-next:not(.ui-state-disabled):visible").first


def _is_unipa_over_limit(body_text: str) -> bool:
    return any(tok in (body_text or "") for tok in ("1000件を超えた", "上限を超え", "絞り込んで"))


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
    from lib.public_catalogs import unipa_fetch_details_via_jsf

    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "raw_html": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}
    details_done = 0
    browser = None
    context = None

    def _is_unipa_post(response: Any) -> bool:
        return response.request.method == "POST" and response.request.resource_type in {"document", "xhr", "fetch"}

    def _new_session(br: Any) -> Tuple[Any, Any]:
        ctx = br.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
        install_playwright_route_guard(ctx)
        pg = ctx.new_page()
        pg.set_default_timeout(30000)
        return ctx, pg

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context, page = _new_session(browser)

            resp = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
            st = resp.status if resp else None
            diag["http_status"] = st
            diag["final_url"] = page.url
            diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
            diag["raw_html"] = (page.content() or "")[:20480]
            if (st and st >= 400) or "maintenance" in page.url.lower() or "サービス停止" in diag["body_snippet"]:
                diag["error"] = f"http_{st}" if st and st >= 400 else "site_maintenance_page"
                return [], diag

            page.locator("[id='funcForm:search']").wait_for(timeout=45000)

            # Discover live semester options for adaptive splitting when a slot exceeds UNIPA's 1000-row cap
            gakki_vals: List[str] = page.evaluate(
                """() => Array.from(document.querySelectorAll("select[id='funcForm:kaikoGakki_input'] option"))
                    .map(o => (o.value || '').trim()).filter(Boolean)"""
            ) or ["01", "02"]
            # Discover live jugyoKbn checkbox indices (intensive / practicum / other)
            jugyo_ids: List[int] = page.evaluate(
                """() => Array.from(document.querySelectorAll("input[id^='funcForm:jugyoKbnList:']"))
                    .map(el => {
                        const m = (el.id || '').match(/:(\\d+)$/);
                        return m ? parseInt(m[1], 10) : null;
                    }).filter(v => v !== null)"""
            ) or [5, 6]

            # Queue items: (gakki_val, slot_kind, slot_val)
            queue: Deque[Tuple[str, Optional[str], Optional[int]]] = deque()
            seen_queries: Set[Tuple[str, Optional[str], Optional[int]]] = set()
            if max_faculties == 1:
                init_slots: List[Tuple[str, Optional[str], Optional[int]]] = [("", "yobi", 0)]
            else:
                init_slots = [("", "yobi", yi) for yi in range(7)] + [("", "jugyoKbn", ji) for ji in jugyo_ids]
            for q in init_slots:
                if q not in seen_queries:
                    seen_queries.add(q)
                    queue.append(q)

            detail_cap = max_details if max_details > 0 else (12 if (dry_run and max_pages == 1) else 0)
            active_guard = base.get_active_failure_guard()
            observed_once = False
            first_query = True

            while queue:
                if detail_cap > 0 and details_done >= detail_cap:
                    break
                gakki_val, slot_kind, slot_val = queue.popleft()
                cb_id = (
                    f"funcForm:yobiList:{slot_val}"
                    if slot_kind == "yobi" and slot_val is not None
                    else (f"funcForm:jugyoKbnList:{slot_val}" if slot_kind == "jugyoKbn" and slot_val is not None else "")
                )

                search_ok = False
                hit_over_limit = False
                for attempt in range(3):
                    try:
                        if not first_query or attempt > 0:
                            if attempt > 0:
                                try:
                                    context.close()
                                except Exception:
                                    pass
                                context, page = _new_session(browser)
                            page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=45000)
                            page.locator("[id='funcForm:search']").wait_for(timeout=45000)
                        first_query = False

                        page.evaluate(
                            """([yr, gkVal, cbId]) => {
                                const inp = document.getElementById('funcForm:kaikoNendo_input');
                                if (inp) inp.value = yr;
                                // Do NOT dispatch synthetic 'change' event on PrimeFaces kaikoGakki select:
                                // it triggers a cascading AJAX POST + ui-blockui overlay that races funcForm:search.
                                const gk = document.getElementById('funcForm:kaikoGakki_input');
                                if (gk) gk.value = gkVal;
                                document.querySelectorAll("input[id^='funcForm:yobiList:'], input[id^='funcForm:jugyoKbnList:']").forEach(cb => {
                                    const want = Boolean(cbId && cb.id === cbId);
                                    if (Boolean(cb.checked) !== want) {
                                        const box = cb.closest('.ui-chkbox')?.querySelector('.ui-chkbox-box');
                                        if (box) box.click(); else cb.click();
                                    }
                                });
                            }""",
                            [str(year), gakki_val, cb_id],
                        )
                        with page.expect_response(_is_unipa_post, timeout=45000):
                            page.locator("[id='funcForm:search']").click()
                        try:
                            page.locator(
                                "a[id$=':jugyoKmkName'], .ui-paginator-current:visible, .ui-messages-warn:visible, .ui-messages-error:visible, .ui-messages-info:visible"
                            ).first.wait_for(timeout=18000)
                        except PlaywrightTimeoutError:
                            pass
                        page.wait_for_function(
                            "() => !window.PrimeFaces?.ajax?.Queue || PrimeFaces.ajax.Queue.isEmpty()",
                            timeout=25000,
                        )
                        body_txt = page.locator("body").inner_text() or ""
                        if _is_unipa_over_limit(body_txt):
                            hit_over_limit = True
                            break
                        if "通信中にエラー" in body_txt or "セッション" in body_txt:
                            raise PlaywrightError("chibatech_primefaces_comm_error")
                        if not observed_once:
                            observed_once = True
                            base.observe_list_page(
                                page.content(),
                                page.url,
                                method="POST",
                                params={"year": year, "gakki": gakki_val or "ALL", "slot": cb_id or "ALL"},
                                global_total=False,
                            )
                        search_ok = True
                        break
                    except (PlaywrightTimeoutError, PlaywrightError):
                        if attempt == 2:
                            print(f"  [CHIBATECH-WARN] slot={(gakki_val, slot_kind, slot_val)} failed after 3 attempts", flush=True)
                        else:
                            time.sleep(1.5)

                if hit_over_limit:
                    if not gakki_val:
                        for gk_sub in gakki_vals:
                            nxt_q = (gk_sub, slot_kind, slot_val)
                            if nxt_q not in seen_queries:
                                seen_queries.add(nxt_q)
                                queue.append(nxt_q)
                    continue
                if not search_ok:
                    continue

                pg_no = 1
                seen_page_sigs: Set[str] = set()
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
                    page_sig = f"{row_items[0]['id']}:{row_items[0]['link_text']}:{len(row_items)}"
                    if page_sig in seen_page_sigs:
                        break
                    seen_page_sigs.add(page_sig)
                    diag["pages_crawled"] += 1

                    pending_cit: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
                    for item in row_items:
                        parsed = parse_chibatech_unipa_row(item["row_text"], item["link_text"], item["id"], year)
                        if not parsed or parsed["course_code"] in collected:
                            continue
                        collected[parsed["course_code"]] = parsed
                        if existing_codes and parsed["course_code"] in existing_codes:
                            continue
                        if detail_cap == 0 or (details_done + len(pending_cit)) < detail_cap:
                            pending_cit.append((item, collected[parsed["course_code"]]))

                    # Batch-fetch in 40-item JSF chunks so rx-token/ViewState stay synced cleanly
                    for off in range(0, len(pending_cit), 40):
                        chunk = pending_cit[off : off + 40]
                        started_batch = time.monotonic()
                        jsf_texts = unipa_fetch_details_via_jsf(page, [it["id"] for it, _ in chunk])
                        for item, parsed_course in chunk:
                            dlg_txt = jsf_texts.get(item["id"], "")
                            if dlg_txt and len(dlg_txt.strip()) > 120:
                                base.enrich_course_with_detail_text(parsed_course, dlg_txt, detail_url=ENTRY_URL, guard=active_guard)
                                details_done += 1
                                if active_guard:
                                    active_guard.record_success()
                                base.record_detail_elapsed(started_batch)
                                started_batch = time.monotonic()
                                continue
                            started_detail = time.monotonic()
                            dialog = page.locator("[id='pkx02301:dialog']")
                            try:
                                page.locator(f"[id='{item['id']}']").click()
                                dialog.wait_for(state="visible", timeout=15000)
                                page.wait_for_function(
                                    "() => { const d = document.getElementById('pkx02301:dialog'); return d && (d.innerText || '').length > 150; }",
                                    timeout=12000,
                                )
                                dlg_txt = page.evaluate(
                                    "() => { const d = document.getElementById('pkx02301:dialog'); return d ? d.innerText : ''; }"
                                )
                                if dlg_txt and len(dlg_txt.strip()) > 120:
                                    base.enrich_course_with_detail_text(parsed_course, dlg_txt, detail_url=ENTRY_URL, guard=active_guard)
                                    details_done += 1
                                    if active_guard:
                                        active_guard.record_success()
                            except (PlaywrightTimeoutError, PlaywrightError) as exc:
                                if active_guard:
                                    active_guard.record_failure(url=page.url, exception=exc)
                            finally:
                                base.record_detail_elapsed(started_detail)
                                try:
                                    if dialog.is_visible():
                                        dialog.locator("a.ui-dialog-titlebar-close").first.click()
                                        dialog.wait_for(state="hidden", timeout=8000)
                                except Exception:
                                    pass

                    if (max_pages > 0 and pg_no >= max_pages) or (detail_cap > 0 and details_done >= detail_cap):
                        break
                    next_btn = _find_visible_paginator_next(page)
                    if next_btn.count() == 0:
                        break
                    old_pag = ""
                    pag_loc = page.locator(".ui-paginator-current:visible").first
                    if pag_loc.count() > 0:
                        try:
                            old_pag = (pag_loc.inner_text() or "").strip()
                        except Exception:
                            old_pag = ""
                    first_link_txt = row_items[0]["link_text"]
                    try:
                        with page.expect_response(_is_unipa_post, timeout=35000):
                            next_btn.click()
                        page.wait_for_function(
                            "() => !window.PrimeFaces?.ajax?.Queue || PrimeFaces.ajax.Queue.isEmpty()",
                            timeout=25000,
                        )
                        if old_pag:
                            try:
                                page.wait_for_function(
                                    "(old) => { const el = document.querySelector('.ui-paginator-current'); return el && el.textContent.trim() !== old; }",
                                    arg=old_pag,
                                    timeout=10000,
                                )
                            except PlaywrightTimeoutError:
                                pass
                        else:
                            try:
                                page.wait_for_function(
                                    "(prev) => { const a = document.querySelector(\"a[id$=':jugyoKmkName']\"); return a && (a.innerText || '').trim() !== prev; }",
                                    arg=first_link_txt,
                                    timeout=10000,
                                )
                            except PlaywrightTimeoutError:
                                pass
                    except (PlaywrightTimeoutError, PlaywrightError):
                        break
                    pg_no += 1
                    if delay > 0:
                        time.sleep(min(delay, 0.25))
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
    c = parse_chibatech_unipa_row(
        "月1 月2 11003501 英語理解基礎２ 江口 美香 2026年度 後期 1単位",
        "11003501 英語理解基礎２",
        "funcForm:table:0:jugyoKmkName",
        "2026",
    )
    assert c is not None and c["course_code"] == "11003501" and c["day"] == 0 and c["period"] == 1 and c["credits"] == 1.0
    assert _is_unipa_over_limit("検索結果が1000件を超えたため表示できません。") is True
    assert _is_unipa_over_limit("検索結果 120件") is False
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
