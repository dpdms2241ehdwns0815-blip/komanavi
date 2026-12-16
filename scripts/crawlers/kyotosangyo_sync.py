#!/usr/bin/env python3
"""
KomaNavi v14.0 — Kyoto Sangyo University (`kyotosangyo`) Dedicated Crawler
=============================================================================
Target: https://syllabus.kyoto-su.ac.jp/search/syllabus
Strategy:
  - Uses Kyoto Sangyo University's official JSON REST syllabus search API
    (`GET /search/syllabus` for CSRF token + session cookie, `POST /search/rest/getCount`,
    and paginated `POST /search/rest/getSearchList` at 100 items/page — pure HTTP, zero Playwright).
  - Extracts full Japanese syllabus text from official PDF detail sheets
    (`GET /pdf/{year}/{syllabusNo}`) via `pypdf` with concurrent HTTP workers.
"""

from __future__ import annotations

from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
import io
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
from bs4 import BeautifulSoup  # noqa: E402
import pypdf  # noqa: E402
import requests  # noqa: E402
from lib.crawler_engines import USER_AGENT, is_allowed_academic_url  # noqa: E402
from lib.failure_guard import CircuitBreakerTripped  # noqa: E402

UNIV_ID = "kyotosangyo"
ENGINE_NAME = "jsp_session"
GRADE = "B"
ENTRY_URL = "https://syllabus.kyoto-su.ac.jp/search/syllabus"
BASE_ORIGIN = "https://syllabus.kyoto-su.ac.jp"


