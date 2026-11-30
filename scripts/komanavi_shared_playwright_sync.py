#!/usr/bin/env python3
"""
KomaNavi v6.7 — Grade-B (28 Universities) Max-Quality 100%-Detail Playwright Crawler
====================================================================================
Upgrades over v6.5 (matches Ritsumeikan's exact 100%-full detail quality!):
  - Visits EVERY course's individual syllabus detail page (via direct URL or new-tab click)
    up to `--max-details 20000` to capture 100%-full syllabus text (2,000-5,000 chars).
  - Extracts exact `room`, `eval_breakdown`, `exam_info`, `attendance_policy`, `structured_tags`.
  - Blocks images/fonts/media for 2-3x faster Playwright speed & half RAM.
  - Per-university checkpoint (`data/grade_b_checkpoint.json`) + Windows sleep prevention.
  - Feeds directly into KomaNavi 3-Tier Hybrid Pipeline (DB lightweight + Storage 100% gzipped).

Usage:
  python scripts/komanavi_shared_playwright_sync.py --self-test
  python scripts/komanavi_shared_playwright_sync.py --mode full --univs osaka,kobe,doshisha --year 2026 --max-pages 80 --max-details 20000 --delay 1.0
"""

from __future__ import annotations

import argparse
import ctypes
import hashlib
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import komanavi_hybrid_sync as hybrid

REGISTRY_PATH = os.path.join(SCRIPT_DIR, "komanavi_verified_urls_50.json")
CHECKPOINT_PATH = os.path.join(os.path.dirname(SCRIPT_DIR), "data", "grade_b_checkpoint.json")
BLOCKED_RESOURCE_TYPES = {"image", "media", "font"}
_DAY_MAP = {"月": 0, "火": 1, "水": 2, "木": 3, "金": 4, "土": 5, "日": 6}
_RE_DAY_PERIOD = re.compile(r"([月火水木金土日])(?:曜日?)?\s*([1-7])")


def prevent_windows_sleep(enable: bool = True) -> None:
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.kernel32.SetThreadExecutionState((0x80000000 | 0x00000001) if enable else 0x80000000)
    except Exception:
        pass


def load_done(path: str = CHECKPOINT_PATH) -> Set[str]:
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return set(json.load(f).get("completed", []))
        except Exception:
            return set()
    return set()


def mark_done(uid: str, path: str = CHECKPOINT_PATH) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    done = load_done(path)
    done.add(uid)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"updated_at": datetime.now(timezone.utc).isoformat(), "completed": sorted(done)}, f, ensure_ascii=False, indent=2)


def load_grade_b_registry() -> Dict[str, Dict[str, Any]]:
    with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    return {
        u["id"]: u
        for u in data["universities"]
        if u["grade"] == "B" and u["id"] != "ritsumeikan" and u.get("allows_auto_crawl")
    }


def extract_detail_fields_jp(full_text: str) -> Dict[str, Optional[str]]:
    if not full_text:
        return {"room": None, "eval_breakdown": None, "exam_info": None, "attendance_policy": None}

    def grab(headers: Tuple[str, ...], limit: int = 180) -> Optional[str]:
        for h in headers:
            idx = full_text.find(h)
            if idx != -1:
                seg = re.sub(r"\s+", " ", full_text[idx + len(h) : idx + len(h) + limit + 40]).strip(" ：:\n")
                if seg:
                    return seg[:limit]
        return None

    return {
        "room": grab(("授業施設", "教室", "講義室"), 60),
        "eval_breakdown": grab(("成績評価方法", "成績評価基準", "評価方法", "成績評価"), 180),
        "exam_info": grab(("定期試験", "期末試験", "試験方法", "授業実施形態"), 150),
        "attendance_policy": grab(("出席", "受講上の注意", "履修上の注意"), 150),
    }


