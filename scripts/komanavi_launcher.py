#!/usr/bin/env python3
"""
KomaNavi 47-University Unified Management & 1-Click Semester Update Launcher
=============================================================================
Features:
  - Auto-loads SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY from `.env` (or `env` / OS env).
  - Auto-discovers per-university crawlers in `scripts/crawlers/<univ_id>_sync.py`
    and seamlessly falls back to verified multi-university crawlers from
    `scripts/komanavi_verified_urls_50.json` for any remaining auto-crawlable schools.
  - Prevents Windows sleep during execution (`SetThreadExecutionState`).
  - Interactive console menu (launched by `KomaNavi_1Click.bat`) + CLI mode:
      [1] 47개교 전체 빠진 강의만 자동 스킵 병렬 수집 (--skip-existing, 기본 3워커)
      [2] 학기 변경 / 정기 변경분만 증분 업데이트 (--mode incremental)
      [3] 특정 대학만 골라 수집 (대학 ID 쉼표 입력)
      [4] 50개교 실시간 DB 현황판 (check_db_status.py) + v8 정제 + 楽単 태그 일괄 실행
      [5] 실패·누락 대학만 자동 재시도 (komanavi_v10_autopilot.py)

Usage:
  python scripts/komanavi_launcher.py
  python scripts/komanavi_launcher.py --self-test
  python scripts/komanavi_launcher.py --action 1 --year 2026 --workers 3
  python scripts/komanavi_launcher.py --action 2 --year 2026 --workers 3
  python scripts/komanavi_launcher.py --action 3 --univs ritsumeikan,utokyo --year 2026 --mode skip-existing
"""

from __future__ import annotations

import argparse
import ctypes
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
CRAWLERS_DIR = SCRIPT_DIR / "crawlers"
REGISTRY_PATH = SCRIPT_DIR / "komanavi_verified_urls_50.json"

if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from lib.db_skip_helper import load_env  # noqa: E402

WAVE1_HTTP_UNIVS = {"chuo", "kyoto", "utokyo", "kansai", "rikkyo", "hosei"}
WAVE1_EXACT_PW_UNIVS = {"doshisha", "kwansei", "kindai", "osaka", "meiji", "aoyama"}
_SYNC_FILE_RE = re.compile(r"^([a-zA-Z0-9_-]+)_sync\.py$")


@dataclass
class UnivTarget:
    univ_id: str
    name: str
    grade: str
    allows_auto_crawl: bool
    source: str  # "dedicated" | "legacy_fallback" | "csv_manual" | "excluded"
    script_path: Optional[Path]
    engine: str = ""


def _configure_utf8_console() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            if hasattr(stream, "reconfigure"):
                stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def prevent_windows_sleep(enable: bool = True) -> None:
    if sys.platform != "win32":
        return
    try:
        es_continuous = 0x80000000
        es_system_required = 0x00000001
        flags = (es_continuous | es_system_required) if enable else es_continuous
        ctypes.windll.kernel32.SetThreadExecutionState(flags)
    except Exception:
        pass


def load_registry(registry_path: Path = REGISTRY_PATH) -> List[Dict[str, Any]]:
    with registry_path.open("r", encoding="utf-8") as f:
        return json.load(f).get("universities", [])


def _fallback_script_for_univ(u: Dict[str, Any], scripts_dir: Path = SCRIPT_DIR) -> Optional[Path]:
    uid = u["id"]
    if not u.get("allows_auto_crawl"):
        return None
    if uid == "ritsumeikan":
        return scripts_dir / "komanavi_v10_async_ritsumei.py"
    if uid in WAVE1_HTTP_UNIVS and (scripts_dir / "komanavi_wave1_custom_sync.py").is_file():
        return scripts_dir / "komanavi_wave1_custom_sync.py"
    if uid in WAVE1_EXACT_PW_UNIVS and (scripts_dir / "komanavi_wave1_exact_playwright.py").is_file():
        return scripts_dir / "komanavi_wave1_exact_playwright.py"
    if u.get("grade") == "A":
        return scripts_dir / "komanavi_grade_a_sync.py"
    return scripts_dir / "komanavi_shared_playwright_sync.py"


