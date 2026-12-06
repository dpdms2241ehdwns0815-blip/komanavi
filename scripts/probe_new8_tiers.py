"""Run bounded, read-only Phase 3 catalogue probes and optionally retain measurements."""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from lib.completeness_oracle import EXPECTED_COUNTS_PATH
from lib.failure_guard import in_maintenance_window, mask_sensitive_text
from lib.university_registry import PUBLIC_CATALOG_ENGINES, registered_universities

LAUNCHER = Path(__file__).with_name("komanavi_launcher.py")


def benchmark(school: dict, year: str, max_pages: int) -> dict:
    uid = school["id"]
    method = PUBLIC_CATALOG_ENGINES[uid]
    window = school.get("maintenance_window_jst")
    if in_maintenance_window(window):
        return {"univ_id": uid, "engine": method, "status": "maintenance_deferred", "maintenance_window_jst": window}
    command = [sys.executable, "-X", "utf8", str(LAUNCHER), "--univ", uid,
               "--year", year, "--dry-run", "--max-pages", str(max_pages)]
    try:
        run = subprocess.run(command, cwd=LAUNCHER.parent.parent, capture_output=True,
                             encoding="utf-8", errors="replace", timeout=190)
    except subprocess.TimeoutExpired:
        return {"univ_id": uid, "engine": method, "status": "probe_timeout"}

    for line in reversed(run.stdout.splitlines()):
        _, marker, payload = line.partition("[SUMMARY_JSON] ")
        if not marker:
            continue
        try:
            summary = json.loads(payload)
        except ValueError:
            continue
        if summary.get("univ_id") != uid:
            continue
        details = summary.get("detail_completed") or 0
        elapsed = summary.get("detail_elapsed_sec")
        rate = round(elapsed / details, 3) if elapsed and details else None
        total = summary.get("site_reported_total")
        passed = (summary["status"] == "ok" and summary.get("crawled", 0) >= 1
                  and details >= 1 and summary.get("avg_detail_chars", 0) >= 300)
        diagnostic = summary.get("failure_guard") or {}
        return {
            "univ_id": uid, "engine": method, "status": "ok" if passed else "failed",
            "tier": summary.get("verified_tier") if passed else None,
            "http_status": summary.get("http_status"), "site_reported_total": total,
            "max_reported_partition_total": summary.get("max_reported_partition_total"),
            "discovered": summary.get("discovered"), "detail_completed": details,
            "avg_detail_chars": summary.get("avg_detail_chars"), "seconds_per_detail": rate,
            "estimated_full_minutes": round(rate * total / 60, 1) if rate is not None and total is not None else None,
            "elapsed_sec": summary.get("elapsed_sec"), "pages": summary.get("pages_crawled"),
            "category": diagnostic.get("category"),
            "error": mask_sensitive_text(summary.get("error") or "").split("\n", 1)[0][:200],
        }
    return {"univ_id": uid, "engine": method, "status": "no_crawl_summary", "exit_code": run.returncode}


def update_expected_counts(year: str, rows: list[dict]) -> None:
    data = json.loads(EXPECTED_COUNTS_PATH.read_text(encoding="utf-8"))
    for row in rows:
        entry = data["universities"][row["univ_id"]]["years"].setdefault(str(year), {})
        result = {key: value for key, value in row.items() if key != "univ_id"}
        if row["status"] == "ok" or (entry.get("phase3_probe") or {}).get("status") != "ok":
            entry["phase3_probe"] = result
            entry.pop("phase3_latest_attempt", None)
        else:
            entry["phase3_latest_attempt"] = result
    temporary = EXPECTED_COUNTS_PATH.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(EXPECTED_COUNTS_PATH)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--year", default="2026")
    parser.add_argument("--univ", action="append", choices=sorted(PUBLIC_CATALOG_ENGINES))
    parser.add_argument("--max-pages", type=int, choices=(1, 2), default=2)
    parser.add_argument("--write-expected-counts", action="store_true")
    args = parser.parse_args()
    ids = set(args.univ or PUBLIC_CATALOG_ENGINES)
    schools = [row for row in registered_universities() if row["id"] in ids]
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(lambda school: benchmark(school, args.year, args.max_pages), schools))
    if args.write_expected_counts:
        update_expected_counts(args.year, results)
    print(json.dumps(results, ensure_ascii=False, indent=2))
    return int(any(row["status"] != "ok" for row in results))


if __name__ == "__main__":
    raise SystemExit(main())
