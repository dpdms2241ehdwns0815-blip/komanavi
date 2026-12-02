#!/usr/bin/env python3
"""
KomaNavi v13.10 — Autonomous Verification Guardian (`scripts/komanavi_v12_guardian.py`)
=======================================================================================
Responsibilities:
  1. Merges 4-Shard artifacts (`data/shard_result_0..3.json`) + DB state (`crawl_health_logs`,
     `university_circuit_breakers`, `get_db_size_mb_v10`).
  2. Automatically filters out isolated canary namespaces (`__canary_*__`) from all
     50-university production metrics and reports!
  3. Classifies all 50 universities into the 8 canonical statuses:
       - `HEALTHY` (includes `UNCHANGED_SKIP` with separate `skipped_count` counter)
       - `MAINTENANCE_DEFERRED` (zero Circuit Breaker penalty)
       - `YEAR_NOT_OPENED_YET`
       - `TRANSIENT` (1-2 consecutive failures, Circuit Breaker still `CLOSED`)
       - `DRIFT_QUARANTINED`
       - `AUTH_WALL_DETECTED`
       - `CIRCUIT_OPEN` (3+ consecutive real failures -> 72h quarantine)
       - `BROKEN`
  4. Executes Post-Merge anomaly check -> triggers 3-second `trigger_post_merge_dr_rollback`
     on severe drift/corruption, runs lock-aware `storage_gc`, computes 420MB D-Day forecast,
     persists `crawl_run_metrics`, and writes `data/v12_health_report.json`.

Usage:
  python scripts/komanavi_v12_guardian.py --self-test
  python scripts/komanavi_v12_guardian.py --shards-dir data --trigger-source schedule
"""

from __future__ import annotations

import argparse
import glob
import json
import math
import os
import sys
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from lib.db_skip_helper import (  # noqa: E402
    build_minimal_upsert_headers,
    decode_http_body,
    get_supabase_env,
    load_env,
    validate_select_columns,
)
from lib.data_integrity_gate import (  # noqa: E402
    CircuitBreakerStateMachine,
    trigger_post_merge_dr_rollback,
)
from lib.distributed_lock import call_v13_rpc  # noqa: E402
from lib.storage_gc import StorageGcReport, run_storage_gc  # noqa: E402

REGISTRY_PATH = SCRIPT_DIR / "komanavi_verified_urls_50.json"
DEFAULT_REPORT_PATH = REPO_ROOT / "data" / "v12_health_report.json"

CANONICAL_8_STATUSES = (
    "HEALTHY",
    "MAINTENANCE_DEFERRED",
    "YEAR_NOT_OPENED_YET",
    "TRANSIENT",
    "DRIFT_QUARANTINED",
    "AUTH_WALL_DETECTED",
    "CIRCUIT_OPEN",
    "BROKEN",
)


def is_canary_university_id(univ_id: str) -> bool:
    """Return True if `univ_id` belongs to an isolated canary namespace (`__canary_*__`)."""
    u = (univ_id or "").strip()
    return u.startswith("__canary_") and u.endswith("__")


def load_50_university_ids() -> List[str]:
    with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    return [str(u["id"]) for u in data.get("universities", []) if not is_canary_university_id(str(u.get("id", "")))]


def estimate_420mb_dday(current_size_mb: float, recent_sizes_mb: List[float], interval_days: float = 3.5) -> Optional[int]:
    """
    Forecast days remaining until DB reaches the 420 MB Stage-2 threshold.
    Returns `0` if already >= 420 MB, or `None` if growth rate is <= 0.
    """
    if current_size_mb >= 420.0:
        return 0
    if len(recent_sizes_mb) < 2:
        return None
    oldest = float(recent_sizes_mb[0])
    newest = float(recent_sizes_mb[-1])
    spans = max(1, len(recent_sizes_mb) - 1)
    daily_growth = (newest - oldest) / (spans * max(0.5, float(interval_days)))
    if daily_growth <= 0.01:
        return None
    remaining_mb = 420.0 - current_size_mb
    return max(1, int(math.ceil(remaining_mb / daily_growth)))


