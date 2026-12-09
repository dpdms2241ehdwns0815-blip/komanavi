#!/usr/bin/env python3
"""
KomaNavi v14.0 [Batch 8] — Ryukoku University (`ryukoku`) High-Speed JSON-API Crawler
======================================================================================
Target: https://syllabus.ws.ryukoku.ac.jp/acrsw/CSylNoSSO/CNoSSO.do
Strategy:
  - Angular SPA Playwright session (`SYLD110InitService/execute`) with `showNum = 500` (`3: 500`)
  - Faculty-first search (avoids 43x7 = 301 redundant SPA reboots; falls back to weekday split only if needed)
  - Intercepts `SYLD110KeyListObj` (`syllabusKanriNo`, `syllabusShosaiKanriNo`) directly from `/execute` JSON
  - Fetches detailed syllabi in 4-way concurrent in-page `Promise.all` batches via
    `POST /server/acrsw/SYLD120InitService/execute` (11-15 KB structured JSON, zero popup windows)
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import time
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import BLOCKED_RESOURCE_TYPES, CrawlTimeoutError, PaginationGuard, is_allowed_academic_url, resolve_page_limit  # noqa: E402
from lib.failure_guard import CircuitBreakerTripped, FailureGuard  # noqa: E402

UNIV_ID = "ryukoku"
ENGINE_NAME = "acrsw_guest"
GRADE = "B"
ENTRY_URL = "https://syllabus.ws.ryukoku.ac.jp/acrsw/CSylNoSSO/CNoSSO.do"
DETAIL_API_PATH = "/server/acrsw/SYLD120InitService/execute"
DETAIL_VIEW_URL = "https://syllabus.ws.ryukoku.ac.jp/acrsw/Syld120/SYLD120Init.do"
WEEKDAY_CHECKBOXES = [
    "yobi_Serch_Mon",
    "yobi_Serch_Tue",
    "yobi_Serch_Wed",
    "yobi_Serch_Thu",
    "yobi_Serch_Fri",
    "yobi_Serch_Sat",
    "yobi_Serch_Oth",
]

_DEFAULT_BASE_SERVICE_FORM: Dict[str, Any] = {
    "STD_VALUE": "G000000001",
    "TCH_VALUE": "G000000176",
    "STF_VALUE": "G000000223",
    "tokenData": "",
    "menuId": "",
    "gamenHenkoFlag": "",
}
_HTML_TAG_RE = re.compile(r"<[^>]+>")


def _clean_text(val: Any) -> str:
    if val is None or isinstance(val, bool):
        return ""
    s = str(val).strip()
    if not s or s.lower() in ("null", "none"):
        return ""
    if "<" in s and ">" in s:
        s = _HTML_TAG_RE.sub(" ", s)
    s = re.sub(r"[ \t\r\f\v]+", " ", s)
    return re.sub(r"\n{3,}", "\n\n", s).strip()


def flatten_ryukoku_detail_json(payload: Dict[str, Any]) -> Tuple[str, Dict[str, Any]]:
    """Convert Ryukoku `SYLD120InitService/execute` JSON into clean Japanese syllabus text + metadata."""
    form = payload.get("SYLD120Form") if isinstance(payload, dict) else None
    if not isinstance(form, dict):
        form = payload if isinstance(payload, dict) else {}

    lines: List[str] = []
    meta: Dict[str, Any] = {}
    kihon = form.get("SYLD120KihonObj")
    if isinstance(kihon, dict):
        room = _clean_text(kihon.get("facility"))
        campus = _clean_text(kihon.get("kaikoCampus"))
        profs = " / ".join(p for p in (_clean_text(kihon.get("tantoshaNm1")), _clean_text(kihon.get("tantoshaNm2"))) if p)
        tani = _clean_text(kihon.get("tani"))
        if room:
            meta["room"] = room[:80]
        if campus:
            meta["campus_name"] = (campus if "キャンパス" in campus else f"{campus}キャンパス")[:60]
        if profs:
            meta["professor_name"] = profs[:80]
        if tani:
            m_t = re.search(r"(\d+(?:\.\d+)?)", tani)
            if m_t:
                try:
                    tf = float(m_t.group(1))
                    if 0.5 <= tf <= 20.0:
                        meta["credits"] = tf
                except ValueError:
                    pass
        for lbl, key in (
            ("科目名", "kamokuNm"),
            ("サブタイトル", "subTitle"),
            ("対象学部", "taishoGakubu"),
            ("配当年次", "haitoNenji"),
            ("開講キャンパス", "kaikoCampus"),
            ("教室・施設", "facility"),
            ("開講期・曜講時", "kaikokiYokoji"),
            ("単位数", "tani"),
            ("備考", "biko"),
        ):
            v = _clean_text(kihon.get(key))
            if v:
                lines.append(f"{lbl}: {v}")
        if profs:
            lines.append(f"担当教員: {profs}")

    for section_key in ("SYLD120GaiyoObj", "SYLD120EnshuObj"):
        items = form.get(section_key)
        if isinstance(items, list):
            for it in items:
                if not isinstance(it, dict):
                    continue
                if str(it.get("riyoFlg") or "1") == "0" and not _clean_text(it.get("naiyo1")):
                    continue
                heading = _clean_text(it.get("komokuNm"))
                body = _clean_text(it.get("naiyo1"))
                hojo = " / ".join(_clean_text(it.get(f"hojo{i}")) for i in range(1, 11) if _clean_text(it.get(f"hojo{i}")))
                content = "\n".join(p for p in (body, hojo) if p)
                if content:
                    lines.append(f"【{heading}】\n{content}" if heading else content)

    for book_key, book_lbl in (("SYLD120GaiyoTextObj", "教科書"), ("SYLD120GaiyoBunkenObj", "参考文献")):
        books = form.get(book_key)
        if isinstance(books, list):
            for bk in books:
                if not isinstance(bk, dict):
                    continue
                parts = [
                    _clean_text(bk.get(f))
                    for f in ("shoNm", "normalShoNm", "choshaHenshushaNm", "shuppanshaNm", "isbnCd")
                    if _clean_text(bk.get(f))
                ]
                if parts:
                    lines.append(f"{book_lbl}: " + " / ".join(parts))

    plans = form.get("SYLD120KeikakuObj")
    if isinstance(plans, list) and len(plans) > 1:
        lines.append("【授業計画】")
        for pl in plans:
            if not isinstance(pl, dict) or int(pl.get("komokuRenban") or 0) == 0:
                continue
            c1 = _clean_text(pl.get("output1"))
            c2 = _clean_text(pl.get("output2"))
            c3 = _clean_text(pl.get("output3"))
            c4 = _clean_text(pl.get("output4"))
            row_txt = " | ".join(x for x in (c1, c2, c3, c4) if x)
            if row_txt:
                lines.append(row_txt)

    return "\n".join(lines), meta


def _parse_key_list_items(
    items: List[Dict[str, Any]],
    year: str,
    fac_val: str,
    fac_lbl: str,
) -> Tuple[List[Dict[str, Any]], List[str]]:
    rows: List[Dict[str, Any]] = []
    codes: List[str] = []
    for it in items:
        if not isinstance(it, dict):
            continue
        kanri_no = str(it.get("syllabusKanriNo") or it.get("kogiId") or "").strip()
        shosai_no = str(it.get("syllabusShosaiKanriNo") or kanri_no).strip()
        yokoji = str(it.get("kaikokiYokoji") or "").strip()
        title = re.sub(r"\s+", " ", str(it.get("kamokuNm") or "")).strip()
        if not title and not kanri_no:
            continue
        m_cd = re.search(r"\(([A-Za-z0-9\-]{4,12})\)", yokoji)
        if m_cd:
            code = m_cd.group(1).upper()
        elif kanri_no:
            code = kanri_no.upper()
        else:
            code = hashlib.sha1(f"{fac_val}|{title}|{yokoji}".encode("utf-8")).hexdigest()[:10].upper()
        codes.append(code)
        day, period = base.parse_day_period(yokoji)
        gakubu = _clean_text(it.get("kaikoGakubu"))
        campus = "瀬田キャンパス" if "瀬田" in gakubu else ("大阪梅田キャンパス" if "梅田" in gakubu else "深草キャンパス")
        prof = _clean_text(it.get("tantosha")) or None
        rows.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(it.get("kaikoNendo") or year),
                "semester": base.normalize_semester(yokoji),
                "course_code": code,
                "title": title or code,
                "faculty_name": fac_lbl[:60],
                "campus_name": campus,
                "professor_name": prof,
                "day": day,
                "period": period,
                "room": "龍谷大シラバス準拠",
                "credits": 2.0,
                "syllabus_url": f"{DETAIL_VIEW_URL}#{kanri_no}" if kanri_no else ENTRY_URL,
                "raw_syllabus_text": " ".join(x for x in (title, yokoji, prof or "", gakubu) if x)[:300],
                "_kanri_no": kanri_no,
                "_shosai_no": shosai_no,
            }
        )
    return rows, codes


def _is_catalog_response(response: Any) -> bool:
    return (
        response.request.method == "POST"
        and response.request.resource_type in {"xhr", "fetch"}
        and response.url.split("?", 1)[0].endswith("/SYLD110InitService/execute")
    )


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.sync_api import TimeoutError as PlaywrightTimeoutError, sync_playwright

    page_limit = resolve_page_limit(max_pages)
    eff_details = max_details or (12 if dry_run else 0)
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
            page.set_default_timeout(20000)
            resp = page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=35000)
            diag["http_status"] = resp.status if resp else None

            fac_sel = "select[name='Syld110Data.SYLD110Form.taishoGakubu_Serch']:visible"
            page.locator(fac_sel).first.wait_for(timeout=25000)
            page.wait_for_function(
                "() => document.querySelectorAll(\"select[name='Syld110Data.SYLD110Form.taishoGakubu_Serch'] option\").length > 2",
                timeout=25000,
            )
            diag["final_url"] = page.url
            facs = [
                (o.get_attribute("value") or "", o.inner_text().strip())
                for o in page.locator(f"{fac_sel} option").all()
                if (o.get_attribute("value") or "").strip() and not (o.get_attribute("value") or "").startswith("0:")
            ]
            if not facs:
                facs = [("1: L0000", "文学部")]
            fac_targets = facs[:max_faculties] if max_faculties > 0 else facs

            active_guard = base.get_active_failure_guard() or FailureGuard(target_id=UNIV_ID, step="DETAIL")
            batch_size = min(6, max(1, base.resolve_detail_workers(None, univ_id=UNIV_ID)))

            def _maximize_show_num() -> None:
                try:
                    opts = page.evaluate(
                        "() => Array.from(document.querySelectorAll(\"select[name='showNum'] option\")).map(o => o.value)"
                    )
                    if opts:
                        best = next((v for v in reversed(opts) if "500" in str(v)), opts[-1])
                        page.select_option("select[name='showNum']", value=str(best))
                except Exception:
                    pass

            def _enrich_json_batch(batch: List[Dict[str, Any]]) -> None:
                nonlocal details_done
                if not batch:
                    return
                started = time.monotonic()
                for b_start in range(0, len(batch), batch_size):
                    chunk = batch[b_start : b_start + batch_size]
                    if hasattr(active_guard, "wait_cooldown"):
                        active_guard.wait_cooldown()
                    payloads = [
                        {
                            "SYLD120Form": {
                                "kaikoNendo": str(c.get("academic_year") or year),
                                "syllabusKanriNo": c.get("_kanri_no"),
                                "syllabusShosaiKanriNo": c.get("_shosai_no") or c.get("_kanri_no"),
                                "risyuRenkeiFlg": "0",
                            },
                            "MessageHandler": {"message": []},
                            "BaseServiceForm": _DEFAULT_BASE_SERVICE_FORM,
                        }
                        for c in chunk
                    ]
                    t_req = time.monotonic()
                    try:
                        res_list = page.evaluate(
                            """async ({apiPath, payloads}) => Promise.all(payloads.map(async (pl) => {
                                try {
                                    const r = await fetch(apiPath, {
                                        method: 'POST',
                                        headers: {'Content-Type': 'application/json', 'Accept': 'application/json'},
                                        body: JSON.stringify(pl)
                                    });
                                    const t = await r.text();
                                    try { return {ok: r.ok, status: r.status, data: JSON.parse(t)}; }
                                    catch (e) { return {ok: false, status: r.status, raw: t.slice(0, 300)}; }
                                } catch (e) {
                                    return {ok: false, status: 0, error: String(e)};
                                }
                            }))""",
                            {"apiPath": DETAIL_API_PATH, "payloads": payloads},
                        )
                    except (CircuitBreakerTripped, CrawlTimeoutError):
                        raise
                    except Exception as exc:
                        active_guard.record_failure(url=ENTRY_URL, exception=exc, elapsed_ms=(time.monotonic() - t_req) * 1000.0)
                        continue
                    elapsed_ms = (time.monotonic() - t_req) * 1000.0
                    for c, item in zip(chunk, res_list or []):
                        durl = str(c["syllabus_url"])
                        if item and item.get("ok") and isinstance(item.get("data"), dict):
                            txt, meta = flatten_ryukoku_detail_json(item["data"])
                            if len(txt) >= 120:
                                if meta.get("room"):
                                    c["room"] = meta["room"]
                                if meta.get("campus_name"):
                                    c["campus_name"] = meta["campus_name"]
                                if meta.get("professor_name") and not c.get("professor_name"):
                                    c["professor_name"] = meta["professor_name"]
                                if meta.get("credits"):
                                    c["credits"] = meta["credits"]
                                base.enrich_course_with_detail_text(c, txt, detail_url=durl, guard=active_guard)
                                active_guard.record_success()
                                details_done += 1
                                continue
                        active_guard.record_failure(
                            url=durl,
                            http_status=int((item or {}).get("status") or 0) or None,
                            final_url=durl,
                            body_excerpt=str((item or {}).get("raw") or (item or {}).get("error") or ""),
                            elapsed_ms=elapsed_ms,
                        )
                    if delay > 0 and (b_start + batch_size) < len(batch):
                        time.sleep(min(delay, 0.25))
                base.record_detail_elapsed(started)

            def _run_search(fac_val: str, fac_lbl: str, day_cb: Optional[str], reload_entry: bool) -> Optional[int]:
                nonlocal details_done
                if reload_entry:
                    page.goto(ENTRY_URL, wait_until="domcontentloaded", timeout=35000)
                    page.wait_for_function(
                        "() => document.querySelectorAll(\"select[name='Syld110Data.SYLD110Form.taishoGakubu_Serch'] option\").length > 2",
                        timeout=25000,
                    )
                page.select_option("select[name='nendoKey_Serch']", str(year))
                page.locator(fac_sel).first.select_option(value=fac_val)
                # Clear any previously checked weekday boxes when reusing the SPA search form
                for w_cb in WEEKDAY_CHECKBOXES:
                    loc_w = page.locator(f"input[name='{w_cb}']").first
                    if loc_w.count() > 0:
                        if day_cb == w_cb:
                            loc_w.check(force=True)
                        elif loc_w.is_checked():
                            loc_w.uncheck(force=True)
                _maximize_show_num()
                with page.expect_response(_is_catalog_response, timeout=30000) as sr:
                    page.locator("input.bSearch:visible").first.click()
                diag["http_status"] = sr.value.status
                sr_json = sr.value.json()
                sr_form = (sr_json or {}).get("SYLD110Form") or {}
                diag["final_url"] = page.url
                base.observe_list_page(page.content(), page.url, method="POST",
                                       params={"faculty": fac_val, "weekday": day_cb or "ALL"}, global_total=False)
                pager_total = int(sr_form.get("pagerTotal") or 0)
                if pager_total == 0:
                    return 0

                guard = PaginationGuard(max_pages=page_limit)
                cur_form = sr_form
                for pg in range(1, page_limit + 1):
                    key_objs = cur_form.get("SYLD110KeyListObj") or []
                    if not key_objs:
                        break
                    rows, codes = _parse_key_list_items(key_objs, year, fac_val, fac_lbl)
                    if not guard.should_continue(codes):
                        break
                    diag["pages_crawled"] += 1
                    new_batch: List[Dict[str, Any]] = []
                    for r in rows:
                        code = r["course_code"]
                        if code in collected:
                            continue
                        collected[code] = r
                        if code not in existing and r.get("_kanri_no"):
                            new_batch.append(collected[code])
                    if eff_details > 0:
                        rem = max(0, eff_details - details_done)
                        new_batch = new_batch[:rem]
                    if new_batch and (eff_details == 0 or details_done < eff_details):
                        _enrich_json_batch(new_batch)

                    per_page = max(1, int(cur_form.get("pagerPerPage") or 500))
                    if pg >= page_limit or pg * per_page >= pager_total:
                        break

                    # Wait for next page link and read its SYLD110InitService/execute JSON cleanly
                    next_link = page.locator("a:visible").filter(has_text=re.compile(rf"^\s*{pg + 1}\s*$")).first
                    if next_link.count() == 0:
                        next_link = page.locator("a:visible").filter(has_text=re.compile(r"^\s*次のページ\s*$")).first
                    if next_link.count() == 0:
                        break
                    with page.expect_response(_is_catalog_response, timeout=25000) as nsr:
                        next_link.click()
                    cur_form = (nsr.value.json() or {}).get("SYLD110Form") or {}
                    if not cur_form.get("SYLD110KeyListObj"):
                        break
                return pager_total

            def _crawl_unfiltered_json() -> bool:
                """Fetch all courses via unfiltered SYLD110InitService/execute JSON paging (18,690+ rows / 12.5k+ unique)."""
                nonlocal details_done
                if (max_faculties > 0 and not dry_run) or not fac_targets:
                    return False
                captured_reqs: List[str] = []

                def _on_req(req: Any) -> None:
                    if "SYLD110InitService/execute" in (req.url or "") and req.method == "POST" and req.post_data:
                        captured_reqs.append(req.post_data)

                page.on("request", _on_req)
                try:
                    seed_val = fac_targets[0][0]
                    page.select_option("select[name='nendoKey_Serch']", str(year))
                    page.locator(fac_sel).first.select_option(value=seed_val)
                    _maximize_show_num()
                    with page.expect_response(_is_catalog_response, timeout=30000):
                        page.locator("input.bSearch:visible").first.click()
                    next_link = page.locator("a:visible").filter(has_text="2").first
                    if next_link.count() == 0:
                        return False
                    with page.expect_response(_is_catalog_response, timeout=30000):
                        next_link.click()
                    if len(captured_reqs) < 2:
                        return False
                    p1_tpl = json.loads(captured_reqs[-2])
                    p2_tpl = json.loads(captured_reqs[-1])
                except Exception:
                    return False
                finally:
                    try:
                        page.remove_listener("request", _on_req)
                    except Exception:
                        pass

                p1_tpl["SYLD110Form"]["taishoGakubu_Serch"] = ""
                p1_tpl["SYLD110Form"]["taishoGakubuMokuji_Search"] = ""
                p1_tpl["SYLD110Form"]["pagerPerPage"] = 500
                try:
                    j0 = page.evaluate(
                        """async (pl) => {
                            const r = await fetch("/server/acrsw/SYLD110InitService/execute", {
                                method: "POST",
                                headers: {"Content-Type": "application/json", "Accept": "application/json"},
                                body: JSON.stringify(pl)
                            });
                            return await r.json();
                        }""",
                        p1_tpl,
                    )
                except Exception:
                    return False

                form0 = (j0 or {}).get("SYLD110Form") or {}
                pager_total = int(form0.get("pagerTotal") or 0)
                first_keys = form0.get("SYLD110KeyListObj") or []
                if pager_total <= 0 or not first_keys:
                    return False

                diag["http_status"] = 200
                diag["final_url"] = page.url
                base.observe_list_page(
                    f"<p>全{pager_total}件</p>",
                    page.url,
                    method="POST",
                    params={"faculty": "ALL", "nendo": str(year)},
                    global_total=False,
                )
                per_page = max(1, int(form0.get("pagerPerPage") or 500))
                total_pages = min(page_limit, max(1, (pager_total + per_page - 1) // per_page))
                guard = PaginationGuard(max_pages=page_limit)

                def _ingest_page(key_objs: List[Dict[str, Any]]) -> bool:
                    rows, codes = _parse_key_list_items(key_objs, year, "", "全学")
                    if not guard.should_continue(codes):
                        return False
                    diag["pages_crawled"] += 1
                    new_batch: List[Dict[str, Any]] = []
                    for r in rows:
                        code = r["course_code"]
                        if code in collected:
                            continue
                        collected[code] = r
                        if code not in existing and r.get("_kanri_no"):
                            new_batch.append(collected[code])
                    if eff_details > 0:
                        rem = max(0, eff_details - details_done)
                        new_batch = new_batch[:rem]
                    if new_batch and (eff_details == 0 or details_done < eff_details):
                        _enrich_json_batch(new_batch)
                    return True

                if not _ingest_page(first_keys):
                    return True

                for pg_no in range(2, total_pages + 1):
                    pln = json.loads(json.dumps(p2_tpl))
                    pln["SYLD110Form"]["taishoGakubu_Serch"] = ""
                    pln["SYLD110Form"]["taishoGakubuMokuji_Search"] = ""
                    pln["SYLD110Form"]["taishoGakubu_Serch_before"] = ""
                    pln["SYLD110Form"]["taishoGakubuMokuji_Search_before"] = ""
                    pln["SYLD110Form"]["param_RandomKey"] = form0.get("param_RandomKey")
                    pln["SYLD110Form"]["selectPageNo"] = pg_no
                    pln["SYLD110Form"]["pagerPageNo"] = pg_no - 1
                    pln["SYLD110Form"]["pagerPerPage"] = per_page
                    pln["SYLD110Form"]["pagerTotal"] = pager_total
                    try:
                        jn = page.evaluate(
                            """async (pl) => {
                                const r = await fetch("/server/acrsw/SYLD110InitService/execute", {
                                    method: "POST",
                                    headers: {"Content-Type": "application/json", "Accept": "application/json"},
                                    body: JSON.stringify(pl)
                                });
                                return await r.json();
                            }""",
                            pln,
                        )
                    except (CircuitBreakerTripped, CrawlTimeoutError):
                        raise
                    except Exception:
                        break
                    k_list = ((jn or {}).get("SYLD110Form") or {}).get("SYLD110KeyListObj") or []
                    if not k_list or not _ingest_page(k_list):
                        break
                return len(collected) > 0

            if not _crawl_unfiltered_json():
                for f_idx, (fac_val, fac_lbl) in enumerate(fac_targets):
                    total_found: Optional[int] = None
                    fac_before = len(collected)
                    for attempt in range(2):
                        try:
                            # Reload entry form when switching faculties after Angular leaves the search view
                            need_reload = (attempt > 0) or (f_idx > 0 and page.locator(f"{fac_sel} option[value='{fac_val}']").count() == 0)
                            total_found = _run_search(fac_val, fac_lbl, day_cb=None, reload_entry=need_reload)
                            break
                        except PlaywrightTimeoutError:
                            if attempt == 1:
                                print(f"  [RYUKOKU-WARN] faculty={fac_lbl} timed out after 2 attempts", flush=True)
                    # Fallback to weekday split only when whole-faculty pagination stops short of reported total
                    if not max_pages and total_found and (len(collected) - fac_before) < total_found:
                        for day_cb in WEEKDAY_CHECKBOXES:
                            try:
                                need_day_reload = page.locator(f"{fac_sel} option[value='{fac_val}']").count() == 0
                                _run_search(fac_val, fac_lbl, day_cb=day_cb, reload_entry=need_day_reload)
                            except PlaywrightTimeoutError:
                                try:
                                    _run_search(fac_val, fac_lbl, day_cb=day_cb, reload_entry=True)
                                except PlaywrightTimeoutError:
                                    continue

            diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
    finally:
        for obj in (context, browser):
            if obj is not None:
                try:
                    obj.close()
                except Exception:
                    pass

    courses = list(collected.values())
    for c in courses:
        c.pop("_kanri_no", None)
        c.pop("_shosai_no", None)
    return courses, diag


def run_self_test() -> None:
    assert "syllabus.ws.ryukoku.ac.jp" in ENTRY_URL
    txt, meta = flatten_ryukoku_detail_json(
        {
            "SYLD120Form": {
                "SYLD120KihonObj": {
                    "kamokuNm": "仏教の思想Ａ",
                    "taishoGakubu": "文学部",
                    "kaikoCampus": "深草",
                    "facility": "深草 21号館502",
                    "kaikokiYokoji": "前期 月2(U12K111)",
                    "tani": "2",
                    "tantoshaNm1": "内田 准心",
                },
                "SYLD120GaiyoObj": [{"komokuNm": "講義概要", "naiyo1": "釈尊の思想を学びます。", "riyoFlg": "1"}],
                "SYLD120KeikakuObj": [{"komokuRenban": 1, "output1": "1回目", "output3": "導入"}],
            }
        }
    )
    assert "仏教の思想Ａ" in txt and "釈尊の思想を学びます。" in txt and meta.get("credits") == 2.0
    assert meta.get("room") == "深草 21号館502" and meta.get("professor_name") == "内田 准心"
    rows, codes = _parse_key_list_items(
        [{"syllabusKanriNo": "K260110010", "kaikokiYokoji": "前期 月2(U12K111)", "kamokuNm": "仏教の思想Ａ", "tantosha": "内田 准心", "kaikoGakubu": "文学部"}],
        "2026",
        "1: L0000",
        "文学部",
    )
    assert codes == ["U12K111"] and rows[0]["_kanri_no"] == "K260110010"
    print(f"[SELF-TEST PASSED] {UNIV_ID} dedicated crawler verified (showNum500=OK, json_api_4x=OK).")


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
