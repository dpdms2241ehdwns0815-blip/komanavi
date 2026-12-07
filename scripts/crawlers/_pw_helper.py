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

import hashlib
import os
import re
import time
import urllib.parse
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

import _base_sync as base
from lib.crawler_engines import (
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


def extract_table_rows_with_links(
    page: Any,
    univ_id: str,
    year: str,
    fac_label: str,
    detail_re: str,
    code_re: str,
    resolve_url_fn: Optional[Callable[[str, str, str], str]] = None,
) -> List[Dict[str, Any]]:
    raw_rows = page.evaluate(
        """() => {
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
    )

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
            resolve_url_fn(href, page.url, year)
            if resolve_url_fn
            else urllib.parse.urljoin(page.url, href) if href and not href.lower().startswith("javascript:") else page.url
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
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    from playwright.sync_api import sync_playwright

    page_limit = resolve_page_limit(max_pages)
    existing = existing_codes or set()
    collected: Dict[str, Dict[str, Any]] = {}
    diag: Dict[str, Any] = {"http_status": None, "final_url": url, "body_snippet": "", "raw_html": "", "pages_crawled": 0}
    details_done = 0
    fg = get_active_failure_guard() or FailureGuard(target_id=univ_id, step="DETAIL")

    browser = None
    context = None
    try:
        with sync_playwright() as p:
            browser = launch_chromium_safe(p, headless=headless)
            context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
            install_playwright_route_guard(context)
            page = context.new_page()
            nav_t0 = time.monotonic()
            resp = page.goto(url, wait_until="domcontentloaded", timeout=45000)
            nav_ms = (time.monotonic() - nav_t0) * 1000.0
            page.wait_for_timeout(3000)
            if pre_hook:
                pre_hook(page)
                page.wait_for_timeout(1500)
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
            detail_page = context.new_page()

            for fac_val, fac_lbl in targets:
                if len(targets) > 1 or fac_val:
                    page.goto(url, wait_until="domcontentloaded", timeout=45000)
                    page.wait_for_timeout(2000)
                    if pre_hook:
                        pre_hook(page)
                        page.wait_for_timeout(1200)

                maximize_selects_and_set_year(page, year=year, year_select=year_select, year_val=year_val)
                if faculty_select and fac_val:
                    try:
                        page.locator(faculty_select).first.select_option(value=fac_val)
                        try:
                            page.wait_for_load_state("domcontentloaded", timeout=10000)
                        except Exception:
                            pass
                        page.wait_for_timeout(1800)
                    except Exception:
                        pass

                sub = page.locator(submit_sel)
                if sub.count() > 0:
                    sub.first.click()
                else:
                    page.evaluate("() => { const f = document.querySelector('form'); if (f) f.submit(); }")
                try:
                    page.wait_for_load_state("domcontentloaded", timeout=15000)
                except Exception:
                    pass
                page.wait_for_timeout(3500)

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
                        "input[value*='次'], a:has-text('Next'), a:has-text('>')"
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
                    http_engine = SessionHttpEngine(delay_sec=delay)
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
                        delay_sec=delay,
                        existing_codes=existing,
                        max_details=remaining,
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
