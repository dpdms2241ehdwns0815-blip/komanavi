#!/usr/bin/env python3
"""
KomaNavi v13.10 — Unified Miss-Sheet CSV Builder (`scripts/build_miss_sheet.py`)
================================================================================
Merges local/CI shard results (`data/shard_result_*.json`), `data/retry_queue.json`,
and `data/v12_health_report.json` into a single Excel-ready `data/miss_sheet.csv`
with columns:
  대학ID | 상태 | 오류유형 | 수집건수 | 저장건수 | 실제원인 | 권장조치

Usage:
  python scripts/build_miss_sheet.py
  python scripts/build_miss_sheet.py --self-test
"""

from __future__ import annotations

import argparse
import csv
import glob
import json
import os
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
REGISTRY_PATH = SCRIPT_DIR / "komanavi_verified_urls_50.json"
DEFAULT_SHARDS_DIR = REPO_ROOT / "data"
DEFAULT_RETRY_QUEUE_PATH = REPO_ROOT / "data" / "retry_queue.json"
DEFAULT_HEALTH_REPORT_PATH = REPO_ROOT / "data" / "v12_health_report.json"
DEFAULT_OUTPUT_PATH = REPO_ROOT / "data" / "miss_sheet.csv"

CSV_HEADERS = ["대학ID", "상태", "오류유형", "수집건수", "저장건수", "실제원인", "권장조치"]

HEALTHY_STATUSES = frozenset({"HEALTHY", "OK", "UNCHANGED_SKIP", "SKIPPED_LOCKED", "POLICY_EXCLUDED"})


def load_registry_meta(registry_path: Path = REGISTRY_PATH) -> Dict[str, Dict[str, Any]]:
    if not registry_path.exists():
        return {}
    try:
        data = json.loads(registry_path.read_text(encoding="utf-8"))
        return {str(u["id"]): u for u in data.get("universities", []) if u.get("id")}
    except Exception:
        return {}


def classify_error_and_action(
    univ_id: str,
    status: str,
    reason: str,
    *,
    requires_jp_ip: bool = False,
) -> Tuple[str, str]:
    """Classify failure reason into canonical error category and recommended action."""
    st = (status or "").strip().upper()
    msg = (reason or "").strip()
    low = msg.lower()

    if st == "GEO_LOCAL_ONLY":
        return (
            "로컬전용(해외IP차단)",
            "일본 VPN 연결 후 KomaNavi_1Click.bat [2] 집중수집 실행",
        )
    if st in ("MAINTENANCE_DEFERRED", "YEAR_NOT_OPENED_YET"):
        return (
            "점검/연도대기",
            "심야 점검 또는 개강 전 상태 — 다음 정기 스케줄 자동 재시도",
        )
    if st == "AUTH_WALL_DETECTED" or "saml" in low or "shibboleth" in low:
        return (
            "인증벽(SSO)",
            "게스트 시라버스 URL 또는 우회 진입점 점검 필요",
        )
    if "avg_detail_chars_" in low:
        return (
            "글자수컷",
            f"data/failed_dom/{univ_id}.html 확인 후 상세 파서 보강 또는 min_avg_detail_chars 조정",
        )
    if "execution context was destroyed" in low or "frame was detached" in low or "page was closed" in low:
        return (
            "일시적 브라우저오류",
            "네비게이션 대기(wait_for_load_state) + 5초 후 1회 자동 재시도 적용/재실행",
        )
    if (
        requires_jp_ip
        or "connecttimeouterror" in low
        or "read timed out" in low
        or "timed out" in low
        or "10061" in low
        or "newconnectionerror" in low
        or "403" in low
        or "429" in low
    ):
        if requires_jp_ip:
            return (
                "IP차단 / 타임아웃",
                "일본 VPN 연결 또는 통과되는 일본 노드로 [2] 해외차단 5개교 수집 실행",
            )
        return (
            "IP차단 / 타임아웃",
            "접속 타임아웃/연결 거부 — 5초 후 재시도 또는 일본 VPN/타임아웃 상향 점검",
        )
    if "empty_course_list" in low or st in ("BROKEN", "DRIFT_QUARANTINED", "CIRCUIT_OPEN"):
        return (
            "목록0건 / 파서깨짐",
            f"data/failed_dom/{univ_id}.html 확인 후 {univ_id}_sync.py 셀렉터/폼 파라미터 수정",
        )
    if "exit_code_" in low:
        return (
            "프로세스종료오류",
            f"logs/ 및 data/failed_dom/{univ_id}.html 확인 후 단독 디버그 실행",
        )
    return (
        "기타오류",
        f"상세 원인({msg[:60] or '미상'}) 확인 후 재시도 큐 실행",
    )


