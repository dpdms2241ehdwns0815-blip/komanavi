#!/usr/bin/env python3
"""
KomaNavi v10.0 — Live 50-University Supabase DB & Storage Progress Dashboard
============================================================================
Prints an instant terminal scorecard of:
  - Total courses synced per university (2026)
  - 100%-full Storage bundle coverage (%)
  - Cached AI study tips count (`course_ai_tips`)
  - Estimated DB & Storage usage vs. Supabase Free 500 MB / 1 GB limits

Usage (PowerShell):
  python scripts/check_db_status.py
  python scripts/check_db_status.py --self-test
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from lib.crawler_engines import resolve_db_university_id  # noqa: E402
from lib.db_skip_helper import get_supabase_env  # noqa: E402

REGISTRY_PATH = os.path.join(SCRIPT_DIR, "komanavi_verified_urls_50.json")


def _supabase_env() -> Tuple[str, str]:
    return get_supabase_env()


def _count_rows(base_url: str, key: str, table: str, params: Dict[str, str]) -> int:
    qs = urllib.parse.urlencode({"select": "*", "limit": "1", **params})
    req = urllib.request.Request(
        f"{base_url}/rest/v1/{table}?{qs}",
        headers={
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Prefer": "count=exact",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        cr = resp.headers.get("Content-Range", "0-0/0")
    total_str = cr.split("/")[-1]
    return int(total_str) if total_str.isdigit() else 0


def render_dashboard(rows: List[Dict[str, Any]], total_ai_tips: int) -> str:
    total_courses = sum(r["total"] for r in rows)
    total_storage = sum(r["with_storage"] for r in rows)
    active_univs = sum(1 for r in rows if r["total"] > 0)
    est_db_mb = round(total_courses * 1.15 / 1024.0, 1)
    est_storage_mb = round(total_storage * 1.05 / 1024.0, 1)

    lines = [
        "=" * 78,
        "  KomaNavi v10.0 — 50개 대학 실시간 DB · Storage 현황판",
        "=" * 78,
        f"  수집 완료/진행 대학 : {active_univs} / {len(rows)} 개교",
        f"  총 저장 강의 수     : {total_courses:,} 건 (100% 원문 Storage 연동: {total_storage:,} 건)",
        f"  생성된 AI 공략 캐시 : {total_ai_tips:,} 건",
        f"  예상 DB 용량        : ~{est_db_mb:.1f} MB / 500 MB 무료 ({est_db_mb/5:.1f}%)",
        f"  예상 Storage 용량   : ~{est_storage_mb:.1f} MB / 1,024 MB 무료 ({est_storage_mb/10.24:.1f}%)",
        "-" * 78,
        f"  {'ID':<14} {'대학명':<12} {'등급':<4} {'총 강의':>8} {'원문연동':>8} {'비율':>7}",
        "-" * 78,
    ]
    for r in sorted(rows, key=lambda x: (-x["total"], x["id"])):
        if r["total"] == 0:
            continue
        pct = (r["with_storage"] / r["total"] * 100.0) if r["total"] else 0.0
        lines.append(f"  {r['id']:<14} {r['name']:<12} {r['grade']:<4} {r['total']:>8,} {r['with_storage']:>8,} {pct:>6.1f}%")
    if active_univs == 0:
        lines.append("  (아직 수집된 강의가 없습니다)")
    lines.append("=" * 78)
    return "\n".join(lines)


def run_self_test() -> None:
    sample = [
        {"id": "ritsumeikan", "name": "立命館大学", "grade": "B", "total": 1283, "with_storage": 1283},
        {"id": "utokyo", "name": "東京大学", "grade": "A", "total": 0, "with_storage": 0},
    ]
    out = render_dashboard(sample, total_ai_tips=12)
    assert "1,283" in out and "100.0%" in out
    print("[SELF-TEST PASSED] v10 Live DB Status Dashboard verified.")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v10 Live 50-University DB Status Dashboard")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    base_url, key = _supabase_env()
    with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
        univs = json.load(f)["universities"]

    rows = []
    for u in univs:
        uid = u["id"]
        db_uid = resolve_db_university_id(uid)
        tot = _count_rows(base_url, key, "courses", {"university_id": f"eq.{db_uid}", "academic_year": f"eq.{args.year}"})
        st = (
            _count_rows(
                base_url,
                key,
                "courses",
                {"university_id": f"eq.{db_uid}", "academic_year": f"eq.{args.year}", "syllabus_storage_path": "not.is.null"},
            )
            if tot > 0
            else 0
        )
        rows.append({"id": uid, "name": u["name"], "grade": u["grade"], "total": tot, "with_storage": st})

    ai_tips = _count_rows(base_url, key, "course_ai_tips", {})
    print(render_dashboard(rows, ai_tips))


if __name__ == "__main__":
    main()
