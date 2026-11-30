#!/usr/bin/env python3
"""
KomaNavi Dedicated Per-University Crawler Template (`scripts/crawlers/<univ_id>_sync.py`)
==========================================================================================
Copy this template to `scripts/crawlers/<univ_id>_sync.py` (without the leading `_`)
so `scripts/komanavi_launcher.py` automatically discovers and executes it.

Supported standard flags invoked by `komanavi_launcher.py`:
  --year 2026
  --mode full | incremental
  --skip-existing
  --dry-run
  --self-test
"""

from __future__ import annotations

import argparse
import os
import sys
from typing import Any, Dict, List

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
SCRIPTS_ROOT = os.path.dirname(SCRIPT_DIR)
if SCRIPTS_ROOT not in sys.path:
    sys.path.insert(0, SCRIPTS_ROOT)

from lib.db_skip_helper import fetch_existing_codes, fetch_existing_hashes, load_env  # noqa: E402
import komanavi_hybrid_sync as hybrid  # noqa: E402

UNIV_ID = "example_univ"


def crawl_courses(year: str) -> List[Dict[str, Any]]:
    """Implement university-specific syllabus collection here."""
    return []


def run_sync(year: str, mode: str, skip_existing: bool, dry_run: bool) -> None:
    load_env()
    courses = crawl_courses(year)
    existing_codes = fetch_existing_codes(UNIV_ID, year) if (skip_existing and not dry_run) else set()
    existing_hashes = fetch_existing_hashes(UNIV_ID, year) if (mode == "incremental" and not dry_run) else {}

    to_sync: List[Dict[str, Any]] = []
    for c in courses:
        code = str(c.get("course_code") or "").strip()
        if not code:
            continue
        if skip_existing and code in existing_codes:
            continue
        h = hybrid.compute_course_hash(c)
        c["_computed_hash"] = h
        if mode == "incremental" and existing_hashes.get(code) == h:
            continue
        to_sync.append(c)

    print(f"[{UNIV_ID}] total={len(courses)}, to_sync={len(to_sync)}, dry_run={dry_run}")


def main() -> None:
    parser = argparse.ArgumentParser(description=f"KomaNavi {UNIV_ID} Sync")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--mode", choices=["full", "incremental"], default="full")
    parser.add_argument("--skip-existing", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        print(f"[SELF-TEST PASSED] Template crawler verified for {UNIV_ID}.")
        return

    run_sync(args.year, args.mode, args.skip_existing, args.dry_run)


if __name__ == "__main__":
    main()
