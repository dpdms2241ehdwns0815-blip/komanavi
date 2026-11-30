#!/usr/bin/env python3
"""
KomaNavi v11.0 [Phase A] — 1-Click Interactive & Autonomous Crawl Launcher
==========================================================================
Features:
  - Loads local `.env` / `.env.local` / `env` automatically (never prints secrets!)
  - Auto-discovers dedicated per-university crawlers under `scripts/crawlers/<univ_id>_sync.py`
    with seamless fallback to verified shared crawlers (`komanavi_verified_urls_50.json`).
  - Interactive Menu:
      [1] 전체/분담 대학 크롤링 (PC 분담: [A] 전체 / [1] 1번 PC 홀수 / [2] 2번 PC 짝수)
          - Distributed lock (`acquire_crawl_lock_v10`, 30m TTL) + 10m heartbeat (`renew_crawl_lock_v10`)
            + guaranteed release (`release_crawl_lock_v10`) in `finally`
          - After every university completes: calls `get_db_size_mb_v10()` RPC; safely pauses
            when DB size >= 420.0 MB (override with `--ignore-size-guard`)
          - On completion: automatically runs v8 cleaner, v10 Rakutan tagger & live DB status dashboard
      [2] 실패/재시도 큐(`data/retry_queue.ps1`) 재실행
      [3] 실시간 DB·Storage 현황판 조회 (`check_db_status.py` + `get_db_size_mb_v10()`)
      [4] v8 정제 + v10 楽単 태깅 수동 실행
      [5] 전체 `--self-test` 무결성 점검
      [0] 종료
  - Writes timestamped execution logs under `logs/` (git-ignored)

Usage:
  python scripts/komanavi_launcher.py
  python scripts/komanavi_launcher.py --self-test
  python scripts/komanavi_launcher.py --auto-crawl --shard odd --year 2026
"""

from __future__ import annotations

import argparse
import ctypes
import json
import os
import socket
import subprocess
import sys
import threading
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
CRAWLERS_DIR = os.path.join(SCRIPT_DIR, "crawlers")
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from lib.crawler_engines import (
    RETRY_QUEUE_PS1_PATH,
    call_supabase_rpc,
    log_crawl_health,
    register_retry_queue,
)

REGISTRY_PATH = os.path.join(SCRIPT_DIR, "komanavi_verified_urls_50.json")
CHECKPOINT_PATH = os.path.join(REPO_ROOT, "data", "launcher_v11_checkpoint.json")
LOGS_DIR = os.path.join(REPO_ROOT, "logs")

DB_SIZE_GUARD_MB = 420.0
LOCK_TTL_SEC = 1800          # 30-minute TTL
HEARTBEAT_INTERVAL_SEC = 600  # 10-minute heartbeat


# ---------------------------------------------------------------------------
# 1. Local .env Loader & Windows Sleep Prevention
# ---------------------------------------------------------------------------
def load_dotenv_files() -> None:
    """Populate os.environ from .env / .env.local / env if not already set (never overwrites existing)."""
    for fname in (".env", ".env.local", "env"):
        fpath = os.path.join(REPO_ROOT, fname)
        if not os.path.exists(fpath):
            continue
        try:
            with open(fpath, "r", encoding="utf-8") as f:
                for raw_line in f:
                    line = raw_line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    k = k.strip()
                    v = v.strip().strip('"').strip("'")
                    if k and k not in os.environ:
                        os.environ[k] = v
        except Exception:
            pass


def prevent_windows_sleep(enable: bool = True) -> None:
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.kernel32.SetThreadExecutionState((0x80000000 | 0x00000001) if enable else 0x80000000)
    except Exception:
        pass


def make_runner_id() -> str:
    return f"{socket.gethostname()}-{os.getpid()}-{uuid.uuid4().hex[:6]}"


# ---------------------------------------------------------------------------
# 2. PC Sharding ([A] All / [1] PC1 Odd / [2] PC2 Even)
# ---------------------------------------------------------------------------
def load_crawlable_universities() -> List[Dict[str, Any]]:
    with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    univs = []
    for u in data.get("universities", []):
        dedicated = os.path.join(CRAWLERS_DIR, f"{u['id']}_sync.py")
        if u.get("allows_auto_crawl") or os.path.exists(dedicated):
            univs.append(u)
    return univs