def parse_kyotosangyo_results_html(
    html: str,
    year: str,
    base_url: str = ENTRY_URL,
    faculty_hint: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Legacy HTML results table parser kept for regression compatibility."""
    soup = BeautifulSoup(html, "lxml")
    out: Dict[str, Dict[str, Any]] = {}
    for a in soup.find_all("a", href=re.compile(r"/syllabus/html/\d+/|syllabus/html/\d+/", re.I)):
        href = urllib.parse.urljoin(base_url, a["href"])
        title = re.sub(r"\s+", " ", a.get_text(" ", strip=True)).strip()
        if not title:
            continue
        code_m = re.search(r"/syllabus/html/(\d+)/([^/.]+)\.html", href)
        code = f"KSU-{code_m.group(1)}-{code_m.group(2)}" if code_m else os.path.basename(href).split(".")[0].upper()[:24]
        if code in out:
            continue
        tr = a.find_parent("tr")
        row_cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")] if tr else []
        row_ctx = " ".join(row_cells) if row_cells else title
        sem_txt = row_cells[0] if len(row_cells) >= 1 else row_ctx
        sched_txt = next(
            (c for c in row_cells if re.search(r"[月火水木金土日]曜|集中", c)),
            row_cells[1] if len(row_cells) >= 2 else row_ctx,
        )
        raw_fac = faculty_hint or (row_cells[2] if len(row_cells) >= 3 else None)
        if raw_fac and re.search(r"[月火水木金土日]曜|^[0-9０-９]+限|^集中", raw_fac):
            raw_fac = None
        prof_txt = row_cells[5] if len(row_cells) >= 6 and not re.fullmatch(r"[0-9０-９]+年次", row_cells[5]) else None
        day, period = base.parse_day_period(sched_txt)
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": base.normalize_semester(sem_txt),
            "course_code": code,
            "title": title,
            "faculty_name": raw_fac,
            "campus_name": "神山キャンパス",
            "professor_name": prof_txt,
            "day": day,
            "period": period,
            "room": "京産大シラバス確認",
            "credits": 2.0,
            "syllabus_url": href,
            "raw_syllabus_text": row_ctx[:300],
        }
    return list(out.values())


def parse_kyotosangyo_api_row(row: Dict[str, Any], year: str) -> Optional[Dict[str, Any]]:
    """Convert one JSON row from `POST /search/rest/getSearchList` into KomaNavi's course dict."""
    if not isinstance(row, dict):
        return None
    sno = str(row.get("syllabusNo") or "").strip()
    title_base = re.sub(r"\s+", " ", str(row.get("kamokuMei") or "")).strip()
    if not sno or not title_base:
        return None
    cls_str = str(row.get("jugyouClass") or "").strip()
    title = f"{title_base} <{cls_str}>" if cls_str else title_base
    yr = str(row.get("rishuuNendo") or year).strip() or str(year)
    code = f"KSU-{yr}-{sno}"

    sem_raw = str(row.get("kikanMei") or "").strip()
    youbi = str(row.get("youbiMei") or "").strip()
    jigen = str(row.get("jigenMei") or "").strip()
    sched_str = f"{youbi}曜 {jigen}".strip() if (youbi and youbi not in ("集中", "その他", "不定") and "曜" not in youbi) else f"{youbi} {jigen}".strip()
    day, period = base.parse_day_period(sched_str)

    fac_raw = re.sub(r"\s+", " ", str(row.get("kaikouShozokuMei") or "")).strip()
    if fac_raw and re.search(r"[月火水木金土日]曜|^[0-9０-９]+限|^集中", fac_raw):
        fac_raw = ""

    prof1 = re.sub(r"\s+", " ", str(row.get("tantousha1") or "")).strip()
    prof2 = re.sub(r"\s+", " ", str(row.get("tantousha2") or "")).strip()
    profs = [p for p in (prof1, prof2) if p]
    prof_txt = ", ".join(profs)[:80] if profs else None

    cred_m = re.search(r"([0-9０-９]+(?:\.[0-9０-９]+)?)", str(row.get("tanisuu") or ""))
    if cred_m:
        try:
            credits_val = float(cred_m.group(1).translate(str.maketrans("０１２３４５６７８９", "0123456789")))
        except ValueError:
            credits_val = 2.0
    else:
        credits_val = 2.0

    pdf_url = f"{BASE_ORIGIN}/pdf/{yr}/{sno}"
    ctx_parts = [p for p in (sem_raw, sched_str, fac_raw, title, prof_txt or "") if p]
    return {
        "university_id": UNIV_ID,
        "academic_year": yr,
        "semester": base.normalize_semester(sem_raw or "通年"),
        "course_code": code,
        "title": title[:180],
        "faculty_name": fac_raw or None,
        "campus_name": "神山キャンパス",
        "professor_name": prof_txt,
        "day": day,
        "period": period,
        "room": "京産大シラバス確認",
        "credits": credits_val,
        "syllabus_url": pdf_url,
        "raw_syllabus_text": " ".join(ctx_parts)[:300],
    }


def _extract_pdf_text(pdf_bytes: bytes) -> str:
    reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))
    chunks: List[str] = []
    for pg in reader.pages:
        txt = pg.extract_text() or ""
        if txt.strip():
            chunks.append(txt.strip())
    return "\n".join(chunks).strip()


def _build_search_payload(year: str, page_no: int = 1, page_size: int = 100) -> Dict[str, Any]:
    return {
        "rishuuNendo": str(year),
        "englishFlg": "",
        "kensakuCd": "",
        "kamokuMei": "",
        "jugyouKeitai1": "",
        "jugyouKeitai2": "",
        "jugyouKeitai3": "",
        "jugyouKeitai4": "",
        "kougiFlg": "",
        "enshuuFlg": "",
        "jikkenFlg": "",
        "jisshuuFlg": "",
        "jugyouHouhouCds": [],
        "kyouinShimei": "",
        "kikanCd": "",
        "youbiCd": "",
        "jigenCd": "",
        "haitou": "",
        "tanisuu": "",
        "shishitsuNouryokuCds": [],
        "keyWord": "",
        "currentPageNo": int(page_no),
        "onePageSize": int(page_size),
        "sortConditionList": [],
    }


