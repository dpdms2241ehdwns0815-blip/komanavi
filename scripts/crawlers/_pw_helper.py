#!/usr/bin/env python3
"""
Shared Playwright Faculty-Loop Helper for KomaNavi v11 Dedicated Crawlers
=========================================================================
Handles:
  - Cookie/session-preserving Playwright navigation with SSRF route guard
  - Resource blocking (images, media, fonts)
  - Faculty <select> / weekday discovery & per-faculty search submission
  - PaginationGuard (auto to last page up to 5000p, 2x duplicate termination)
  - Individual detail page text extraction (either direct URL or click-popup)
  - Strict `finally` browser/context cleanup
"""

from __future__ import annotations

import asyncio
import hashlib
import os
import re
import subprocess
import sys
import threading
import time
import urllib.parse
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

import _base_sync as base
from lib.crawler_engines import (
    BLOCKED_RESOURCE_TYPES,
    BROWSER_USER_AGENT,
    PaginationGuard,
    SessionHttpEngine,
    install_playwright_route_guard,
    launch_chromium_safe,
    resolve_page_limit,
    run_with_transient_retry,
)
from lib.failure_guard import (
    CircuitBreakerTripped,
    FailureGuard,
    get_active_failure_guard,
)

_CHROMIUM_INSTALL_LOCK = threading.Lock()
_CHROMIUM_INSTALL_COMPLETED = False


def _is_missing_playwright_executable(exc: Exception) -> bool:
    message = str(exc).lower()
    return "executable doesn't exist" in message or "executable does not exist" in message


def _install_chromium_once() -> None:
    global _CHROMIUM_INSTALL_COMPLETED
    with _CHROMIUM_INSTALL_LOCK:
        if _CHROMIUM_INSTALL_COMPLETED:
            return
        subprocess.run(
            [sys.executable, "-m", "playwright", "install", "chromium"],
            check=True,
        )
        _CHROMIUM_INSTALL_COMPLETED = True


def _launch_chromium_with_recovery(launch_fn: Callable[..., Any], **kwargs: Any) -> Any:
    try:
        return launch_fn(**kwargs)
    except Exception as exc:
        if not _is_missing_playwright_executable(exc):
            raise
        _install_chromium_once()
        return launch_fn(**kwargs)


async def _async_launch_chromium_with_recovery(launch_fn: Callable[..., Any], **kwargs: Any) -> Any:
    try:
        return await launch_fn(**kwargs)
    except Exception as exc:
        if not _is_missing_playwright_executable(exc):
            raise
        await asyncio.to_thread(_install_chromium_once)
        return await launch_fn(**kwargs)


_EXTRACT_ROWS_JS = """() => {
    const out = [];
    for (const tr of document.querySelectorAll('table tr')) {
        const cells = Array.from(tr.querySelectorAll('th, td')).map(e => (e.innerText || '').trim());
        const links = Array.from(tr.querySelectorAll('a[href], a[onclick], button[onclick], input[onclick], [data]')).map(a => ({
            href: a.getAttribute('href') || a.getAttribute('data') || '',
            onclick: a.getAttribute('onclick') || '',
            text: (a.innerText || a.value || '').trim()
        }));
        if (cells.length >= 2) out.push({ cells, links });
    }
    return out;
}"""

_WAIT_RESULT_OR_EMPTY_JS = """(reStr) => {
    const pat = new RegExp(reStr, 'i');
    if (Array.from(document.querySelectorAll('a[href], a[onclick], button[onclick], input[onclick], [data]')).some(
        e => pat.test((e.getAttribute('href')||'') + ' ' + (e.getAttribute('onclick')||'') + ' ' + (e.getAttribute('data')||''))
    )) return true;
    const body = document.body?.innerText || '';
    return /該当.{0,12}(?:ありません|0件)|検索結果.{0,10}0|対象データはありません/.test(body);
}"""


