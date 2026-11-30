#!/usr/bin/env python3
"""
KomaNavi v10.0 — Autonomous Self-Healing Health Monitor & Retry Queue Builder
=============================================================================
Compares live Supabase counts against previous semester snapshots
(`data/v10_health_snapshot.json`) across all 47 crawlable universities:
  - Detects 0-count universities or >=20% sudden drops (selector drift / outage)
  - Generates an automated retry command list (`retry_queue.ps1`) for ONLY the
    affected universities so you never re-crawl healthy schools!

Usage:
  python scripts/komanavi_v10_autopilot.py --self-test
  python scripts/komanavi_v10_autopilot.py --year 2026
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, List, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from lib.db_skip_helper import get_supabase_env  # noqa: E402

REGISTRY_PATH = os.path.join(SCRIPT_DIR, "komanavi_verified_urls_50.json")
SNAPSHOT_PATH = os.path.join(os.path.dirname(SCRIPT_DIR), "data", "v10_health_snapshot.json")


def diagnose_health(prev_counts: Dict[str, int], curr_counts: Dict[str, int], registry: List[Dict[str, Any]]) -> Dict[str, Any]:
    healthy, empty, drifted = [], [], []
    for u in registry:
        if not u.get("allows_auto_crawl"):
            continue
        uid = u["id"]
        c = curr_counts.get(uid, 0)
        p = prev_counts.get(uid, 0)
        if c == 0:
            empty.append(uid)
        elif p >= 50 and c < p * 0.8:
            drifted.append({"id": uid, "prev": p, "curr": c, "drop_pct": round((1 - c / p) * 100, 1)})
        else:
            healthy.append(uid)
    return {"healthy_count": len(healthy), "empty_univs": empty, "drifted_univs": drifted}


def build_retry_ps1(empty_univs: List[str], drifted: List[Dict[str, Any]], registry_map: Dict[str, Dict[str, Any]]) -> str:
    need_retry = empty_univs + [d["id"] for d in drifted]
    lines = ["# KomaNavi v10.0 Auto-Generated Retry Queue (Run only affected universities)"]
    grade_a = [u for u in need_retry if registry_map.get(u, {}).get("grade") == "A"]
    grade_b = [u for u in need_retry if registry_map.get(u, {}).get("grade") == "B" and u != "ritsumeikan"]
    if "ritsumeikan" in need_retry:
        lines.append("python scripts\\komanavi_v10_async_ritsumei.py --year 2026 --max-faculties 0 --weekdays ALL --concurrency 5")
    if grade_a:
        lines.append(f"python scripts\\komanavi_grade_a_sync.py --mode full --univs {','.join(grade_a)} --year 2026 --max-details 20000")
    if grade_b:
        lines.append(f"python scripts\\komanavi_shared_playwright_sync.py --mode full --univs {','.join(grade_b)} --year 2026 --max-details 20000")
    return "\n".join(lines) + "\n"


def _count_univ(base_url: str, key: str, uid: str, year: str) -> int:
    qs = urllib.parse.urlencode({"select": "id", "limit": "1", "university_id": f"eq.{uid}", "academic_year": f"eq.{year}"})
    req = urllib.request.Request(
        f"{base_url}/rest/v1/courses?{qs}",
        headers={"apikey": key, "Authorization": f"Bearer {key}", "Prefer": "count=exact"},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        cr = resp.headers.get("Content-Range", "0-0/0")
    s = cr.split("/")[-1]
    return int(s) if s.isdigit() else 0


def run_self_test() -> None:
    reg = [
        {"id": "ritsumeikan", "grade": "B", "allows_auto_crawl": True},
        {"id": "utokyo", "grade": "A", "allows_auto_crawl": True},
        {"id": "chuo", "grade": "A", "allows_auto_crawl": True},
    ]
    report = diagnose_health({"ritsumeikan": 10000, "utokyo": 15000, "chuo": 14000}, {"ritsumeikan": 10200, "utokyo": 5000, "chuo": 0}, reg)
    assert report["healthy_count"] == 1 and report["empty_univs"] == ["chuo"] and report["drifted_univs"][0]["id"] == "utokyo"
    ps1 = build_retry_ps1(report["empty_univs"], report["drifted_univs"], {u["id"]: u for u in reg})
    assert "chuo,utokyo" in ps1
    print("[SELF-TEST PASSED] v10.0 Self-Healing Autopilot & Retry Queue Builder verified.")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v10.0 Autonomous Self-Healing Monitor")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--json-out", default="", help="Optional path to save health report JSON")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return

    base_url, key = get_supabase_env()
    with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
        registry = json.load(f)["universities"]
    prev = json.load(open(SNAPSHOT_PATH, encoding="utf-8")).get("counts", {}) if os.path.exists(SNAPSHOT_PATH) else {}
    curr = {u["id"]: _count_univ(base_url, key, u["id"], args.year) for u in registry if u.get("allows_auto_crawl")}
    report = diagnose_health(prev, curr, registry)
    ps1 = build_retry_ps1(report["empty_univs"], report["drifted_univs"], {u["id"]: u for u in registry})
    with open("retry_queue.ps1", "w", encoding="utf-8") as f:
        f.write(ps1)
    if args.json_out:
        os.makedirs(os.path.dirname(os.path.abspath(args.json_out)), exist_ok=True)
        with open(args.json_out, "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=2)
    os.makedirs(os.path.dirname(SNAPSHOT_PATH), exist_ok=True)
    with open(SNAPSHOT_PATH, "w", encoding="utf-8") as f:
        json.dump({"updated_at": datetime.now(timezone.utc).isoformat(), "counts": curr}, f, ensure_ascii=False, indent=2)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print("[OK] Generated retry_queue.ps1 for any missing/drifted universities.")


if __name__ == "__main__":
    main()
