#!/usr/bin/env python3
"""
KomaNavi v10.1 — Tsukuba KdB (Grade C) Official CSV Downloader & Hybrid Importer
================================================================================
Downloads (via Playwright when `--download` is passed) or imports the official
CSV exported from https://kdb.tsukuba.ac.jp/ into KomaNavi's 3-Tier Hybrid
Storage (gzipped full text) + Lightweight Postgres DB.

Usage:
  python scripts/komanavi_tsukuba_csv_import.py --self-test
  python scripts/komanavi_tsukuba_csv_import.py --download --year 2026 --csv data/kdb_2026.csv --skip-existing
  python scripts/komanavi_tsukuba_csv_import.py --csv data/kdb_2026.csv --year 2026 --mode incremental
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import komanavi_hybrid_sync as hybrid  # noqa: E402

UNIV_ID = "tsukuba"
KDB_URL = "https://kdb.tsukuba.ac.jp/"
_DAY_MAP = {"月": 0, "火": 1, "水": 2, "木": 3, "金": 4, "土": 5, "日": 6, "Mon": 0, "Tue": 1, "Wed": 2, "Thu": 3, "Fri": 4, "Sat": 5, "Sun": 6}


def download_kdb_csv(out_path: str | Path, year: str = "2026", headless: bool = True) -> Path:
    """Download the full academic year course list CSV from https://kdb.tsukuba.ac.jp/."""
    from playwright.sync_api import sync_playwright

    dest = Path(out_path)
    dest.parent.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=headless)
        context = browser.new_context(
            locale="ja-JP",
            accept_downloads=True,
            extra_http_headers={"Accept-Language": "ja,ja-JP;q=0.9,en;q=0.5"},
        )
        page = context.new_page()
        page.goto(KDB_URL, wait_until="networkidle", timeout=60000)
        page.wait_for_timeout(1000)

        # Ensure Japanese UI via select[name='lang'] if needed
        lang_sel = page.locator("select[name='lang']").first
        if lang_sel.count() > 0:
            try:
                if "日本語" in lang_sel.locator("option").all_inner_texts():
                    lang_sel.select_option(label="日本語")
                    page.wait_for_timeout(1200)
            except Exception:
                pass

        # Verify/set academic year
        year_inputs = page.locator("input[type='text']")
        if year_inputs.count() > 0:
            try:
                cur_val = year_inputs.first.input_value()
                if cur_val.strip() != str(year):
                    year_inputs.first.fill(str(year))
            except Exception:
                pass

        # Trigger full unfiltered search via exact #btnSearch control
        page.locator("#btnSearch").first.click()

        # Wait for #btnListDownload to become enabled after search completes
        dl_btn = page.locator("#btnListDownload:not([disabled])").first
        dl_btn.wait_for(state="visible", timeout=90000)

        # Select CSV format via #ut-type-dl
        fmt_sel = page.locator("#ut-type-dl, select[name='cmbDwldtype']").first
        opts = [o.strip() for o in fmt_sel.locator("option").all_inner_texts()]
        csv_opt = next((o for o in opts if "CSV" in o.upper()), None)
        if csv_opt:
            fmt_sel.select_option(label=csv_opt)

        with page.expect_download(timeout=90000) as dl_info:
            dl_btn.click()
        dl = dl_info.value
        dl.save_as(str(dest))
        browser.close()

    return dest


def read_kdb_csv_rows(csv_path: str | Path) -> List[Dict[str, str]]:
    """Read KdB CSV supporting both headered and official headerless CP932/UTF-8 exports."""
    raw_bytes = Path(csv_path).read_bytes()
    decoded: Optional[str] = None
    for enc in ("utf-8-sig", "utf-8", "cp932", "shift_jis"):
        try:
            decoded = raw_bytes.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if decoded is None:
        decoded = raw_bytes.decode("utf-8", errors="replace")

    raw_rows = [r for r in csv.reader(io.StringIO(decoded)) if any(cell.strip() for cell in r)]
    if not raw_rows:
        return []

    header_idx = None
    for idx, row in enumerate(raw_rows[:10]):
        joined = ",".join(row)
        if any(k in joined for k in ("科目番号", "Course Number", "course_code")):
            header_idx = idx
            break

    if header_idx is not None:
        headers = [h.strip() for h in raw_rows[header_idx]]
        out: List[Dict[str, str]] = []
        for row in raw_rows[header_idx + 1 :]:
            item = {headers[i]: row[i] if i < len(row) else "" for i in range(len(headers)) if headers[i]}
            out.append(item)
        return out

    # Official Tsukuba KdB headerless 18-column CSV layout:
    # [0]=科目番号, [1]=科目名, [2]=授業方法コード, [3]=単位数, [4]=標準履修年次,
    # [5]=実施学期, [6]=曜時限, [7]=担当教員, [8]=授業概要, [9]=備考
    mapped: List[Dict[str, str]] = []
    for row in raw_rows:
        if len(row) < 8:
            continue
        mapped.append(
            {
                "科目番号": row[0].strip(),
                "科目名": row[1].strip(),
                "授業方法": row[2].strip() if len(row) > 2 else "",
                "単位数": row[3].strip() if len(row) > 3 else "",
                "実施学期": row[5].strip() if len(row) > 5 else "",
                "曜時限": row[6].strip() if len(row) > 6 else "",
                "担当教員": row[7].strip() if len(row) > 7 else "",
                "授業概要": row[8].strip() if len(row) > 8 else "",
                "備考": row[9].strip() if len(row) > 9 else "",
            }
        )
    return mapped