def _normalize_raw_table_rows(
    raw_rows: List[Dict[str, Any]],
    *,
    page_url: str,
    univ_id: str,
    year: str,
    fac_label: str,
    detail_re: str,
    code_re: str,
    resolve_url_fn: Optional[Callable[[str, str, str], str]] = None,
) -> List[Dict[str, Any]]:
    detail_pat = re.compile(detail_re, re.I) if detail_re else None
    code_pat = re.compile(code_re, re.I) if code_re else None
    out: List[Dict[str, Any]] = []

    for item in raw_rows:
        non_empty = [re.sub(r"\s+", " ", c).strip() for c in item["cells"] if c and c.strip()]
        if len(non_empty) < 2:
            continue
        joined = " ".join(non_empty)
        if any(h in non_empty[0] for h in ("科目名", "授業科目", "時間割コード", "科目コード", "開講年度", "検索条件", "該当件数")):
            continue

        href, title = "", ""
        for lk in item["links"]:
            cand = lk["href"] or lk["onclick"]
            if not cand:
                continue
            if detail_pat is None or detail_pat.search(cand):
                href = cand
                if len(lk["text"]) >= 2:
                    title = lk["text"]
                break

        if detail_pat is not None and not href:
            continue

        if not title or title in ("詳細", "開く", "表示", "和文", "英文", "シラバス", "参照"):
            title = next(
                (
                    c
                    for c in non_empty
                    if len(c) >= 2
                    and c not in ("詳細", "開く", "表示", "和文", "英文", "シラバス", "参照")
                    and not re.fullmatch(r"[A-Za-z0-9\-_]{3,16}", c)
                ),
                non_empty[0],
            )
        if not title:
            continue

        detail_url = (
            resolve_url_fn(href, page_url, year)
            if resolve_url_fn
            else urllib.parse.urljoin(page_url, href) if href and not href.lower().startswith("javascript:") else page_url
        )

        code = ""
        if code_pat:
            m = code_pat.search(detail_url + " " + href)
            if m:
                code = m.group(1)
        if not code:
            code = next(
                (c for c in non_empty if re.fullmatch(r"[A-Za-z0-9\-_]{4,18}", c) and any(ch.isdigit() for ch in c)),
                "",
            )
        if not code:
            code = f"{univ_id[:4].upper()}-{hashlib.sha1(f'{title}|{detail_url}|{joined[:40]}'.encode('utf-8')).hexdigest()[:10].upper()}"

        day, period = base.parse_day_period(joined)
        out.append(
            {
                "university_id": univ_id,
                "academic_year": str(year),
                "semester": base.normalize_semester(joined),
                "course_code": code,
                "title": title[:180],
                "faculty_name": fac_label[:60] if fac_label else None,
                "campus_name": None,
                "professor_name": non_empty[2][:80] if len(non_empty) > 2 else None,
                "day": day,
                "period": period,
                "room": "公開シラバス準拠",
                "credits": 2.0,
                "syllabus_url": detail_url,
                "raw_syllabus_text": joined,
            }
        )
    return out


def extract_table_rows_with_links(
    page: Any,
    univ_id: str,
    year: str,
    fac_label: str,
    detail_re: str,
    code_re: str,
    resolve_url_fn: Optional[Callable[[str, str, str], str]] = None,
) -> List[Dict[str, Any]]:
    raw_rows = page.evaluate(_EXTRACT_ROWS_JS)
    return _normalize_raw_table_rows(
        raw_rows,
        page_url=page.url,
        univ_id=univ_id,
        year=year,
        fac_label=fac_label,
        detail_re=detail_re,
        code_re=code_re,
        resolve_url_fn=resolve_url_fn,
    )