def discover_crawlers(
    *,
    crawlers_dir: Path = CRAWLERS_DIR,
    registry_path: Path = REGISTRY_PATH,
    scripts_dir: Path = SCRIPT_DIR,
    crawlers_only: bool = False,
) -> Dict[str, UnivTarget]:
    """
    Auto-detect `scripts/crawlers/<univ_id>_sync.py` scripts and merge with the
    50-university registry (preferring dedicated `crawlers/<univ_id>_sync.py`).
    """
    dedicated: Dict[str, Path] = {}
    if crawlers_dir.is_dir():
        for p in sorted(crawlers_dir.iterdir()):
            if not p.is_file() or p.name.startswith("_") or p.name.startswith("."):
                continue
            m = _SYNC_FILE_RE.match(p.name)
            if m:
                dedicated[m.group(1)] = p

    targets: Dict[str, UnivTarget] = {}
    registry_rows = load_registry(registry_path) if registry_path.is_file() else []
    registry_map = {u["id"]: u for u in registry_rows}

    for uid, path in dedicated.items():
        meta = registry_map.get(uid, {})
        targets[uid] = UnivTarget(
            univ_id=uid,
            name=meta.get("name", uid),
            grade=meta.get("grade", "CUSTOM"),
            allows_auto_crawl=True,
            source="dedicated",
            script_path=path,
            engine=meta.get("engine", "dedicated_sync"),
        )

    if crawlers_only:
        return targets

    for u in registry_rows:
        uid = u["id"]
        if uid in targets:
            continue
        if u.get("allows_auto_crawl"):
            fb = _fallback_script_for_univ(u, scripts_dir=scripts_dir)
            targets[uid] = UnivTarget(
                univ_id=uid,
                name=u["name"],
                grade=u.get("grade", ""),
                allows_auto_crawl=True,
                source="legacy_fallback",
                script_path=fb,
                engine=u.get("engine", ""),
            )
        elif u.get("grade") == "C":
            targets[uid] = UnivTarget(
                univ_id=uid,
                name=u["name"],
                grade="C",
                allows_auto_crawl=False,
                source="csv_manual",
                script_path=scripts_dir / "komanavi_tsukuba_csv_import.py",
                engine=u.get("engine", "kdb_excel_csv"),
            )
        else:
            targets[uid] = UnivTarget(
                univ_id=uid,
                name=u["name"],
                grade=u.get("grade", "D"),
                allows_auto_crawl=False,
                source="excluded",
                script_path=None,
                engine=u.get("engine", ""),
            )
    return targets


def _script_supports_flag(script_path: Path, flag: str) -> bool:
    try:
        return flag in script_path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return False


