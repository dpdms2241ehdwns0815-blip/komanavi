#!/usr/bin/env python3
"""
KomaNavi v6.6 — Overnight 47-University Parallel Orchestrator (Windows Sleep-Safe + Auto-Resume)
================================================================================================
Runs ALL crawlable Japanese universities in parallel batches across different university servers
(so every individual university still receives polite >=1.2s spacing while total runtime drops 4-5x!).

Features:
  - Prevents Windows PC sleep during overnight execution (`SetThreadExecutionState`).
  - Persists completed universities in `data/overnight_all47_checkpoint.json` so restarting
    automatically skips finished universities and resumes cleanly.
  - Automatically retries any transient network error once.
  - Prints live progress & ETA.

Usage (PowerShell):
  # Self-test
  python scripts/run_overnight_all47.py --self-test

  # Overnight run for Top 15 universities (4 parallel workers):
  python scripts/run_overnight_all47.py --scope top15 --workers 4 --year 2026

  # Overnight run for ALL 46 auto-crawlable universities (excluding Tsukuba CSV & 3 D-grade):
  python scripts/run_overnight_all47.py --scope all46 --workers 5 --year 2026
"""

from __future__ import annotations

import argparse
import ctypes
import json
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from typing import Any, Dict, List, Set, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REGISTRY_PATH = os.path.join(SCRIPT_DIR, "komanavi_verified_urls_50.json")
CHECKPOINT_PATH = os.path.join(os.path.dirname(SCRIPT_DIR), "data", "overnight_all47_checkpoint.json")

TOP15_IDS = [
    "ritsumeikan", "doshisha", "kansai", "kwansei", "kindai", "osaka",
    "kyoto", "utokyo", "waseda", "meiji", "hosei", "toyo", "chuo", "aoyama", "rikkyo",
]


def prevent_windows_sleep(enable: bool = True) -> None:
    if sys.platform != "win32":
        return
    try:
        ES_CONTINUOUS = 0x80000000
        ES_SYSTEM_REQUIRED = 0x00000001
        ctypes.windll.kernel32.SetThreadExecutionState((ES_CONTINUOUS | ES_SYSTEM_REQUIRED) if enable else ES_CONTINUOUS)
    except Exception:
        pass


def load_registry() -> Dict[str, Dict[str, Any]]:
    with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    return {u["id"]: u for u in data["universities"]}


def load_done(path: str = CHECKPOINT_PATH) -> Set[str]:
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return set(json.load(f).get("completed_univs", []))
        except Exception:
            return set()
    return set()


def mark_done(uid: str, path: str = CHECKPOINT_PATH) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    done = load_done(path)
    done.add(uid)
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(
            {"updated_at": datetime.now(timezone.utc).isoformat(), "completed_univs": sorted(done)},
            f,
            ensure_ascii=False,
            indent=2,
        )
    os.replace(tmp, path)


def build_command_for_univ(u: Dict[str, Any], year: str, max_pages: int, max_details: int, delay: float) -> List[str]:
    uid = u["id"]
    if uid == "ritsumeikan":
        return [
            sys.executable, os.path.join(SCRIPT_DIR, "ritsumeikan_playwright_sync.py"),
            "--mode", "full", "--year", year, "--max-faculties", "0", "--weekdays", "ALL",
            "--max-pages", str(max_pages), "--max-details", str(max_details), "--workers", "2", "--delay", str(delay),
        ]
    if u["grade"] == "A":
        return [
            sys.executable, os.path.join(SCRIPT_DIR, "komanavi_grade_a_sync.py"),
            "--mode", "full", "--univs", uid, "--year", year,
            "--max-pages", str(max_pages), "--max-details", str(max_details), "--delay", str(delay),
        ]
    return [
        sys.executable, os.path.join(SCRIPT_DIR, "komanavi_shared_playwright_sync.py"),
        "--mode", "full", "--univs", uid, "--year", year,
        "--max-pages", str(max_pages), "--max-details", str(max_details), "--delay", str(delay),
    ]


def run_one_univ(u: Dict[str, Any], year: str, max_pages: int, max_details: int, delay: float) -> Tuple[str, bool, float]:
    uid = u["id"]
    cmd = build_command_for_univ(u, year, max_pages, max_details, delay)
    t0 = time.time()
    for attempt in (1, 2):
        print(f"[START] {uid} ({u['name']}, Grade {u['grade']}) attempt={attempt}")
        proc = subprocess.run(cmd)
        if proc.returncode == 0:
            mark_done(uid)
            return uid, True, round(time.time() - t0, 1)
        print(f"[RETRY] {uid} exited with code {proc.returncode}")
        time.sleep(3)
    return uid, False, round(time.time() - t0, 1)


def run_self_test() -> None:
    reg = load_registry()
    auto_crawlable = [u for u in reg.values() if u.get("allows_auto_crawl")]
    assert len(auto_crawlable) == 46, f"Expected 46 auto-crawlable univs (17 A + 29 B), got {len(auto_crawlable)}"
    for uid in TOP15_IDS:
        assert uid in reg and reg[uid]["allows_auto_crawl"], f"Top15 ID invalid: {uid}"
    print(f"[SELF-TEST PASSED] Overnight orchestrator verified (Top15=15, AllAuto={len(auto_crawlable)}, Excluded=4 incl. Tsukuba CSV).")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v6.6 Overnight Parallel Orchestrator")
    parser.add_argument("--scope", choices=["top15", "grade_a", "all46"], default="top15")
    parser.add_argument("--workers", type=int, default=4, help="Parallel universities to crawl simultaneously")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--max-pages", type=int, default=50)
    parser.add_argument("--max-details", type=int, default=20000)
    parser.add_argument("--delay", type=float, default=1.2)
    parser.add_argument("--no-resume", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    reg = load_registry()
    if args.scope == "top15":
        targets = [reg[uid] for uid in TOP15_IDS if uid in reg]
    elif args.scope == "grade_a":
        targets = [u for u in reg.values() if u["grade"] == "A" and u.get("allows_auto_crawl")]
    else:
        targets = [u for u in reg.values() if u.get("allows_auto_crawl")]

    done = set() if args.no_resume else load_done()
    pending = [u for u in targets if u["id"] not in done]
    print(f"[OVERNIGHT] Scope={args.scope} | Total={len(targets)} | Already done={len(targets)-len(pending)} | Pending={len(pending)} | Workers={args.workers}")

    if not pending:
        print("[ALL DONE] Every university in this scope is already completed in checkpoint!")
        return

    prevent_windows_sleep(True)
    t_all = time.time()
    ok_list, fail_list = [], []
    try:
        with ThreadPoolExecutor(max_workers=args.workers) as ex:
            futs = {ex.submit(run_one_univ, u, args.year, args.max_pages, args.max_details, args.delay): u["id"] for u in pending}
            completed = 0
            for fut in as_completed(futs):
                uid, ok, secs = fut.result()
                completed += 1
                (ok_list if ok else fail_list).append(uid)
                avg = (time.time() - t_all) / completed
                eta_min = round((len(pending) - completed) * avg / 60.0, 1)
                print(f"[PROGRESS {completed}/{len(pending)}] {uid} -> {'OK' if ok else 'FAIL'} ({secs}s) | ETA ~{eta_min} min")
    finally:
        prevent_windows_sleep(False)

    print(f"\n=== OVERNIGHT RUN COMPLETE === OK={len(ok_list)}, FAIL={len(fail_list)} ({fail_list})")


if __name__ == "__main__":
    main()
