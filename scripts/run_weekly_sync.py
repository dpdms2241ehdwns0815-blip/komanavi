#!/usr/bin/env python3
"""
KomaNavi v6 Weekly Auto-Sync Runner (invoked by GitHub Actions)
===============================================================
- 공개 시라버스 대학을 순회하며 정중 크롤링(>=1.5s) -> Supabase Upsert 실행
- 자동 수집 금지/로그인 필요 대학(keio, local_import 등)은 자동으로 안전 스킵
- 직전 스냅샷(data/last_sync_counts.json) 대비 수집 건수가 20% 이상 급감하면
  komanavi_v6_ops.check_crawl_health_and_suggest_fix()로 자가 복구 셀렉터 제안을 생성하고
  sync_alert_report.md를 작성해 GitHub Issue 알림을 트리거합니다.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from typing import Dict, List

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import komanavi_jp_pipeline_all50 as pipeline
import komanavi_v6_ops as ops

COUNTS_PATH = os.path.join(os.path.dirname(SCRIPT_DIR), "data", "last_sync_counts.json")
ALERT_REPORT_PATH = "sync_alert_report.md"


def load_prev_counts() -> Dict[str, int]:
    if os.path.exists(COUNTS_PATH):
        with open(COUNTS_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}


def save_counts(counts: Dict[str, int]) -> None:
    os.makedirs(os.path.dirname(COUNTS_PATH), exist_ok=True)
    with open(COUNTS_PATH, "w", encoding="utf-8") as f:
        json.dump(counts, f, ensure_ascii=False, indent=2)


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi Weekly Auto-Sync Runner")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--univs", default="utokyo,osaka,waseda,meiji,doshisha")
    parser.add_argument("--max-pages", type=int, default=50)
    parser.add_argument("--delay", type=float, default=1.5)
    parser.add_argument("--dry-run", action="store_true", help="DB Upsert 없이 건수만 점검")
    args = parser.parse_args()

    target_ids = [u.strip() for u in args.univs.split(",") if u.strip()]
    prev_counts = load_prev_counts()
    curr_counts = dict(prev_counts)
    alerts: List[str] = []

    for uid in target_ids:
        try:
            adapter = pipeline.create_adapter(uid, delay_sec=args.delay)
        except KeyError:
            alerts.append(f"- **{uid}**: 알 수 없는 대학 ID")
            continue

        if not getattr(adapter, "allows_auto_crawl", True) or uid == "tsukuba":
            print(f"[SKIP] {uid} ({adapter.university_name}) — 자동 크롤링 제외(로컬 CSV/HTML 전용)")
            continue

        print(f"[SYNC] Starting {uid} ({adapter.university_name}) year={args.year} ...")
        try:
            courses = adapter.fetch_courses(year=args.year, max_pages=args.max_pages)
            out_jsonl = os.path.join(tempfile.gettempdir(), f"{uid}_{args.year}_sync.jsonl")
            n_saved = pipeline.write_jsonl(courses, out_jsonl)
            if not args.dry_run and n_saved > 0:
                pipeline.upsert_jsonl_to_supabase(out_jsonl)

            prev_n = prev_counts.get(uid, 0)
            health = ops.check_crawl_health_and_suggest_fix(
                univ_id=uid,
                prev_count=prev_n,
                curr_count=n_saved,
                sample_html="",
            )
            if health["status"] == "alert_selector_drift":
                alerts.append(
                    f"- **{adapter.university_name} (`{uid}`)**: 수집 건수 급감 "
                    f"({prev_n}건 → {n_saved}건, -{health['drop_ratio']*100:.1f}%). "
                    f"HTML 구조 변경 여부 확인 필요."
                )
            else:
                curr_counts[uid] = n_saved
                print(f"[OK] {uid}: {n_saved} courses synced.")
        except Exception as exc:
            alerts.append(f"- **{adapter.university_name} (`{uid}`)**: 실행 오류 — `{exc}`")

    if not args.dry_run:
        save_counts(curr_counts)

    if alerts:
        with open(ALERT_REPORT_PATH, "w", encoding="utf-8") as f:
            f.write("## KomaNavi 주간 시라버스 자동 동기화 이상 감지 리포트\n\n")
            f.write("\n".join(alerts) + "\n")
        print(f"[ALERT] Wrote {len(alerts)} alerts to {ALERT_REPORT_PATH}")
    else:
        if os.path.exists(ALERT_REPORT_PATH):
            os.remove(ALERT_REPORT_PATH)
        print("[ALL OK] No anomalies detected.")


if __name__ == "__main__":
    main()