def build_crawler_command(
    target: UnivTarget,
    *,
    year: str,
    sync_mode: str,  # "skip-existing" | "incremental" | "full"
    dry_run: bool = False,
    python_exe: str = sys.executable,
) -> Optional[List[str]]:
    if not target.script_path:
        return None
    sp = target.script_path

    if target.source == "csv_manual":
        csv_candidate = PROJECT_ROOT / "data" / f"kdb_{year}.csv"
        cmd = [python_exe, str(sp), "--csv", str(csv_candidate), "--year", str(year)]
        if not csv_candidate.is_file() and _script_supports_flag(sp, "--download"):
            cmd.append("--download")
        if _script_supports_flag(sp, "--mode"):
            cmd.extend(["--mode", "incremental" if sync_mode == "incremental" else "full"])
        if sync_mode == "skip-existing" and _script_supports_flag(sp, "--skip-existing"):
            cmd.append("--skip-existing")
        if dry_run:
            cmd.append("--dry-run")
        return cmd

    if target.source == "dedicated":
        cmd = [python_exe, str(sp)]
        if _script_supports_flag(sp, "--year"):
            cmd.extend(["--year", str(year)])
        if sync_mode == "skip-existing":
            if _script_supports_flag(sp, "--mode"):
                cmd.extend(["--mode", "full"])
            if _script_supports_flag(sp, "--skip-existing"):
                cmd.append("--skip-existing")
        elif sync_mode == "incremental":
            if _script_supports_flag(sp, "--mode"):
                cmd.extend(["--mode", "incremental"])
        else:
            if _script_supports_flag(sp, "--mode"):
                cmd.extend(["--mode", "full"])
        if dry_run and _script_supports_flag(sp, "--dry-run"):
            cmd.append("--dry-run")
        return cmd

    # Fallback legacy multi-univ / specialized scripts
    name = sp.name
    cmd = [python_exe, str(sp), "--year", str(year)]
    if name == "komanavi_v10_async_ritsumei.py":
        cmd.extend(["--mode", "incremental" if sync_mode == "incremental" else "full"])
        cmd.extend(["--max-faculties", "0", "--weekdays", "ALL", "--concurrency", "5"])
        if sync_mode == "skip-existing":
            cmd.append("--skip-existing")
    elif name == "ritsumeikan_playwright_sync.py":
        cmd.extend(["--mode", "incremental" if sync_mode == "incremental" else "full"])
        cmd.extend(["--max-faculties", "0", "--weekdays", "ALL", "--workers", "2"])
        if sync_mode == "skip-existing":
            cmd.append("--skip-existing")
    else:
        cmd.extend(["--univs", target.univ_id])
        if _script_supports_flag(sp, "--mode"):
            cmd.extend(["--mode", "incremental" if sync_mode == "incremental" else "full"])
        if sync_mode == "skip-existing" and _script_supports_flag(sp, "--skip-existing"):
            cmd.append("--skip-existing")
        if _script_supports_flag(sp, "--max-details"):
            cmd.extend(["--max-details", "20000"])
    if dry_run and _script_supports_flag(sp, "--dry-run"):
        cmd.append("--dry-run")
    return cmd


def _subprocess_env() -> Dict[str, str]:
    env = os.environ.copy()
    env.setdefault("PYTHONUTF8", "1")
    env.setdefault("PYTHONIOENCODING", "utf-8")
    return env


def _run_one_target(
    target: UnivTarget,
    *,
    year: str,
    sync_mode: str,
    dry_run: bool,
) -> Tuple[str, bool, float, str]:
    cmd = build_crawler_command(target, year=year, sync_mode=sync_mode, dry_run=dry_run)
    if not cmd:
        return target.univ_id, False, 0.0, "no_command"

    t0 = time.time()
    print(f"[START] {target.univ_id} ({target.name} | {target.source}) -> {Path(cmd[1]).name}")
    proc = subprocess.run(cmd, cwd=str(PROJECT_ROOT), env=_subprocess_env())
    elapsed = round(time.time() - t0, 1)
    if proc.returncode == 0:
        return target.univ_id, True, elapsed, "ok"
    return target.univ_id, False, elapsed, f"exit_{proc.returncode}"


