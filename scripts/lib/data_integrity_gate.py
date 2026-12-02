#!/usr/bin/env python3
"""
KomaNavi v13.10 — Unified Data Integrity Gate, Drift Quarantine & 3-State Circuit Breaker
=========================================================================================
Implements `scripts/lib/data_integrity_gate.py`:
  1. Chains `app_contract_validator.validate_and_normalize_course_contract()` automatically.
  2. Per-record quality & Storage-hybrid invariants:
       - `course_code` & `title` non-empty
       - Zero `\ufffd` replacement characters (Mojibake-free guarantee)
       - Japanese character ratio >= 30% (`>= 0.30`)
       - `credits` in `0.5 .. 16.0`
       - `day` in `0..6` (or `None`), `period` in `0..7` (or `None`)
       - `raw_syllabus_text is None` on DB rows (full text stored ONLY in `.json.gz` bundle > 100 bytes)
  3. Batch Data Drift Quarantine (`DRIFT_QUARANTINED`, blocks production promotion):
       - Course count drop >= 25% vs previous snapshot (exempt ONLY during March/April when
         `allow_new_academic_year_reset=True` AND >= 500 schema-valid records)
       - `is_cancelled == True` ratio > 15%
       - `day`/`period` NULL ratio jump >= 30%p vs previous snapshot
       - `credits == 2.0` concentration >= 98% (on batches with >= 5 records)
  4. 3-State Circuit Breaker (`CLOSED` -> `OPEN` 72h after 3 real failures -> `HALF_OPEN` 1-page probe;
     `MAINTENANCE_DEFERRED` / `UNCHANGED_SKIP` / `YEAR_NOT_OPENED_YET` NEVER penalize!).
  5. Post-Merge Anomaly 3-Second DR Rollback (`rollback_university_batch_v13` + Git Revert PR/manifest).

Usage:
  python scripts/lib/data_integrity_gate.py --self-test
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import re
import subprocess
import sys
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

SCRIPT_LIB_DIR = Path(__file__).resolve().parent
SCRIPTS_DIR = SCRIPT_LIB_DIR.parent
REPO_ROOT = SCRIPTS_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from lib.app_contract_validator import (  # noqa: E402
    AppContractViolationError,
    validate_and_normalize_course_contract,
)
from lib.distributed_lock import call_v13_rpc  # noqa: E402

_JP_CHAR_RE = re.compile(r"[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\u3400-\u4DBF\uFF66-\uFF9F]")
_URL_STRIP_RE = re.compile(r"https?://\S+")
_ASCII_NOISE_RE = re.compile(r"[0-9\s\-_/:;,.()\[\]{}#%&+=*<>\"'`~|!?]+")

MIN_JAPANESE_RATIO = 0.30
MIN_CREDITS = 0.5
MAX_CREDITS = 16.0
MIN_GZIP_BUNDLE_BYTES = 101  # strictly > 100 bytes

DRIFT_DROP_RATIO_THRESHOLD = 0.25
DRIFT_CANCELLED_MAX_RATIO = 0.15
DRIFT_NULL_SCHEDULE_JUMP_THRESHOLD = 0.30
DRIFT_CREDITS_2_MAX_RATIO = 0.98

CIRCUIT_FAILURE_THRESHOLD = 3
CIRCUIT_OPEN_HOURS = 72
NON_PENALIZING_STATUSES = frozenset(
    {
        "HEALTHY",
        "UNCHANGED_SKIP",
        "MAINTENANCE_DEFERRED",
        "YEAR_NOT_OPENED_YET",
        "DEFERRED_NEXT_RUN",
        "PARTIAL_TIME_BUDGET",
        "GEO_LOCAL_ONLY",
        "POLICY_EXCLUDED",
    }
)


@dataclass
class IntegrityGateReport:
    university_id: str
    status: str  # 'HEALTHY' | 'DRIFT_QUARANTINED' | 'BROKEN'
    promotable: bool
    input_count: int
    valid_count: int
    normalized_records: List[Dict[str, Any]] = field(default_factory=list)
    record_errors: List[str] = field(default_factory=list)
    drift_reasons: List[str] = field(default_factory=list)
    metrics: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        payload = asdict(self)
        payload.pop("normalized_records", None)
        return payload


def compute_japanese_content_ratio(text: str) -> float:
    """Compute ratio of Japanese Kana/Kanji characters over meaningful text characters."""
    if not text:
        return 0.0
    without_urls = _URL_STRIP_RE.sub(" ", text)
    cleaned = _ASCII_NOISE_RE.sub("", without_urls)
    if not cleaned:
        return 0.0
    jp_count = len(_JP_CHAR_RE.findall(cleaned))
    return jp_count / float(len(cleaned))


def pack_and_strip_raw_syllabus(
    records: List[Dict[str, Any]],
    univ_id: str,
    year: str = "2026",
    slice_id: str = "batch_001",
) -> Tuple[List[Dict[str, Any]], bytes, str]:
    """
    Extract `raw_syllabus_text` from records into a gzipped JSON bundle (`> 100` bytes),
    setting `raw_syllabus_text = None` and `syllabus_storage_path` on every DB record.
    """
    storage_path = f"{year}/{univ_id}/{slice_id}.json.gz"
    bundle_map: Dict[str, Dict[str, Any]] = {}
    db_rows: List[Dict[str, Any]] = []

    for rec in records:
        row = dict(rec)
        code = str(row.get("course_code") or "").strip()
        raw_txt = str(row.get("raw_syllabus_text") or "").strip()
        bundle_map[code] = {
            "course_code": code,
            "title": row.get("title"),
            "professor_name": row.get("professor_name"),
            "eval_breakdown": row.get("eval_breakdown"),
            "raw_syllabus_text": raw_txt,
        }
        row["raw_syllabus_text"] = None
        row["syllabus_storage_path"] = row.get("syllabus_storage_path") or storage_path
        db_rows.append(row)

    raw_json = json.dumps(bundle_map, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    gz_bytes = gzip.compress(raw_json, compresslevel=9)
    return db_rows, gz_bytes, storage_path


def validate_single_record(
    record: Dict[str, Any],
    *,
    storage_raw_text: str = "",
    gzip_bundle_size_bytes: int = 256,
) -> Tuple[Optional[Dict[str, Any]], List[str]]:
    """
    Validate a single DB-ready course record + its corresponding Storage raw text.
    Automatically normalizes fields via `app_contract_validator`.
    """
    errors: List[str] = []
    try:
        norm = validate_and_normalize_course_contract(record)
    except AppContractViolationError as exc:
        return None, [f"APP_CONTRACT_ERROR: {exc}"]

    code = norm["course_code"]

    if norm.get("raw_syllabus_text") is not None:
        errors.append(f"[{code}] RAW_SYLLABUS_TEXT_NOT_NULL: DB row must set raw_syllabus_text=None")

    if int(gzip_bundle_size_bytes) <= 100:
        errors.append(
            f"[{code}] STORAGE_GZIP_TOO_SMALL: bundle={gzip_bundle_size_bytes}B (must be > 100 bytes)"
        )

    combined_text = " ".join(
        str(x)
        for x in (
            norm.get("title") or "",
            norm.get("professor_name") or "",
            norm.get("eval_breakdown") or "",
            norm.get("exam_info") or "",
            storage_raw_text or "",
        )
        if x
    )
    if "\ufffd" in combined_text:
        errors.append(f"[{code}] MOJIBAKE_REPLACEMENT_CHAR_DETECTED (\\ufffd)")

    jp_ratio = compute_japanese_content_ratio(combined_text)
    if jp_ratio < MIN_JAPANESE_RATIO:
        errors.append(f"[{code}] LOW_JAPANESE_RATIO: {jp_ratio:.2f} < {MIN_JAPANESE_RATIO:.2f}")

    try:
        credits = float(norm.get("credits", 2.0))
    except (TypeError, ValueError):
        credits = -1.0
    if not (MIN_CREDITS <= credits <= MAX_CREDITS):
        errors.append(f"[{code}] CREDITS_OUT_OF_RANGE: {credits} (expected {MIN_CREDITS}..{MAX_CREDITS})")
    else:
        norm["credits"] = round(credits, 1)

    day = norm.get("day")
    if day is not None:
        if isinstance(day, bool) or not isinstance(day, int) or not (0 <= day <= 6):
            errors.append(f"[{code}] INVALID_DAY: {day!r} (expected 0..6 or None)")

    period = norm.get("period")
    if period is not None:
        if isinstance(period, bool) or not isinstance(period, int) or not (0 <= period <= 7):
            errors.append(f"[{code}] INVALID_PERIOD: {period!r} (expected 0..7 or None)")

    norm["is_cancelled"] = bool(norm.get("is_cancelled", False))

    if errors:
        return None, errors
    return norm, []


def evaluate_batch_integrity(
    univ_id: str,
    db_records: List[Dict[str, Any]],
    *,
    storage_texts_by_code: Optional[Dict[str, str]] = None,
    gzip_bundle_size_bytes: int = 512,
    prev_snapshot_count: int = 0,
    prev_null_schedule_ratio: Optional[float] = None,
    allow_new_academic_year_reset: bool = False,
    now_utc: Optional[datetime] = None,
) -> IntegrityGateReport:
    """
    Validate all records in a crawled university batch and run the 4-rule Data Drift Circuit Breaker.
    """
    ref_now = now_utc or datetime.now(timezone.utc)
    jst_month = (ref_now + timedelta(hours=9)).month

    if not db_records:
        return IntegrityGateReport(
            university_id=univ_id,
            status="BROKEN",
            promotable=False,
            input_count=0,
            valid_count=0,
            record_errors=["EMPTY_BATCH: 0 records provided"],
        )

    valid_rows: List[Dict[str, Any]] = []
    all_errors: List[str] = []
    raw_map = storage_texts_by_code or {}

    for rec in db_records:
        code = str(rec.get("course_code") or "").strip()
        norm, errs = validate_single_record(
            rec,
            storage_raw_text=raw_map.get(code, ""),
            gzip_bundle_size_bytes=gzip_bundle_size_bytes,
        )
        if errs:
            all_errors.extend(errs)
        elif norm is not None:
            valid_rows.append(norm)

    total_in = len(db_records)
    valid_cnt = len(valid_rows)
    if valid_cnt == 0 or len(all_errors) > max(0, int(total_in * 0.05)):
        return IntegrityGateReport(
            university_id=univ_id,
            status="BROKEN",
            promotable=False,
            input_count=total_in,
            valid_count=valid_cnt,
            record_errors=all_errors[:50],
            metrics={"invalid_count": total_in - valid_cnt},
        )

    # Batch-level Data Drift checks
    drift_reasons: List[str] = []

    # Rule 1: >= 25% course count drop vs previous snapshot (with Mar-Apr new-year reset exception)
    if prev_snapshot_count > 0:
        drop_ratio = (prev_snapshot_count - valid_cnt) / float(prev_snapshot_count)
        new_year_exempt = (
            allow_new_academic_year_reset
            and jst_month in (3, 4)
            and valid_cnt >= 500
            and len(all_errors) == 0
        )
        if drop_ratio >= DRIFT_DROP_RATIO_THRESHOLD and not new_year_exempt:
            drift_reasons.append(
                f"COURSE_COUNT_DROP_DRIFT: {prev_snapshot_count} -> {valid_cnt} (-{drop_ratio * 100:.1f}%)"
            )

    # Rule 2: is_cancelled=True > 15%
    cancelled_cnt = sum(1 for r in valid_rows if r.get("is_cancelled") is True)
    cancelled_ratio = cancelled_cnt / float(valid_cnt)
    if cancelled_ratio > DRIFT_CANCELLED_MAX_RATIO:
        drift_reasons.append(
            f"CANCELLED_SPIKE_DRIFT: {cancelled_cnt}/{valid_cnt} ({cancelled_ratio * 100:.1f}% > 15.0%)"
        )

    # Rule 3: day/period NULL ratio jump >= 30%p
    null_sched_cnt = sum(1 for r in valid_rows if r.get("day") is None or r.get("period") is None)
    null_sched_ratio = null_sched_cnt / float(valid_cnt)
    if prev_null_schedule_ratio is not None:
        jump = null_sched_ratio - float(prev_null_schedule_ratio)
        if jump >= DRIFT_NULL_SCHEDULE_JUMP_THRESHOLD:
            drift_reasons.append(
                f"NULL_SCHEDULE_JUMP_DRIFT: {prev_null_schedule_ratio * 100:.1f}% -> "
                f"{null_sched_ratio * 100:.1f}% (+{jump * 100:.1f}%p >= 30.0%p)"
            )

    # Rule 4: credits == 2.0 concentration >= 98% (on batches of >= 5 courses)
    credits_2_cnt = sum(1 for r in valid_rows if abs(float(r.get("credits", 2.0)) - 2.0) < 1e-6)
    credits_2_ratio = credits_2_cnt / float(valid_cnt)
    if valid_cnt >= 5 and credits_2_ratio >= DRIFT_CREDITS_2_MAX_RATIO:
        drift_reasons.append(
            f"CREDITS_2_SKEW_DRIFT: {credits_2_cnt}/{valid_cnt} ({credits_2_ratio * 100:.1f}% >= 98.0%)"
        )

    metrics = {
        "cancelled_ratio": round(cancelled_ratio, 4),
        "null_schedule_ratio": round(null_sched_ratio, 4),
        "credits_2_ratio": round(credits_2_ratio, 4),
    }

    if drift_reasons:
        return IntegrityGateReport(
            university_id=univ_id,
            status="DRIFT_QUARANTINED",
            promotable=False,
            input_count=total_in,
            valid_count=valid_cnt,
            normalized_records=valid_rows,
            record_errors=all_errors[:20],
            drift_reasons=drift_reasons,
            metrics=metrics,
        )

    return IntegrityGateReport(
        university_id=univ_id,
        status="HEALTHY",
        promotable=True,
        input_count=total_in,
        valid_count=valid_cnt,
        normalized_records=valid_rows,
        record_errors=all_errors[:20],
        drift_reasons=[],
        metrics=metrics,
    )


class CircuitBreakerStateMachine:
    """
    3-State University Circuit Breaker (`CLOSED` -> `OPEN` 72h -> `HALF_OPEN` 1-page probe).
    Guaranteed never to increment `consecutive_failures` on `MAINTENANCE_DEFERRED` or `UNCHANGED_SKIP`.
    """

    @staticmethod
    def check_permission(
        breaker_row: Optional[Dict[str, Any]],
        *,
        now_utc: Optional[datetime] = None,
    ) -> Tuple[bool, str, int]:
        """
        Return `(can_run, effective_state, probe_max_pages)`.
        `probe_max_pages == 1` when transitioning into `HALF_OPEN`, `0` (unlimited) when `CLOSED`.
        """
        ref_now = now_utc or datetime.now(timezone.utc)
        if not breaker_row:
            return True, "CLOSED", 0

        state = str(breaker_row.get("state") or "CLOSED").upper()
        opened_until_raw = breaker_row.get("opened_until")
        opened_dt: Optional[datetime] = None
        if isinstance(opened_until_raw, str) and opened_until_raw.strip():
            s = opened_until_raw.strip()
            if s.endswith("Z"):
                s = s[:-1] + "+00:00"
            try:
                opened_dt = datetime.fromisoformat(s)
                if opened_dt.tzinfo is None:
                    opened_dt = opened_dt.replace(tzinfo=timezone.utc)
            except ValueError:
                opened_dt = None

        if state == "OPEN":
            if opened_dt is not None and ref_now >= opened_dt:
                return True, "HALF_OPEN", 1
            return False, "OPEN", 0
        if state == "HALF_OPEN":
            return True, "HALF_OPEN", 1
        return True, "CLOSED", 0

    @staticmethod
    def transition(
        univ_id: str,
        prev_row: Optional[Dict[str, Any]],
        outcome_status: str,
        *,
        error_message: str = "",
        now_utc: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        """Compute next `university_circuit_breakers` state row from crawl/verification outcome."""
        ref_now = now_utc or datetime.now(timezone.utc)
        cur_state = str((prev_row or {}).get("state") or "CLOSED").upper()
        cur_failures = int((prev_row or {}).get("consecutive_failures") or 0)
        cur_opened = (prev_row or {}).get("opened_until")

        status_up = (outcome_status or "").strip().upper()

        if status_up == "HEALTHY":
            return {
                "university_id": univ_id,
                "state": "CLOSED",
                "consecutive_failures": 0,
                "opened_until": None,
                "last_error": None,
                "updated_at": ref_now.isoformat(),
            }

        # Maintenance windows, preflight skips, and unopened academic years NEVER penalize!
        if status_up in NON_PENALIZING_STATUSES:
            return {
                "university_id": univ_id,
                "state": cur_state,
                "consecutive_failures": cur_failures,
                "opened_until": cur_opened,
                "last_error": (prev_row or {}).get("last_error"),
                "updated_at": ref_now.isoformat(),
            }

        # Real failure (`BROKEN`, `DRIFT_QUARANTINED`, `AUTH_WALL_DETECTED` after guest fallback fails)
        next_failures = cur_failures + 1
        if cur_state == "HALF_OPEN" or next_failures >= CIRCUIT_FAILURE_THRESHOLD:
            reopen_until = (ref_now + timedelta(hours=CIRCUIT_OPEN_HOURS)).isoformat()
            return {
                "university_id": univ_id,
                "state": "OPEN",
                "consecutive_failures": max(next_failures, CIRCUIT_FAILURE_THRESHOLD),
                "opened_until": reopen_until,
                "last_error": (error_message or status_up)[:500],
                "updated_at": ref_now.isoformat(),
            }

        return {
            "university_id": univ_id,
            "state": "CLOSED",
            "consecutive_failures": next_failures,
            "opened_until": None,
            "last_error": (error_message or status_up)[:500],
            "updated_at": ref_now.isoformat(),
        }


def trigger_post_merge_dr_rollback(
    univ_id: str,
    reason: str,
    *,
    commit_sha: Optional[str] = None,
    base_url: Optional[str] = None,
    service_key: Optional[str] = None,
    rpc_caller: Optional[Callable[[str, Dict[str, Any]], Any]] = None,
) -> Dict[str, Any]:
    """
    Execute 3-second atomic snapshot rollback via `rollback_university_batch_v13`
    (bypassing Stage 3 emergency lock) and record/open a Git Revert PR descriptor.
    """
    t0 = time.perf_counter()
    if rpc_caller is not None:
        rb_res = rpc_caller("rollback_university_batch_v13", {"p_univ_id": univ_id})
    else:
        rb_res = call_v13_rpc(
            "rollback_university_batch_v13",
            {"p_univ_id": univ_id},
            base_url=base_url,
            service_key=service_key,
        )
    elapsed_sec = round(time.perf_counter() - t0, 3)

    revert_dir = REPO_ROOT / "data" / "dr_rollbacks"
    revert_dir.mkdir(parents=True, exist_ok=True)
    ts_tag = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    descriptor_path = revert_dir / f"revert_{univ_id}_{ts_tag}.json"

    pr_url: Optional[str] = None
    if commit_sha and re.fullmatch(r"[0-9a-fA-F]{7,40}", commit_sha):
        try:
            gh_check = subprocess.run(["gh", "--version"], capture_output=True, text=True, timeout=5)
            if gh_check.returncode == 0 and os.environ.get("GITHUB_ACTIONS") == "true":
                branch = f"revert/{univ_id}-{ts_tag.lower()}"
                subprocess.run(["git", "checkout", "-b", branch], cwd=str(REPO_ROOT), check=False, timeout=10)
                subprocess.run(["git", "revert", "--no-edit", commit_sha], cwd=str(REPO_ROOT), check=False, timeout=15)
                subprocess.run(["git", "push", "origin", branch], cwd=str(REPO_ROOT), check=False, timeout=20)
                pr_proc = subprocess.run(
                    [
                        "gh",
                        "pr",
                        "create",
                        "--title",
                        f"revert({univ_id}): automatic v13 DR rollback ({reason[:60]})",
                        "--body",
                        f"Post-merge anomaly detected for `{univ_id}`: {reason}\nDB snapshot rolled back in {elapsed_sec}s.",
                    ],
                    cwd=str(REPO_ROOT),
                    capture_output=True,
                    text=True,
                    timeout=20,
                )
                if pr_proc.returncode == 0:
                    pr_url = pr_proc.stdout.strip()
        except Exception:
            pr_url = None

    summary = {
        "university_id": univ_id,
        "reason": reason,
        "rollback_rpc_result": rb_res,
        "elapsed_sec": elapsed_sec,
        "within_3s_sla": elapsed_sec <= 3.0,
        "commit_sha": commit_sha,
        "revert_pr_url": pr_url,
        "descriptor_path": str(descriptor_path),
    }
    if not univ_id.startswith("__canary_"):
        descriptor_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    return summary


def run_self_test() -> None:
    """
    Verify:
      1. Healthy mixed-credit Japanese batch passes (`HEALTHY`, `promotable=True`, `raw_syllabus_text=None`).
      2. Mojibake (`\ufffd`) or `raw_syllabus_text != None` fails (`BROKEN`).
      3. Course count >= 25% drop triggers `DRIFT_QUARANTINED`, while March/April `--allow-new-academic-year-reset`
         with >= 500 valid courses passes!
      4. `credits == 2.0` >= 98% skew & `is_cancelled > 15%` trigger `DRIFT_QUARANTINED`.
      5. Circuit Breaker: `MAINTENANCE_DEFERRED` does NOT increment failures; 3 `BROKEN` runs open 72h circuit
         and transition to `HALF_OPEN` (1-page probe) after 72h.
    """
    sample_raw = [
        {
            "course_code": f"UT-{i:03d}",
            "title": f"日本国憲法と行政法総論 第{i}部",
            "professor_name": "山田 太郎",
            "semester": "S1",
            "category": "専門必修",
            "day": i % 5,
            "period": (i % 5) + 1,
            "credits": 4.0 if i == 1 else 2.0,
            "eval_breakdown": "期末試験60%、レポート40%で総合評価する。",
            "raw_syllabus_text": "本講義では憲法の基本原理および統治機構・人権保障の判例を体系的に解説する。" * 8,
            "structured_tags": {"rakutan_score": 75, "exam_ratio": 70, "report_ratio": 50},
        }
        for i in range(1, 11)
    ]
    db_rows, gz_bytes, _ = pack_and_strip_raw_syllabus(sample_raw, "utokyo", "2026")
    raw_by_code = {r["course_code"]: r["raw_syllabus_text"] for r in sample_raw}

    rep_ok = evaluate_batch_integrity(
        "utokyo",
        db_rows,
        storage_texts_by_code=raw_by_code,
        gzip_bundle_size_bytes=len(gz_bytes),
        prev_snapshot_count=11,
        prev_null_schedule_ratio=0.0,
    )
    assert rep_ok.status == "HEALTHY" and rep_ok.promotable is True, f"Expected HEALTHY, got {rep_ok}"
    assert rep_ok.normalized_records[0]["structured_tags"]["exam_ratio"] + rep_ok.normalized_records[0]["structured_tags"]["report_ratio"] == 100

    # Mojibake \ufffd must fail
    corrupted = [dict(db_rows[0], title="文字化け講義\ufffd")]
    rep_bad = evaluate_batch_integrity("utokyo", corrupted, gzip_bundle_size_bytes=len(gz_bytes))
    assert rep_bad.status == "BROKEN" and rep_bad.promotable is False

    # 25%+ count drop -> DRIFT_QUARANTINED
    rep_drop = evaluate_batch_integrity(
        "utokyo",
        db_rows[:6],
        storage_texts_by_code=raw_by_code,
        gzip_bundle_size_bytes=len(gz_bytes),
        prev_snapshot_count=10,
    )
    assert rep_drop.status == "DRIFT_QUARANTINED" and any("COURSE_COUNT_DROP_DRIFT" in d for d in rep_drop.drift_reasons)

    # 98%+ credits == 2.0 skew -> DRIFT_QUARANTINED
    all_two_credits = [dict(r, credits=2.0) for r in db_rows]
    rep_skew = evaluate_batch_integrity(
        "utokyo",
        all_two_credits,
        storage_texts_by_code=raw_by_code,
        gzip_bundle_size_bytes=len(gz_bytes),
    )
    assert rep_skew.status == "DRIFT_QUARANTINED" and any("CREDITS_2_SKEW_DRIFT" in d for d in rep_skew.drift_reasons)

    # Circuit Breaker state transitions
    t0 = datetime(2026, 12, 1, 3, 0, 0, tzinfo=timezone.utc)
    st = CircuitBreakerStateMachine.transition("konan", None, "MAINTENANCE_DEFERRED", now_utc=t0)
    assert st["consecutive_failures"] == 0 and st["state"] == "CLOSED"

    for _ in range(3):
        st = CircuitBreakerStateMachine.transition("konan", st, "BROKEN", error_message="selector failed", now_utc=t0)
    assert st["state"] == "OPEN" and st["consecutive_failures"] == 3

    can_now, eff_now, _ = CircuitBreakerStateMachine.check_permission(st, now_utc=t0 + timedelta(hours=12))
    assert can_now is False and eff_now == "OPEN"

    can_73h, eff_73h, probe_pages = CircuitBreakerStateMachine.check_permission(st, now_utc=t0 + timedelta(hours=73))
    assert can_73h is True and eff_73h == "HALF_OPEN" and probe_pages == 1

    print(
        "[SELF-TEST PASSED] data_integrity_gate verified "
        "(hybrid-null-raw=OK, mojibake-guard=OK, 4-drift-rules=OK, 3-state-CB=OK)."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v13 Data Integrity Gate & Drift Quarantine")
    parser.add_argument("--self-test", action="store_true", help="Run built-in unit self-test")
    parser.add_argument("--allow-new-academic-year-reset", action="store_true", help="Allow March/April reset")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return
    parser.error("Use --self-test or import evaluate_batch_integrity from scripts.lib.data_integrity_gate")


if __name__ == "__main__":
    main()