def _infer_semester_jp(term: str) -> str:
    t = term or ""
    if any(k in t for k in ("秋", "Fall", "Winter")):
        return "秋学期"
    if "通年" in t or "Full" in t or "All" in t:
        return "通年"
    if "集中" in t or "Intensive" in t:
        return "集中"
    return "春学期"


def infer_tsukuba_faculty(course_code: str) -> Optional[str]:
    """Map University of Tsukuba official KdB course number prefixes to school/college names."""
    code = (course_code or "").strip().upper()
    if not code:
        return None
    first = code[0]
    if first == "0":
        return "大学院"
    if first in ("1", "2", "3", "4", "5", "6", "8"):
        return "全学共通"
    if first == "9":
        return "教職・資格課程"
    if first == "A":
        return "人文・文化学群"
    if first == "B":
        return "社会・国際学群"
    if first == "C":
        return "人間学群"
    if first == "E":
        return "生命環境学群"
    if first == "F":
        return "理工学群"
    if first == "G":
        return "情報学群"
    if first in ("H", "Q"):
        return "医学群"
    if first == "W":
        return "体育専門学群"
    if first == "Y":
        return "芸術専門学群"
    if first in ("U", "V"):
        return "総合学域群"
    if first == "X":
        return "全学共通"
    return None


def parse_kdb_csv_rows(rows: List[Dict[str, str]], year: str) -> List[Dict[str, Any]]:
    courses: List[Dict[str, Any]] = []
    seen_codes: Set[str] = set()
    for r in rows:
        code = (r.get("科目番号") or r.get("Course Number") or r.get("course_code") or "").strip()
        title = (r.get("科目名") or r.get("Course Name") or r.get("title") or "").strip()
        if not code or not title or code in seen_codes:
            continue
        seen_codes.add(code)
        prof = (r.get("担当教員") or r.get("Instructor") or "").strip() or None
        when = (r.get("曜時限") or r.get("Weekday and Period") or "").strip()
        m = re.search(r"([月火水木金土日]|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s*([1-8])", when)
        day, period = (_DAY_MAP.get(m.group(1)), min(7, int(m.group(2)))) if m else (None, None)
        if day is None and any(k in when for k in ("集中", "随時", "応談", "On-Demand", "Intensive")):
            day, period = 6, 0
        term = (r.get("実施学期") or r.get("Term") or "").strip()
        overview = (r.get("授業概要") or r.get("Course Overview") or "").strip()
        remarks = (r.get("備考") or r.get("Remarks") or "").strip()
        method = (r.get("授業方法") or r.get("Instructional Type") or "").strip()
        full_text = (
            f"科目番号: {code}\n科目名: {title}\n担当教員: {prof or '未定'}\n"
            f"実施学期: {term}\n曜時限: {when}\n授業方法: {method}\n概要: {overview}\n備考: {remarks}"
        )

        try:
            credits = float((r.get("単位数") or r.get("Credits") or "2.0").strip() or 2.0)
        except ValueError:
            credits = 2.0

        courses.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": _infer_semester_jp(term),
                "course_code": code,
                "title": title[:180],
                "faculty_name": infer_tsukuba_faculty(code),
                "campus_name": "筑波キャンパス",
                "professor_name": prof[:80] if prof else None,
                "day": day,
                "period": period,
                "room": (r.get("教室") or "公開シラバス準拠").strip()[:60],
                "credits": credits,
                "category": None,
                "eval_breakdown": None,
                "exam_info": method[:150] if method else None,
                "attendance_policy": None,
                "syllabus_url": f"https://kdb.tsukuba.ac.jp/syllabi/{year}/{code}/jpn/",
                "raw_syllabus_text": full_text,
            }
        )
    return courses


