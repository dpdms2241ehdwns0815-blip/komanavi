#!/usr/bin/env python3
"""
KomaNavi v6.5 — Tsukuba KdB (Grade C) Official CSV Hybrid Importer
==================================================================
Imports the official CSV exported from https://kdb.tsukuba.ac.jp/
(`科目一覧ダウンロード` -> CSV) directly into KomaNavi's 3-Tier Hybrid
Storage (gzipped full text) + Lightweight Postgres DB.

Usage:
  python scripts/komanavi_tsukuba_csv_import.py --self-test
  python scripts/komanavi_tsukuba_csv_import.py --csv downloads/kdb_2026.csv --year 2026
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
from typing import Any, Dict, List

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import komanavi_hybrid_sync as hybrid

UNIV_ID = "tsukuba"
_DAY_MAP = {"月": 0, "火": 1, "水": 2, "木": 3, "金": 4, "土": 5, "日": 6}


def parse_kdb_csv_rows(rows: List[Dict[str, str]], year: str) -> List[Dict[str, Any]]:
    courses: List[Dict[str, Any]] = []
    for r in rows:
        code = (r.get("科目番号") or r.get("course_code") or "").strip()
        title = (r.get("科目名") or r.get("title") or "").strip()
        if not code or not title:
            continue
        prof = (r.get("担当教員") or "").strip() or None
        when = (r.get("曜時限") or "").strip()
        m = re.search(r"([月火水木金土日])([1-7])", when)
        day, period = (_DAY_MAP.get(m.group(1)), int(m.group(2))) if m else (None, None)
        overview = (r.get("授業概要") or "").strip()
        remarks = (r.get("備考") or "").strip()
        full_text = f"科目番号: {code}\n科目名: {title}\n担当教員: {prof or '未定'}\n曜時限: {when}\n概要: {overview}\n備考: {remarks}"

        try:
            credits = float(r.get("単位数") or 2.0)
        except ValueError:
            credits = 2.0

        courses.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": "秋学期" if "秋" in (r.get("実施学期") or "") else "春学期",
                "course_code": code,
                "title": title,
                "faculty_name": None,
                "campus_name": "筑波キャンパス",
                "professor_name": prof,
                "day": day,
                "period": period,
                "room": (r.get("教室") or "公開シラバス準拠").strip(),
                "credits": credits,
                "category": None,
                "eval_breakdown": None,
                "exam_info": None,
                "attendance_policy": None,
                "syllabus_url": f"https://kdb.tsukuba.ac.jp/syllabi/{year}/{code}/jpn/",
                "raw_syllabus_text": full_text,
            }
        )
    return courses


def run_self_test() -> None:
    sample = [{"科目番号": "GA15101", "科目名": "情報数学A", "単位数": "2.0", "実施学期": "春A", "曜時限": "月1,2", "担当教員": "筑波 太郎", "授業概要": "集合と論理を学ぶ。期末試験80%"}]
    parsed = parse_kdb_csv_rows(sample, "2026")
    assert len(parsed) == 1 and parsed[0]["course_code"] == "GA15101" and parsed[0]["day"] == 0
    print("[SELF-TEST PASSED] Tsukuba KdB CSV hybrid importer verified.")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v6.5 Tsukuba KdB CSV Hybrid Importer")
    parser.add_argument("--csv", default="", help="Path to KdB exported CSV file")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    with open(args.csv, "r", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    courses = parse_kdb_csv_rows(rows, args.year)
    bundles, code_to_path = hybrid.build_gzip_bundles(courses, univ_id=UNIV_ID, year=args.year, prefix="bundle")

    db_rows = []
    for c in courses:
        h = hybrid.compute_course_hash(c)
        tags = hybrid.extract_structured_tags_jp(full_text=c["raw_syllabus_text"])
        db_rows.append(
            {
                **{k: v for k, v in c.items() if k != "raw_syllabus_text"},
                "raw_syllabus_text": None,
                "syllabus_storage_path": code_to_path[c["course_code"]],
                "syllabus_hash": h,
                "structured_tags": tags,
            }
        )

    if not args.dry_run:
        for sp, gz, _ in bundles:
            hybrid.upload_storage_bundle(sp, gz)
        hybrid.upsert_lightweight_courses(db_rows)

    print(json.dumps({"univ_id": UNIV_ID, "imported": len(db_rows), "bundles": len(bundles)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