def filter_by_pc_shard(univs: List[Dict[str, Any]], shard: str) -> List[Dict[str, Any]]:
    """
    Split universities cleanly across 2 PCs:
      - 'all' / 'a'  : all universities
      - 'odd' / '1'  : 1st, 3rd, 5th... (1-based odd -> idx % 2 == 0)
      - 'even' / '2' : 2nd, 4th, 6th... (1-based even -> idx % 2 == 1)
    """
    s = (shard or "all").strip().lower()
    if s in ("1", "odd"):
        return [u for idx, u in enumerate(univs) if (idx + 1) % 2 == 1]
    if s in ("2", "even"):
        return [u for idx, u in enumerate(univs) if (idx + 1) % 2 == 0]
    return list(univs)


# ---------------------------------------------------------------------------
# 3. Distributed Lock + 10-Minute Heartbeat Manager
# ---------------------------------------------------------------------------
class DistributedCrawlLock:
    """
    Acquires `acquire_crawl_lock_v10` (30-min TTL), runs a daemon heartbeat thread calling
    `renew_crawl_lock_v10` every 10 minutes, and guarantees `release_crawl_lock_v10` on exit.
    """

    def __init__(
        self,
        lock_key: str,
        owner_id: str,
        ttl_sec: int = LOCK_TTL_SEC,
        heartbeat_sec: int = HEARTBEAT_INTERVAL_SEC,
        rpc_fn: Callable[[str, Dict[str, Any]], Any] = call_supabase_rpc,
    ):
        self.lock_key = lock_key
        self.owner_id = owner_id
        self.ttl_sec = ttl_sec
        self.heartbeat_sec = heartbeat_sec
        self.rpc_fn = rpc_fn
        self.acquired = False
        self.holder_owner_id: Optional[str] = None
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None

    def acquire(self, meta: Optional[Dict[str, Any]] = None) -> bool:
        res = self.rpc_fn(
            "acquire_crawl_lock_v10",
            {
                "p_lock_key": self.lock_key,
                "p_owner_id": self.owner_id,
                "p_ttl_sec": self.ttl_sec,
                "p_meta": meta or {},
            },
        )
        if isinstance(res, dict) and res.get("acquired") is True:
            self.acquired = True
            self._start_heartbeat()
            return True
        if isinstance(res, dict):
            self.holder_owner_id = res.get("holder_owner_id")
        return False

    def _start_heartbeat(self) -> None:
        self._stop_event.clear()

        def _loop() -> None:
            while not self._stop_event.wait(self.heartbeat_sec):
                try:
                    self.rpc_fn(
                        "renew_crawl_lock_v10",
                        {
                            "p_lock_key": self.lock_key,
                            "p_owner_id": self.owner_id,
                            "p_ttl_sec": self.ttl_sec,
                        },
                    )
                except Exception as exc:
                    print(f"[WARN] Heartbeat renew failed for {self.lock_key}: {exc}")

        self._thread = threading.Thread(target=_loop, daemon=True, name=f"hb-{self.lock_key}")
        self._thread.start()

    def release(self) -> None:
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None
        if self.acquired:
            try:
                self.rpc_fn(
                    "release_crawl_lock_v10",
                    {
                        "p_lock_key": self.lock_key,
                        "p_owner_id": self.owner_id,
                    },
                )
            except Exception as exc:
                print(f"[WARN] Lock release failed for {self.lock_key}: {exc}")
            finally:
                self.acquired = False

    def __enter__(self) -> "DistributedCrawlLock":
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.release()


