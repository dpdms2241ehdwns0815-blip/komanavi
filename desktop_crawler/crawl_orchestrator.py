"""
KomaNavi Crawler Studio — Multi-Worker Crawl Orchestrator (`desktop_crawler/crawl_orchestrator.py`)
===================================================================================================
- Reuses `scripts/komanavi_launcher.py::build_crawl_command()` and `parse_child_summary_and_error()`.
- Rewrites child command to `[<exe>, "--worker", <script>, ...]` in frozen EXE mode.
- Uses Windows Job Object (`KILL_ON_JOB_CLOSE`), `CREATE_NO_WINDOW`, `FencingDistributedLock`,
  420MB DB Guard (`PAUSED_DB_GUARD`), Pause / Safe Stop / Atomic Session Resume (`이어하기`),
  and GitHub Actions JST schedule collision warnings.
"""

from __future__ import annotations

import ctypes
from ctypes import wintypes
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
import json
import os
import queue
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from desktop_crawler.config_store import mask_secrets_text
from desktop_crawler.error_classifier import ClassifiedError, classify_crawl_failure, save_error_report
from desktop_crawler.paths import StudioPaths, ensure_scripts_on_syspath, is_frozen, resolve_studio_paths
from desktop_crawler.process_guard import CREATE_NO_WINDOW, WindowsJobGuard, terminate_process_safely
from desktop_crawler.windows_power import PowerKeepAwakeGuard

JST = timezone(timedelta(hours=9))
MAX_WORKERS = 15


class _MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [
        ("dwLength", wintypes.DWORD),
        ("dwMemoryLoad", wintypes.DWORD),
        ("ullTotalPhys", ctypes.c_uint64),
        ("ullAvailPhys", ctypes.c_uint64),
        ("ullTotalPageFile", ctypes.c_uint64),
        ("ullAvailPageFile", ctypes.c_uint64),
        ("ullTotalVirtual", ctypes.c_uint64),
        ("ullAvailVirtual", ctypes.c_uint64),
        ("ullAvailExtendedVirtual", ctypes.c_uint64),
    ]


_MEM_BOUND = False
_mem_kernel32: Any = None


def get_system_memory_load_pct() -> int:
    """Return Windows physical memory utilization percentage (0..100) via 64-bit-safe GlobalMemoryStatusEx."""
    global _MEM_BOUND, _mem_kernel32
    if os.name != "nt":
        return 0
    try:
        if not _MEM_BOUND:
            _mem_kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            _mem_kernel32.GlobalMemoryStatusEx.argtypes = [ctypes.POINTER(_MEMORYSTATUSEX)]
            _mem_kernel32.GlobalMemoryStatusEx.restype = wintypes.BOOL
            _MEM_BOUND = True
        st = _MEMORYSTATUSEX()
        st.dwLength = ctypes.sizeof(_MEMORYSTATUSEX)
        if _mem_kernel32.GlobalMemoryStatusEx(ctypes.byref(st)):
            return max(0, min(100, int(st.dwMemoryLoad)))
    except Exception:
        return 0
    return 0


def detect_client_country_code(timeout: float = 4.0) -> str:
    """Best-effort 2-letter ISO country code of current outbound IP (`JP`, `KR`, ...); `""` on offline/error."""
    endpoints = (
        ("https://api.country.is/", True),
        ("https://ipinfo.io/country", False),
    )
    for url, is_json in endpoints:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "KomaNaviCrawlerStudio/1.0"}, method="GET")
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                if 200 <= resp.status < 300:
                    raw = resp.read().decode("utf-8", errors="replace").strip()
                    if is_json:
                        parsed = json.loads(raw or "{}")
                        cc = str(parsed.get("country") or "").strip().upper()
                    else:
                        cc = raw.splitlines()[0].strip().upper() if raw else ""
                    if len(cc) == 2 and cc.isalpha():
                        return cc
        except Exception:
            continue
    return ""