def collect_miss_sheet_rows(
    *,
    shards_dir: Path = DEFAULT_SHARDS_DIR,
    retry_queue_path: Path = DEFAULT_RETRY_QUEUE_PATH,
    health_report_path: Path = DEFAULT_HEALTH_REPORT_PATH,
    registry_path: Path = REGISTRY_PATH,
    include_healthy: bool = False,
) -> List[Dict[str, Any]]:
    """Aggregate shard results, retry_queue, and guardian report into unified miss-sheet rows."""
    reg_meta = load_registry_meta(registry_path)
    merged: Dict[str, Dict[str, Any]] = {}

    # 1. Load retry_queue.json (baseline historical failures)
    if retry_queue_path.exists():
        try:
            rq = json.loads(retry_queue_path.read_text(encoding="utf-8"))
            if isinstance(rq, dict):
                for uid, item in rq.items():
                    if not isinstance(item, dict):
                        continue
                    merged[uid] = {
                        "univ_id": uid,
                        "status": "RETRY_QUEUED",
                        "crawled": int(item.get("crawled") or 0),
                        "synced": int(item.get("synced") or 0),
                        "reason": str(item.get("reason") or ""),
                    }
        except Exception:
            pass

    # 2. Overlay latest shard_result_*.json files (newest truth per shard run)
    shard_files = sorted(glob.glob(str(shards_dir / "shard_result_*.json")))
    for sf in shard_files:
        try:
            sp = json.loads(Path(sf).read_text(encoding="utf-8"))
        except Exception:
            continue
        univ_map = sp.get("universities") or {}
        for uid, entry in univ_map.items():
            if not isinstance(entry, dict) or (uid.startswith("__canary_") and uid.endswith("__")):
                continue
            st = str(entry.get("status") or "UNKNOWN").upper()
            if st in HEALTHY_STATUSES:
                # Clear stale retry_queue failure if latest shard succeeded!
                if not include_healthy:
                    merged.pop(uid, None)
                    continue
            merged[uid] = {
                "univ_id": uid,
                "status": st,
                "crawled": int(entry.get("crawled") or 0),
                "synced": int(entry.get("synced") or 0),
                "reason": str(entry.get("reason") or entry.get("error") or ""),
            }

    # 3. Overlay v12_health_report.json if present
    if health_report_path.exists():
        try:
            hr = json.loads(health_report_path.read_text(encoding="utf-8"))
            for uid, entry in (hr.get("universities") or {}).items():
                if not isinstance(entry, dict):
                    continue
                st = str(entry.get("status") or "").upper()
                raw_st = str(entry.get("raw_status") or "").upper()
                eff_st = raw_st if raw_st == "GEO_LOCAL_ONLY" else st
                if eff_st in HEALTHY_STATUSES and not include_healthy:
                    merged.pop(uid, None)
                    continue
                prev = merged.get(uid, {})
                merged[uid] = {
                    "univ_id": uid,
                    "status": eff_st or prev.get("status", "UNKNOWN"),
                    "crawled": int(entry.get("crawled") if entry.get("crawled") is not None else prev.get("crawled", 0)),
                    "synced": int(entry.get("synced") if entry.get("synced") is not None else prev.get("synced", 0)),
                    "reason": str(entry.get("reason") or prev.get("reason") or ""),
                }
        except Exception:
            pass

    rows: List[Dict[str, Any]] = []
    for uid in sorted(merged.keys()):
        item = merged[uid]
        st = item["status"]
        reason = item["reason"]
        req_jp = bool((reg_meta.get(uid) or {}).get("requires_jp_ip"))
        if st in HEALTHY_STATUSES:
            err_type, action = "정상", "조치 불필요"
        else:
            err_type, action = classify_error_and_action(uid, st, reason, requires_jp_ip=req_jp)
        rows.append(
            {
                "대학ID": uid,
                "상태": st,
                "오류유형": err_type,
                "수집건수": item["crawled"],
                "저장건수": item["synced"],
                "실제원인": reason or st,
                "권장조치": action,
            }
        )
    return rows