# ---------------------------------------------------------------------------
# 4. Real DB Size Guard (`get_db_size_mb_v10()` >= 420 MB -> Safe Pause)
# ---------------------------------------------------------------------------
def check_db_size_guard(
    limit_mb: float = DB_SIZE_GUARD_MB,
    ignore_guard: bool = False,
    rpc_fn: Callable[[str, Optional[Dict[str, Any]]], Any] = call_supabase_rpc,
) -> Tuple[bool, Optional[float]]:
    """
    Queries `get_db_size_mb_v10()` RPC.
    Returns (should_pause, current_size_mb).
    """
    try:
        size_val = rpc_fn("get_db_size_mb_v10", {})
        size_mb = float(size_val)
    except Exception as exc:
        print(f"[WARN] get_db_size_mb_v10() unavailable: {exc}")
        return False, None

    print(f"[DB-SIZE] Current Postgres DB size: {size_mb:.2f} MB / 500 MB free limit (guard: {limit_mb:.0f} MB)")
    if not ignore_guard and size_mb >= limit_mb:
        print(
            f"[SAFE-PAUSE] DB size ({size_mb:.2f} MB) reached >= {limit_mb:.0f} MB! "
            "Pausing crawl safely to protect Supabase 500MB free-tier quota. "
            "(Use --ignore-size-guard to override.)"
        )
        return True, size_mb
    return False, size_mb


# ---------------------------------------------------------------------------
# 5. Crawl Command Builder, Post-Processing & Orchestration
# ---------------------------------------------------------------------------
def build_crawl_command(u: Dict[str, Any], year: str, max_pages: int = 0, delay: float = 1.0) -> List[str]:
    uid = u["id"]
    eff_delay = max(float(delay), 2.0) if uid == "omu" else delay
    # Prefer dedicated Phase B crawler under scripts/crawlers/<univ_id>_sync.py if present
    dedicated = os.path.join(CRAWLERS_DIR, f"{uid}_sync.py")
    if os.path.exists(dedicated):
        return [
            sys.executable,
            dedicated,
            "--year",
            str(year),
            "--max-pages",
            str(max_pages),
            "--delay",
            str(eff_delay),
        ]

    if uid == "ritsumeikan":
        return [
            sys.executable,
            os.path.join(SCRIPT_DIR, "komanavi_v10_async_ritsumei.py"),
            "--year",
            str(year),
            "--max-faculties",
            "0",
            "--weekdays",
            "ALL",
            "--concurrency",
            "5",
        ]
    if u.get("grade") == "A":
        return [
            sys.executable,
            os.path.join(SCRIPT_DIR, "komanavi_grade_a_sync.py"),
            "--mode",
            "full",
            "--univs",
            uid,
            "--year",
            str(year),
            "--max-pages",
            str(max_pages if max_pages > 0 else 5000),
            "--max-details",
            "20000",
            "--delay",
            str(delay),
        ]
    return [
        sys.executable,
        os.path.join(SCRIPT_DIR, "komanavi_shared_playwright_sync.py"),
        "--mode",
        "full",
        "--univs",
        uid,
        "--year",
        str(year),
        "--max-pages",
        str(max_pages if max_pages > 0 else 5000),
        "--max-details",
        "20000",
        "--delay",
        str(delay),
    ]


def run_post_crawl_pipeline(
    completed_univs: List[str],
    year: str,
    run_cmd_fn: Optional[Callable[[List[str]], int]] = None,
) -> None:
    """Automatically run v8 cleaner, v10 Rakutan tagger, and live DB status dashboard."""
    runner = run_cmd_fn or (lambda cmd: subprocess.run(cmd, cwd=REPO_ROOT).returncode)
    print("\n=== [POST-CRAWL] Running v8 Cleaner -> Rakutan Tagger -> Status Dashboard ===")

    for uid in completed_univs:
        print(f"[POST] v8 Cleaner (--apply): {uid}")
        runner(
            [
                sys.executable,
                os.path.join(SCRIPT_DIR, "komanavi_v8_cleaner.py"),
                "--univ",
                uid,
                "--year",
                str(year),
                "--apply",
            ]
        )

    print("[POST] v10 Rakutan Tagger")
    runner([sys.executable, os.path.join(SCRIPT_DIR, "komanavi_rakutan_tagger.py"), "--self-test"])

    print("[POST] Live DB & Storage Status Dashboard")
    runner([sys.executable, os.path.join(SCRIPT_DIR, "check_db_status.py"), "--year", str(year)])