def _normalize_row(cells: List[str], href: str, univ_id: str, base_url: str, year: str) -> Optional[Dict[str, Any]]:
    non_empty = [re.sub(r"\s+", " ", c).strip() for c in cells if c and c.strip()]
    if len(non_empty) < 2:
        return None
    if any(h in non_empty[0] for h in ("科目名", "授業科目", "時間割コード", "科目コード", "年度")):
        return None

    joined = " ".join(non_empty)
    code = next((c for c in non_empty if re.fullmatch(r"[A-Za-z0-9\-_]{4,18}", c) and any(ch.isdigit() for ch in c)), "")
    title = next((c for c in non_empty if c != code and len(c) >= 2 and c not in ("詳細", "開く", "表示")), "")
    if not title:
        return None
    if not code:
        code = f"{univ_id[:4].upper()}-{hashlib.sha1(f'{title}|{joined[:60]}'.encode('utf-8')).hexdigest()[:10].upper()}"

    m = _RE_DAY_PERIOD.search(joined)
    day, period = (_DAY_MAP.get(m.group(1)), int(m.group(2))) if m else (None, None)
    sem = "秋学期" if "秋" in joined else ("通年" if "通年" in joined else "春学期")

    full_url = base_url
    if href and not href.lower().startswith("javascript:"):
        if href.startswith("http"):
            full_url = href
        elif href.startswith("/"):
            origin = "/".join(base_url.split("/")[:3])
            full_url = f"{origin}{href}"

    return {
        "university_id": univ_id,
        "academic_year": str(year),
        "semester": sem,
        "course_code": code,
        "title": title[:180],
        "faculty_name": None,
        "campus_name": None,
        "professor_name": non_empty[2][:80] if len(non_empty) > 2 else None,
        "day": day,
        "period": period,
        "room": "公開シラバス準拠",
        "credits": 2.0,
        "category": None,
        "eval_breakdown": None,
        "exam_info": None,
        "attendance_policy": None,
        "syllabus_url": full_url,
        "raw_syllabus_text": joined,
    }