def write_miss_sheet_csv(
    output_path: Path = DEFAULT_OUTPUT_PATH,
    *,
    shards_dir: Path = DEFAULT_SHARDS_DIR,
    retry_queue_path: Path = DEFAULT_RETRY_QUEUE_PATH,
    health_report_path: Path = DEFAULT_HEALTH_REPORT_PATH,
    registry_path: Path = REGISTRY_PATH,
    include_healthy: bool = False,
) -> List[Dict[str, Any]]:
    rows = collect_miss_sheet_rows(
        shards_dir=shards_dir,
        retry_queue_path=retry_queue_path,
        health_report_path=health_report_path,
        registry_path=registry_path,
        include_healthy=include_healthy,
    )
    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(f".{os.getpid()}.tmp")
    with open(tmp_path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=CSV_HEADERS)
        writer.writeheader()
        for r in rows:
            writer.writerow(r)
    os.replace(tmp_path, output_path)
    return rows


def run_self_test() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        rq_p = root / "retry_queue.json"
        rq_p.write_text(
            json.dumps(
                {
                    "utokyo": {"university_id": "utokyo", "reason": "empty_course_list", "crawled": 0, "synced": 0},
                    "tsukuba": {"university_id": "tsukuba", "reason": "avg_detail_chars_267_below_500", "crawled": 13491, "synced": 0},
                },
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )
        shard_p = root / "shard_result_0.json"
        shard_p.write_text(
            json.dumps(
                {
                    "universities": {
                        "utokyo": {"status": "HEALTHY", "crawled": 2000, "synced": 2000},
                        "kobe": {"status": "BROKEN", "crawled": 0, "synced": 0, "reason": "Execution context was destroyed"},
                        "waseda": {"status": "GEO_LOCAL_ONLY", "crawled": 0, "synced": 0, "reason": "requires_jp_ip"},
                    }
                },
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )
        out_csv = root / "miss_sheet.csv"
        rows = write_miss_sheet_csv(
            out_csv,
            shards_dir=root,
            retry_queue_path=rq_p,
            health_report_path=root / "nonexistent.json",
        )
        by_id = {r["대학ID"]: r for r in rows}
        assert "utokyo" not in by_id, "Recovered utokyo in shard_result must clear retry_queue entry"
        assert by_id["tsukuba"]["오류유형"] == "글자수컷" and by_id["tsukuba"]["수집건수"] == 13491
        assert by_id["kobe"]["오류유형"] == "일시적 브라우저오류"
        assert by_id["waseda"]["오류유형"] == "로컬전용(해외IP차단)"
        assert out_csv.exists() and "대학ID,상태,오류유형" in out_csv.read_text(encoding="utf-8-sig")

    print("[SELF-TEST PASSED] build_miss_sheet.py verified (4-category classification, recovery clearing, UTF-8-SIG CSV).")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi Unified Miss-Sheet CSV Builder")
    parser.add_argument("--shards-dir", default=str(DEFAULT_SHARDS_DIR))
    parser.add_argument("--retry-queue", default=str(DEFAULT_RETRY_QUEUE_PATH))
    parser.add_argument("--health-report", default=str(DEFAULT_HEALTH_REPORT_PATH))
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT_PATH))
    parser.add_argument("--include-healthy", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    rows = write_miss_sheet_csv(
        Path(args.output),
        shards_dir=Path(args.shards_dir),
        retry_queue_path=Path(args.retry_queue),
        health_report_path=Path(args.health_report),
        include_healthy=args.include_healthy,
    )
    print(f"[MISS-SHEET] Generated {args.output} ({len(rows)} rows).")


if __name__ == "__main__":
    main()