def _enrich_ksu_pdfs(
    sess: requests.Session,
    courses: List[Dict[str, Any]],
    *,
    existing_codes: Set[str],
    max_details: int,
    delay: float,
) -> int:
    targets = [c for c in courses if c.get("course_code") not in existing_codes and c.get("syllabus_url")]
    if max_details > 0:
        targets = targets[:max_details]
    if not targets:
        return 0

    guard = base.get_active_failure_guard()
    width = min(max(1, base.resolve_detail_workers(univ_id=UNIV_ID)), len(targets))
    cookies = sess.cookies.get_dict()
    headers = {"User-Agent": USER_AGENT, "Referer": ENTRY_URL}
    started = time.monotonic()
    enriched = 0
    failed = 0

    def _fetch_one(course: Dict[str, Any]) -> Tuple[int, str, str, Optional[Exception]]:
        url = str(course["syllabus_url"])
        if not is_allowed_academic_url(url):
            return 400, url, "", ValueError("Blocked non-academic URL")
        try:
            r = requests.get(url, headers=headers, cookies=cookies, timeout=25.0)
            if r.status_code >= 400:
                return r.status_code, str(r.url), "", None
            txt = _extract_pdf_text(r.content)
            return r.status_code, str(r.url), txt, None
        except Exception as exc:
            return 0, url, "", exc

    def _apply(course: Dict[str, Any], result: Tuple[int, str, str, Optional[Exception]]) -> bool:
        status, final_u, txt, exc = result
        if exc is not None:
            if guard:
                guard.record_failure(url=final_u, exception=exc)
            return False
        if status >= 400 or len(txt) < 80:
            if guard:
                guard.record_failure(url=final_u, http_status=status or None, empty_parse=(status < 400))
            return False
        base.enrich_course_with_detail_text(course, txt, detail_url=final_u)
        if guard:
            guard.record_success()
        return True

    idx = 0
    target_iter = iter(targets)
    in_flight: Dict[Any, Dict[str, Any]] = {}
    with ThreadPoolExecutor(max_workers=width) as pool:
        try:
            for _ in range(min(width, len(targets))):
                nxt = next(target_iter, None)
                if nxt is not None:
                    in_flight[pool.submit(_fetch_one, nxt)] = nxt
            while in_flight:
                done, _ = wait(in_flight.keys(), return_when=FIRST_COMPLETED)
                for fut in done:
                    course = in_flight.pop(fut)
                    res = fut.result()
                    idx += 1
                    if _apply(course, res):
                        enriched += 1
                    else:
                        failed += 1
                    if idx % 25 == 0 or idx == len(targets):
                        print(f"    [DETAIL {idx}/{len(targets)}] enriched={enriched} failed={failed}", flush=True)
                    if delay > 0 and width == 1:
                        time.sleep(delay)
                    nxt = next(target_iter, None)
                    if nxt is not None:
                        in_flight[pool.submit(_fetch_one, nxt)] = nxt
        except CircuitBreakerTripped:
            for pending in in_flight:
                pending.cancel()
            raise
    base.record_detail_elapsed(started)
    return enriched


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.3,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    _ = max_faculties
    diag: Dict[str, Any] = {
        "http_status": None,
        "final_url": ENTRY_URL,
        "body_snippet": "",
        "pages_crawled": 0,
        "verified_tier": 1,
    }
    collected: Dict[str, Dict[str, Any]] = {}
    page_size = 100

    sess = requests.Session()
    sess.headers.update({"User-Agent": USER_AGENT, "Accept-Language": "ja,en;q=0.8"})
    boot = sess.get(ENTRY_URL, timeout=25.0)
    diag["http_status"] = boot.status_code
    diag["final_url"] = str(boot.url)
    diag["body_snippet"] = boot.text[:500]
    if boot.status_code >= 400:
        diag["raw_html"] = boot.text[:16000]
        return [], diag

    m_csrf = re.search(r'<meta[^>]+name=["\']_csrf["\'][^>]+content=["\']([^"\']+)', boot.text)
    m_ctx = re.search(r'<meta[^>]+name=["\']_context["\'][^>]+content=["\']([^"\']*)', boot.text)
    token = m_csrf.group(1) if m_csrf else ""
    context = (m_ctx.group(1) if m_ctx else "/") or "/"
    if not context.endswith("/"):
        context += "/"
    api_headers = {
        "Content-Type": "application/json",
        "X-CSRF-TOKEN": token,
        "Referer": ENTRY_URL,
    }

    count_url = f"{BASE_ORIGIN}{context}search/rest/getCount"
    list_url = f"{BASE_ORIGIN}{context}search/rest/getSearchList"
    r_cnt = sess.post(count_url, headers=api_headers, json=_build_search_payload(year, 1, page_size), timeout=25.0)
    diag["http_status"] = r_cnt.status_code
    if r_cnt.status_code >= 400:
        diag["body_snippet"] = r_cnt.text[:500]
        return [], diag
    total_count = int((r_cnt.json() or {}).get("data") or 0)
    # Note: Kyoto Sangyo's `getCount` counts timetable-slot rows (e.g. 7,018 rows across
    # multi-period classes sharing the same `syllabusNo` PDF), NOT unique courses (~4,127).
    # Record it with `global_total=False` so coverage threshold isn't distorted by slot duplicates.
    base.observe_list_page(
        f"検索結果 {total_count}件",
        count_url,
        method="POST",
        params={"rishuuNendo": str(year)},
        global_total=False,
    )
    if total_count <= 0:
        return [], diag

    total_pages = (total_count + page_size - 1) // page_size
    page_cap = min(total_pages, max_pages) if max_pages > 0 else total_pages
    all_pages_completed = True

    for page_no in range(1, page_cap + 1):
        r_list = sess.post(
            list_url,
            headers=api_headers,
            json=_build_search_payload(year, page_no, page_size),
            timeout=25.0,
        )
        diag["http_status"] = r_list.status_code
        if r_list.status_code >= 400:
            diag["body_snippet"] = r_list.text[:500]
            all_pages_completed = False
            break
        items = (r_list.json() or {}).get("data") or []
        if not items:
            break
        diag["pages_crawled"] += 1
        for item in items:
            parsed = parse_kyotosangyo_api_row(item, year)
            if parsed:
                collected.setdefault(parsed["course_code"], parsed)
        if len(items) < page_size:
            break
        if delay > 0 and page_no < page_cap:
            time.sleep(min(delay, 0.3))

    if max_pages == 0 and all_pages_completed and collected:
        base.observe_list_page(
            f"検索結果 {len(collected)}件",
            list_url,
            method="POST",
            params={"rishuuNendo": str(year), "dedup": "syllabusNo"},
            global_total=True,
        )

    courses = list(collected.values())
    if courses:
        eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
        _enrich_ksu_pdfs(
            sess,
            courses,
            existing_codes=existing_codes or set(),
            max_details=eff_details,
            delay=delay,
        )
    return courses, diag