def run_parallel_targets(
    targets: List[UnivTarget],
    *,
    year: str,
    sync_mode: str,
    workers: int = 3,
    dry_run: bool = False,
) -> Dict[str, Any]:
    runnable = [t for t in targets if build_crawler_command(t, year=year, sync_mode=sync_mode, dry_run=dry_run)]
    skipped_manual = [t.univ_id for t in targets if t.source == "csv_manual" and t not in runnable]
    skipped_excluded = [t.univ_id for t in targets if t.source == "excluded"]

    for uid in skipped_manual:
        print(f"[INFO] {uid}: Grade C 수동 CSV 대상 (data/kdb_{year}.csv 배치 시 자동 임포트)")
    if skipped_excluded:
        print(f"[INFO] 자동 수집 제외(D등급 BYOD): {', '.join(skipped_excluded)}")

    if not runnable:
        print("[WARN] 실행 가능한 대학 크롤러 대상이 없습니다.")
        return {"ok": [], "fail": [], "skipped": skipped_manual + skipped_excluded, "elapsed_sec": 0.0}

    max_workers = max(1, int(workers))
    print(f"\n[RUN] 대상={len(runnable)}개교 | 연도={year} | 모드={sync_mode} | 병렬워커={max_workers} | dry_run={dry_run}")

    ok_list: List[str] = []
    fail_list: List[str] = []
    t_all = time.time()

    prevent_windows_sleep(True)
    try:
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futs = {
                pool.submit(_run_one_target, tgt, year=year, sync_mode=sync_mode, dry_run=dry_run): tgt.univ_id
                for tgt in runnable
            }
            done_n = 0
            for fut in as_completed(futs):
                uid, ok, secs, note = fut.result()
                done_n += 1
                (ok_list if ok else fail_list).append(uid)
                avg = (time.time() - t_all) / done_n
                eta_min = round((len(runnable) - done_n) * avg / 60.0, 1)
                status_lbl = "OK" if ok else f"FAIL({note})"
                print(f"[PROGRESS {done_n}/{len(runnable)}] {uid} -> {status_lbl} ({secs}s) | ETA ~{eta_min}m")
    finally:
        prevent_windows_sleep(False)

    total_secs = round(time.time() - t_all, 1)
    print(f"\n=== 작업 완료 === 성공={len(ok_list)}, 실패={len(fail_list)}, 총 소요={total_secs}s")
    if fail_list:
        print(f"실패 대학: {', '.join(sorted(fail_list))}  (메뉴 [5]로 자동 재시도 가능)")
    return {"ok": sorted(ok_list), "fail": sorted(fail_list), "skipped": skipped_manual + skipped_excluded, "elapsed_sec": total_secs}


def run_status_clean_and_tag(year: str, dry_run: bool = False) -> int:
    """Action [4]: check_db_status.py + v8 cleaner + Rakutan tagger."""
    steps: List[Tuple[str, List[str]]] = [
        ("50개교 실시간 DB 현황판", [sys.executable, str(SCRIPT_DIR / "check_db_status.py"), "--year", str(year)]),
        (
            "v8 데이터 정제 (교수명/카테고리)",
            [sys.executable, str(SCRIPT_DIR / "komanavi_v8_cleaner.py"), "--univ", "ALL", "--year", str(year)]
            + ([] if dry_run else ["--apply"]),
        ),
        (
            "v10 楽単 태그 일괄 추출/갱신",
            [sys.executable, str(SCRIPT_DIR / "komanavi_rakutan_tagger.py"), "--univ", "ALL", "--year", str(year)]
            + ([] if dry_run else ["--apply"]),
        ),
    ]
    prevent_windows_sleep(True)
    try:
        for label, cmd in steps:
            print(f"\n--- [{label}] ---")
            proc = subprocess.run(cmd, cwd=str(PROJECT_ROOT), env=_subprocess_env())
            if proc.returncode != 0:
                print(f"[ERROR] {label} failed (exit={proc.returncode})")
                return proc.returncode
    finally:
        prevent_windows_sleep(False)
    return 0


def extract_autopilot_retry_ids(report: Dict[str, Any]) -> List[str]:
    empty = [str(u) for u in report.get("empty_univs", []) if u]
    drifted = [str(d.get("id")) for d in report.get("drifted_univs", []) if isinstance(d, dict) and d.get("id")]
    seen = set()
    ordered: List[str] = []
    for uid in empty + drifted:
        if uid not in seen:
            seen.add(uid)
            ordered.append(uid)
    return ordered


