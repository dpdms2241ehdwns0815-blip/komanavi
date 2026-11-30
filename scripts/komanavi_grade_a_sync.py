#!/usr/bin/env python3
"""
KomaNavi v6.7 — Grade-A (17 Universities) Max-Quality 100%-Detail Hybrid Crawler
================================================================================
Upgrades over v6.5:
  - Default `--max-details 20000` (100% full detail text for EVERY course, matching Ritsumeikan quality!)
  - Extracts `room`, `eval_breakdown`, `exam_info`, `attendance_policy`, and `structured_tags` from full text.
  - Per-university checkpoint (`data/grade_a_checkpoint.json`) + Windows sleep prevention.
  - Feeds directly into KomaNavi 3-Tier Hybrid Pipeline (DB lightweight + Storage 100% gzipped).

Usage:
  python scripts/komanavi_grade_a_sync.py --self-test
  python scripts/komanavi_grade_a_sync.py --mode full --univs ALL_A --year 2026 --max-pages 150 --max-details 20000 --delay 1.0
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
import urllib.parse
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import komanavi_hybrid_sync as hybrid

REGISTRY_PATH = os.path.join(SCRIPT_DIR, "komanavi_verified_urls_50.json")
CHECKPOINT_PATH = os.path.join(os.path.dirname(SCRIPT_DIR), "data", "grade_a_checkpoint.json")
USER_AGENT = "KomaNaviBot/6.7 (+https://komanavi.jp; polite academic syllabus indexer)"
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


def load_grade_a_registry() -> Dict[str, Dict[str, Any]]:
    with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    return {u["id"]: u for u in data["universities"] if u["grade"] == "A" and u.get("allows_auto_crawl")}


def parse_day_period(text: str):
    m = _RE_DAY_PERIOD.search(text or "")
    if m:
        return _DAY_MAP.get(m.group(1)), int(m.group(2))
    if any(k in (text or "") for k in ("集中", "オンデマンド", "随時")):
        return 6, 0
    return None, None


def normalize_semester(text: str) -> str:
    t = text or ""
    for key, val in [
        ("春", "春学期"), ("秋", "秋学期"), ("通年", "通年"),
        ("Sセメ", "Sセメスター"), ("Aセメ", "Aセメスター"),
        ("前期", "前期"), ("後期", "後期"), ("集中", "集中"),
    ]:
        if key in t:
            return val
    return "春学期"


def extract_detail_fields_jp(full_text: str) -> Dict[str, Optional[str]]:
    """Extract room, evaluation criteria, exam info, and attendance policy from full Japanese syllabus text."""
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


def extract_courses_from_html(html: str, base_url: str, univ_id: str, year: str) -> List[Dict[str, Any]]:
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(html, "lxml")
    found: Dict[str, Dict[str, Any]] = {}
    for tr in soup.select("table tr"):
        cells = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tr.find_all(["td", "th"])]
        non_empty = [c for c in cells if c]
        if len(non_empty) < 2:
            continue
        if any(h in non_empty[0] for h in ("科目名", "授業科目", "時間割コード", "科目コード", "開講年度")):
            continue

        a_tag = tr.find("a", href=True)
        detail_url = urllib.parse.urljoin(base_url, a_tag["href"]) if a_tag else base_url
        title = a_tag.get_text(" ", strip=True) if a_tag and len(a_tag.get_text(strip=True)) >= 2 else non_empty[0]
        if len(title) < 2 or title in ("詳細", "シラバス", "開く", "表示"):
            title = next((c for c in non_empty if len(c) >= 2 and c not in ("詳細", "シラバス")), "")
        if not title:
            continue

        joined = " ".join(non_empty)
        code = next((c for c in non_empty if re.fullmatch(r"[A-Za-z0-9\-_]{4,18}", c) and any(ch.isdigit() for ch in c)), "")
        if not code:
            code = f"{univ_id[:4].upper()}-{hashlib.sha1(f'{title}|{detail_url}'.encode('utf-8')).hexdigest()[:10].upper()}"

        day, period = parse_day_period(joined)
        found[code] = {
            "university_id": univ_id,
            "academic_year": str(year),
            "semester": normalize_semester(joined),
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
            "syllabus_url": detail_url,
            "raw_syllabus_text": joined,
        }
    return list(found.values())


def crawl_grade_a_university(
    univ: Dict[str, Any],
    year: str,
    max_pages: int,
    max_details: int,
    delay_sec: float,
    existing_codes: Optional[Set[str]] = None,
) -> List[Dict[str, Any]]:
    import requests
    from bs4 import BeautifulSoup

    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT, "Accept-Language": "ja,en;q=0.5"})
    univ_id, start_url = univ["id"], univ["url"]
    print(f"[GRADE-A MAX] Crawling {univ_id} ({univ['name']}) -> {start_url}")

    visited: Set[str] = set()
    queue: List[str] = [start_url]
    collected: Dict[str, Dict[str, Any]] = {}
    pages_done = 0

    while queue and pages_done < max_pages:
        url = queue.pop(0)
        if url in visited:
            continue
        visited.add(url)
        try:
            resp = session.get(url, timeout=25)
            resp.encoding = resp.apparent_encoding or "utf-8"
            if resp.status_code != 200:
                continue
        except Exception as e:
            print(f"  [WARN] {url}: {e}")
            continue

        pages_done += 1
        for c in extract_courses_from_html(resp.text, url, univ_id, year):
            if c["course_code"] not in collected:
                collected[c["course_code"]] = c

        soup = BeautifulSoup(resp.text, "lxml")
        base_host = urllib.parse.urlparse(start_url).netloc
        for a in soup.select("a[href]"):
            txt = a.get_text(" ", strip=True)
            href = urllib.parse.urljoin(url, a["href"])
            if urllib.parse.urlparse(href).netloc != base_host or href in visited:
                continue
            if any(k in txt for k in ("次へ", "次ページ", "学部", "研究科", "全学", str(year))) or any(
                k in href.lower() for k in ("page=", "p=", str(year), "faculty", "gakubu", "g-result")
            ):
                if len(queue) < max_pages * 4:
                    queue.append(href)

        if pages_done % 10 == 0 or pages_done == 1:
            print(f"  [{univ_id} PAGE {pages_done}/{max_pages}] courses={len(collected)}")
        time.sleep(max(delay_sec, 0.7))

    # Fetch 100%-full syllabus text for EVERY course (up to max_details)
    detail_targets = [
        c for c in collected.values()
        if c["syllabus_url"] != start_url
        and c["syllabus_url"].startswith("http")
        and (not existing_codes or c["course_code"] not in existing_codes)
    ][:max_details]
    if detail_targets:
        print(f"  [{univ_id} DETAIL] Fetching 100%-full syllabus text for {len(detail_targets)} courses ...")
        for idx, c in enumerate(detail_targets, 1):
            try:
                r = session.get(c["syllabus_url"], timeout=20)
                r.encoding = r.apparent_encoding or "utf-8"
                if r.status_code == 200:
                    soup = BeautifulSoup(r.text, "lxml")
                    for tag in soup(["script", "style", "nav", "header", "footer"]):
                        tag.decompose()
                    txt = re.sub(r"\n{3,}", "\n\n", soup.get_text("\n", strip=True)).strip()
                    if len(txt) > len(c["raw_syllabus_text"]):
                        c["raw_syllabus_text"] = txt[: hybrid.MAX_FULL_RAW_CHARS]
                        flds = extract_detail_fields_jp(c["raw_syllabus_text"])
                        if flds["room"]:
                            c["room"] = flds["room"]
                        c["eval_breakdown"] = flds["eval_breakdown"]
                        c["exam_info"] = flds["exam_info"]
                        c["attendance_policy"] = flds["attendance_policy"]
                time.sleep(max(delay_sec, 0.7))
            except Exception:
                pass
            if idx % 50 == 0 or idx == len(detail_targets):
                print(f"    [{univ_id} DETAIL {idx}/{len(detail_targets)}]")

    return list(collected.values())


def sync_grade_a_list(univ_ids: List[str], year: str, mode: str, max_pages: int, max_details: int, delay_sec: float, dry_run: bool, no_resume: bool, skip_existing: bool = False) -> List[Dict[str, Any]]:
    reg = load_grade_a_registry()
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
        courses = crawl_grade_a_university(reg[uid], year, max_pages, max_details, delay_sec, existing_codes=existing_codes)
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
                    "faculty_name": c.get("faculty_name"),
                    "campus_name": c.get("campus_name"),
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

        summaries.append({"univ_id": uid, "status": "ok", "crawled": len(courses), "synced": len(db_rows), "storage_kb": round(total_gz / 1024.0, 2), "elapsed_sec": round(time.time() - t0, 1)})
    return summaries


def run_self_test() -> None:
    reg = load_grade_a_registry()
    assert len(reg) == 17
    flds = extract_detail_fields_jp("教室：本郷法文1号館\n成績評価方法：期末試験70%、レポート30%\n出席：毎回確認")
    assert flds["room"] and "本郷" in flds["room"]
    assert flds["eval_breakdown"] and "70%" in flds["eval_breakdown"]
    print(f"[SELF-TEST PASSED] v6.7 Grade-A Max-Quality crawler verified ({len(reg)} univs, 100%-detail extraction).")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v6.7 Grade-A Max-Quality Hybrid Crawler")
    parser.add_argument("--mode", choices=["full", "incremental"], default="full")
    parser.add_argument("--univs", default="ALL_A")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--max-pages", type=int, default=150)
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
        reg = load_grade_a_registry()
        univ_ids = list(reg.keys()) if args.univs.upper() == "ALL_A" else [u.strip() for u in args.univs.split(",") if u.strip()]
        res = sync_grade_a_list(univ_ids, args.year, args.mode, args.max_pages, args.max_details, args.delay, args.dry_run, args.no_resume, skip_existing=args.skip_existing)
        print(json.dumps(res, ensure_ascii=False, indent=2))
    finally:
        prevent_windows_sleep(False)


if __name__ == "__main__":
    main()