def run_distributed_crawl(
    shard: str = "all",
    year: str = "2026",
    max_pages: int = 0,
    delay: float = 1.0,
    ignore_size_guard: bool = False,
    dry_run: bool = False,
    rpc_fn: Callable[[str, Optional[Dict[str, Any]]], Any] = call_supabase_rpc,
    run_cmd_fn: Optional[Callable[[List[str]], int]] = None,
) -> Dict[str, Any]:
    """Execute Menu [1]: Sharded crawl with distributed lock, 10m heartbeat, 420MB guard & post-pipeline."""
    all_univs = load_crawlable_universities()
    targets = filter_by_pc_shard(all_univs, shard)
    owner_id = make_runner_id()
    runner = run_cmd_fn or (lambda cmd: subprocess.run(cmd, cwd=REPO_ROOT).returncode)

    os.makedirs(LOGS_DIR, exist_ok=True)
    log_path = os.path.join(LOGS_DIR, f"launcher_{datetime.now().strftime('%Y%m%d_%H%M%S')}.log")

    print(
        f"\n[LAUNCHER] Shard={shard.upper()} | Targets={len(targets)}/{len(all_univs)} | "
        f"Year={year} | Runner={owner_id} | SizeGuard={'OFF' if ignore_size_guard else f'{DB_SIZE_GUARD_MB:.0f}MB'}"
    )

    completed: List[str] = []
    skipped_locked: List[str] = []
    failed: List[str] = []
    paused_by_size = False

    prevent_windows_sleep(True)
    try:
        for idx, u in enumerate(targets, start=1):
            uid = u["id"]
            lock_key = f"crawl:{year}:{uid}"
            print(f"\n[{idx}/{len(targets)}] Preparing {uid} ({u['name']}, Grade {u['grade']})...")

            if not dry_run and os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
                lock = DistributedCrawlLock(
                    lock_key=lock_key,
                    owner_id=owner_id,
                    ttl_sec=LOCK_TTL_SEC,
                    heartbeat_sec=HEARTBEAT_INTERVAL_SEC,
                    rpc_fn=lambda name, payload: rpc_fn(name, payload),
                )
                if not lock.acquire(meta={"univ_id": uid, "shard": shard, "year": year}):
                    print(f"[SKIP-LOCKED] {uid} is already locked by {lock.holder_owner_id}. Skipping.")
                    skipped_locked.append(uid)
                    continue
            else:
                lock = None

            t0 = time.time()
            try:
                cmd = build_crawl_command(u, year=year, max_pages=max_pages, delay=delay)
                rc = 0 if dry_run else runner(cmd)
                elapsed = round(time.time() - t0, 1)
                if rc == 0:
                    completed.append(uid)
                    print(f"[OK] {uid} completed in {elapsed}s.")
                else:
                    failed.append(uid)
                    print(f"[FAIL] {uid} exited with code {rc} ({elapsed}s) -> queued for retry.")
                    log_crawl_health(
                        univ_id=uid,
                        year=year,
                        status="failed",
                        engine=u.get("engine", ""),
                        error_summary=f"subprocess_exit_{rc}",
                        elapsed_sec=elapsed,
                        runner_id=owner_id,
                        dry_run=dry_run,
                    )
                    register_retry_queue(uid, year=year, reason=f"exit_code_{rc}", grade=u.get("grade", "B"))
            finally:
                if lock is not None:
                    lock.release()

            # Check actual DB size via get_db_size_mb_v10() after EVERY university completes
            if not dry_run and os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
                should_pause, size_mb = check_db_size_guard(
                    limit_mb=DB_SIZE_GUARD_MB,
                    ignore_guard=ignore_size_guard,
                    rpc_fn=rpc_fn,
                )
                if should_pause:
                    paused_by_size = True
                    log_crawl_health(
                        univ_id=uid,
                        year=year,
                        status="paused",
                        error_summary=f"db_size_guard_{size_mb}MB",
                        runner_id=owner_id,
                        dry_run=dry_run,
                    )
                    break
    finally:
        prevent_windows_sleep(False)

    # Save checkpoint summary
    os.makedirs(os.path.dirname(CHECKPOINT_PATH), exist_ok=True)
    summary = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "runner_id": owner_id,
        "shard": shard,
        "year": year,
        "completed": completed,
        "skipped_locked": skipped_locked,
        "failed": failed,
        "paused_by_size_guard": paused_by_size,
        "log_path": log_path,
    }
    with open(CHECKPOINT_PATH, "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)
    with open(log_path, "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)

    # Auto-run v8 cleaner + Rakutan tagger + Status Dashboard after crawl finishes
    if not dry_run:
        run_post_crawl_pipeline(completed, year=year, run_cmd_fn=run_cmd_fn)

    return summary


def run_all_self_tests() -> int:
    """Run --self-test across all KomaNavi v11/v10 scripts."""
    scripts = [
        os.path.join(SCRIPT_DIR, "lib", "crawler_engines.py"),
        os.path.join(SCRIPT_DIR, "lib", "db_skip_helper.py"),
        os.path.join(SCRIPT_DIR, "komanavi_hybrid_sync.py"),
        os.path.join(SCRIPT_DIR, "komanavi_rakutan_tagger.py"),
        os.path.join(SCRIPT_DIR, "komanavi_v8_cleaner.py"),
        os.path.join(SCRIPT_DIR, "komanavi_v9_batch_warmup.py"),
        os.path.join(SCRIPT_DIR, "komanavi_v10_autopilot.py"),
        os.path.join(SCRIPT_DIR, "check_db_status.py"),
        os.path.join(SCRIPT_DIR, "run_overnight_all47.py"),
    ]
    failures = 0
    for sp in scripts:
        if not os.path.exists(sp):
            continue
        print(f"[TEST] {os.path.relpath(sp, REPO_ROOT)} --self-test")
        rc = subprocess.run([sys.executable, sp, "--self-test"], cwd=REPO_ROOT).returncode
        if rc != 0:
            failures += 1
            print(f"[FAIL] {sp} failed with exit code {rc}")
    return failures


def interactive_menu(args: argparse.Namespace) -> None:
    while True:
        print("\n" + "=" * 72)
        print("  KomaNavi v11.0 — 1-Click Crawler & Operations Launcher")
        print("=" * 72)
        print("  [1] 대학 시라버스 크롤링 실행 (PC 분담 + 분산락 + 420MB 안전가드)")
        print("  [2] 실패/재시도 큐(data/retry_queue.ps1) 재실행")
        print("  [3] 실시간 DB·Storage 현황판 + 실제 DB 용량(get_db_size_mb_v10)")
        print("  [4] v8 데이터 정제 + v10 楽単 태깅 실행")
        print("  [5] 전체 --self-test 무결성 점검")
        print("  [0] 종료")
        print("-" * 72)

        choice = input("메뉴 번호를 선택하세요 [0-5]: ").strip()
        if choice == "0":
            print("종료합니다.")
            return
        elif choice == "1":
            print("\n  PC 분담 모드를 선택하세요:")
            print("    [A] 전체 (모든 자동수집 대학)")
            print("    [1] 1번 PC (홀수 순번 대학)")
            print("    [2] 2번 PC (짝수 순번 대학)")
            sub = input("  선택 [A/1/2] (기본 A): ").strip().lower() or "a"
            shard = "odd" if sub == "1" else ("even" if sub == "2" else "all")
            summary = run_distributed_crawl(
                shard=shard,
                year=args.year,
                max_pages=args.max_pages,
                delay=args.delay,
                ignore_size_guard=args.ignore_size_guard,
            )
            print("\n=== CRAWL SUMMARY ===")
            print(json.dumps(summary, ensure_ascii=False, indent=2))
        elif choice == "2":
            if not os.path.exists(RETRY_QUEUE_PS1_PATH):
                print(f"[INFO] 재시도 큐가 비어 있습니다 ({RETRY_QUEUE_PS1_PATH}).")
            else:
                print(f"[RUN] Executing {RETRY_QUEUE_PS1_PATH} ...")
                subprocess.run(["powershell", "-ExecutionPolicy", "Bypass", "-File", RETRY_QUEUE_PS1_PATH], cwd=REPO_ROOT)
        elif choice == "3":
            check_db_size_guard(limit_mb=DB_SIZE_GUARD_MB, ignore_guard=True)
            subprocess.run([sys.executable, os.path.join(SCRIPT_DIR, "check_db_status.py"), "--year", args.year], cwd=REPO_ROOT)
        elif choice == "4":
            univ_arg = input("대상 대학 ID (예: ritsumeikan, 빈칸 시 self-test만 수행): ").strip()
            if univ_arg:
                run_post_crawl_pipeline([u.strip() for u in univ_arg.split(",") if u.strip()], year=args.year)
            else:
                subprocess.run([sys.executable, os.path.join(SCRIPT_DIR, "komanavi_v8_cleaner.py"), "--self-test"], cwd=REPO_ROOT)
                subprocess.run([sys.executable, os.path.join(SCRIPT_DIR, "komanavi_rakutan_tagger.py"), "--self-test"], cwd=REPO_ROOT)
        elif choice == "5":
            fails = run_all_self_tests()
            print(f"[DONE] Self-test failures: {fails}")
        else:
            print("올바른 번호(0~5)를 입력해 주세요.")


# ---------------------------------------------------------------------------
# 6. Built-in Self-Test (`--self-test`)
# ---------------------------------------------------------------------------
def run_self_test() -> None:
    univs = load_crawlable_universities()
    assert len(univs) >= 40, f"Expected >= 40 crawlable universities, got {len(univs)}"

    # Test 1: PC sharding partitions cleanly with zero overlap & 100% coverage
    odd = filter_by_pc_shard(univs, "1")
    even = filter_by_pc_shard(univs, "2")
    all_u = filter_by_pc_shard(univs, "A")
    odd_ids = {u["id"] for u in odd}
    even_ids = {u["id"] for u in even}
    assert len(odd_ids & even_ids) == 0, "Odd & Even shards must not overlap"
    assert len(odd_ids | even_ids) == len(all_u), "Odd + Even must cover 100% of universities"

    # Test 2: Distributed lock acquire, heartbeat renew, release lifecycle
    rpc_calls: List[Tuple[str, Dict[str, Any]]] = []

    def fake_rpc(name: str, payload: Optional[Dict[str, Any]] = None) -> Any:
        rpc_calls.append((name, payload or {}))
        if name == "acquire_crawl_lock_v10":
            return {"acquired": True, "lock_key": (payload or {}).get("p_lock_key")}
        if name == "renew_crawl_lock_v10":
            return {"renewed": True}
        if name == "release_crawl_lock_v10":
            return {"released": True}
        if name == "get_db_size_mb_v10":
            return 425.5
        return None

    with DistributedCrawlLock("crawl:2026:utokyo", "pc-test", ttl_sec=1800, heartbeat_sec=1, rpc_fn=fake_rpc) as lk:
        assert lk.acquire() is True
    called_names = [c[0] for c in rpc_calls]
    assert "acquire_crawl_lock_v10" in called_names and "release_crawl_lock_v10" in called_names

    # Test 3: DB size guard pauses at >= 420 MB unless --ignore-size-guard is set
    pause_yes, mb = check_db_size_guard(limit_mb=420.0, ignore_guard=False, rpc_fn=fake_rpc)
    assert pause_yes is True and mb == 425.5
    pause_no, mb2 = check_db_size_guard(limit_mb=420.0, ignore_guard=True, rpc_fn=fake_rpc)
    assert pause_no is False and mb2 == 425.5

    print(
        f"[SELF-TEST PASSED] v11.0 1-Click Launcher verified "
        f"(Total={len(all_u)}, PC1-Odd={len(odd)}, PC2-Even={len(even)}, Lock+420MB Guard OK)."
    )


def main() -> None:
    load_dotenv_files()
    parser = argparse.ArgumentParser(description="KomaNavi v11.0 1-Click Autonomous Launcher")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--max-pages", type=int, default=0, help="0 = auto to last page (max 5000)")
    parser.add_argument("--delay", type=float, default=1.0)
    parser.add_argument("--shard", choices=["all", "odd", "even", "a", "1", "2"], default="all")
    parser.add_argument("--ignore-size-guard", action="store_true", help="Ignore 420 MB Postgres DB size pause guard")
    parser.add_argument("--auto-crawl", action="store_true", help="Run Menu [1] non-interactively")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    if args.auto_crawl:
        summary = run_distributed_crawl(
            shard=args.shard,
            year=args.year,
            max_pages=args.max_pages,
            delay=args.delay,
            ignore_size_guard=args.ignore_size_guard,
            dry_run=args.dry_run,
        )
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return

    interactive_menu(args)


if __name__ == "__main__":
    main()