def run_autopilot_retry(
    all_targets: Dict[str, UnivTarget],
    *,
    year: str,
    workers: int = 3,
    dry_run: bool = False,
    auto_confirm: bool = True,
) -> int:
    """Action [5]: Run komanavi_v10_autopilot.py and re-crawl failed/empty universities."""
    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as tf:
        report_path = tf.name

    try:
        cmd = [
            sys.executable,
            str(SCRIPT_DIR / "komanavi_v10_autopilot.py"),
            "--year",
            str(year),
            "--json-out",
            report_path,
        ]
        print("\n--- [실패·누락 대학 진단 (komanavi_v10_autopilot.py)] ---")
        proc = subprocess.run(cmd, cwd=str(PROJECT_ROOT), env=_subprocess_env())
        if proc.returncode != 0:
            return proc.returncode

        report = json.loads(Path(report_path).read_text(encoding="utf-8"))
        retry_ids = extract_autopilot_retry_ids(report)
        if not retry_ids:
            print("[ALL HEALTHY] 실패·누락 대학이 없습니다!")
            return 0

        print(f"\n[RETRY QUEUE] 재시도 대상 ({len(retry_ids)}개교): {', '.join(retry_ids)}")
        if not auto_confirm:
            ans = input("위 대학들을 지금 바로 자동 재수집할까요? [Y/n]: ").strip().lower()
            if ans in ("n", "no"):
                print("[CANCELLED] retry_queue.ps1만 생성하고 종료했습니다.")
                return 0

        selected = [all_targets[u] for u in retry_ids if u in all_targets]
        res = run_parallel_targets(selected, year=year, sync_mode="skip-existing", workers=workers, dry_run=dry_run)
        return 1 if res["fail"] else 0
    finally:
        if os.path.exists(report_path):
            os.remove(report_path)


def _print_banner(targets: Dict[str, UnivTarget]) -> None:
    dedicated_n = sum(1 for t in targets.values() if t.source == "dedicated")
    auto_n = sum(1 for t in targets.values() if t.allows_auto_crawl)
    url = os.environ.get("SUPABASE_URL", "").strip()
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    env_ok = bool(url and key)

    print("=" * 78)
    print("  KomaNavi 47개 대학 통합 관리 · 원클릭 학기 업데이트 런처")
    print("=" * 78)
    print(f"  Supabase 연결 설정 : {'OK (' + url + ')' if env_ok else '미설정 (.env 확인 필요)'}")
    print(f"  인식된 대학 크롤러 : 총 {auto_n}개 자동수집 (전용 *_sync.py: {dedicated_n}개)")
    print("  Windows 절전 방지  : 실행 중 자동 활성화 (SetThreadExecutionState)")
    print("-" * 78)


def run_interactive_menu(crawlers_only: bool = False, dry_run: bool = False) -> int:
    all_targets = discover_crawlers(crawlers_only=crawlers_only)
    _print_banner(all_targets)

    year_in = input("대상 학년도 입력 [기본 2026]: ").strip()
    year = year_in or "2026"

    while True:
        print("\n[실행 모드 선택]")
        print("  [1] 47개교 전체 빠진 강의만 자동 스킵 병렬 수집 (--skip-existing, 기본 3워커)")
        print("  [2] 학기 변경 / 정기 변경분만 증분 업데이트 (--mode incremental)")
        print("  [3] 특정 대학만 골라 수집 (대학 ID 쉼표 입력)")
        print("  [4] 50개교 실시간 DB 현황판 (check_db_status.py) + v8 정제 + 楽単 태그 일괄 실행")
        print("  [5] 실패·누락 대학만 자동 재시도 (komanavi_v10_autopilot.py)")
        print("  [0] 종료")
        choice = input("\n번호를 선택하세요 [1-5, 0=종료]: ").strip()

        if choice == "0" or choice.lower() in ("q", "exit"):
            print("종료합니다.")
            return 0

        if choice in ("1", "2"):
            w_in = input("병렬 워커 수 [기본 3]: ").strip()
            workers = int(w_in) if w_in.isdigit() and int(w_in) > 0 else 3
            sync_mode = "skip-existing" if choice == "1" else "incremental"
            targets = [t for t in all_targets.values() if t.allows_auto_crawl or t.source == "csv_manual"]
            run_parallel_targets(targets, year=year, sync_mode=sync_mode, workers=workers, dry_run=dry_run)
        elif choice == "3":
            avail = [t.univ_id for t in all_targets.values() if t.allows_auto_crawl or t.source == "csv_manual"]
            print(f"\n사용 가능 대학 ID ({len(avail)}개교):\n  {', '.join(avail)}")
            raw_ids = input("\n수집할 대학 ID를 쉼표로 입력 (예: ritsumeikan,utokyo,waseda): ").strip()
            req_ids = [u.strip() for u in raw_ids.split(",") if u.strip()]
            valid = [all_targets[u] for u in req_ids if u in all_targets]
            unknown = [u for u in req_ids if u not in all_targets]
            if unknown:
                print(f"[WARN] 알 수 없는 대학 ID 무시: {', '.join(unknown)}")
            if not valid:
                print("[WARN] 선택된 대학이 없습니다.")
                continue
            print("  수집 방식: [1] 빠진 강의만 스킵(--skip-existing, 기본)  [2] 증분(--mode incremental)  [3] 전체(--mode full)")
            m_in = input("방식 선택 [1/2/3, 기본 1]: ").strip()
            sync_mode = "incremental" if m_in == "2" else ("full" if m_in == "3" else "skip-existing")
            w_in = input("병렬 워커 수 [기본 3]: ").strip()
            workers = int(w_in) if w_in.isdigit() and int(w_in) > 0 else 3
            run_parallel_targets(valid, year=year, sync_mode=sync_mode, workers=workers, dry_run=dry_run)
        elif choice == "4":
            run_status_clean_and_tag(year=year, dry_run=dry_run)
        elif choice == "5":
            w_in = input("재시도 병렬 워커 수 [기본 3]: ").strip()
            workers = int(w_in) if w_in.isdigit() and int(w_in) > 0 else 3
            run_autopilot_retry(all_targets, year=year, workers=workers, dry_run=dry_run, auto_confirm=False)
        else:
            print("[WARN] 0~5 사이의 숫자를 입력해 주세요.")


