#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 7] — Fukuoka University (`fukuoka`) Dedicated Crawler
===========================================================================
Target: https://acex.jsysneo.fukuoka-u.ac.jp/kyogaku/syllabus/syllabus/public_html/index.php
Strategy:
  - Pure HTTP POST crawler via SessionHttpEngine (zero browser needed)
  - Reads `<select name="college">` undergraduate department options (`1010`, `1020`, ...)
  - POSTs `list_public.php` per department, extracts `select_syllabus[]` values & metadata
  - POSTs `inquiry_public.php` with required hidden fields + `select_syllabus[]` for 100%-full Japanese syllabi
"""

from __future__ import annotations

import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from bs4 import BeautifulSoup  # noqa: E402
from lib.crawler_engines import SessionHttpEngine  # noqa: E402

UNIV_ID = "fukuoka"
ENGINE_NAME = "php_post_form"
GRADE = "A"
BASE_URL = "https://acex.jsysneo.fukuoka-u.ac.jp/kyogaku/syllabus/syllabus/public_html/"
ENTRY_URL = f"{BASE_URL}index.php"
LIST_URL = f"{BASE_URL}list_public.php"
DETAIL_URL = f"{BASE_URL}inquiry_public.php"


def parse_fukuoka_list_html(html: str, year: str, gakubu: str, gakka: str) -> Tuple[List[Dict[str, Any]], Dict[str, str]]:
    soup = BeautifulSoup(html, "lxml")
    hiddens = {
        inp.get("name"): (inp.get("value") or "")
        for inp in soup.find_all("input", attrs={"type": "hidden"})
        if inp.get("name")
    }
    out: List[Dict[str, Any]] = []
    for tr in soup.find_all("tr"):
        cb = tr.find("input", attrs={"name": "select_syllabus[]"})
        if not cb:
            continue
        idx_val = str(cb.get("value") or "").strip()
        if not idx_val:
            continue
        tds = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all("td")]
        fac = tds[0] if len(tds) > 0 else ""
        title = tds[1] if len(tds) > 1 else f"Course {idx_val}"
        prof = tds[3] if len(tds) > 3 and tds[3] else None
        sem_text = tds[5] if len(tds) > 5 else "前期"
        code = f"FK{gakubu}{gakka}_{idx_val}"
        out.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": base.normalize_semester(sem_text),
                "course_code": code,
                "title": title,
                "faculty_name": fac[:60] or None,
                "campus_name": "七隈キャンパス",
                "professor_name": prof,
                "day": None,
                "period": None,
                "room": "福大シラバス準拠",
                "credits": 2.0,
                "syllabus_url": f"{DETAIL_URL}#{code}",
                "raw_syllabus_text": " ".join(tds)[:300],
                "_idx_val": idx_val,
                "_hiddens": hiddens,
            }
        )
    return out, hiddens


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    eff_delay = min(delay, 0.01)
    engine = SessionHttpEngine(delay_sec=eff_delay)
    diag: Dict[str, Any] = {"http_status": None, "final_url": ENTRY_URL, "body_snippet": "", "pages_crawled": 0}
    collected: List[Dict[str, Any]] = []

    st, fu, h0, _ = engine.fetch(ENTRY_URL)
    diag.update({"http_status": st, "final_url": fu, "body_snippet": h0[:500]})
    if st >= 400:
        return [], diag

    s0 = BeautifulSoup(h0, "lxml")
    col_sel = s0.find("select", attrs={"name": "college"})
    colleges = [
        str(opt.get("value") or "")
        for opt in (col_sel.find_all("option") if col_sel else [])
        if str(opt.get("value") or "") not in ("", "0000") and len(str(opt.get("value") or "")) == 4 and not str(opt.get("value") or "").endswith("00")
    ]
    if not colleges:
        colleges = ["1010"]

    fac_targets = colleges[:max_faculties] if max_faculties > 0 else colleges
    existing = existing_codes or set()
    eff_details = max_details or (12 if (dry_run and max_pages == 1) else 0)
    details_done = 0

    def _fetch_col(col: str) -> Tuple[int, str, str, List[Dict[str, Any]]]:
        gakubu, gakka = col[:2], col[2:4]
        payload = {
            "keyword": "",
            "kamoku_name": "",
            "teacher_name": "",
            "select_gakubu": gakubu,
            "select_gakka": gakka,
            "select_kenkyu": "00",
            "select_katei": "00",
            "select_senko": "00",
            "select_kubun": "0",
        }
        lst_st, lst_fu, lst_html, _ = SessionHttpEngine(delay_sec=eff_delay).fetch(
            LIST_URL, method="POST", data=payload, list_total_is_global=False,
        )
        if lst_st >= 400:
            return lst_st, lst_fu, lst_html, []
        rows, _ = parse_fukuoka_list_html(lst_html, year, gakubu, gakka)
        return lst_st, lst_fu, lst_html, rows

    detail_targets: List[Tuple[Dict[str, Any], Dict[str, str], str]] = []
    seen_codes: Set[str] = set()
    with ThreadPoolExecutor(max_workers=min(6, len(fac_targets))) as pool:
        for lst_st, lst_fu, lst_html, rows in pool.map(_fetch_col, fac_targets):
            diag.update({"http_status": lst_st, "final_url": lst_fu, "body_snippet": lst_html[:500]})
            if not rows:
                continue
            diag["pages_crawled"] += 1
            if dry_run and max_pages == 1 and len(rows) > 30:
                rows = rows[:30]
            for r in rows:
                idx_val = r.pop("_idx_val")
                hid = r.pop("_hiddens")
                if r["course_code"] in seen_codes:
                    continue
                seen_codes.add(r["course_code"])
                collected.append(r)
                if r["course_code"] in existing:
                    continue
                if eff_details > 0 and len(detail_targets) >= eff_details:
                    continue
                detail_targets.append((r, dict(hid or {}), idx_val))

    if detail_targets:
        worker_state = threading.local()
        workers = max(12, base.resolve_detail_workers(univ_id=UNIV_ID))
        active_guard = base.get_active_failure_guard()
        if active_guard:
            active_guard.step = "DETAIL"
        started_detail = time.monotonic()

        # Group by faculty hidden-form signature so every 25-course batch shares identical hiddens
        batches: List[List[Tuple[Dict[str, Any], Dict[str, str], str]]] = []
        grouped: Dict[Tuple[Tuple[str, str], ...], List[Tuple[Dict[str, Any], Dict[str, str], str]]] = {}
        for item in detail_targets:
            sig = tuple(sorted((k, str(v)) for k, v in item[1].items() if k != "select_syllabus[]"))
            grouped.setdefault(sig, []).append(item)
        batch_size = 25
        for items in grouped.values():
            for off in range(0, len(items), batch_size):
                batches.append(items[off : off + batch_size])

        def _post_detail_items(http_engine: SessionHttpEngine, chunk: List[Tuple[Dict[str, Any], Dict[str, str], str]]) -> Tuple[Optional[int], str, Optional[Exception], float]:
            t0_req = time.monotonic()
            base_hid = chunk[0][1]
            post_items = [(k, v) for k, v in base_hid.items() if k != "select_syllabus[]"]
            post_items.extend(("select_syllabus[]", idx_v) for _, _, idx_v in chunk)
            try:
                dst, _, dhtml, _ = http_engine.fetch(DETAIL_URL, method="POST", data=post_items)
                return dst, dhtml, None, (time.monotonic() - t0_req) * 1000.0
            except Exception as exc:
                return None, "", exc, (time.monotonic() - t0_req) * 1000.0

        def _fetch_fukuoka_batch(chunk: List[Tuple[Dict[str, Any], Dict[str, str], str]]) -> List[Tuple[Dict[str, Any], Optional[int], str, Optional[Exception], float]]:
            if active_guard and hasattr(active_guard, "wait_cooldown"):
                active_guard.wait_cooldown()
            if workers > 1 and not hasattr(worker_state, "engine"):
                # Fresh independent PHP session per worker avoids server-side PHPSESSID file-lock serialization!
                worker_state.engine = SessionHttpEngine(delay_sec=eff_delay)
            http_engine = worker_state.engine if workers > 1 else engine
            dst, dhtml, exc, elapsed_ms = _post_detail_items(http_engine, chunk)
            if exc is not None or dst is None or dst >= 400:
                if len(chunk) == 1:
                    return [(chunk[0][0], dst, dhtml, exc, elapsed_ms)]
                out_single: List[Tuple[Dict[str, Any], Optional[int], str, Optional[Exception], float]] = []
                for single in chunk:
                    s_st, s_html, s_exc, s_ms = _post_detail_items(http_engine, [single])
                    out_single.append((single[0], s_st, s_html, s_exc, s_ms))
                return out_single

            blocks = [
                blk
                for blk in re.split(
                    r"(?=<table\b[^>]*syllabus_inquiry_title_table[^>]*>[\s\S]{0,400}?科目名)",
                    dhtml,
                    flags=re.I,
                )
                if "科目名" in blk and len(blk) > 200
            ]
            per_ms = elapsed_ms / max(1, len(chunk))
            if len(blocks) == len(chunk):
                return [(chunk[i][0], dst, blocks[i], None, per_ms) for i in range(len(chunk))]

            # Fallback: match by course title or retry remaining items individually
            out_matched: List[Tuple[Dict[str, Any], Optional[int], str, Optional[Exception], float]] = []
            used_blocks: Set[int] = set()
            for single in chunk:
                course = single[0]
                matched_html = ""
                for b_idx, blk in enumerate(blocks):
                    if b_idx not in used_blocks and course["title"] in blk:
                        used_blocks.add(b_idx)
                        matched_html = blk
                        break
                if matched_html:
                    out_matched.append((course, dst, matched_html, None, per_ms))
                else:
                    s_st, s_html, s_exc, s_ms = _post_detail_items(http_engine, [single])
                    out_matched.append((course, s_st, s_html, s_exc, s_ms))
            return out_matched

        pool_ctx = ThreadPoolExecutor(max_workers=min(workers, len(batches))) if workers > 1 else nullcontext()
        with pool_ctx as pool:
            batch_iter = pool.map(_fetch_fukuoka_batch, batches) if pool else map(_fetch_fukuoka_batch, batches)
            for batch_res in batch_iter:
                for course, dst, dhtml, exc, elapsed_ms in batch_res:
                    if exc is not None:
                        if active_guard:
                            active_guard.record_failure(url=course["syllabus_url"], exception=exc, elapsed_ms=elapsed_ms)
                        continue
                    if dst is not None and dst < 400:
                        txt = base.clean_html_to_text(dhtml)
                        if len(txt) >= 100:
                            base.enrich_course_with_detail_text(course, txt, detail_url=course["syllabus_url"], guard=active_guard)
                            details_done += 1
                            if active_guard:
                                active_guard.record_success()
                        elif active_guard:
                            active_guard.record_failure(
                                url=course["syllabus_url"],
                                http_status=dst,
                                body_excerpt=txt or dhtml,
                                raw_html=dhtml,
                                elapsed_ms=elapsed_ms,
                                empty_parse=True,
                            )
                    elif active_guard:
                        active_guard.record_failure(
                            url=course["syllabus_url"],
                            http_status=dst,
                            body_excerpt=dhtml,
                            raw_html=dhtml,
                            elapsed_ms=elapsed_ms,
                        )
        base.record_detail_elapsed(started_detail)

    return collected, diag


def run_self_test() -> None:
    sample = """
    <input type="hidden" name="select_gakubu" value="10">
    <table><tr>
      <td>人文学部</td><td>応用社会学</td><td>専門</td><td>平田 暢</td><td>2年</td><td>後期</td>
      <td><input type="checkbox" name="select_syllabus[]" value="0"/></td>
    </tr></table>
    """
    rows, hid = parse_fukuoka_list_html(sample, "2026", "10", "10")
    assert len(rows) == 1 and rows[0]["course_code"] == "FK1010_0" and hid["select_gakubu"] == "10"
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
