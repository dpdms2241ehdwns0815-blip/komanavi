#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 4] — Chiba University (`chiba`) Dedicated Crawler
======================================================================
Target: https://syllabus.gs.chiba-u.jp/
Strategy:
  - Opens syllabus SPA in Playwright to hold valid WAF/session cookies
  - Queries JSON endpoint `/api/result?NENDO=<year>&COUNT=200&SEKININBUKYOKUCD=<fac>&PAGE=<pg>&MODE=false`
  - Fetches structured detail JSON in 4-way concurrent in-page `fetch('/api/<NENDO>/<KOGI_SHOZOKUCD>/<KOGICD>/<lang>')`
    batches (zero extra page navigations) for 100%-full Japanese syllabus text
"""

from __future__ import annotations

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

UNIV_ID = "chiba"
ENGINE_NAME = "custom_js_form"
GRADE = "B"
ENTRY_URL = "https://syllabus.gs.chiba-u.jp/"
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_SKIP_KEY_SUFFIXES = ("CD", "ID", "FLG", "KBN", "NO", "SEQ", "IDX", "CODE", "KEY")


def build_chiba_detail_url(nendo: str, shozoku: str, kogicd: str, has_jp: bool = True) -> str:
    lang = "ja_JP" if has_jp else "en_US"
    return f"{ENTRY_URL}{nendo}/{shozoku}/{kogicd}/{lang}"


def build_chiba_detail_api_path(detail_url: str) -> str:
    if detail_url.startswith(ENTRY_URL):
        return "/api/" + detail_url[len(ENTRY_URL):].lstrip("/")
    return "/api/" + detail_url.lstrip("/")


def _clean_json_val(val: Any) -> str:
    if val is None or isinstance(val, bool):
        return ""
    s = str(val).strip()
    if not s or s.lower() in ("null", "none", "false", "true"):
        return ""
    if "<" in s and ">" in s:
        s = _HTML_TAG_RE.sub(" ", s)
    s = re.sub(r"[ \t\r\f\v]+", " ", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def flatten_chiba_detail_json(payload: Dict[str, Any]) -> Tuple[str, Dict[str, Any]]:
    """Flatten Chiba's `/api/{nendo}/{shozoku}/{kogicd}/{lang}` JSON into readable syllabus text + metadata."""
    data = payload.get("Data") if isinstance(payload, dict) else None
    if not isinstance(data, dict):
        data = payload if isinstance(payload, dict) else {}

    lines: List[str] = []
    seen: Set[str] = set()
    meta: Dict[str, Any] = {}

    def add_line(text: str) -> None:
        cleaned = _clean_json_val(text)
        if not cleaned or cleaned in seen:
            return
        seen.add(cleaned)
        lines.append(cleaned)

    def walk_dict(d: Dict[str, Any], allow_short: bool = False) -> None:
        for k, v in d.items():
            ku = str(k).upper()
            if ku in ("NENDO", "HAS_JP", "HAS_EN", "UPD_DATE", "INS_DATE") or ku.endswith(_SKIP_KEY_SUFFIXES):
                continue
            if isinstance(v, dict):
                walk_dict(v, allow_short=allow_short)
            elif isinstance(v, list):
                for item in v:
                    if isinstance(item, dict):
                        walk_dict(item, allow_short=True)
                    else:
                        s = _clean_json_val(item)
                        if s and (allow_short or len(s) >= 2):
                            add_line(s)
            else:
                s = _clean_json_val(v)
                if not s:
                    continue
                if ku in ("TANISU", "TANI", "CREDITS") and "credits" not in meta:
                    m = re.search(r"(\d+(?:\.\d+)?)", s)
                    if m:
                        try:
                            val_f = float(m.group(1))
                            if 0.5 <= val_f <= 20.0:
                                meta["credits"] = val_f
                        except ValueError:
                            pass
                if allow_short or len(s) >= 2:
                    add_line(s)

    syl = data.get("syllabus")
    if isinstance(syl, dict):
        walk_dict(syl)

    teachers = data.get("teacherList")
    if isinstance(teachers, list) and teachers:
        names: List[str] = []
        for t in teachers:
            if isinstance(t, dict):
                for tk in ("KYOSHOKUINNM", "SHIMEI", "NAME", "TEACHER_NAME"):
                    nm = _clean_json_val(t.get(tk))
                    if nm and nm not in names:
                        names.append(nm)
                        break
                else:
                    walk_dict(t, allow_short=True)
            else:
                nm = _clean_json_val(t)
                if nm and nm not in names:
                    names.append(nm)
        if names:
            meta["professor_name"] = " / ".join(names)[:80]
            add_line("担当教員: " + ", ".join(names))

    rooms = data.get("classRoomList")
    if isinstance(rooms, list) and rooms:
        rnames: List[str] = []
        for rm in rooms:
            if isinstance(rm, dict):
                for rk in ("KYOSHITSUNM", "ROOM_NAME", "NAME"):
                    rn = _clean_json_val(rm.get(rk))
                    if rn and rn not in rnames:
                        rnames.append(rn)
                        break
                else:
                    walk_dict(rm, allow_short=True)
            else:
                rn = _clean_json_val(rm)
                if rn and rn not in rnames:
                    rnames.append(rn)
        if rnames:
            meta["room"] = " / ".join(rnames)[:80]
            add_line("教室: " + ", ".join(rnames))

    plans = data.get("classPlanDetail")
    if isinstance(plans, list) and plans:
        add_line("【授業計画】")
        for idx, pl in enumerate(plans, 1):
            if isinstance(pl, dict):
                parts: List[str] = []
                for pk, pv in pl.items():
                    pku = str(pk).upper()
                    if pku.endswith(_SKIP_KEY_SUFFIXES):
                        continue
                    ps = _clean_json_val(pv)
                    if ps and ps not in parts:
                        parts.append(ps)
                if parts:
                    add_line(f"第{idx}回: " + " / ".join(parts))
            else:
                ps = _clean_json_val(pl)
                if ps:
                    add_line(f"第{idx}回: {ps}")

    media = data.get("mediaList")
    if isinstance(media, list) and media:
        for md in media:
            if isinstance(md, dict):
                walk_dict(md, allow_short=True)
            else:
                ms = _clean_json_val(md)
                if ms:
                    add_line(ms)

    return "\n".join(lines), meta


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
            active_guard = base.get_active_failure_guard() or FailureGuard(target_id=UNIV_ID, step="DETAIL")
            batch_size = min(6, max(1, base.resolve_detail_workers(None, univ_id=UNIV_ID)))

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

                pending_details = [c for c in fac_courses if c["course_code"] not in existing]
                if eff_details > 0:
                    remaining = max(0, eff_details - details_done)
                    pending_details = pending_details[:remaining]
                if pending_details:
                    started_details = time.monotonic()
                    for b_start in range(0, len(pending_details), batch_size):
                        batch = pending_details[b_start : b_start + batch_size]
                        if hasattr(active_guard, "wait_cooldown"):
                            active_guard.wait_cooldown()
                        paths = [build_chiba_detail_api_path(str(c["syllabus_url"])) for c in batch]
                        t_batch = time.monotonic()
                        try:
                            results = page.evaluate(
                                """async (paths) => Promise.all(paths.map(async (u) => {
                                    try {
                                        const r = await fetch(u, {headers: {'Accept': 'application/json'}});
                                        const t = await r.text();
                                        try { return {ok: r.ok, status: r.status, data: JSON.parse(t)}; }
                                        catch (e) { return {ok: false, status: r.status, raw: t.slice(0, 300)}; }
                                    } catch (e) {
                                        return {ok: false, status: 0, error: String(e)};
                                    }
                                }))""",
                                paths,
                            )
                        except (CircuitBreakerTripped, CrawlTimeoutError):
                            raise
                        except Exception as exc:
                            active_guard.record_failure(url=ENTRY_URL, exception=exc, elapsed_ms=(time.monotonic() - t_batch) * 1000.0)
                            continue
                        elapsed_ms = (time.monotonic() - t_batch) * 1000.0
                        for c, r_item in zip(batch, results or []):
                            durl = str(c["syllabus_url"])
                            if r_item and r_item.get("ok") and isinstance(r_item.get("data"), dict):
                                txt, meta = flatten_chiba_detail_json(r_item["data"])
                                if len(txt) > 120:
                                    if meta.get("room") and (not c.get("room") or "準拠" in str(c.get("room"))):
                                        c["room"] = meta["room"]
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
                                http_status=int((r_item or {}).get("status") or 0) or None,
                                final_url=durl,
                                body_excerpt=str((r_item or {}).get("raw") or (r_item or {}).get("error") or ""),
                                elapsed_ms=elapsed_ms,
                            )
                        if delay > 0 and (b_start + batch_size) < len(pending_details):
                            time.sleep(delay)
                    base.record_detail_elapsed(started_details)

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
    assert build_chiba_detail_api_path(u) == "/api/2026/401001000000000/G181701001/ja_JP"
    txt, meta = flatten_chiba_detail_json(
        {
            "Data": {
                "syllabus": {"KAIKO_KAMOKUWEBNM": "データサイエンス入門", "TANISU": "2", "GAIYO": "基礎講義と演習を行います。"},
                "teacherList": [{"KYOSHOKUINNM": "千葉 太郎"}],
                "classRoomList": [{"KYOSHITSUNM": "総合校舎A101"}],
                "classPlanDetail": [{"NAIYO": "イントロダクション"}],
            }
        }
    )
    assert "データサイエンス入門" in txt and "第1回: イントロダクション" in txt
    assert meta.get("credits") == 2.0 and meta.get("room") == "総合校舎A101" and meta.get("professor_name") == "千葉 太郎"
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