def run_self_test() -> None:
    """Verify .env auto-load, scripts/crawlers/<id>_sync.py discovery, commands, sleep guard & autopilot."""
    with tempfile.TemporaryDirectory() as tmp_dir:
        tmp = Path(tmp_dir)
        env_file = tmp / ".env"
        env_file.write_text("SUPABASE_URL=https://demo.supabase.co\nSUPABASE_SERVICE_ROLE_KEY=demo-key\n", encoding="utf-8")

        orig_url = os.environ.pop("SUPABASE_URL", None)
        orig_key = os.environ.pop("SUPABASE_SERVICE_ROLE_KEY", None)
        try:
            load_env([env_file], override=True)
            assert os.environ.get("SUPABASE_URL") == "https://demo.supabase.co"
            assert os.environ.get("SUPABASE_SERVICE_ROLE_KEY") == "demo-key"
        finally:
            if orig_url is not None:
                os.environ["SUPABASE_URL"] = orig_url
            else:
                os.environ.pop("SUPABASE_URL", None)
            if orig_key is not None:
                os.environ["SUPABASE_SERVICE_ROLE_KEY"] = orig_key
            else:
                os.environ.pop("SUPABASE_SERVICE_ROLE_KEY", None)

        crawlers_tmp = tmp / "crawlers"
        crawlers_tmp.mkdir()
        (crawlers_tmp / "_template_sync.py").write_text("# ignored\n", encoding="utf-8")
        (crawlers_tmp / "utokyo_sync.py").write_text(
            "# parser.add_argument('--year')\n# parser.add_argument('--mode')\n# parser.add_argument('--skip-existing')\n",
            encoding="utf-8",
        )
        (crawlers_tmp / "customu_sync.py").write_text(
            "# parser.add_argument('--year')\n# parser.add_argument('--skip-existing')\n",
            encoding="utf-8",
        )

        merged = discover_crawlers(crawlers_dir=crawlers_tmp, registry_path=REGISTRY_PATH, scripts_dir=SCRIPT_DIR)
        assert merged["utokyo"].source == "dedicated"
        assert merged["customu"].source == "dedicated"
        assert merged["ritsumeikan"].source == "legacy_fallback"
        assert merged["tsukuba"].source == "csv_manual"
        assert merged["keio"].source == "excluded"

        auto_count = sum(1 for t in merged.values() if t.allows_auto_crawl)
        assert auto_count == 47, f"Expected 46 registry auto + 1 customu = 47, got {auto_count}"

        cmd_skip = build_crawler_command(merged["utokyo"], year="2026", sync_mode="skip-existing")
        assert cmd_skip and "--skip-existing" in cmd_skip and "--year" in cmd_skip
        cmd_inc = build_crawler_command(merged["utokyo"], year="2026", sync_mode="incremental")
        assert cmd_inc and "--mode" in cmd_inc and "incremental" in cmd_inc
        cmd_ritsu = build_crawler_command(merged["ritsumeikan"], year="2026", sync_mode="skip-existing")
        assert cmd_ritsu and "--skip-existing" in cmd_ritsu

        only_dedicated = discover_crawlers(crawlers_dir=crawlers_tmp, crawlers_only=True)
        assert set(only_dedicated.keys()) == {"utokyo", "customu"}

        retry_ids = extract_autopilot_retry_ids({
            "empty_univs": ["chuo", "hosei"],
            "drifted_univs": [{"id": "utokyo", "drop_pct": 50.0}, {"id": "chuo", "drop_pct": 40.0}],
        })
        assert retry_ids == ["chuo", "hosei", "utokyo"]

        prevent_windows_sleep(True)
        prevent_windows_sleep(False)

        print(
            f"[SELF-TEST PASSED] komanavi_launcher verified "
            f"(dedicated_override=utokyo, custom=customu, auto_targets={auto_count}, retry={retry_ids})."
        )