def maximize_selects_and_set_year(page: Any, year: str, year_select: Optional[str] = None, year_val: Optional[str] = None) -> None:
    if year_select:
        try:
            loc = page.locator(year_select).first
            if loc.count() > 0:
                if year_val:
                    try:
                        loc.select_option(label=year_val)
                    except Exception:
                        loc.select_option(value=year)
                else:
                    loc.select_option(value=year)
        except Exception:
            pass
    else:
        try:
            for sel in page.locator("select").all():
                opts = [(o.get_attribute("value") or "", o.inner_text().strip()) for o in sel.locator("option").all()]
                for val, txt in opts:
                    if str(year) in txt or val == str(year):
                        sel.select_option(value=val)
                        break
        except Exception:
            pass

    # Maximize page-size select if present
    try:
        page.evaluate(
            """() => {
                for (const sel of document.querySelectorAll('select')) {
                    const key = ((sel.name || '') + ' ' + (sel.id || '')).toLowerCase();
                    if (!/count|limit|rows|size|disp|hyoji|ken|perpage|num/.test(key)) continue;
                    const opts = Array.from(sel.options).map(o => {
                        const m = (o.value || '').match(/^(\\d{2,4})$/) || (o.text || '').match(/(\\d{2,4})\\s*件/);
                        return m ? { num: parseInt(m[1], 10), val: o.value } : null;
                    }).filter(Boolean).filter(x => x.num >= 50 && x.num <= 5000);
                    if (opts.length > 0) {
                        opts.sort((a, b) => b.num - a.num);
                        sel.value = opts[0].val;
                        sel.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                }
            }"""
        )
    except Exception:
        pass