def classify_university_status(
    univ_id: str,
    raw_entry: Dict[str, Any],
    prev_breaker: Optional[Dict[str, Any]],
    *,
    now_utc: Optional[datetime] = None,
) -> Tuple[str, Dict[str, Any], bool]:
    """
    Classify a single university into one of the 8 canonical statuses and compute its
    updated `university_circuit_breakers` row.
    Returns `(canonical_status, updated_breaker_row, was_unchanged_skip)`.
    """
    ref_now = now_utc or datetime.now(timezone.utc)
    raw_status = str(raw_entry.get("status") or "HEALTHY").strip().upper()
    reason = str(raw_entry.get("reason") or raw_entry.get("error") or "")

    # Check if already in active 72h CIRCUIT_OPEN quarantine
    can_run, eff_breaker_state, _ = CircuitBreakerStateMachine.check_permission(prev_breaker, now_utc=ref_now)
    if not can_run and eff_breaker_state == "OPEN" and raw_status not in ("HEALTHY", "UNCHANGED_SKIP"):
        return "CIRCUIT_OPEN", dict(prev_breaker or {"university_id": univ_id, "state": "OPEN"}), False

    if raw_status in ("HEALTHY", "OK"):
        next_cb = CircuitBreakerStateMachine.transition(univ_id, prev_breaker, "HEALTHY", now_utc=ref_now)
        return "HEALTHY", next_cb, False

    if raw_status in ("UNCHANGED_SKIP", "SKIPPED", "DEFERRED_NEXT_RUN", "PARTIAL_TIME_BUDGET", "GEO_LOCAL_ONLY", "POLICY_EXCLUDED"):
        next_cb = CircuitBreakerStateMachine.transition(univ_id, prev_breaker, raw_status, now_utc=ref_now)
        return "HEALTHY", next_cb, (raw_status == "UNCHANGED_SKIP")

    if raw_status == "MAINTENANCE_DEFERRED":
        next_cb = CircuitBreakerStateMachine.transition(univ_id, prev_breaker, "MAINTENANCE_DEFERRED", now_utc=ref_now)
        return "MAINTENANCE_DEFERRED", next_cb, False

    if raw_status == "YEAR_NOT_OPENED_YET":
        next_cb = CircuitBreakerStateMachine.transition(univ_id, prev_breaker, "YEAR_NOT_OPENED_YET", now_utc=ref_now)
        return "YEAR_NOT_OPENED_YET", next_cb, False

    if raw_status == "AUTH_WALL_DETECTED":
        next_cb = CircuitBreakerStateMachine.transition(
            univ_id,
            prev_breaker,
            "AUTH_WALL_DETECTED",
            error_message=reason,
            now_utc=ref_now,
        )
        if next_cb["state"] == "OPEN":
            return "CIRCUIT_OPEN", next_cb, False
        return "AUTH_WALL_DETECTED", next_cb, False

    if raw_status == "DRIFT_QUARANTINED":
        next_cb = CircuitBreakerStateMachine.transition(
            univ_id,
            prev_breaker,
            "DRIFT_QUARANTINED",
            error_message=reason,
            now_utc=ref_now,
        )
        if next_cb["state"] == "OPEN":
            return "CIRCUIT_OPEN", next_cb, False
        return "DRIFT_QUARANTINED", next_cb, False

    # Failure (`BROKEN` / `FAILED`)
    next_cb = CircuitBreakerStateMachine.transition(
        univ_id,
        prev_breaker,
        "BROKEN",
        error_message=reason or "crawl_failed",
        now_utc=ref_now,
    )
    if next_cb["state"] == "OPEN":
        return "CIRCUIT_OPEN", next_cb, False
    if int(next_cb.get("consecutive_failures") or 0) == 1 and raw_entry.get("transient_hint") is True:
        return "TRANSIENT", next_cb, False
    return "BROKEN", next_cb, False