def check_github_actions_schedule_collision(now_utc: Optional[datetime] = None) -> Optional[str]:
    """Warn if starting near scheduled GitHub Actions runs (Sun 03:00 JST, Sun/Wed 10:00 JST)."""
    ref = (now_utc or datetime.now(timezone.utc)).astimezone(JST)
    wd = ref.weekday()  # Mon=0 .. Sun=6
    minutes = ref.hour * 60 + ref.minute
    if wd == 6 and abs(minutes - 180) <= 60:
        return "매주 일요일 03:00 JST GitHub Actions 정기 증분 동기화 시간대와 인접합니다."
    if wd in (2, 6) and abs(minutes - 600) <= 60:
        return "매주 수·일요일 10:00 JST GitHub Actions 무인 운영 스케줄 시간대와 인접합니다."
    return None


def rewrite_command_for_runtime(
    cmd: Sequence[str],
    *,
    force_frozen: Optional[bool] = None,
    executable_override: Optional[str] = None,
) -> List[str]:
    """
    In frozen `.exe` mode, rewrite `[python, -u, script.py, ...args]` into
    `[KomaNaviCrawler.exe, "--worker", script.py, ...args]`.
    """
    frozen = is_frozen() if force_frozen is None else bool(force_frozen)
    cmd_list = list(cmd)
    if not frozen or len(cmd_list) < 2:
        return cmd_list

    exe = executable_override or sys.executable
    # Skip interpreter + optional flags like `-u`
    idx = 1
    while idx < len(cmd_list) and cmd_list[idx].startswith("-"):
        idx += 1
    if idx >= len(cmd_list):
        return cmd_list
    return [exe, "--worker", *cmd_list[idx:]]


def build_worker_env(
    secrets: Dict[str, str],
    *,
    browsers_path: Optional[str] = None,
    selector_overrides: bool = False,
    r2_raw_archive: bool = False,
    diff_hash_upsert: bool = False,
    r2_direct_mode: bool = False,
    sample_dump_dir: Optional[str] = None,
) -> Dict[str, str]:
    """Build sanitized child process environment with UTF-8 forcing and env-gated hooks."""
    env = dict(os.environ)
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUNBUFFERED"] = "1"
    if browsers_path:
        env["PLAYWRIGHT_BROWSERS_PATH"] = str(browsers_path)
    if selector_overrides:
        env["KOMANAVI_SELECTOR_OVERRIDES"] = "1"
    else:
        env.pop("KOMANAVI_SELECTOR_OVERRIDES", None)
    if r2_raw_archive:
        env["KOMANAVI_R2_RAW_ARCHIVE"] = "1"
    else:
        env.pop("KOMANAVI_R2_RAW_ARCHIVE", None)
    if diff_hash_upsert:
        env["KOMANAVI_DIFF_HASH_UPSERT"] = "1"
    else:
        env.pop("KOMANAVI_DIFF_HASH_UPSERT", None)
    if r2_direct_mode:
        env["KOMANAVI_R2_DIRECT"] = "1"
    else:
        env.pop("KOMANAVI_R2_DIRECT", None)
    if sample_dump_dir:
        env["KOMANAVI_STUDIO_SAMPLE_DUMP"] = str(sample_dump_dir)
    else:
        env.pop("KOMANAVI_STUDIO_SAMPLE_DUMP", None)

    for k, v in (secrets or {}).items():
        if v is not None and str(v).strip():
            env[str(k)] = str(v).strip()
    return env


@dataclass
class SessionState:
    academic_year: int
    mode: str
    target_ids: List[str]
    crawl_profile: str = "continue"
    completed_ids: List[str] = field(default_factory=list)
    failed_ids: List[str] = field(default_factory=list)
    skipped_ids: List[str] = field(default_factory=list)
    completed_at: Dict[str, str] = field(default_factory=dict)
    outcomes: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    updated_at: str = ""

    def pending_ids(self) -> List[str]:
        done = set(self.completed_ids)
        return [u for u in self.target_ids if u not in done]

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, raw: Dict[str, Any]) -> "SessionState":
        return cls(
            academic_year=int(raw.get("academic_year") or 2026),
            mode=str(raw.get("mode") or "incremental"),
            target_ids=list(raw.get("target_ids") or []),
            crawl_profile=str(raw.get("crawl_profile") or "continue"),
            completed_ids=list(raw.get("completed_ids") or []),
            failed_ids=list(raw.get("failed_ids") or []),
            skipped_ids=list(raw.get("skipped_ids") or []),
            completed_at=dict(raw.get("completed_at") or {}),
            outcomes=dict(raw.get("outcomes") or {}),
            updated_at=str(raw.get("updated_at") or ""),
        )