def run_self_test() -> None:
    sample = (
        '<table><tr><td>通年</td><td>月曜日 ５限</td><td>経済学部</td>'
        '<td><a href="https://syllabus.kyoto-su.ac.jp/syllabus/html/2026/606.html">演習Ⅳ</a></td>'
        '<td>4年次</td><td>八塩 裕之</td></tr></table>'
    )
    rows = parse_kyotosangyo_results_html(sample, "2026")
    assert len(rows) == 1 and rows[0]["course_code"] == "KSU-2026-606" and rows[0]["day"] == 0 and rows[0]["period"] == 5

    api_row = parse_kyotosangyo_api_row(
        {
            "rishuuNendo": "2026",
            "syllabusNo": "2189",
            "kamokuMei": "特別研究",
            "jugyouClass": "A",
            "kaikouShozokuMei": "理学部",
            "kikanMei": "通年",
            "youbiMei": "月",
            "jigenMei": "１限",
            "tanisuu": "４単位",
            "tantousha1": "岸本 真",
            "tantousha2": "",
        },
        "2026",
    )
    assert api_row is not None
    assert api_row["course_code"] == "KSU-2026-2189"
    assert api_row["faculty_name"] == "理学部"
    assert api_row["day"] == 0 and api_row["period"] == 1
    assert api_row["credits"] == 4.0
    assert api_row["syllabus_url"] == "https://syllabus.kyoto-su.ac.jp/pdf/2026/2189"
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