def sync_tsukuba_csv(
    csv_path: str | Path,
    year: str = "2026",
    *,
    mode: str = "full",
    skip_existing: bool = False,
    dry_run: bool = False,
) -> Dict[str, Any]:
    rows = read_kdb_csv_rows(csv_path)
    courses = parse_kdb_csv_rows(rows, year)

    existing_codes: Set[str] = set()
    if skip_existing and not dry_run:
        existing_codes = hybrid.fetch_existing_codes(UNIV_ID, year)
        print(f"[SKIP-EXISTING] tsukuba: loaded {len(existing_codes)} existing storage-backed course codes.")

    existing_hashes: Dict[str, str] = {}
    if mode == "incremental" and not dry_run:
        existing_hashes = hybrid.fetch_existing_hashes(UNIV_ID, year)

    to_sync: List[Dict[str, Any]] = []
    skipped = 0
    for c in courses:
        code = c["course_code"]
        if skip_existing and code in existing_codes:
            skipped += 1
            continue
        h = hybrid.compute_course_hash(c)
        c["_computed_hash"] = h
        if mode == "incremental" and existing_hashes.get(code) == h:
            skipped += 1
            continue
        to_sync.append(c)

    if not to_sync:
        return {"univ_id": UNIV_ID, "parsed": len(courses), "imported": 0, "skipped": skipped, "bundles": 0}

    ts_tag = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    if mode == "incremental":
        prefix = f"inc_{ts_tag}"
    elif skip_existing and existing_codes:
        prefix = f"fill_{ts_tag}"
    else:
        prefix = "bundle"

    bundles, code_to_path = hybrid.build_gzip_bundles(to_sync, univ_id=UNIV_ID, year=year, prefix=prefix)
    db_rows = []
    for c in to_sync:
        tags = hybrid.extract_structured_tags_jp(full_text=c["raw_syllabus_text"])
        db_rows.append(
            {
                **{k: v for k, v in c.items() if k != "raw_syllabus_text" and not k.startswith("_")},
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

    return {"univ_id": UNIV_ID, "parsed": len(courses), "imported": len(db_rows), "skipped": skipped, "bundles": len(bundles)}


def run_self_test() -> None:
    sample = [{"科目番号": "GA15101", "科目名": "情報数学A", "単位数": "2.0", "実施学期": "春A", "曜時限": "月1,2", "担当教員": "筑波 太郎", "授業概要": "集合と論理を学ぶ。期末試験80%"}]
    parsed = parse_kdb_csv_rows(sample, "2026")
    assert len(parsed) == 1 and parsed[0]["course_code"] == "GA15101" and parsed[0]["day"] == 0
    en_sample = [{"Course Number": "GA15102", "Course Name": "Linear Algebra", "Credits": "2.0", "Term": "FallA", "Weekday and Period": "Tue3", "Instructor": "Taro"}]
    en_parsed = parse_kdb_csv_rows(en_sample, "2026")
    assert len(en_parsed) == 1 and en_parsed[0]["day"] == 1 and en_parsed[0]["semester"] == "秋学期"
    print("[SELF-TEST PASSED] Tsukuba KdB CSV hybrid importer verified.")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v10.1 Tsukuba KdB CSV Downloader & Hybrid Importer")
    parser.add_argument("--csv", default="", help="Path to KdB CSV file (defaults to data/kdb_<year>.csv)")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--mode", choices=["full", "incremental"], default="full")
    parser.add_argument("--skip-existing", action="store_true")
    parser.add_argument("--download", action="store_true", help="Download latest CSV from kdb.tsukuba.ac.jp first")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    csv_path = args.csv or os.path.join(PROJECT_ROOT, "data", f"kdb_{args.year}.csv")
    if args.download:
        downloaded = download_kdb_csv(csv_path, year=args.year)
        print(f"[DOWNLOADED] {downloaded} ({downloaded.stat().st_size:,} bytes)")

    res = sync_tsukuba_csv(
        csv_path=csv_path,
        year=args.year,
        mode=args.mode,
        skip_existing=args.skip_existing,
        dry_run=args.dry_run,
    )
    print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()