def save_session_state(state: SessionState, session_path: Path) -> Path:
    """Atomically save Studio session checkpoint (`temp` + `os.replace`) for safe resume."""
    state.updated_at = datetime.now(JST).isoformat(timespec="seconds")
    session_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = session_path.with_suffix(f".{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(json.dumps(state.to_dict(), ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, session_path)
    return session_path


def load_session_state(session_path: Path) -> Optional[SessionState]:
    if not session_path.exists():
        return None
    try:
        raw = json.loads(session_path.read_text(encoding="utf-8"))
        if isinstance(raw, dict) and raw.get("target_ids"):
            return SessionState.from_dict(raw)
    except Exception:
        return None
    return None


CRAWL_PROFILES: Dict[str, Tuple[str, Dict[str, Any]]] = {
    "continue": (
        "이어서 크롤링 (미수집 보충 · 0초 스킵)",
        {"mode": "incremental", "skip_existing": True, "max_faculties": 0, "max_pages": 0, "max_details": 0, "dry_run": False},
    ),
    "update": (
        "업데이트 크롤링 (변경분 SHA-256 갱신)",
        {"mode": "incremental", "skip_existing": False, "max_faculties": 0, "max_pages": 0, "max_details": 0, "dry_run": False},
    ),
    "full": (
        "전수 크롤링 (처음부터 전체 재수집)",
        {"mode": "full", "skip_existing": False, "max_faculties": 0, "max_pages": 0, "max_details": 0, "dry_run": False},
    ),
    "smoke": (
        "빠른 검증 (Dry-Run 포털 점검)",
        {"mode": "incremental", "skip_existing": False, "max_faculties": 1, "max_pages": 1, "max_details": 4, "dry_run": True},
    ),
}


def resolve_crawl_profile_label(profile: str) -> str:
    return CRAWL_PROFILES.get(str(profile or "continue"), CRAWL_PROFILES["continue"])[0]


def apply_crawl_profile_to_config(cfg: "CrawlJobConfig", profile: str) -> "CrawlJobConfig":
    key = str(profile or "continue")
    if key not in CRAWL_PROFILES:
        key = "continue"
    _, spec = CRAWL_PROFILES[key]
    cfg.crawl_profile = key
    cfg.mode = str(spec["mode"])
    cfg.skip_existing = bool(spec["skip_existing"])
    cfg.max_faculties = int(spec["max_faculties"])
    cfg.max_pages = int(spec["max_pages"])
    cfg.max_details = int(spec["max_details"])
    cfg.dry_run = bool(spec["dry_run"])
    return cfg


@dataclass
class CrawlJobConfig:
    academic_year: int = 2026
    crawl_profile: str = "continue"
    mode: str = "incremental"
    skip_existing: Optional[bool] = None
    max_faculties: int = 0
    max_pages: int = 0
    max_details: int = 0
    dry_run: bool = False
    delay: float = 0.8
    workers: int = 3
    prevent_sleep: bool = True
    selector_overrides: bool = True
    r2_raw_archive: bool = True
    diff_hash_upsert: bool = True
    r2_direct_mode: bool = False
    auto_skip_jp_ip_when_overseas: bool = True
    ram_guard_pct: int = 90
    db_guard_manual_override: bool = False
    max_univ_seconds: int = 14400
    max_idle_seconds: int = 1200
    browsers_path: Optional[str] = None
    force_frozen: Optional[bool] = None


class CrawlOrchestrator:
    """Thread-safe multi-worker crawler runner emitting UI events onto a `queue.Queue`."""

    def __init__(
        self,
        paths: Optional[StudioPaths] = None,
        *,
        secrets: Optional[Dict[str, str]] = None,
        event_queue: Optional[queue.Queue[Dict[str, Any]]] = None,
        db_size_fn: Optional[Callable[[], float]] = None,
        lock_factory: Optional[Callable[[str, str], Any]] = None,
        subprocess_runner: Optional[Callable[[List[str], Dict[str, str], str], Tuple[int, List[str]]]] = None,
        memory_pct_fn: Optional[Callable[[], int]] = None,
        country_code_fn: Optional[Callable[[], str]] = None,
    ) -> None:
        self.paths = paths or resolve_studio_paths()
        ensure_scripts_on_syspath(self.paths)
        self.secrets = dict(secrets or {})
        self.event_queue = event_queue if event_queue is not None else queue.Queue()
        self._db_size_fn = db_size_fn
        self._lock_factory = lock_factory
        self._subprocess_runner = subprocess_runner
        self._memory_pct_fn = memory_pct_fn or get_system_memory_load_pct
        self._country_code_fn = country_code_fn or detect_client_country_code

        self._pause_event = threading.Event()
        self._pause_event.set()  # set = running, clear = paused
        self._stop_event = threading.Event()
        self._state_lock = threading.Lock()
        self._env_lock = threading.Lock()
        self._target_workers_lock = threading.Condition()
        self._target_workers: int = 3
        self._active_procs: Dict[str, subprocess.Popen[Any]] = {}
        self._job_guard = WindowsJobGuard()
        self._log_file_path: Optional[Path] = None

    def set_target_workers(self, count: int) -> int:
        """Dynamically adjust parallel worker target (1..MAX_WORKERS) even mid-batch."""
        clamped = max(1, min(MAX_WORKERS, int(count)))
        with self._target_workers_lock:
            self._target_workers = clamped
            self._target_workers_lock.notify_all()
        return clamped

    def get_target_workers(self) -> int:
        with self._target_workers_lock:
            return self._target_workers

    @property
    def session_file(self) -> Path:
        return self.paths.data_dir / "studio_session_state.json"

    def _emit(self, event_type: str, **payload: Any) -> None:
        ev = {"type": event_type, "ts_jst": datetime.now(JST).strftime("%H:%M:%S"), **payload}
        self.event_queue.put(ev)

    def _append_masked_log(self, line: str, level: str = "INFO") -> None:
        masked = mask_secrets_text(line, self.secrets)
        self._emit("log", level=level, message=masked)
        if self._log_file_path is not None:
            try:
                self._log_file_path.parent.mkdir(parents=True, exist_ok=True)
                with open(self._log_file_path, "a", encoding="utf-8") as f:
                    f.write(f"[{datetime.now(JST).strftime('%Y-%m-%d %H:%M:%S')}] [{level}] {masked}\n")
            except Exception:
                pass

    def pause(self) -> None:
        self._pause_event.clear()
        self._append_masked_log("일시정지 요청됨 — 진행 중인 대학 완료 후 대기합니다.", "WARN")
        self._emit("paused", paused=True)

    def resume(self) -> None:
        self._pause_event.set()
        self._append_masked_log("크롤링을 재개합니다.", "INFO")
        self._emit("paused", paused=False)

    def request_safe_stop(self) -> None:
        self._stop_event.set()
        self._pause_event.set()
        with self._target_workers_lock:
            self._target_workers_lock.notify_all()
        self._append_masked_log("안전 중단 요청됨 — 실행 중인 워커를 정리하고 세션을 저장합니다.", "WARN")
        with self._state_lock:
            procs = list(self._active_procs.values())
        for proc in procs:
            terminate_process_safely(proc, grace_seconds=10.0)

    def _build_command(self, univ_meta: Dict[str, Any], cfg: CrawlJobConfig) -> List[str]:
        import komanavi_launcher  # type: ignore

        raw_cmd = komanavi_launcher.build_crawl_command(
            univ_meta,
            year=str(cfg.academic_year),
            max_pages=int(cfg.max_pages),
            delay=float(cfg.delay),
            mode=str(cfg.mode),
            skip_existing=cfg.skip_existing,
            max_faculties=int(cfg.max_faculties),
            max_details=int(cfg.max_details),
            dry_run=bool(cfg.dry_run),
        )
        return rewrite_command_for_runtime(raw_cmd, force_frozen=cfg.force_frozen)

    def _parse_child_output(self, lines: List[str], rc: int) -> Tuple[Dict[str, Any], str]:
        import komanavi_launcher  # type: ignore

        return komanavi_launcher.parse_child_summary_and_error(lines, rc)

    def _get_db_guard_limit(self) -> float:
        import komanavi_launcher  # type: ignore

        return min(450.0, float(getattr(komanavi_launcher, "DB_SIZE_GUARD_MB", 420.0)))

    def _acquire_lock(self, uid: str) -> Tuple[bool, Any]:
        owner = f"studio-{socket.gethostname()}"
        if self._lock_factory is not None:
            lk = self._lock_factory(uid, owner)
            if lk is None:
                return True, None
            tok = lk.acquire()
            return (tok >= 1), lk

        if not (self.secrets.get("SUPABASE_URL") and self.secrets.get("SUPABASE_SERVICE_ROLE_KEY")):
            return True, None
        try:
            from lib.distributed_lock import FencingDistributedLock  # type: ignore

            with self._env_lock:
                os.environ["SUPABASE_URL"] = self.secrets["SUPABASE_URL"]
                os.environ["SUPABASE_SERVICE_ROLE_KEY"] = self.secrets["SUPABASE_SERVICE_ROLE_KEY"]
                lk = FencingDistributedLock(uid, owner_id=owner, register_signals=False)
                tok = lk.acquire()
                return (tok >= 1), lk
        except Exception:
            return True, None

    def _run_subprocess(
        self,
        cmd: List[str],
        env: Dict[str, str],
        uid: str,
        *,
        max_univ_seconds: int = 14400,
        max_idle_seconds: int = 1200,
    ) -> Tuple[int, List[str]]:
        if self._subprocess_runner is not None:
            return self._subprocess_runner(cmd, env, uid)

        captured: List[str] = []
        proc = subprocess.Popen(
            cmd,
            cwd=str(self.paths.workspace_root),
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            creationflags=CREATE_NO_WINDOW,
        )
        self._job_guard.assign_pid(proc.pid)
        with self._state_lock:
            self._active_procs[uid] = proc

        last_activity = [time.monotonic()]

        def _drain() -> None:
            if proc.stdout is None:
                return
            for raw_line in proc.stdout:
                last_activity[0] = time.monotonic()
                line = raw_line.rstrip("\r\n")
                captured.append(line)
                if len(captured) > 300:
                    del captured[:-300]
                self._append_masked_log(f"[{uid}] {line}", "INFO")

        reader = threading.Thread(target=_drain, daemon=True)
        reader.start()

        start_mono = time.monotonic()
        hard_deadline = (start_mono + float(max_univ_seconds)) if (max_univ_seconds and max_univ_seconds > 0) else None
        idle_limit = float(max_idle_seconds) if (max_idle_seconds and max_idle_seconds > 0) else None
        timed_out = False
        try:
            while proc.poll() is None:
                if self._stop_event.is_set():
                    terminate_process_safely(proc, grace_seconds=10.0)
                    break
                now_m = time.monotonic()
                if idle_limit is not None and (now_m - last_activity[0]) >= idle_limit:
                    timed_out = True
                    self._append_masked_log(
                        f"[WATCHDOG_IDLE_TIMEOUT] {uid}: {int(idle_limit)}s 동안 출력 없음(무응답) — 워커 슬롯 보호를 위해 안전 종료합니다.",
                        "WARN",
                    )
                    captured.append(f"WATCHDOG_TIMEOUT_IDLE_{int(idle_limit)}s")
                    terminate_process_safely(proc, grace_seconds=10.0)
                    break
                if hard_deadline is not None and now_m >= hard_deadline:
                    timed_out = True
                    self._append_masked_log(
                        f"[WATCHDOG_TIMEOUT] {uid}: 최대 실행 시간 {int(max_univ_seconds)}s 초과 — 워커 슬롯 보호를 위해 안전 종료합니다.",
                        "WARN",
                    )
                    captured.append(f"WATCHDOG_TIMEOUT_{int(max_univ_seconds)}s")
                    terminate_process_safely(proc, grace_seconds=10.0)
                    break
                try:
                    proc.wait(timeout=0.4)
                except subprocess.TimeoutExpired:
                    continue
            reader.join(timeout=2.0)
            rc = proc.returncode if proc.returncode is not None else (124 if timed_out else 1)
            return int(124 if timed_out else rc), captured
        finally:
            with self._state_lock:
                self._active_procs.pop(uid, None)

    def run_batch(
        self,
        universities: Sequence[Dict[str, Any]],
        cfg: CrawlJobConfig,
        *,
        resume_state: Optional[SessionState] = None,
    ) -> Tuple[SessionState, List[ClassifiedError]]:
        """Execute a batch of universities using `1..15` concurrent workers with full safety guards."""
        self._stop_event.clear()
        self._pause_event.set()
        self._log_file_path = self.paths.logs_dir / f"studio_{datetime.now(JST).strftime('%Y%m%d_%H%M%S')}.log"

        univ_by_id = {str(u["id"]): dict(u) for u in universities}
        if resume_state is not None:
            state = resume_state
            queue_ids = [uid for uid in state.pending_ids() if uid in univ_by_id]
        else:
            all_ids = [str(u["id"]) for u in universities]
            state = SessionState(
                academic_year=cfg.academic_year,
                mode=cfg.mode,
                target_ids=all_ids,
                crawl_profile=str(cfg.crawl_profile or "continue"),
            )
            queue_ids = list(all_ids)

        save_session_state(state, self.session_file)
        errors: List[ClassifiedError] = []

        # (#10) Auto-detect non-JP outbound IP and skip JP-only universities cleanly before spawning workers
        if cfg.auto_skip_jp_ip_when_overseas and any(bool(univ_by_id[u].get("requires_jp_ip")) for u in queue_ids):
            try:
                client_cc = (self._country_code_fn() or "").strip().upper()
            except Exception:
                client_cc = ""
            if client_cc and client_cc != "JP":
                kept_ids: List[str] = []
                skipped_jp: List[str] = []
                for uid in queue_ids:
                    if bool(univ_by_id[uid].get("requires_jp_ip")):
                        skipped_jp.append(uid)
                        if uid not in state.skipped_ids:
                            state.skipped_ids.append(uid)
                        state.outcomes[uid] = {
                            "status": "GEO_SKIPPED_OVERSEAS",
                            "reason": f"해외 IP({client_cc}) 감지 — 일본 IP 전용 대학 자동 스킵",
                        }
                    else:
                        kept_ids.append(uid)
                if skipped_jp:
                    queue_ids = kept_ids
                    save_session_state(state, self.session_file)
                    self._append_masked_log(
                        f"[GEO_SKIP_JP] 현재 접속 국가={client_cc} (일본 외) — 일본 IP 전용 {len(skipped_jp)}개교 자동 건너뜀: {', '.join(skipped_jp)}",
                        "WARN",
                    )

        guard_mb = self._get_db_guard_limit()
        initial_workers = self.set_target_workers(int(cfg.workers))
        child_env = build_worker_env(
            self.secrets,
            browsers_path=cfg.browsers_path,
            selector_overrides=cfg.selector_overrides,
            r2_raw_archive=cfg.r2_raw_archive,
            diff_hash_upsert=cfg.diff_hash_upsert,
            r2_direct_mode=cfg.r2_direct_mode,
        )

        def _process_one(worker_slot: int, uid: str) -> None:
            while not self._pause_event.is_set():
                if self._stop_event.is_set():
                    return
                time.sleep(0.2)
            if self._stop_event.is_set():
                return

            # DB 420MB guard circuit breaker (bypassed in R2-Direct mode since Supabase DB writes = 0 bytes!)
            if (not cfg.r2_direct_mode) and self._db_size_fn is not None and not cfg.db_guard_manual_override:
                try:
                    cur_mb = float(self._db_size_fn())
                    if cur_mb >= guard_mb:
                        self._append_masked_log(
                            f"[PAUSED_DB_GUARD] DB 용량 {cur_mb:.1f}MB >= {guard_mb:.1f}MB — 추가 적재를 안전 일시정지합니다.",
                            "WARN",
                        )
                        with self._state_lock:
                            state.skipped_ids.append(uid)
                            state.outcomes[uid] = {"status": "PAUSED_DB_GUARD", "reason": f"db_size_{cur_mb:.1f}MB"}
                            save_session_state(state, self.session_file)
                        self._emit("worker_status", slot=worker_slot, univ_id=uid, status="PAUSED_DB_GUARD")
                        self._stop_event.set()
                        return
                except Exception:
                    pass

            u_meta = univ_by_id[uid]
            self._emit("worker_status", slot=worker_slot, univ_id=uid, name=u_meta.get("name", uid), status="RUNNING")

            if cfg.r2_direct_mode:
                acquired, lock_obj = True, None
            else:
                acquired, lock_obj = self._acquire_lock(uid)
            if not acquired:
                self._append_masked_log(f"[LOCKED_BY_OTHER] {uid}: 다른 워커(GitHub Actions 등)가 실행 중이라 건너뜁니다.", "WARN")
                with self._state_lock:
                    state.skipped_ids.append(uid)
                    state.outcomes[uid] = {"status": "LOCKED_BY_OTHER", "reason": "distributed_lock_held"}
                    save_session_state(state, self.session_file)
                self._emit("worker_status", slot=worker_slot, univ_id=uid, status="LOCKED_BY_OTHER")
                return

            t0 = time.monotonic()
            try:
                cmd = self._build_command(u_meta, cfg)
                rc, lines = self._run_subprocess(
                    cmd,
                    child_env,
                    uid,
                    max_univ_seconds=int(cfg.max_univ_seconds),
                    max_idle_seconds=int(cfg.max_idle_seconds),
                )
                elapsed = round(time.monotonic() - t0, 1)
                if self._stop_event.is_set() and rc != 0:
                    self._emit("worker_status", slot=worker_slot, univ_id=uid, status="STOPPED")
                    return

                child_sum, real_reason = self._parse_child_output(lines, rc)
                if rc == 0:
                    ts_now = datetime.now(JST).isoformat(timespec="seconds")
                    with self._state_lock:
                        if uid not in state.completed_ids:
                            state.completed_ids.append(uid)
                        if uid in state.failed_ids:
                            state.failed_ids.remove(uid)
                        state.completed_at[uid] = ts_now
                        state.outcomes[uid] = {
                            "status": "HEALTHY",
                            "crawled": int(child_sum.get("crawled") or 0),
                            "synced": int(child_sum.get("synced") or 0),
                            "elapsed_sec": elapsed,
                        }
                        save_session_state(state, self.session_file)
                    self._append_masked_log(
                        f"[OK] {uid} 완료 (수집={child_sum.get('crawled', 0)}, 저장={child_sum.get('synced', 0)}, {elapsed}s)",
                        "OK",
                    )
                    self._emit("worker_status", slot=worker_slot, univ_id=uid, status="HEALTHY")
                else:
                    c_err = classify_crawl_failure(
                        uid,
                        real_reason,
                        http_status=child_sum.get("http_status"),
                        crawled=int(child_sum.get("crawled") or 0),
                        dom_snippet="\n".join(lines[-20:]),
                        failed_dom_path=child_sum.get("failed_dom_path"),
                        requires_jp_ip=bool(u_meta.get("requires_jp_ip")),
                        paths=self.paths,
                    )
                    with self._state_lock:
                        if uid not in state.failed_ids:
                            state.failed_ids.append(uid)
                        state.outcomes[uid] = {
                            "status": "BROKEN",
                            "crawled": int(child_sum.get("crawled") or 0),
                            "synced": int(child_sum.get("synced") or 0),
                            "error_category": c_err.category,
                            "reason": c_err.reason,
                            "failed_dom_path": c_err.failed_dom_path,
                            "elapsed_sec": elapsed,
                        }
                        errors.append(c_err)
                        save_session_state(state, self.session_file)
                    self._append_masked_log(f"[FAIL] {uid} {c_err.category_label}: {c_err.reason}", "ERROR")
                    self._emit("worker_status", slot=worker_slot, univ_id=uid, status="BROKEN", error=c_err.to_dict())
            finally:
                if lock_obj is not None:
                    try:
                        lock_obj.release()
                    except Exception:
                        pass

        with PowerKeepAwakeGuard(enabled=cfg.prevent_sleep):
            q_work: queue.Queue[str] = queue.Queue()
            for uid in queue_ids:
                q_work.put(uid)

            busy_slots: set[int] = set()
            threads: List[threading.Thread] = []

            def _worker_loop(slot: int) -> None:
                try:
                    while not self._stop_event.is_set():
                        # Scale down cleanly if user lowered worker slider mid-run
                        with self._target_workers_lock:
                            if slot >= self._target_workers:
                                return
                        while not self._pause_event.is_set():
                            if self._stop_event.is_set():
                                return
                            time.sleep(0.15)
                        try:
                            uid = q_work.get_nowait()
                        except queue.Empty:
                            return
                        try:
                            _process_one(slot, uid)
                        finally:
                            q_work.task_done()
                finally:
                    with self._target_workers_lock:
                        busy_slots.discard(slot)
                        self._target_workers_lock.notify_all()
                    self._emit("worker_status", slot=slot, univ_id="대기", status="IDLE")

            # Coordinator loop dynamically scales worker count (1..MAX_WORKERS) up or down mid-batch
            # (#11) Applies Windows physical RAM >= ram_guard_pct backpressure when >=2 slots are already busy
            last_ram_warn_mono = 0.0
            while not self._stop_event.is_set():
                with self._target_workers_lock:
                    target = self._target_workers
                    ram_limit = int(cfg.ram_guard_pct or 0)
                    ram_throttled = False
                    if ram_limit > 0 and len(busy_slots) >= 2 and len(busy_slots) < target and not q_work.empty():
                        try:
                            cur_ram = int(self._memory_pct_fn())
                        except Exception:
                            cur_ram = 0
                        if cur_ram >= ram_limit:
                            ram_throttled = True
                            now_m = time.monotonic()
                            if (now_m - last_ram_warn_mono) >= 30.0:
                                last_ram_warn_mono = now_m
                                self._append_masked_log(
                                    f"[RAM_BACKPRESSURE] 시스템 메모리 사용률 {cur_ram}% >= {ram_limit}% — "
                                    f"추가 워커 투입을 잠시 보류합니다 (현재 활성 {len(busy_slots)}개 / 목표 {target}개).",
                                    "WARN",
                                )

                    while not ram_throttled and len(busy_slots) < target and not q_work.empty() and not self._stop_event.is_set():
                        free_slot = next((s for s in range(MAX_WORKERS) if s not in busy_slots), None)
                        if free_slot is None:
                            break
                        busy_slots.add(free_slot)
                        t = threading.Thread(
                            target=_worker_loop,
                            args=(free_slot,),
                            name=f"StudioWorker-{free_slot + 1}",
                            daemon=True,
                        )
                        threads.append(t)
                        t.start()
                        if ram_limit > 0 and len(busy_slots) >= 2 and len(busy_slots) < target and not q_work.empty():
                            try:
                                if int(self._memory_pct_fn()) >= ram_limit:
                                    break
                            except Exception:
                                pass

                    if q_work.empty() and not busy_slots:
                        break
                    self._target_workers_lock.wait(timeout=0.25)

            for t in threads:
                t.join()

        save_error_report(errors, paths=self.paths)
        self._emit("batch_done", completed=len(state.completed_ids), failed=len(state.failed_ids), skipped=len(state.skipped_ids))
        return state, errors

    def close(self) -> None:
        self._job_guard.close()