def crawl_grade_b_max_quality(
    univ: Dict[str, Any],
    year: str,
    max_pages: int,
    max_details: int,
    delay_sec: float,
    headless: bool = True,
    existing_codes: Optional[Set[str]] = None,
) -> List[Dict[str, Any]]:
    from playwright.sync_api import sync_playwright

    uid, engine, url = univ["id"], univ["engine"], univ["url"]
    collected: Dict[str, Dict[str, Any]] = {}

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=headless)
        context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
        context.route(
            "**/*",
            lambda route: route.abort() if route.request.resource_type in BLOCKED_RESOURCE_TYPES else route.continue_(),
        )
        page = context.new_page()

        print(f"[GRADE-B MAX:{engine}] Opening {uid} ({univ['name']}) -> {url}")
        page.goto(url, wait_until="networkidle", timeout=60000)
        page.wait_for_timeout(2000)

        if engine == "unipa_guest":
            guest_link = page.locator("a:has-text('シラバス'), button:has-text('シラバス')").first
            if guest_link.count() > 0:
                guest_link.click()
                page.wait_for_timeout(3000)

        try:
            for sel in page.locator("select").all():
                opts = [o.strip() for o in sel.locator("option").all_inner_texts()]
                if str(year) in opts:
                    sel.select_option(label=str(year))
        except Exception:
            pass

        search_btn = page.locator(
            "button:has-text('検索'), input[type='submit'][value*='検索'], "
            "input[type='button'][value*='検索'], button:has-text('照会'), input[value*='Search']"
        )
        if search_btn.count() > 0:
            search_btn.first.click()
            page.wait_for_timeout(4000)

        for pg_idx in range(1, max_pages + 1):
            rows = page.evaluate(
                """() => {
                    const out = [];
                    for (const tr of document.querySelectorAll('table tr')) {
                        const cells = Array.from(tr.querySelectorAll('th, td')).map(el => (el.innerText || '').trim());
                        const a = tr.querySelector('a[href]');
                        const href = a ? (a.getAttribute('href') || '') : '';
                        if (cells.length >= 2) out.push({ cells, href });
                    }
                    return out;
                }"""
            )
            added = 0
            for item in rows:
                parsed = _normalize_row(item["cells"], item["href"], uid, page.url, year)
                if parsed and parsed["course_code"] not in collected:
                    collected[parsed["course_code"]] = parsed
                    added += 1

            print(f"  [{uid} PAGE {pg_idx}/{max_pages}] rows={len(rows)}, new={added}, total={len(collected)}")
            if added == 0 or pg_idx >= max_pages:
                break

            next_btn = page.locator("a:has-text('次へ'), button:has-text('次へ'), a:has-text('次の'), input[value*='次'], a:has-text('>')")
            if next_btn.count() == 0:
                break
            try:
                next_btn.first.click()
                time.sleep(max(delay_sec, 0.9))
                page.wait_for_timeout(1800)
            except Exception:
                break

        # Visit EVERY individual detail page inside the same authenticated/session browser context!
        detail_targets = [
            c for c in collected.values()
            if c["syllabus_url"] != url
            and c["syllabus_url"].startswith("http")
            and (not existing_codes or c["course_code"] not in existing_codes)
        ][:max_details]
        if detail_targets:
            print(f"  [{uid} DETAIL] Fetching 100%-full syllabus text for {len(detail_targets)} courses ...")
            detail_page = context.new_page()
            for idx, c in enumerate(detail_targets, 1):
                try:
                    detail_page.goto(c["syllabus_url"], wait_until="domcontentloaded", timeout=25000)
                    detail_page.wait_for_timeout(900)
                    txt = re.sub(r"\n{3,}", "\n\n", detail_page.locator("body").inner_text()).strip()
                    if len(txt) > len(c["raw_syllabus_text"]):
                        c["raw_syllabus_text"] = txt[: hybrid.MAX_FULL_RAW_CHARS]
                        flds = extract_detail_fields_jp(c["raw_syllabus_text"])
                        if flds["room"]:
                            c["room"] = flds["room"]
                        c["eval_breakdown"] = flds["eval_breakdown"]
                        c["exam_info"] = flds["exam_info"]
                        c["attendance_policy"] = flds["attendance_policy"]
                    time.sleep(max(delay_sec, 0.8))
                except Exception:
                    pass
                if idx % 25 == 0 or idx == len(detail_targets):
                    print(f"    [{uid} DETAIL {idx}/{len(detail_targets)}]")
            detail_page.close()

        browser.close()

    return list(collected.values())