def main() -> None:
    _configure_utf8_console()
    load_env()

    parser = argparse.ArgumentParser(description="KomaNavi 47-University Unified Launcher")
    parser.add_argument("--action", choices=["1", "2", "3", "4", "5"], help="Non-interactive menu action")
    parser.add_argument("--year", default="2026", help="Academic year (default: 2026)")
    parser.add_argument("--workers", type=int, default=3, help="Parallel university workers (default: 3)")
    parser.add_argument("--univs", default="", help="Comma-separated university IDs (for --action 3)")
    parser.add_argument("--mode", choices=["skip-existing", "incremental", "full"], default="skip-existing")
    parser.add_argument("--crawlers-only", action="store_true", help="Only run scripts/crawlers/*_sync.py")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    if not args.action:
        sys.exit(run_interactive_menu(crawlers_only=args.crawlers_only, dry_run=args.dry_run))

    all_targets = discover_crawlers(crawlers_only=args.crawlers_only)
    _print_banner(all_targets)

    if args.action == "1":
        targets = [t for t in all_targets.values() if t.allows_auto_crawl or t.source == "csv_manual"]
        res = run_parallel_targets(targets, year=args.year, sync_mode="skip-existing", workers=args.workers, dry_run=args.dry_run)
        sys.exit(1 if res["fail"] else 0)
    if args.action == "2":
        targets = [t for t in all_targets.values() if t.allows_auto_crawl]
        res = run_parallel_targets(targets, year=args.year, sync_mode="incremental", workers=args.workers, dry_run=args.dry_run)
        sys.exit(1 if res["fail"] else 0)
    if args.action == "3":
        req_ids = [u.strip() for u in args.univs.split(",") if u.strip()]
        targets = [all_targets[u] for u in req_ids if u in all_targets]
        if not targets:
            print("[ERROR] --univs에 유효한 대학 ID를 지정해 주세요.")
            sys.exit(1)
        res = run_parallel_targets(targets, year=args.year, sync_mode=args.mode, workers=args.workers, dry_run=args.dry_run)
        sys.exit(1 if res["fail"] else 0)
    if args.action == "4":
        sys.exit(run_status_clean_and_tag(year=args.year, dry_run=args.dry_run))
    if args.action == "5":
        sys.exit(run_autopilot_retry(all_targets, year=args.year, workers=args.workers, dry_run=args.dry_run, auto_confirm=True))


if __name__ == "__main__":
    main()