async def _crawl_targets_async_4tabs(
    *,
    univ_id: str,
    url: str,
    year: str,
    faculty_select: Optional[str],
    submit_sel: str,
    detail_re: str,
    code_re: str,
    year_select: Optional[str],
    year_val: Optional[str],
    resolve_url_fn: Optional[Callable[[str, str, str], str]],
    targets: List[Tuple[str, str]],
    page_limit: int,
    max_details: int,
    delay: float,
    existing_codes: Set[str],
    diag: Dict[str, Any],
    fg: FailureGuard,
    max_async_tabs: int = 4,
    postback_timeout_ms: int = 25000,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.async_api import async_playwright
    from lib.crawler_engines import is_allowed_academic_url

    collected: Dict[str, Dict[str, Any]] = {}
    all_cookies: List[Dict[str, Any]] = []
    browser_ua = BROWSER_USER_AGENT
    eff_http_delay = min(delay, 0.04)
    workers = max(1, min(max_async_tabs, len(targets)))
    slices = [targets[i::workers] for i in range(workers)]

    async def _worker(worker_targets: List[Tuple[str, str]], browser: Any, grab_cookies: bool) -> None:
        nonlocal all_cookies, browser_ua
        ctx = await browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})

        async def _guard_route(route: Any) -> None:
            req = route.request
            if req.resource_type in BLOCKED_RESOURCE_TYPES or (
                req.is_navigation_request() and not is_allowed_academic_url(req.url)
            ):
                await route.abort()
            else:
                await route.continue_()

        await ctx.route("**/*", _guard_route)
        pg = await ctx.new_page()
        try:
            for fac_val, fac_lbl in worker_targets:
                searched = False
                for _attempt in range(2):
                    try:
                        await pg.goto(url, wait_until="domcontentloaded", timeout=45000)
                    except Exception:
                        continue
                    try:
                        await pg.evaluate(
                            """([yr, ySel, yVal]) => {
                                if (ySel) {
                                    const s = document.querySelector(ySel);
                                    if (s) { s.value = yVal || yr; s.dispatchEvent(new Event('change', { bubbles: true })); }
                                }
                                for (const sel of document.querySelectorAll('select')) {
                                    const key = ((sel.name || '') + ' ' + (sel.id || '')).toLowerCase();
                                    if (!/count|limit|rows|size|disp|hyoji|ken|perpage|num/.test(key)) continue;
                                    const opts = Array.from(sel.options).map(o => {
                                        const m = (o.value || '').match(/^(\\d{2,4})$/) || (o.text || '').match(/(\\d{2,4})\\s*件/);
                                        return m ? { num: parseInt(m[1], 10), val: o.value } : null;
                                    }).filter(Boolean).filter(x => x.num >= 50 && x.num <= 5000);
                                    if (opts.length > 0) {
                                        opts.sort((a, b) => b.num - a.num);
                                        sel.value = opts[0].val;
                                        sel.dispatchEvent(new Event('change', { bubbles: true }));
                                    }
                                }
                            }""",
                            [str(year), year_select or "", year_val or str(year)],
                        )
                    except Exception:
                        pass

                    if faculty_select and fac_val:
                        try:
                            await pg.locator(faculty_select).first.select_option(value=fac_val)
                            try:
                                await pg.wait_for_load_state("domcontentloaded", timeout=6000)
                            except Exception:
                                pass
                        except Exception:
                            pass

                    sub = pg.locator(submit_sel)
                    try:
                        try:
                            async with pg.expect_response(
                                lambda r: r.request.method == "POST" or r.request.is_navigation_request(),
                                timeout=postback_timeout_ms,
                            ):
                                if await sub.count() > 0:
                                    await sub.first.click()
                                else:
                                    await pg.evaluate("() => { const f = document.querySelector('form'); if (f) f.submit(); }")
                        except Exception:
                            pass
                        for _wt in range(2):
                            try:
                                await pg.wait_for_load_state("load", timeout=postback_timeout_ms)
                            except Exception:
                                pass
                            try:
                                await pg.wait_for_function(_WAIT_RESULT_OR_EMPTY_JS, arg=detail_re, timeout=postback_timeout_ms)
                                searched = bool(await pg.evaluate(_WAIT_RESULT_OR_EMPTY_JS, detail_re))
                                break
                            except Exception:
                                try:
                                    await pg.wait_for_load_state("domcontentloaded", timeout=15000)
                                except Exception:
                                    pass
                        if searched:
                            break
                    except Exception:
                        continue
                if not searched:
                    continue

                guard = PaginationGuard(max_pages=page_limit)
                for pg_no in range(1, page_limit + 1):
                    try:
                        raw_rows = await pg.evaluate(_EXTRACT_ROWS_JS)
                    except Exception:
                        break
                    rows = _normalize_raw_table_rows(
                        raw_rows,
                        page_url=pg.url,
                        univ_id=univ_id,
                        year=year,
                        fac_label=fac_lbl,
                        detail_re=detail_re,
                        code_re=code_re,
                        resolve_url_fn=resolve_url_fn,
                    )
                    if not guard.should_continue([r["course_code"] for r in rows]):
                        break
                    diag["pages_crawled"] += 1
                    for r in rows:
                        if r["course_code"] not in collected:
                            collected[r["course_code"]] = r
                    nxt = pg.locator(
                        "a:has-text('次へ'), button:has-text('次へ'), a:has-text('次の'), "
                        "input[value*='次']:not([disabled]), input[name='ENext']:not([disabled]), "
                        "input[title*='次の']:not([disabled]), a:has-text('Next'), a:has-text('>')"
                    )
                    if pg_no >= page_limit or await nxt.count() == 0:
                        break
                    try:
                        await nxt.first.click()
                        try:
                            await pg.wait_for_load_state("domcontentloaded", timeout=15000)
                        except Exception:
                            pass
                        await pg.wait_for_timeout(300)
                    except Exception:
                        break

            if grab_cookies:
                all_cookies = await ctx.cookies()
                try:
                    ua = await pg.evaluate("() => navigator.userAgent")
                    if ua:
                        browser_ua = str(ua)
                except Exception:
                    pass
                try:
                    diag["body_snippet"] = (await pg.locator("body").inner_text() or "")[:500]
                except Exception:
                    pass
        finally:
            await ctx.close()

    async with async_playwright() as p:
        browser = await _async_launch_chromium_with_recovery(p.chromium.launch, headless=True)
        try:
            await asyncio.gather(*(_worker(sl, browser, idx == 0) for idx, sl in enumerate(slices) if sl))
        finally:
            await browser.close()

    courses = list(collected.values())
    if courses:
        http_engine = SessionHttpEngine(delay_sec=eff_http_delay, user_agent=browser_ua)
        if http_engine.session is not None:
            http_engine.session.headers["Referer"] = url
            base_host = urllib.parse.urlparse(url).hostname or ""
            for ck in all_cookies:
                dom = str(ck.get("domain") or "").lstrip(".")
                if not base_host or base_host.endswith(dom) or dom.endswith(base_host):
                    http_engine.session.cookies.set(ck["name"], ck["value"], domain=ck["domain"], path=ck["path"])
        base.enrich_courses_http(
            http_engine,
            courses,
            delay_sec=eff_http_delay,
            existing_codes=existing_codes,
            max_details=max_details,
            workers=max(8, base.resolve_detail_workers(univ_id=univ_id)),
            univ_id=univ_id,
            guard=fg,
        )
    return courses, diag