def merge_and_evaluate_shards(
    shard_payloads: List[Dict[str, Any]],
    *,
    known_univ_ids: Optional[List[str]] = None,
    existing_breakers: Optional[Dict[str, Dict[str, Any]]] = None,
    db_size_mb: float = 15.0,
    recent_db_sizes_mb: Optional[List[float]] = None,
    gc_reclaimed_kb: float = 0.0,
    stale_tips_invalidated: int = 0,
    post_merge_rollbacks: Optional[List[Dict[str, Any]]] = None,
    trigger_source: str = "schedule",
    run_id: Optional[str] = None,
    now_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Merge 4-Shard JSON summaries into a unified 50-university health report,
    automatically stripping any `__canary_*__` test entries from production totals.
    """
    ref_now = now_utc or datetime.now(timezone.utc)
    prod_ids = known_univ_ids if known_univ_ids is not None else load_50_university_ids()
    breakers_in = existing_breakers or {}

    merged_raw: Dict[str, Dict[str, Any]] = {}
    excluded_canaries: List[str] = []
    max_runtime_sec = 0

    for sp in shard_payloads:
        max_runtime_sec = max(max_runtime_sec, int(sp.get("runtime_sec") or 0))
        univ_dict = sp.get("universities") or {}
        for uid, entry in univ_dict.items():
            if is_canary_university_id(uid):
                excluded_canaries.append(uid)
                continue
            merged_raw[uid] = dict(entry)

    by_status: Dict[str, List[str]] = {k: [] for k in CANONICAL_8_STATUSES}
    updated_breakers: Dict[str, Dict[str, Any]] = {}
    per_university: Dict[str, Dict[str, Any]] = {}
    skipped_count = 0
    deferred_next_run_count = 0

    for uid in prod_ids:
        raw_entry = merged_raw.get(uid, {"university_id": uid, "status": "UNCHANGED_SKIP"})
        if str(raw_entry.get("status") or "").upper() in ("DEFERRED_NEXT_RUN", "PARTIAL_TIME_BUDGET", "GEO_LOCAL_ONLY", "POLICY_EXCLUDED"):
            deferred_next_run_count += 1
        canon_status, next_cb, was_skip = classify_university_status(
            uid,
            raw_entry,
            breakers_in.get(uid),
            now_utc=ref_now,
        )
        if was_skip:
            skipped_count += 1
        by_status[canon_status].append(uid)
        updated_breakers[uid] = next_cb
        per_university[uid] = {
            "university_id": uid,
            "status": canon_status,
            "raw_status": raw_entry.get("status", "UNCHANGED_SKIP"),
            "crawled": int(raw_entry.get("crawled") or 0),
            "synced": int(raw_entry.get("synced") or 0),
            "reason": raw_entry.get("reason") or raw_entry.get("error") or "",
            "consecutive_failures": next_cb["consecutive_failures"],
            "circuit_state": next_cb["state"],
        }

    dday_420 = estimate_420mb_dday(db_size_mb, recent_db_sizes_mb or [db_size_mb])
    eff_run_id = run_id or f"v13-{ref_now.strftime('%Y%m%dT%H%M%SZ')}-{uuid.uuid4().hex[:6]}"

    deferred_total = (
        len(by_status["MAINTENANCE_DEFERRED"])
        + len(by_status["YEAR_NOT_OPENED_YET"])
        + deferred_next_run_count
    )

    metrics_row = {
        "run_id": eff_run_id,
        "trigger_source": trigger_source,
        "healthy_count": len(by_status["HEALTHY"]),
        "skipped_count": skipped_count,
        "deferred_count": deferred_total,
        "broken_count": len(by_status["BROKEN"]) + len(by_status["CIRCUIT_OPEN"]) + len(by_status["AUTH_WALL_DETECTED"]),
        "quarantined_count": len(by_status["DRIFT_QUARANTINED"]),
        "stale_tips_invalidated": int(stale_tips_invalidated),
        "gc_reclaimed_kb": round(float(gc_reclaimed_kb), 2),
        "db_size_mb": round(float(db_size_mb), 2),
        "runtime_sec": max_runtime_sec,
        "created_at": ref_now.isoformat(),
    }

    return {
        "version": "13.10",
        "generated_at": ref_now.isoformat(),
        "run_id": eff_run_id,
        "trigger_source": trigger_source,
        "total_production_universities": len(prod_ids),
        "excluded_canary_ids": sorted(set(excluded_canaries)),
        "counts_by_status": {k: len(v) for k, v in by_status.items()},
        "universities_by_status": by_status,
        "db_capacity": {
            "db_size_mb": round(float(db_size_mb), 2),
            "stage_2_guard_mb": 420.0,
            "stage_3_emergency_mb": 470.0,
            "projected_420mb_dday": dday_420,
        },
        "storage_gc_reclaimed_kb": round(float(gc_reclaimed_kb), 2),
        "stale_tips_invalidated": int(stale_tips_invalidated),
        "post_merge_rollbacks": post_merge_rollbacks or [],
        "crawl_run_metrics": metrics_row,
        "updated_circuit_breakers": updated_breakers,
        "universities": per_university,
    }


def _fetch_breakers_from_db(base_url: str, service_key: str) -> Dict[str, Dict[str, Any]]:
    sel = validate_select_columns("university_id,state,consecutive_failures,opened_until,last_error,updated_at")
    req = urllib.request.Request(
        f"{base_url}/rest/v1/university_circuit_breakers?select={urllib.parse.quote(sel, safe=',')}",
        headers={
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Accept": "application/json",
            "Accept-Encoding": "gzip",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            txt = decode_http_body(resp.read(), resp.headers.get("Content-Encoding"))
            rows = json.loads(txt) if txt.strip() else []
            return {str(r["university_id"]): r for r in rows if r.get("university_id")}
    except Exception:
        return {}


def _persist_guardian_to_db(base_url: str, service_key: str, report: Dict[str, Any]) -> None:
    headers = build_minimal_upsert_headers(service_key)
    cb_rows = list((report.get("updated_circuit_breakers") or {}).values())
    if cb_rows:
        try:
            req_cb = urllib.request.Request(
                f"{base_url}/rest/v1/university_circuit_breakers?on_conflict=university_id",
                data=json.dumps(cb_rows, ensure_ascii=False).encode("utf-8"),
                headers=headers,
                method="POST",
            )
            with urllib.request.urlopen(req_cb, timeout=20) as resp:
                _ = resp.status
        except Exception as exc:
            sys.stderr.write(f"[WARN] Could not persist university_circuit_breakers: {exc}\n")

    metrics_row = report.get("crawl_run_metrics")
    if metrics_row:
        try:
            req_m = urllib.request.Request(
                f"{base_url}/rest/v1/crawl_run_metrics?on_conflict=run_id",
                data=json.dumps([metrics_row], ensure_ascii=False).encode("utf-8"),
                headers=headers,
                method="POST",
            )
            with urllib.request.urlopen(req_m, timeout=20) as resp:
                _ = resp.status
        except Exception as exc:
            sys.stderr.write(f"[WARN] Could not persist crawl_run_metrics: {exc}\n")


def execute_guardian_pipeline(
    *,
    shards_dir: str = str(REPO_ROOT / "data"),
    output_path: str = str(DEFAULT_REPORT_PATH),
    trigger_source: str = "schedule",
    run_gc: bool = True,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """Full Guardian execution: load shards, run DR rollback on post-merge anomalies, run GC, save report."""
    load_env()
    shard_files = sorted(glob.glob(os.path.join(shards_dir, "shard_result_*.json")))
    shard_payloads: List[Dict[str, Any]] = []
    for sf in shard_files:
        try:
            with open(sf, "r", encoding="utf-8") as f:
                shard_payloads.append(json.load(f))
        except Exception as exc:
            sys.stderr.write(f"[WARN] Failed reading shard {sf}: {exc}\n")

    db_size_mb = 0.0
    breakers: Dict[str, Dict[str, Any]] = {}
    gc_kb = 0.0
    rollbacks: List[Dict[str, Any]] = []

    has_env = bool(os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY"))
    if has_env and not dry_run:
        base_url, service_key = get_supabase_env()
        try:
            sz = call_v13_rpc("get_db_size_mb_v10", {}, base_url=base_url, service_key=service_key)
            db_size_mb = float(sz or 0.0)
        except Exception:
            db_size_mb = 0.0

        breakers = _fetch_breakers_from_db(base_url, service_key)

        # Check for post-merge anomaly flags in shard payloads -> immediate 3s DR rollback
        for sp in shard_payloads:
            for uid, u_res in (sp.get("universities") or {}).items():
                if is_canary_university_id(uid):
                    continue
                if u_res.get("post_merge_anomaly") is True:
                    rb = trigger_post_merge_dr_rollback(
                        uid,
                        reason=str(u_res.get("reason") or "post_merge_anomaly"),
                        base_url=base_url,
                        service_key=service_key,
                    )
                    rollbacks.append(rb)

        if run_gc:
            try:
                gc_rep: StorageGcReport = run_storage_gc(base_url=base_url, service_key=service_key, dry_run=False)
                gc_kb = gc_rep.reclaimed_kb
            except Exception as exc:
                sys.stderr.write(f"[WARN] Guardian Storage GC skipped: {exc}\n")

    report = merge_and_evaluate_shards(
        shard_payloads,
        existing_breakers=breakers,
        db_size_mb=db_size_mb,
        gc_reclaimed_kb=gc_kb,
        post_merge_rollbacks=rollbacks,
        trigger_source=trigger_source,
    )

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as out_f:
        json.dump(report, out_f, ensure_ascii=False, indent=2)

    if has_env and not dry_run:
        base_url, service_key = get_supabase_env()
        _persist_guardian_to_db(base_url, service_key, report)

    return report


def run_self_test() -> None:
    """
    Verify:
      1. `__canary_waseda__` is 100% excluded from production 50-university counts.
      2. All 8 canonical statuses classify accurately (`HEALTHY`, `MAINTENANCE_DEFERRED`,
         `YEAR_NOT_OPENED_YET`, `TRANSIENT`, `DRIFT_QUARANTINED`, `AUTH_WALL_DETECTED`,
         `CIRCUIT_OPEN`, `BROKEN`).
      3. `MAINTENANCE_DEFERRED` does NOT increment `consecutive_failures`.
      4. 3rd consecutive `BROKEN` transitions university into `CIRCUIT_OPEN`.
      5. 420MB D-Day forecast computes accurately.
    """
    assert is_canary_university_id("__canary_waseda__") is True
    assert is_canary_university_id("waseda") is False

    dday = estimate_420mb_dday(300.0, [270.0, 285.0, 300.0], interval_days=3.0)
    assert dday == 24, f"Expected 24 days ((420-300)/5MB/day), got {dday}"
    assert estimate_420mb_dday(425.0, [410.0, 425.0]) == 0

    fake_shards = [
        {
            "runtime_sec": 620,
            "universities": {
                "__canary_waseda__": {"university_id": "__canary_waseda__", "status": "BROKEN", "reason": "canary"},
                "utokyo": {"university_id": "utokyo", "status": "HEALTHY"},
                "kyoto": {"university_id": "kyoto", "status": "UNCHANGED_SKIP"},
                "meiji": {"university_id": "meiji", "status": "PARTIAL_TIME_BUDGET", "reason": "180s cap"},
                "konan": {"university_id": "konan", "status": "MAINTENANCE_DEFERRED", "reason": "02:00-05:30 JST"},
                "ocha": {"university_id": "ocha", "status": "YEAR_NOT_OPENED_YET"},
            },
        },
        {
            "runtime_sec": 710,
            "universities": {
                "fukuoka": {"university_id": "fukuoka", "status": "BROKEN", "transient_hint": True},
                "nihon": {"university_id": "nihon", "status": "DRIFT_QUARANTINED", "reason": "25% count drop"},
                "sophia": {"university_id": "sophia", "status": "AUTH_WALL_DETECTED", "reason": "SAML SSO"},
                "waseda": {"university_id": "waseda", "status": "BROKEN", "reason": "selector mismatch"},
                "toyo": {"university_id": "toyo", "status": "BROKEN", "reason": "3rd failure -> open"},
            },
        },
    ]

    prev_cb = {
        "konan": {"university_id": "konan", "state": "CLOSED", "consecutive_failures": 2},
        "toyo": {"university_id": "toyo", "state": "CLOSED", "consecutive_failures": 2},
    }
    prod_subset = ["utokyo", "kyoto", "meiji", "konan", "ocha", "fukuoka", "nihon", "sophia", "waseda", "toyo"]
    rep = merge_and_evaluate_shards(
        fake_shards,
        known_univ_ids=prod_subset,
        existing_breakers=prev_cb,
        db_size_mb=18.5,
        recent_db_sizes_mb=[14.5, 16.5, 18.5],
        gc_reclaimed_kb=128.5,
        stale_tips_invalidated=7,
    )

    assert rep["excluded_canary_ids"] == ["__canary_waseda__"]
    assert "__canary_waseda__" not in rep["universities"]
    counts = rep["counts_by_status"]
    assert counts["HEALTHY"] == 3  # utokyo + kyoto (UNCHANGED_SKIP) + meiji (PARTIAL_TIME_BUDGET)
    assert rep["crawl_run_metrics"]["deferred_count"] == 3  # konan + ocha + meiji (PARTIAL_TIME_BUDGET)
    assert counts["MAINTENANCE_DEFERRED"] == 1
    assert counts["YEAR_NOT_OPENED_YET"] == 1
    assert counts["TRANSIENT"] == 1
    assert counts["DRIFT_QUARANTINED"] == 1
    assert counts["AUTH_WALL_DETECTED"] == 1
    assert counts["BROKEN"] == 1
    assert counts["CIRCUIT_OPEN"] == 1  # toyo hit 3rd consecutive failure!
    assert rep["updated_circuit_breakers"]["konan"]["consecutive_failures"] == 2, "Maintenance must not penalize!"
    assert rep["crawl_run_metrics"]["skipped_count"] == 1
    assert rep["crawl_run_metrics"]["stale_tips_invalidated"] == 7

    print(
        "[SELF-TEST PASSED] komanavi_v12_guardian verified "
        "(8-status-taxonomy=OK, canary-excluded=OK, 420MB-dday=OK, zero-maintenance-penalty=OK)."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v13 Autonomous Verification Guardian")
    parser.add_argument("--shards-dir", default=str(REPO_ROOT / "data"))
    parser.add_argument("--output", default=str(DEFAULT_REPORT_PATH))
    parser.add_argument("--trigger-source", default="schedule")
    parser.add_argument("--no-gc", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    rep = execute_guardian_pipeline(
        shards_dir=args.shards_dir,
        output_path=args.output,
        trigger_source=args.trigger_source,
        run_gc=not args.no_gc,
        dry_run=args.dry_run,
    )
    print(json.dumps(rep["crawl_run_metrics"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