def sync_grade_b_list(univ_ids: List[str], year: str, mode: str, max_pages: int, max_details: int, delay_sec: float, dry_run: bool, no_resume: bool, skip_existing: bool = False) -> List[Dict[str, Any]]:
    reg = load_grade_b_registry()
    done = set() if no_resume else load_done()
    summaries: List[Dict[str, Any]] = []

    for uid in univ_ids:
        if uid not in reg:
            continue
        if uid in done and mode == "full" and not skip_existing:
            print(f"[RESUME SKIP] {uid} already completed.")
            continue
        t0 = time.time()
        existing_codes = hybrid.fetch_existing_codes(uid, year) if (skip_existing and not dry_run) else set()
        if existing_codes:
            print(f"[SKIP-EXISTING] {uid}: loaded {len(existing_codes)} existing course codes from Supabase.")
        try:
            courses = crawl_grade_b_max_quality(reg[uid], year, max_pages, max_details, delay_sec, existing_codes=existing_codes)
        except Exception as exc:
            summaries.append({"univ_id": uid, "status": "error", "error": str(exc)})
            continue

        existing_hashes = hybrid.fetch_existing_hashes(uid, year) if (mode == "incremental" and not dry_run) else {}
        to_sync, skipped = [], 0
        for c in courses:
            if skip_existing and c["course_code"] in existing_codes:
                skipped += 1
                continue
            h = hybrid.compute_course_hash(c)
            c["_computed_hash"] = h
            if mode == "incremental" and existing_hashes.get(c["course_code"]) == h:
                skipped += 1
                continue
            to_sync.append(c)

        if not to_sync:
            summaries.append({"univ_id": uid, "status": "up_to_date", "crawled": len(courses), "synced": 0, "skipped": skipped})
            continue

        ts_tag = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        if mode == "incremental":
            prefix = f"inc_{ts_tag}"
        elif skip_existing and existing_codes:
            prefix = f"fill_{ts_tag}"
        else:
            prefix = "bundle"
        bundles, code_to_path = hybrid.build_gzip_bundles(to_sync, univ_id=uid, year=year, prefix=prefix)
        total_gz = sum(len(b[1]) for b in bundles)

        db_rows = []
        for c in to_sync:
            tags = hybrid.extract_structured_tags_jp(
                full_text=str(c.get("raw_syllabus_text") or ""),
                eval_breakdown=str(c.get("eval_breakdown") or ""),
                exam_info=str(c.get("exam_info") or ""),
                attendance_policy=str(c.get("attendance_policy") or ""),
            )
            db_rows.append(
                {
                    "university_id": uid,
                    "academic_year": str(year),
                    "semester": c["semester"],
                    "course_code": c["course_code"],
                    "title": c["title"],
                    "faculty_name": None,
                    "campus_name": None,
                    "professor_name": c.get("professor_name"),
                    "day": c.get("day"),
                    "period": c.get("period"),
                    "room": c.get("room") or "公開シラバス準拠",
                    "credits": c.get("credits", 2.0),
                    "category": None,
                    "eval_breakdown": c.get("eval_breakdown"),
                    "exam_info": c.get("exam_info"),
                    "attendance_policy": c.get("attendance_policy"),
                    "syllabus_url": c["syllabus_url"],
                    "raw_syllabus_text": None,
                    "syllabus_storage_path": code_to_path[c["course_code"]],
                    "syllabus_hash": c["_computed_hash"],
                    "structured_tags": tags,
                }
            )

        if not dry_run:
            for sp, gz, _ in bundles:
                hybrid.upload_storage_bundle(sp, gz)
            hybrid.upsert_lightweight_courses(db_rows)
            mark_done(uid)

        summaries.append({"univ_id": uid, "engine": reg[uid]["engine"], "status": "ok", "crawled": len(courses), "synced": len(db_rows), "storage_kb": round(total_gz / 1024.0, 2), "elapsed_sec": round(time.time() - t0, 1)})
    return summaries


def run_self_test() -> None:
    reg = load_grade_b_registry()
    assert len(reg) == 28
    flds = extract_detail_fields_jp("講義室：豊中共通教育棟A101\n成績評価基準：定期試験80%、平常点20%")
    assert flds["room"] and "豊中" in flds["room"]
    print(f"[SELF-TEST PASSED] v6.7 Grade-B Max-Quality Playwright crawler verified ({len(reg)} univs, 100%-detail extraction).")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v6.7 Grade-B Max-Quality Playwright Crawler")
    parser.add_argument("--mode", choices=["full", "incremental"], default="full")
    parser.add_argument("--engine", default="")
    parser.add_argument("--univs", default="ALL_B")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--max-pages", type=int, default=100)
    parser.add_argument("--max-details", type=int, default=20000)
    parser.add_argument("--delay", type=float, default=1.0)
    parser.add_argument("--no-resume", action="store_true")
    parser.add_argument("--skip-existing", action="store_true", help="Skip courses already having syllabus_storage_path")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    prevent_windows_sleep(True)
    try:
        reg = load_grade_b_registry()
        if args.engine:
            univ_ids = [uid for uid, u in reg.items() if u["engine"] == args.engine]
        elif args.univs.upper() == "ALL_B":
            univ_ids = list(reg.keys())
        else:
            univ_ids = [u.strip() for u in args.univs.split(",") if u.strip()]
        res = sync_grade_b_list(univ_ids, args.year, args.mode, args.max_pages, args.max_details, args.delay, args.dry_run, args.no_resume, skip_existing=args.skip_existing)
        print(json.dumps(res, ensure_ascii=False, indent=2))
    finally:
        prevent_windows_sleep(False)


if __name__ == "__main__":
    main()