def _crawl_faculty_playwright_once(
    *,
    univ_id: str,
    url: str,
    year: str,
    faculty_select: Optional[str],
    skip_prefixes: Tuple[str, ...],
    submit_sel: str,
    detail_re: str,
    code_re: str,
    year_select: Optional[str] = None,
    year_val: Optional[str] = None,
    resolve_url_fn: Optional[Callable[[str, str, str], str]] = None,
    pre_hook: Optional[Callable[[Any], None]] = None,
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    existing_codes: Optional[Set[str]] = None,
    headless: bool = True,
    http_detail_fastpath: bool = False,
    max_async_tabs: int = 4,
    postback_timeout_ms: int = 25000,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.sync_api import sync_playwright

    page_limit = resolve_page_limit(max_pages)
    existing = existing_codes or set()
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": url, "body_snippet": "", "raw_html": "", "pages_crawled": 0}
    details_done = 0
    fg = get_active_failure_guard() or FailureGuard(target_id=univ_id, step="DETAIL")

    async_targets: Optional[List[Tuple[str, str]]] = None
    browser = None
    context = None
    try:
        with sync_playwright() as p:
            browser = _launch_chromium_with_recovery(
                lambda **kw: launch_chromium_safe(p, **kw), headless=headless
            )
            context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
            install_playwright_route_guard(context)
            page = context.new_page()
            nav_t0 = time.monotonic()
            resp = page.goto(url, wait_until="domcontentloaded", timeout=45000)
            nav_ms = (time.monotonic() - nav_t0) * 1000.0
            try:
                page.wait_for_load_state("networkidle", timeout=3000)
            except Exception:
                pass
            if pre_hook:
                pre_hook(page)
                page.wait_for_timeout(400)
            diag["http_status"] = resp.status if resp else None
            diag["final_url"] = page.url
            if diag["http_status"] is not None and diag["http_status"] >= 400:
                try:
                    err_html = (page.content() or "")[:20480]
                except Exception:
                    err_html = ""
                fg.step = "LIST"
                fg.record_failure(
                    url=url,
                    http_status=diag["http_status"],
                    final_url=diag["final_url"],
                    body_excerpt=err_html,
                    raw_html=err_html,
                    elapsed_ms=nav_ms,
                )

            faculties: List[Tuple[str, str]] = [("", "全学")]
            if faculty_select:
                fac_sel = page.locator(faculty_select).first
                if fac_sel.count() > 0:
                    raw_opts = [
                        (o.get_attribute("value") or "", o.inner_text().strip())
                        for o in fac_sel.locator("option").all()
                    ]
                    parsed_facs = [
                        (val, lbl)
                        for val, lbl in raw_opts
                        if lbl
                        and val != ""
                        and not any(lbl.startswith(sk) for sk in skip_prefixes if sk)
                        and not lbl.startswith("/")
                    ]
                    if parsed_facs:
                        faculties = parsed_facs

            targets = faculties if max_faculties <= 0 else faculties[:max_faculties]
            if len(targets) >= 4 and pre_hook is None and http_detail_fastpath and headless:
                async_targets = targets
                loop_targets: List[Tuple[str, str]] = []
            else:
                loop_targets = targets
            detail_page = context.new_page() if loop_targets else None
            eff_http_delay = min(delay, 0.04)

            for fac_idx, (fac_val, fac_lbl) in enumerate(loop_targets):
                for _attempt in range(2):
                    if fac_idx > 0 or _attempt > 0:
                        page.goto(url, wait_until="domcontentloaded", timeout=45000)
                        if pre_hook:
                            pre_hook(page)
                            page.wait_for_timeout(350)

                    maximize_selects_and_set_year(page, year=year, year_select=year_select, year_val=year_val)
                    if faculty_select and fac_val:
                        try:
                            page.locator(faculty_select).first.select_option(value=fac_val)
                            try:
                                page.wait_for_load_state("domcontentloaded", timeout=6000)
                            except Exception:
                                pass
                            page.wait_for_timeout(250)
                        except Exception:
                            pass

                    sub = page.locator(submit_sel)
                    try:
                        with page.expect_response(
                            lambda r: r.request.method == "POST" or r.request.is_navigation_request(),
                            timeout=postback_timeout_ms,
                        ):
                            if sub.count() > 0:
                                sub.first.click()
                            else:
                                page.evaluate("() => { const f = document.querySelector('form'); if (f) f.submit(); }")
                    except Exception:
                        pass
                    found_results = False
                    for _wt in range(2):
                        try:
                            page.wait_for_load_state("load", timeout=postback_timeout_ms)
                        except Exception:
                            pass
                        try:
                            page.wait_for_function(_WAIT_RESULT_OR_EMPTY_JS, arg=detail_re, timeout=postback_timeout_ms)
                            found_results = bool(page.evaluate(_WAIT_RESULT_OR_EMPTY_JS, detail_re))
                            break
                        except Exception:
                            try:
                                page.wait_for_load_state("domcontentloaded", timeout=15000)
                            except Exception:
                                pass
                    if found_results:
                        break

                guard = PaginationGuard(max_pages=page_limit)
                fac_courses: List[Dict[str, Any]] = []
                for pg in range(1, page_limit + 1):
                    rows = run_with_transient_retry(
                        lambda: extract_table_rows_with_links(
                            page,
                            univ_id=univ_id,
                            year=year,
                            fac_label=fac_lbl,
                            detail_re=detail_re,
                            code_re=code_re,
                            resolve_url_fn=resolve_url_fn,
                        ),
                        max_retries=1,
                        wait_sec=2.0,
                        label=f"{univ_id}_table",
                    )
                    if not guard.should_continue([r["course_code"] for r in rows]):
                        break
                    diag["pages_crawled"] += 1
                    for r in rows:
                        if r["course_code"] not in collected:
                            collected[r["course_code"]] = r
                            fac_courses.append(r)

                    nxt = page.locator(
                        "a:has-text('次へ'), button:has-text('次へ'), a:has-text('次の'), "
                        "input[value*='次']:not([disabled]), input[name='ENext']:not([disabled]), "
                        "input[title*='次の']:not([disabled]), a:has-text('Next'), a:has-text('>')"
                    )
                    if pg >= page_limit or nxt.count() == 0:
                        break
                    try:
                        nxt.first.click()
                        try:
                            page.wait_for_load_state("domcontentloaded", timeout=15000)
                        except Exception:
                            pass
                        time.sleep(max(delay, 0.8))
                        page.wait_for_timeout(1800)
                    except Exception:
                        break

                if http_detail_fastpath and fac_courses and (max_details == 0 or details_done < max_details):
                    http_engine = SessionHttpEngine(delay_sec=eff_http_delay, user_agent=BROWSER_USER_AGENT)
                    if http_engine.session is not None:
                        try:
                            ua = page.evaluate("() => navigator.userAgent")
                            if ua:
                                http_engine.session.headers["User-Agent"] = str(ua)
                        except Exception:
                            pass
                        http_engine.session.headers["Referer"] = page.url
                        base_host = urllib.parse.urlparse(url).hostname or ""
                        for ck in context.cookies():
                            dom = str(ck.get("domain") or "").lstrip(".")
                            if not base_host or base_host.endswith(dom) or dom.endswith(base_host):
                                http_engine.session.cookies.set(ck["name"], ck["value"], domain=ck["domain"], path=ck["path"])
                    remaining = max(0, max_details - details_done) if max_details > 0 else 0
                    details_done += base.enrich_courses_http(
                        http_engine,
                        fac_courses,
                        delay_sec=eff_http_delay,
                        existing_codes=existing,
                        max_details=remaining,
                        workers=max(8, base.resolve_detail_workers(univ_id=univ_id)),
                        univ_id=univ_id,
                        guard=fg,
                    )
                    continue

                for c in fac_courses:
                    if c["course_code"] in existing:
                        continue
                    if max_details > 0 and details_done >= max_details:
                        break
                    durl = str(c.get("syllabus_url") or "")
                    if not durl.startswith("http") or durl == url:
                        continue
                    fg.step = "DETAIL"
                    dt0 = time.monotonic()
                    try:
                        dresp = detail_page.goto(durl, wait_until="domcontentloaded", timeout=25000)
                        d_ms = (time.monotonic() - dt0) * 1000.0
                        detail_page.wait_for_timeout(700)
                        d_status = dresp.status if dresp else None
                        d_final = detail_page.url
                        txt = detail_page.locator("body").inner_text()
                        if (d_status is None or d_status == 200) and base._is_usable_syllabus_text(txt)[0]:
                            base.enrich_course_with_detail_text(c, txt, detail_url=d_final)
                            details_done += 1
                            fg.record_success()
                        else:
                            try:
                                d_html = (detail_page.content() or "")[:20480]
                            except Exception:
                                d_html = txt
                            fg.record_failure(
                                url=durl,
                                http_status=d_status,
                                final_url=d_final,
                                body_excerpt=txt or d_html,
                                raw_html=d_html,
                                elapsed_ms=d_ms,
                                empty_parse=(d_status == 200),
                            )
                    except CircuitBreakerTripped:
                        raise
                    except Exception as exc:
                        fg.record_failure(
                            url=durl,
                            exception=exc,
                            elapsed_ms=(time.monotonic() - dt0) * 1000.0,
                        )
                    if delay > 0:
                        time.sleep(delay)

            if async_targets is None:
                diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
                try:
                    diag["raw_html"] = (page.content() or "")[:20480]
                except Exception:
                    diag["raw_html"] = diag["body_snippet"]
    finally:
        for obj in (context, browser):
            if obj is not None:
                try:
                    obj.close()
                except Exception:
                    pass

    if async_targets is not None:
        return asyncio.run(
            _crawl_targets_async_4tabs(
                univ_id=univ_id,
                url=url,
                year=year,
                faculty_select=faculty_select,
                submit_sel=submit_sel,
                detail_re=detail_re,
                code_re=code_re,
                year_select=year_select,
                year_val=year_val,
                resolve_url_fn=resolve_url_fn,
                targets=async_targets,
                page_limit=page_limit,
                max_details=max_details,
                delay=delay,
                existing_codes=existing,
                diag=diag,
                fg=fg,
                max_async_tabs=max_async_tabs,
                postback_timeout_ms=postback_timeout_ms,
            )
        )

    return list(collected.values()), diag


def crawl_faculty_playwright(**kwargs: Any) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Run Playwright faculty crawler with 5s 1-time auto-retry on transient navigation/context errors."""
    univ_id = str(kwargs.get("univ_id") or "playwright")
    if os.environ.get("KOMANAVI_SELECTOR_OVERRIDES") == "1":
        try:
            from lib.selector_overrides import load_pw_helper_overrides
            ov = load_pw_helper_overrides(univ_id)
            if ov:
                kwargs = {**kwargs, **ov}
        except Exception:
            pass
    return run_with_transient_retry(
        lambda: _crawl_faculty_playwright_once(**kwargs),
        max_retries=1,
        wait_sec=5.0,
        label=univ_id,
    )
