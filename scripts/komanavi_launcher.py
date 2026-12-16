#!/usr/bin/env python3
"""
KomaNavi v13.10 — 1-Click Interactive & 4-Shard Autonomous Crawl Launcher
=========================================================================
Features:
  - Loads local `.env` / `.env.local` / `env` automatically (never prints secrets).
  - Supports BOTH:
      1) Interactive 1-Click PC menu (`KomaNavi_1Click.bat` -> `[A] All / [1] Odd / [2] Even`)
      2) Autonomous 4-Shard Matrix execution (`--shard-index 0..3 --shard-total 4 --preflight-skip
         --max-runtime-minutes 38`) using LPT (Longest Processing Time First) load balancing.
  - Tier-1 3-Part Composite Pre-Flight (`--preflight-skip`, bypassed when `--force-full`):
      Uses `requests.Session` (8s timeout) BEFORE launching Playwright/subprocesses, checks:
        - Overnight maintenance window (`MAINTENANCE_DEFERRED`, zero Circuit Breaker penalty)
        - SAML/Shibboleth/Microsoft SSO redirect (`AUTH_WALL_DETECTED` + guest fallback URL)
        - Feb-Apr academic year rollover (`YEAR_NOT_OPENED_YET`)
        - Normalized form hash + `total_hit_count` + update banner date == previous
          `crawl_health_logs.entry_fingerprint` -> instant 2-second `UNCHANGED_SKIP`!
  - Fencing Token Distributed Lock (`FencingDistributedLock` v13, 120s lease, 30s heartbeat,
    10m livelock watchdog; seamless v10 fallback when running against pre-v13 DB).
  - 38-minute runtime budget checkpointing -> saves slice checkpoint and exits cleanly (`0`)
    with `DEFERRED_NEXT_RUN` for remaining universities.

Usage:
  python scripts/komanavi_launcher.py
  python scripts/komanavi_launcher.py --self-test
  python scripts/komanavi_launcher.py --auto-crawl --shard-index 0 --shard-total 4 --preflight-skip --max-runtime-minutes 38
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
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

try:
    import requests
except ImportError:
    requests = None  # type: ignore

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
CRAWLERS_DIR = os.path.join(SCRIPT_DIR, "crawlers")
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from lib.crawler_engines import (  # noqa: E402
    RETRY_QUEUE_PS1_PATH,
    USER_AGENT,
    call_supabase_rpc,
    compute_preflight_entry_fingerprint,
    decode_jp_bytes,
    detect_academic_year_availability,
    detect_overnight_maintenance,
    detect_sso_auth_wall,
    is_allowed_academic_url,
    is_transient_crawl_error,
    log_crawl_health,
    register_retry_queue,
    save_failed_dom_snapshot,
)
from lib.failure_guard import (  # noqa: E402
    FAIL_GEO_OR_WAF_BLOCKED,
    FAIL_NIGHT_MAINTENANCE,
    classify_failure,
    emit_autofix_outputs,
    in_maintenance_window,
    mask_sensitive_text,
    resolve_crawler_file,
    sanitize_url_for_log,
    save_step_failed_dom,
)
from lib.completeness_oracle import COMPLETENESS_FAILURES, PARTIAL_TIME_BUDGET  # noqa: E402
from lib.db_skip_helper import decode_http_body, validate_select_columns  # noqa: E402
from lib.distributed_lock import FencingDistributedLock  # noqa: E402
from lib.university_registry import (  # noqa: E402
    PENDING_ENGINE,
    PUBLIC_CATALOG_ENGINES,
    is_permanently_excluded,
    permanently_excluded_ids,
    registered_universities,
)
from lib.crawl_denylist import blocked_university_ids  # noqa: E402

CHECKPOINT_PATH = os.path.join(REPO_ROOT, "data", "launcher_v11_checkpoint.json")
LOGS_DIR = os.path.join(REPO_ROOT, "logs")

DB_SIZE_GUARD_MB = 420.0
LOCK_TTL_SEC = 1800
HEARTBEAT_INTERVAL_SEC = 600

# Estimated relative crawl runtime weights (seconds) for LPT 4/8/10-Shard balancing
# Calibrated from Round 3 live measurements (2026); `meijo` reflects its 5400s CI per-univ budget before PARTIAL_TIME_BUDGET handoff.
HEAVY_UNIV_WEIGHTS: Dict[str, int] = {
    "meijo": 5400,
    "kansai": 3468,
    "gakushuin": 3426,
    "senshu": 3258,
    "ritsumeikan": 3006,
    "hosei": 2994,
    "nagoya": 2988,
    "chuo": 2940,
    "rikkyo": 2922,
    "seikei": 2850,
    "tmu": 2844,
    "chiba": 2760,
    "kyoto": 2718,
    "utokyo": 2394,
    "isct": 2370,
    "tohoku": 2316,
    "chukyo": 2262,
    "kagoshima": 2202,
    "kyushu": 1800,
    "kobe": 1710,
    "kindai": 1698,
    "kokugakuin": 1620,
    "tohokugakuin": 1500,
    "nihon": 2600,
    "hokudai": 2200,
    "niigata": 1500,
    "kyotosangyo": 1296,
    "teikyo": 1100,
    "kwansei": 1068,
    "hiroshima": 1062,
    "meijigakuin": 1044,
    "komazawa": 972,
    "konan": 900,
    "doshisha": 852,
    "okayama": 822,
    "aoyama": 780,
    "meiji": 678,
    "tufs": 660,
    "osaka": 654,
    "hitotsubashi": 654,
    "chibatech": 612,
    "sophia": 600,
    "shibaura": 594,
    "hokudai": 552,
    "ocha": 516,
    "fukuoka": 474,
    "ynu": 468,
    "kanazawa": 462,
    "shinshu": 462,
    "teikyo": 444,
    "icu": 366,
    "ryukoku": 162,
    "tsukuba": 30,
    "waseda": 290,
}

GUEST_SYLLABUS_FALLBACKS: Dict[str, str] = {
    "sophia": "https://scs.cl.sophia.ac.jp/campusweb/campussquare.do?_flowId=SYW0001000-flow",
    "tus": "https://class.admin.tus.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006",
}


def load_dotenv_files() -> None:
    """Populate os.environ from .env / .env.local / env if not already set."""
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
        except OSError:
            continue


def prevent_windows_sleep(enable: bool = True) -> None:
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.kernel32.SetThreadExecutionState((0x80000000 | 0x00000001) if enable else 0x80000000)
    except Exception as exc:
        _ = exc


def make_runner_id() -> str:
    return f"{socket.gethostname()}-{os.getpid()}-{uuid.uuid4().hex[:6]}"


def load_crawlable_universities() -> List[Dict[str, Any]]:
    return [
        u for u in registered_universities()
        if u["allows_auto_crawl"] or u["track"] == "tier0_csv"
    ]


def estimate_university_weight(u: Dict[str, Any]) -> int:
    """Return LPT scheduling weight in estimated seconds."""
    uid = str(u.get("id") or "")
    if uid in HEAVY_UNIV_WEIGHTS:
        return HEAVY_UNIV_WEIGHTS[uid]
    grade = str(u.get("grade") or "B").upper()
    if grade == "B":
        return 180
    if grade == "A":
        return 95
    return 70


def partition_universities_lpt(
    univs: List[Dict[str, Any]],
    shard_index: int,
    shard_total: int = 4,
) -> List[Dict[str, Any]]:
    """
    Partition universities across `shard_total` shards using Longest Processing Time First (LPT)
    greedy bin-packing. The 10-shard factory also caps each bin's university count.
    """
    if shard_total <= 1:
        return list(univs)
    if not (0 <= shard_index < shard_total):
        raise ValueError(f"shard_index must be in 0..{shard_total - 1}, got {shard_index}")

    ordered = sorted(
        univs,
        key=lambda item: (-estimate_university_weight(item), str(item.get("id") or "")),
    )
    bins: List[List[Dict[str, Any]]] = [[] for _ in range(shard_total)]
    loads: List[int] = [0 for _ in range(shard_total)]
    slots, extra = divmod(len(univs), shard_total)
    capacities = [slots + int(i < extra) for i in range(shard_total)] if shard_total == 10 else None

    for item in ordered:
        available = (i for i in range(shard_total) if capacities is None or len(bins[i]) < capacities[i])
        lightest_idx = min(available, key=lambda idx: (loads[idx], idx))
        bins[lightest_idx].append(item)
        loads[lightest_idx] += estimate_university_weight(item)

    for b in bins:
        # Execute `meijo` strictly last inside its shard so upstream rate throttling never blocks fast schools
        b.sort(key=lambda item: 1 if str(item.get("id") or "") == "meijo" else 0)

    return bins[shard_index]


def filter_by_pc_shard(univs: List[Dict[str, Any]], shard: str) -> List[Dict[str, Any]]:
    """Split universities across 2 PCs (`all` / `odd` / `even`)."""
    s = (shard or "all").strip().lower()
    if s in ("1", "odd"):
        return [u for idx, u in enumerate(univs) if (idx + 1) % 2 == 1]
    if s in ("2", "even"):
        return [u for idx, u in enumerate(univs) if (idx + 1) % 2 == 0]
    return list(univs)


def fetch_previous_entry_fingerprint(univ_id: str) -> Optional[str]:
    """Query latest non-null `entry_fingerprint` from `crawl_health_logs` using minimal projection + gzip."""
    base_url = (os.environ.get("SUPABASE_URL") or "").strip().rstrip("/")
    service_key = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not base_url or not service_key:
        return None

    sel = validate_select_columns("entry_fingerprint")
    qs = urllib.parse.urlencode(
        {
            "select": sel,
            "university_id": f"eq.{univ_id}",
            "entry_fingerprint": "not.is.null",
            "order": "created_at.desc",
            "limit": "1",
        }
    )
    req = urllib.request.Request(
        f"{base_url}/rest/v1/crawl_health_logs?{qs}",
        headers={
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Accept": "application/json",
            "Accept-Encoding": "gzip",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            body = decode_http_body(resp.read(), resp.headers.get("Content-Encoding"))
            rows = json.loads(body) if body.strip() else []
            if rows and isinstance(rows[0], dict):
                return rows[0].get("entry_fingerprint")
    except Exception as exc:
        _ = exc
    return None


def run_tier1_preflight_check(
    u: Dict[str, Any],
    year: str,
    *,
    previous_fingerprint: Optional[str] = None,
    force_full: bool = False,
    timeout_sec: float = 8.0,
    now_utc: Optional[datetime] = None,
    http_fetcher: Optional[Callable[[str, float], Tuple[int, str, str]]] = None,
) -> Dict[str, Any]:
    """
    Execute 8s HTTP Tier-1 Pre-Flight BEFORE spinning up Playwright:
      - Checks overnight maintenance (`MAINTENANCE_DEFERRED`)
      - Checks SAML/SSO redirect (`AUTH_WALL_DETECTED` + guest endpoint fallback)
      - Checks academic year availability (`YEAR_NOT_OPENED_YET`)
      - Computes 3-part composite `entry_fingerprint` -> `UNCHANGED_SKIP` if unchanged!
    """
    uid = str(u.get("id") or "")
    entry_url = str(u.get("url") or "").strip()
    if not entry_url or not is_allowed_academic_url(entry_url):
        return {"action": "PROCEED", "status": "NO_ENTRY_URL", "entry_fingerprint": None}

    def _default_fetch(target_url: str, t_sec: float) -> Tuple[int, str, str]:
        if requests is not None:
            from lib.crawler_engines import _build_academic_tls_adapter

            with requests.Session() as sess:
                tls_adapter = _build_academic_tls_adapter()
                if tls_adapter is not None:
                    sess.mount("https://", tls_adapter)
                resp = sess.get(
                    target_url,
                    headers={"User-Agent": USER_AGENT, "Accept-Language": "ja,en;q=0.8"},
                    timeout=t_sec,
                    allow_redirects=True,
                )
                ctype = resp.headers.get("Content-Type", "")
                m_cs = ctype.split("charset=")[-1].split(";")[0].strip() if "charset=" in ctype.lower() else None
                txt, _ = decode_jp_bytes(resp.content, header_charset=m_cs)
                return resp.status_code, str(resp.url), txt
        req = urllib.request.Request(target_url, headers={"User-Agent": USER_AGENT}, method="GET")
        with urllib.request.urlopen(req, timeout=t_sec) as r:
            raw = r.read()
            txt, _ = decode_jp_bytes(raw)
            return r.status, r.geturl(), txt

    fetcher = http_fetcher or _default_fetch
    try:
        http_status, final_url, html_text = fetcher(entry_url, timeout_sec)
    except Exception as exc:
        is_maint, maint_reason = detect_overnight_maintenance("", final_url=entry_url, http_status=503, now_utc=now_utc)
        if is_maint:
            return {
                "action": "SKIP",
                "status": "MAINTENANCE_DEFERRED",
                "reason": maint_reason,
                "entry_fingerprint": None,
            }
        return {"action": "PROCEED", "status": "PREFLIGHT_FETCH_ERROR", "reason": str(exc)[:200], "entry_fingerprint": None}

    # 1. Overnight maintenance check (zero Circuit Breaker penalty)
    is_maint, maint_reason = detect_overnight_maintenance(
        html_text,
        final_url=final_url,
        http_status=http_status,
        now_utc=now_utc,
    )
    if is_maint:
        return {
            "action": "SKIP",
            "status": "MAINTENANCE_DEFERRED",
            "reason": maint_reason,
            "http_status": http_status,
            "final_url": final_url,
            "entry_fingerprint": None,
        }

    # 2. SAML / Shibboleth / Microsoft SSO login wall check + guest fallback
    sso_info = detect_sso_auth_wall(
        html_text,
        final_url=final_url,
        guest_fallback_url=GUEST_SYLLABUS_FALLBACKS.get(uid),
    )
    if sso_info["auth_wall_detected"]:
        guest_url = sso_info.get("guest_fallback_url")
        if guest_url and guest_url != entry_url:
            try:
                g_st, g_final, g_html = fetcher(guest_url, timeout_sec)
                g_sso = detect_sso_auth_wall(g_html, final_url=g_final)
                if not g_sso["auth_wall_detected"] and g_st < 400:
                    http_status, final_url, html_text = g_st, g_final, g_html
                else:
                    return {
                        "action": "SKIP",
                        "status": "AUTH_WALL_DETECTED",
                        "reason": f"SSO redirect on guest fallback ({','.join(sso_info['matched_indicators'])})",
                        "http_status": g_st,
                        "final_url": g_final,
                        "entry_fingerprint": None,
                    }
            except Exception as exc:
                return {
                    "action": "SKIP",
                    "status": "AUTH_WALL_DETECTED",
                    "reason": f"Guest fallback failed ({exc})",
                    "http_status": http_status,
                    "final_url": final_url,
                    "entry_fingerprint": None,
                }
        else:
            return {
                "action": "SKIP",
                "status": "AUTH_WALL_DETECTED",
                "reason": f"SSO login wall ({','.join(sso_info['matched_indicators'])})",
                "http_status": http_status,
                "final_url": final_url,
                "entry_fingerprint": None,
            }

    # 3. Feb-Apr new academic year option check
    yr_info = detect_academic_year_availability(html_text, str(year), now_utc=now_utc)
    if not yr_info["year_available"]:
        return {
            "action": "SKIP",
            "status": "YEAR_NOT_OPENED_YET",
            "reason": f"Target year {year} not yet listed; preserving {yr_info['fallback_year']}",
            "http_status": http_status,
            "final_url": final_url,
            "entry_fingerprint": None,
        }

    # 4. 3-Part Composite Entry Fingerprint comparison
    fp_info = compute_preflight_entry_fingerprint(html_text)
    cur_fp = fp_info["entry_fingerprint"]
    if not force_full and previous_fingerprint and cur_fp == previous_fingerprint:
        return {
            "action": "SKIP",
            "status": "UNCHANGED_SKIP",
            "reason": "3-part composite entry_fingerprint matched previous crawl",
            "http_status": http_status,
            "final_url": final_url,
            "entry_fingerprint": cur_fp,
            "fingerprint_meta": fp_info,
        }

    return {
        "action": "PROCEED",
        "status": "CHANGED_OR_NEW",
        "http_status": http_status,
        "final_url": final_url,
        "entry_fingerprint": cur_fp,
        "fingerprint_meta": fp_info,
    }


class DistributedCrawlLock:
    """Legacy-compatible v10 lock wrapper retained for backward compatibility."""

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


def check_db_size_guard(
    limit_mb: float = DB_SIZE_GUARD_MB,
    ignore_guard: bool = False,
    rpc_fn: Callable[[str, Optional[Dict[str, Any]]], Any] = call_supabase_rpc,
) -> Tuple[bool, Optional[float]]:
    """Query `get_db_size_mb_v10()` (and `enforce_db_capacity_guard_v13` when available)."""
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
            "Pausing full crawl safely (incremental/DR allowed)."
        )
        return True, size_mb
    return False, size_mb


def build_crawl_command(
    u: Dict[str, Any],
    year: str,
    max_pages: int = 0,
    delay: float = 1.0,
    mode: str = "incremental",
    *,
    skip_existing: Optional[bool] = None,
    max_faculties: int = 0,
    max_details: int = 0,
    workers: int = 0,
    dry_run: bool = False,
) -> List[str]:
    uid = u["id"]
    if is_permanently_excluded(uid):
        raise ValueError(f"POLICY_EXCLUDED: {uid}")
    shared_catalogue = uid in PUBLIC_CATALOG_ENGINES
    if u.get("engine") == PENDING_ENGINE and not shared_catalogue:
        raise ValueError(f"CRAWLER_SETUP_PENDING: {uid}")
    eff_skip = (mode == "incremental") if skip_existing is None else bool(skip_existing)
    dedicated = os.path.join(CRAWLERS_DIR, "public_catalog_sync.py" if shared_catalogue else f"{uid}_sync.py")
    if os.path.exists(dedicated):
        cmd = [
            sys.executable,
            "-u",
            dedicated,
            "--year",
            str(year),
            "--mode",
            mode,
            "--max-pages",
            str(max_pages),
            "--delay",
            str(delay),
        ]
        if shared_catalogue:
            cmd.extend(["--univ", uid])
        if max_faculties > 0:
            cmd.extend(["--max-faculties", str(int(max_faculties))])
        if max_details > 0:
            cmd.extend(["--max-details", str(int(max_details))])
        if workers and int(workers) > 0:
            cmd.extend(["--workers", str(int(workers))])
        if eff_skip:
            cmd.append("--skip-existing")
        if dry_run:
            cmd.append("--dry-run")
        return cmd

    shared_script = "komanavi_grade_a_sync.py" if u.get("grade") == "A" else "komanavi_shared_playwright_sync.py"
    cmd = [
        sys.executable,
        "-u",
        os.path.join(SCRIPT_DIR, shared_script),
        "--mode",
        mode,
        "--univs",
        uid,
        "--year",
        str(year),
        "--max-pages",
        str(max_pages if max_pages > 0 else 5000),
        "--max-details",
        str(max_details if max_details > 0 else 20000),
        "--delay",
        str(delay),
    ]
    if dry_run:
        cmd.append("--dry-run")
    return cmd


def compute_effective_univ_timeout(
    max_univ_seconds: int,
    runtime_budget_sec: float,
    elapsed_total_sec: float,
) -> Optional[float]:
    """Compute per-university timeout: `min(remaining_shard_budget, max_univ_seconds)` when capped."""
    remaining_shard: Optional[float] = None
    if runtime_budget_sec and runtime_budget_sec > 0:
        remaining_shard = max(5.0, runtime_budget_sec - elapsed_total_sec)
    if max_univ_seconds and max_univ_seconds > 0:
        if remaining_shard is not None:
            return max(1.0, min(float(max_univ_seconds), remaining_shard))
        return float(max_univ_seconds)
    return remaining_shard


def run_streaming_subprocess(
    cmd: List[str],
    *,
    univ_id: str,
    timeout_sec: Optional[float] = None,
    on_output_line: Optional[Callable[[str], None]] = None,
    cwd: str = REPO_ROOT,
) -> Tuple[int, bool]:
    """
    Launch child crawler with live unbuffered stdout streaming, progress heartbeats per line,
    and a 30s SIGTERM checkpoint window before a hard kill on timeout.
    """
    env = dict(os.environ)
    env["PYTHONUNBUFFERED"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        bufsize=1,
    )

    def _drain_stdout() -> None:
        if proc.stdout is None:
            return
        for raw_line in proc.stdout:
            line = _mask_crawler_output(raw_line.rstrip("\r\n"))
            print(f"  [{univ_id}] {line}", flush=True)
            if on_output_line is not None:
                on_output_line(line)

    reader = threading.Thread(target=_drain_stdout, daemon=True)
    reader.start()

    timed_out = False
    deadline = (time.monotonic() + float(timeout_sec)) if (timeout_sec is not None and timeout_sec > 0) else None
    while proc.poll() is None:
        if deadline is not None:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                timed_out = True
                print(
                    f"[TIMEOUT] {univ_id}: reached per-univ budget ({timeout_sec:.1f}s); sending SIGTERM...",
                    flush=True,
                )
                proc.terminate()
                try:
                    proc.wait(timeout=30.0)
                except subprocess.TimeoutExpired:
                    print(f"[TIMEOUT] {univ_id}: grace window expired; sending SIGKILL.", flush=True)
                    proc.kill()
                    proc.wait(timeout=3.0)
                break
            wait_step = min(0.5, max(0.05, remaining))
        else:
            wait_step = 0.5
        try:
            proc.wait(timeout=wait_step)
        except subprocess.TimeoutExpired:
            continue

    reader.join(timeout=2.0)
    rc = proc.returncode if proc.returncode is not None else -15
    return rc, timed_out


def _mask_crawler_output(line: str) -> str:
    """Mask structured output without changing numeric values or breaking JSON."""
    marker = "[SUMMARY_JSON] "
    if not line.startswith(marker):
        return mask_sensitive_text(line)
    try:
        summary = json.loads(line[len(marker):])
    except ValueError:
        return mask_sensitive_text(line)

    def mask(value):
        if isinstance(value, dict):
            return {
                key: "[REDACTED]" if key.lower() in {
                    "cookie", "set-cookie", "authorization", "proxy-authorization",
                    "token", "csrf-token", "x-csrf-token", "x-xsrf-token", "password", "api_key",
                } else mask(item)
                for key, item in value.items()
            }
        if isinstance(value, list):
            return [mask(item) for item in value]
        return mask_sensitive_text(value) if isinstance(value, str) else value

    return marker + json.dumps(mask(summary), ensure_ascii=True)


def run_post_crawl_pipeline(
    completed_univs: List[str],
    year: str,
    run_cmd_fn: Optional[Callable[[List[str]], int]] = None,
) -> None:
    runner = run_cmd_fn or (lambda cmd: subprocess.run(cmd, cwd=REPO_ROOT).returncode)
    print("\n=== [POST-CRAWL] Running v8 Cleaner -> Rakutan Tagger -> Status Dashboard ===")
    for uid in completed_univs:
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
    runner([sys.executable, os.path.join(SCRIPT_DIR, "komanavi_rakutan_tagger.py"), "--self-test"])
    runner([sys.executable, os.path.join(SCRIPT_DIR, "check_db_status.py"), "--year", str(year)])


def _atomic_json_dump(path: str, payload: Dict[str, Any]) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp_path = f"{path}.{os.getpid()}.{threading.get_ident()}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, path)


def parse_child_summary_and_error(lines: List[str], rc: int) -> Tuple[Dict[str, Any], str]:
    """
    Extract child `[SUMMARY_JSON]` payload and real root-cause error from streamed stdout/stderr lines
    so `retry_queue.json` and `miss_sheet.csv` never collapse into a generic `exit_code_1`.
    """
    child_summary: Dict[str, Any] = {}
    failed_reason = ""
    last_exc_line = ""

    for raw in lines:
        s = raw.strip()
        if not s:
            continue
        if "[SUMMARY_JSON]" in s:
            json_part = s.split("[SUMMARY_JSON]", 1)[1].strip()
            try:
                parsed = json.loads(json_part)
                if isinstance(parsed, dict):
                    child_summary = parsed
            except Exception:
                pass
        elif s.startswith("[FAILED]"):
            import re as _re

            m = _re.search(r"reason=([^\s]+)", s)
            if m:
                failed_reason = m.group(1)
        elif any(tok in s for tok in ("Error:", "Exception:", "Timeout", "Execution context", "ConnectTimeout", "HTTPError")):
            last_exc_line = s[:300]

    err_from_summary = str(child_summary.get("error") or "").strip()
    real_reason = err_from_summary or failed_reason or last_exc_line or f"exit_code_{rc}"
    return child_summary, real_reason[:350]


def _fetch_r2_preflight_fingerprint(
    univ_id: str,
    year: str,
    *,
    r2_preflight_fetcher: Optional[Callable[[str, str], Optional[str]]] = None,
) -> Optional[str]:
    if r2_preflight_fetcher is not None:
        return r2_preflight_fetcher(univ_id, year)
    try:
        from lib.r2_direct_store import fetch_r2_entry_fingerprint
        return fetch_r2_entry_fingerprint(univ_id, year)
    except Exception:
        return None


def _save_r2_preflight_state(
    univ_id: str,
    year: str,
    *,
    entry_fingerprint: Optional[str] = None,
    partial_incomplete: bool = False,
    status: str = "ok",
    crawled_count: Optional[int] = None,
    r2_preflight_saver: Optional[Callable[..., Any]] = None,
) -> None:
    try:
        if r2_preflight_saver is not None:
            r2_preflight_saver(
                univ_id=univ_id,
                year=year,
                entry_fingerprint=entry_fingerprint,
                partial_incomplete=partial_incomplete,
                status=status,
                crawled_count=crawled_count,
            )
            return
        from lib.r2_direct_store import save_r2_preflight_state
        save_r2_preflight_state(
            univ_id,
            year,
            entry_fingerprint=entry_fingerprint,
            partial_incomplete=partial_incomplete,
            status=status,
            crawled_count=crawled_count,
        )
    except Exception as exc:
        print(f"[R2-PREFLIGHT-WARN] {univ_id}: unable to save _preflight.json ({type(exc).__name__})", flush=True)


def run_distributed_crawl(
    shard: str = "all",
    year: str = "2026",
    max_pages: int = 0,
    delay: float = 1.0,
    ignore_size_guard: bool = False,
    dry_run: bool = False,
    *,
    shard_index: Optional[int] = None,
    shard_total: int = 4,
    preflight_skip: bool = False,
    force_full: bool = False,
    max_runtime_minutes: float = 0.0,
    max_univ_seconds: int = 0,
    shard_output_path: Optional[str] = None,
    rpc_fn: Callable[[str, Optional[Dict[str, Any]]], Any] = call_supabase_rpc,
    run_cmd_fn: Optional[Callable[[List[str]], int]] = None,
    targets_override: Optional[List[Dict[str, Any]]] = None,
    univs_filter: Optional[List[str]] = None,
    exclude_univs: Optional[List[str]] = None,
    cloud_mode: Optional[bool] = None,
    transient_retry_wait_sec: float = 5.0,
    r2_direct: Optional[bool] = None,
    track: str = "all",
    allow_jp_ip: bool = False,
    workers: int = 0,
    sample_details: int = 12,
    r2_preflight_fetcher: Optional[Callable[[str, str], Optional[str]]] = None,
    r2_preflight_saver: Optional[Callable[..., Any]] = None,
    preflight_http_fetcher: Optional[Callable[[str, float], Tuple[int, str, str]]] = None,
) -> Dict[str, Any]:
    """
    Execute sharded crawl with:
      - LPT 4/8-Shard partitioning (when `shard_index` is specified) or PC odd/even sharding
      - Optional `--track` (`all` / `overseas` / `jp_only`), `--univs`, `--exclude` filtering
      - Optional `--r2-direct` (sets `KOMANAVI_R2_DIRECT=1` & skips ALL Supabase locks/logs/420MB guard)
      - Tier-1 3-part composite Pre-Flight (`--preflight-skip`)
      - v13 Fencing Token Distributed Lock (with v10 fallback)
      - Real-time unbuffered stdout streaming + `touch_progress()` per output line
      - Per-university timeout (`--max-univ-seconds`, `PARTIAL_TIME_BUDGET`) + checkpointing
    """
    eff_r2_direct = (
        bool(r2_direct)
        if r2_direct is not None
        else (os.environ.get("KOMANAVI_R2_DIRECT", "").strip() == "1")
    )
    if (
        not dry_run
        and not eff_r2_direct
        and (
            os.environ.get("KOMANAVI_BLOCK_SUPABASE_COURSES_WRITE", "").strip() == "1"
            or os.environ.get("GITHUB_ACTIONS", "").strip().lower() == "true"
        )
    ):
        raise RuntimeError(
            "R2_FIRST_GUARD: GitHub Actions / R2-First crawls must run with --r2-direct (zero Supabase public.courses writes)."
        )
    if eff_r2_direct:
        os.environ["KOMANAVI_R2_DIRECT"] = "1"
        os.environ["KOMANAVI_R2_RAW_ARCHIVE"] = "1"

    eff_track = (track or "all").strip().lower()
    eff_allow_jp_ip = bool(allow_jp_ip) or eff_track == "jp_only" or bool((os.environ.get("JP_PROXY_URL") or "").strip()) or (
        os.environ.get("KOMANAVI_ALLOW_JP_IP", "").strip() == "1"
    )

    blocked_ids = blocked_university_ids()
    all_univs = targets_override if targets_override is not None else load_crawlable_universities()
    all_univs = [u for u in all_univs if str(u.get("id") or "").strip().lower() not in blocked_ids and str(u.get("db_id") or "").strip().lower() not in blocked_ids]
    if eff_track == "overseas":
        all_univs = [u for u in all_univs if u.get("allows_auto_crawl") is True and not u.get("requires_jp_ip")]
    elif eff_track == "jp_only":
        all_univs = [u for u in all_univs if u.get("allows_auto_crawl") is True and bool(u.get("requires_jp_ip"))]
    if univs_filter:
        wanted = {u.strip().lower() for u in univs_filter if u.strip()}
        all_univs = [u for u in all_univs if u["id"] in wanted or u.get("db_id") in wanted]
    if exclude_univs:
        excluded = {u.strip() for u in exclude_univs if u.strip()}
        all_univs = [u for u in all_univs if str(u.get("id") or "") not in excluded]

    if targets_override is not None:
        targets = list(all_univs)
        shard_label = f"custom-{len(targets)}"
    elif shard_index is not None:
        targets = partition_universities_lpt(all_univs, shard_index=shard_index, shard_total=shard_total)
        shard_label = f"lpt-{shard_index}-of-{shard_total}"
    elif univs_filter:
        targets = list(all_univs)
        shard_label = f"univs-{len(targets)}"
    else:
        targets = filter_by_pc_shard(all_univs, shard)
        shard_label = shard

    # Ensure held slow university (`meijo`) always runs strictly after normal universities in any batch
    targets.sort(key=lambda item: 1 if str(item.get("id") or "") == "meijo" else 0)

    owner_id = make_runner_id()
    crawl_mode = "full" if force_full else "incremental"
    eff_cloud_mode = (
        bool(cloud_mode)
        if cloud_mode is not None
        else (os.environ.get("GITHUB_ACTIONS", "").strip().lower() == "true")
    )

    os.makedirs(LOGS_DIR, exist_ok=True)
    log_path = os.path.join(LOGS_DIR, f"launcher_{datetime.now().strftime('%Y%m%d_%H%M%S_%f')}.log")

    started_monotonic = time.monotonic()
    runtime_budget_sec = float(max_runtime_minutes) * 60.0 if max_runtime_minutes and max_runtime_minutes > 0 else 0.0

    completed: List[str] = []
    unchanged_skipped: List[str] = []
    maintenance_deferred: List[str] = []
    year_not_opened: List[str] = []
    auth_wall_detected: List[str] = []
    geo_local_only: List[str] = []
    policy_excluded: List[str] = []
    crawler_setup_pending: List[str] = []
    deferred_next_run: List[str] = []
    partial_time_budget: List[str] = []
    skipped_locked: List[str] = []
    failed: List[str] = []
    per_univ_results: Dict[str, Dict[str, Any]] = {}
    diagnostic_entries: List[Dict[str, Any]] = []
    paused_by_size = False

    prevent_windows_sleep(True)
    try:
        for idx, u in enumerate(targets, start=1):
            uid = u["id"]
            elapsed_total = time.monotonic() - started_monotonic

            # 38-minute runtime budget check -> save slice checkpoint & exit 0 cleanly
            if runtime_budget_sec > 0 and elapsed_total >= runtime_budget_sec:
                remaining_ids = [rem["id"] for rem in targets[idx - 1 :]]
                deferred_next_run.extend(remaining_ids)
                for r_id in remaining_ids:
                    per_univ_results[r_id] = {
                        "university_id": r_id,
                        "status": "DEFERRED_NEXT_RUN",
                        "reason": f"max_runtime_minutes={max_runtime_minutes} reached ({elapsed_total:.1f}s)",
                    }
                slice_ckpt_path = os.path.join(
                    REPO_ROOT,
                    "data",
                    f"shard_slice_checkpoint_{shard_index if shard_index is not None else shard}.json",
                )
                os.makedirs(os.path.dirname(slice_ckpt_path), exist_ok=True)
                with open(slice_ckpt_path, "w", encoding="utf-8") as cf:
                    json.dump(
                        {
                            "updated_at": datetime.now(timezone.utc).isoformat(),
                            "shard": shard_label,
                            "deferred_universities": remaining_ids,
                        },
                        cf,
                        ensure_ascii=False,
                        indent=2,
                    )
                print(f"[DEFERRED_NEXT_RUN] Runtime budget {max_runtime_minutes}m reached; saved {len(remaining_ids)} remaining.")
                break

            display_name = u["name"]
            if sys.stdout.encoding:
                display_name = display_name.encode(sys.stdout.encoding, errors="backslashreplace").decode(sys.stdout.encoding)
            print(f"\n[{idx}/{len(targets)}] Preparing {uid} ({display_name}, Grade {u['grade']})...")

            if is_permanently_excluded(uid):
                policy_excluded.append(uid)
                per_univ_results[uid] = {
                    "university_id": uid,
                    "status": "POLICY_EXCLUDED",
                    "crawled": 0,
                    "synced": 0,
                }
                print(f"[POLICY_EXCLUDED] {uid}")
                continue

            if u.get("engine") == PENDING_ENGINE and uid not in PUBLIC_CATALOG_ENGINES:
                crawler_setup_pending.append(uid)
                per_univ_results[uid] = {
                    "university_id": uid,
                    "status": "CRAWLER_SETUP_PENDING",
                    "crawled": 0,
                    "synced": 0,
                }
                print(f"[CRAWLER_SETUP_PENDING] {uid}")
                continue

            window = u.get("maintenance_window_jst")
            if (uid in PUBLIC_CATALOG_ENGINES and run_cmd_fn is None
                    and (not dry_run or (univs_filter and max_pages > 0)) and in_maintenance_window(window)):
                maintenance_deferred.append(uid)
                per_univ_results[uid] = {
                    "university_id": uid, "status": "NIGHT_MAINTENANCE",
                    "crawled": 0, "synced": 0,
                    "reason": f"Configured JST maintenance {window} (rerun >= 09:00-09:30 JST)",
                    "recommended_rerun_window_jst": "09:00-09:30",
                }
                print(f"[NIGHT_MAINTENANCE] {uid}: {window} JST (rerun >= 09:00-09:30 JST)")
                continue

            # Cloud/CI Guard: skip Japan-IP-only universities cleanly unless Track B / JP proxy enabled
            if eff_cloud_mode and u.get("requires_jp_ip") and not eff_allow_jp_ip:
                geo_local_only.append(uid)
                geo_reason = "requires_jp_ip=true skipped in cloud mode (run on Tokyo self-hosted runner or with JP_PROXY_URL)"
                per_univ_results[uid] = {
                    "university_id": uid,
                    "status": "GEO_LOCAL_ONLY",
                    "crawled": 0,
                    "synced": 0,
                    "reason": geo_reason,
                }
                print(f"[GEO_LOCAL_ONLY] {uid}: {geo_reason}")
                log_crawl_health(
                    univ_id=uid,
                    year=year,
                    status="skipped",
                    engine=u.get("engine", ""),
                    error_summary="GEO_LOCAL_ONLY:requires_jp_ip",
                    runner_id=owner_id,
                    dry_run=dry_run or eff_r2_direct,
                )
                continue

            # Tier-1 Pre-Flight Skip Check (before acquiring heavy Playwright resources)
            entry_fp: Optional[str] = None
            if preflight_skip and not force_full:
                if dry_run:
                    prev_fp = None
                elif eff_r2_direct:
                    prev_fp = _fetch_r2_preflight_fingerprint(
                        uid, year, r2_preflight_fetcher=r2_preflight_fetcher
                    )
                else:
                    prev_fp = fetch_previous_entry_fingerprint(uid)
                pf = run_tier1_preflight_check(
                    u,
                    year=year,
                    previous_fingerprint=prev_fp,
                    force_full=force_full,
                    http_fetcher=preflight_http_fetcher,
                )
                entry_fp = pf.get("entry_fingerprint")
                if pf["action"] == "SKIP":
                    pf_status = pf["status"]
                    per_univ_results[uid] = {
                        "university_id": uid,
                        "status": pf_status,
                        "reason": pf.get("reason", ""),
                        "entry_fingerprint": entry_fp,
                    }
                    if pf_status == "UNCHANGED_SKIP":
                        unchanged_skipped.append(uid)
                    elif pf_status == "MAINTENANCE_DEFERRED":
                        maintenance_deferred.append(uid)
                        per_univ_results[uid]["recommended_rerun_window_jst"] = "09:00-09:30"
                    elif pf_status == "YEAR_NOT_OPENED_YET":
                        year_not_opened.append(uid)
                    elif pf_status == "AUTH_WALL_DETECTED":
                        auth_wall_detected.append(uid)
                    print(f"[{pf_status}] {uid}: {pf.get('reason', '')}")
                    log_crawl_health(
                        univ_id=uid,
                        year=year,
                        status="skipped",
                        engine=u.get("engine", ""),
                        error_summary=f"{pf_status}:{pf.get('reason', '')}",
                        runner_id=owner_id,
                        entry_fingerprint=entry_fp,
                        dry_run=dry_run or eff_r2_direct,
                    )
                    continue

            # Acquire v13 Fencing Lock (skipped in dry-run or R2-Direct disjoint mode)
            fencing_lock: Optional[FencingDistributedLock] = None
            legacy_lock: Optional[DistributedCrawlLock] = None
            if not dry_run and not eff_r2_direct and os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
                try:
                    fencing_lock = FencingDistributedLock(uid, owner_id=owner_id, register_signals=False)
                    tok = fencing_lock.acquire()
                    if tok < 1:
                        print(f"[SKIP-LOCKED] {uid} is actively locked by another v13 worker.")
                        skipped_locked.append(uid)
                        per_univ_results[uid] = {"university_id": uid, "status": "SKIPPED_LOCKED"}
                        continue
                except Exception:
                    fencing_lock = None
                    legacy_lock = DistributedCrawlLock(
                        lock_key=f"crawl:{year}:{uid}",
                        owner_id=owner_id,
                        ttl_sec=LOCK_TTL_SEC,
                        heartbeat_sec=HEARTBEAT_INTERVAL_SEC,
                        rpc_fn=lambda name, payload: rpc_fn(name, payload),
                    )
                    if not legacy_lock.acquire(meta={"univ_id": uid, "shard": shard_label, "year": year}):
                        skipped_locked.append(uid)
                        per_univ_results[uid] = {"university_id": uid, "status": "SKIPPED_LOCKED"}
                        continue

            t0 = time.time()
            try:
                if fencing_lock is not None:
                    fencing_lock.touch_progress()
                live_sample = dry_run and bool(univs_filter) and max_pages > 0 and run_cmd_fn is None
                cmd = build_crawl_command(
                    u, year=year, max_pages=max_pages, delay=delay, mode=crawl_mode,
                    dry_run=live_sample, max_faculties=1 if live_sample else 0,
                    max_details=sample_details if live_sample else 0,
                    workers=workers,
                )
                eff_timeout = compute_effective_univ_timeout(
                    max_univ_seconds=max_univ_seconds,
                    runtime_budget_sec=runtime_budget_sec,
                    elapsed_total_sec=time.monotonic() - started_monotonic,
                )

                captured_lines: List[str] = []

                def _on_line(line: str) -> None:
                    captured_lines.append(line)
                    if len(captured_lines) > 250:
                        del captured_lines[:-250]
                    if fencing_lock is not None:
                        fencing_lock.touch_progress()

                timed_out = False
                if dry_run and not live_sample:
                    rc = 0
                elif run_cmd_fn is not None:
                    rc = run_cmd_fn(cmd)
                else:
                    rc, timed_out = run_streaming_subprocess(
                        cmd,
                        univ_id=uid,
                        timeout_sec=eff_timeout,
                        on_output_line=_on_line,
                    )

                child_summary, real_reason = parse_child_summary_and_error(captured_lines, rc)
                child_fg = child_summary.get("failure_guard") if isinstance(child_summary.get("failure_guard"), dict) else None
                child_cat = str((child_fg or {}).get("category") or "")
                breaker_hit = any("[CIRCUIT_BREAKER]" in ln for ln in captured_lines) or bool(
                    (child_fg or {}).get("tripped")
                )
                auto_retried = False
                if (
                    not dry_run
                    and not timed_out
                    and rc != 0
                    and run_cmd_fn is None
                    and not breaker_hit
                    and child_cat not in (FAIL_NIGHT_MAINTENANCE, FAIL_GEO_OR_WAF_BLOCKED)
                    and child_cat not in COMPLETENESS_FAILURES
                    and is_transient_crawl_error(real_reason)
                ):
                    print(
                        f"[AUTO-RETRY] {uid}: transient error detected ({real_reason[:120]}); "
                        f"waiting {transient_retry_wait_sec:.1f}s and retrying once...",
                        flush=True,
                    )
                    if transient_retry_wait_sec > 0:
                        time.sleep(transient_retry_wait_sec)
                    captured_lines.clear()
                    auto_retried = True
                    rc, timed_out = run_streaming_subprocess(
                        cmd,
                        univ_id=uid,
                        timeout_sec=compute_effective_univ_timeout(
                            max_univ_seconds=max_univ_seconds,
                            runtime_budget_sec=runtime_budget_sec,
                            elapsed_total_sec=time.monotonic() - started_monotonic,
                        ),
                        on_output_line=_on_line,
                    )
                    child_summary, real_reason = parse_child_summary_and_error(captured_lines, rc)

                elapsed = round(time.time() - t0, 1)
                if timed_out:
                    real_reason = f"{PARTIAL_TIME_BUDGET}: {elapsed}s elapsed (budget={eff_timeout or 0:.1f}s)"
                elif live_sample and uid in PUBLIC_CATALOG_ENGINES and not child_summary:
                    rc, real_reason = 1, "Missing structured crawler summary"
                elif child_summary.get("status") == "maintenance_deferred":
                    maintenance_deferred.append(uid)
                    per_univ_results[uid] = {
                        "university_id": uid, "status": "NIGHT_MAINTENANCE",
                        "crawled": 0, "synced": 0,
                        "reason": f"Configured JST maintenance {window} (rerun >= 09:00-09:30 JST)",
                        "recommended_rerun_window_jst": "09:00-09:30",
                    }
                    continue
                elif live_sample and rc == 0 and child_fg and child_fg.get("step") == "DETAIL":
                    counts = child_fg.get("counts") or {}
                    failed_details = int(counts.get("failed") or 0)
                    if failed_details:
                        rc = 1
                        reason = child_fg.get("trip_reason") or child_fg.get("category")
                        real_reason = f"Detail sample had {failed_details} failures ({reason})"
                if rc == 0 and not timed_out and child_summary.get("status") != "failed":
                    completed.append(uid)
                    per_univ_results[uid] = {
                        "university_id": uid,
                        "status": "HEALTHY",
                        "crawled": int(child_summary.get("crawled") or 0),
                        "synced": int(child_summary.get("synced") or 0),
                        "avg_detail_chars": int(child_summary.get("avg_detail_chars") or 0),
                        "http_status": child_summary.get("http_status"),
                        "auto_retried": auto_retried,
                        "elapsed_sec": elapsed,
                        "fencing_token": fencing_lock.fencing_token if fencing_lock else None,
                        "entry_fingerprint": entry_fp,
                        "discovered": child_summary.get("discovered"),
                        "site_reported_total": child_summary.get("site_reported_total"),
                        "max_reported_partition_total": child_summary.get("max_reported_partition_total"),
                        "detail_completed": child_summary.get("detail_completed"),
                        "detail_elapsed_sec": child_summary.get("detail_elapsed_sec"),
                        "per_detail_sec": child_summary.get("per_detail_sec"),
                        "estimated_full_min": child_summary.get("estimated_full_min"),
                    }
                    if eff_r2_direct and not dry_run:
                        _save_r2_preflight_state(
                            uid,
                            year,
                            entry_fingerprint=entry_fp,
                            partial_incomplete=False,
                            status=str(child_summary.get("status") or "ok"),
                            crawled_count=int(child_summary.get("crawled") or 0),
                            r2_preflight_saver=r2_preflight_saver,
                        )
                    if entry_fp:
                        log_crawl_health(
                            univ_id=uid,
                            year=year,
                            status="ok",
                            engine=u.get("engine", ""),
                            crawled_count=int(child_summary.get("crawled") or 0),
                            synced_count=int(child_summary.get("synced") or 0),
                            avg_detail_chars=int(child_summary.get("avg_detail_chars") or 0),
                            http_status=child_summary.get("http_status"),
                            elapsed_sec=elapsed,
                            runner_id=owner_id,
                            entry_fingerprint=entry_fp,
                            dry_run=dry_run or eff_r2_direct,
                        )
                    print(f"[OK] {uid} completed in {elapsed}s.")
                else:
                    crawled_cnt = int(child_summary.get("crawled") or 0)
                    synced_cnt = int(child_summary.get("synced") or 0)
                    avg_chars = int(child_summary.get("avg_detail_chars") or 0)
                    http_st = child_summary.get("http_status")
                    final_u = sanitize_url_for_log(str(child_summary.get("final_url") or u.get("url") or ""))
                    real_reason = mask_sensitive_text(real_reason)
                    child_fg = child_summary.get("failure_guard") if isinstance(child_summary.get("failure_guard"), dict) else None
                    dom_path = (child_fg or {}).get("failed_dom_path") or child_summary.get("failed_dom_path")
                    tail_dump = "\n".join(captured_lines[-80:]) if captured_lines else real_reason
                    if isinstance(child_fg, dict) and child_fg.get("category"):
                        diag_entry = dict(child_fg)
                        diag_entry.setdefault("target_id", uid)
                        diag_entry.setdefault("crawler_file", resolve_crawler_file(uid))
                        if not diag_entry.get("failed_dom_path") and dom_path:
                            diag_entry["failed_dom_path"] = dom_path
                    else:
                        f_cat, f_fixable, _ = classify_failure(
                            url=str(u.get("url") or ""),
                            http_status=http_st,
                            final_url=final_u,
                            body_excerpt=tail_dump,
                            now_utc=datetime.now(timezone.utc),
                            empty_parse=(crawled_cnt == 0),
                            maintenance_window_jst=u.get("maintenance_window_jst"),
                            failure_category=PARTIAL_TIME_BUDGET if timed_out else None,
                            target_id=uid,
                        )
                        if not dry_run and not dom_path:
                            if f_cat in ("DOM_OR_PARSER_ZERO", "SESSION_OR_AUTH_EXPIRED"):
                                dom_path = save_step_failed_dom(uid, "CRAWL", tail_dump)
                            else:
                                dom_path = save_failed_dom_snapshot(uid, tail_dump)
                        diag_entry = {
                            "target_id": uid,
                            "crawler_file": resolve_crawler_file(uid),
                            "step": "CRAWL",
                            "category": f_cat,
                            "auto_fix_eligible": f_fixable,
                            "counts": {"attempted": max(1, crawled_cnt), "succeeded": crawled_cnt, "failed": 1},
                            "failed_dom_path": dom_path,
                            "repro_cmd": f"python scripts/komanavi_launcher.py --univ {uid} --dry-run --max-pages 1",
                            "samples": [
                                {
                                    "url": sanitize_url_for_log(str(u.get("url") or "")),
                                    "method": "GET",
                                    "http_status": http_st,
                                    "final_url": final_u,
                                    "content_type": "",
                                    "elapsed_ms": round(elapsed * 1000.0, 1),
                                    "exception_type": "",
                                    "exception_msg": real_reason[:240],
                                    "category": f_cat,
                                    "body_excerpt_200": mask_sensitive_text(tail_dump).replace("\n", " ")[:200],
                                }
                            ],
                        }
                    if not dry_run and not dom_path:
                        dom_path = save_failed_dom_snapshot(uid, tail_dump)
                        diag_entry["failed_dom_path"] = dom_path

                    if eff_cloud_mode and not eff_allow_jp_ip and diag_entry.get("category") == FAIL_GEO_OR_WAF_BLOCKED:
                        geo_local_only.append(uid)
                        geo_reason = f"{FAIL_GEO_OR_WAF_BLOCKED}: {real_reason}"
                        per_univ_results[uid] = {
                            "university_id": uid,
                            "status": "GEO_LOCAL_ONLY",
                            "crawled": crawled_cnt,
                            "synced": synced_cnt,
                            "avg_detail_chars": avg_chars,
                            "http_status": http_st,
                            "category": FAIL_GEO_OR_WAF_BLOCKED,
                            "auto_fix_eligible": False,
                            "reason": geo_reason,
                            "elapsed_sec": elapsed,
                        }
                        if eff_r2_direct and not dry_run:
                            _save_r2_preflight_state(
                                uid,
                                year,
                                entry_fingerprint=None,
                                partial_incomplete=False,
                                status="GEO_LOCAL_ONLY",
                                crawled_count=crawled_cnt,
                                r2_preflight_saver=r2_preflight_saver,
                            )
                        print(
                            f"[GEO_LOCAL_ONLY][CLOUD-WAF] {uid}: {geo_reason} "
                            "(R2 snapshot preserved; route via JP_PROXY_URL / local)."
                        )
                        log_crawl_health(
                            univ_id=uid,
                            year=year,
                            status="skipped",
                            engine=u.get("engine", ""),
                            crawled_count=crawled_cnt,
                            synced_count=synced_cnt,
                            avg_detail_chars=avg_chars,
                            http_status=http_st,
                            error_summary=geo_reason,
                            elapsed_sec=elapsed,
                            runner_id=owner_id,
                            dry_run=dry_run or eff_r2_direct,
                        )
                        continue

                    failed.append(uid)
                    diagnostic_entries.append(diag_entry)
                    if diag_entry.get("category") == PARTIAL_TIME_BUDGET:
                        partial_time_budget.append(uid)

                    per_univ_results[uid] = {
                        "university_id": uid,
                        "status": "BROKEN",
                        "exit_code": rc,
                        "crawled": crawled_cnt,
                        "synced": synced_cnt,
                        "avg_detail_chars": avg_chars,
                        "http_status": http_st,
                        "category": diag_entry.get("category"),
                        "auto_fix_eligible": diag_entry.get("auto_fix_eligible"),
                        "reason": real_reason,
                        "error": real_reason,
                        "failed_dom_path": dom_path,
                        "auto_retried": auto_retried,
                        "elapsed_sec": elapsed,
                        "discovered": child_summary.get("discovered"),
                        "site_reported_total": child_summary.get("site_reported_total"),
                        "max_reported_partition_total": child_summary.get("max_reported_partition_total"),
                        "detail_completed": child_summary.get("detail_completed"),
                        "detail_elapsed_sec": child_summary.get("detail_elapsed_sec"),
                        "per_detail_sec": child_summary.get("per_detail_sec"),
                        "estimated_full_min": child_summary.get("estimated_full_min"),
                        "failure_categories": child_summary.get("failure_categories"),
                    }
                    if eff_r2_direct and not dry_run:
                        _save_r2_preflight_state(
                            uid,
                            year,
                            entry_fingerprint=None if diag_entry.get("category") == PARTIAL_TIME_BUDGET else entry_fp,
                            partial_incomplete=True,
                            status=str(diag_entry.get("category") or "failed"),
                            crawled_count=crawled_cnt,
                            r2_preflight_saver=r2_preflight_saver,
                        )
                    log_crawl_health(
                        univ_id=uid,
                        year=year,
                        status="failed",
                        engine=u.get("engine", ""),
                        crawled_count=crawled_cnt,
                        synced_count=synced_cnt,
                        avg_detail_chars=avg_chars,
                        http_status=http_st,
                        error_summary=real_reason,
                        elapsed_sec=elapsed,
                        runner_id=owner_id,
                        dry_run=dry_run or eff_r2_direct,
                    )
                    if not dry_run:
                        register_retry_queue(
                            uid,
                            year=year,
                            reason=real_reason,
                            grade=u.get("grade", "B"),
                            crawled=crawled_cnt,
                            synced=synced_cnt,
                            avg_detail_chars=avg_chars,
                            http_status=http_st,
                            failed_dom_path=dom_path,
                        )
            finally:
                if fencing_lock is not None:
                    fencing_lock.release()
                if legacy_lock is not None:
                    legacy_lock.release()

            if not dry_run and not eff_r2_direct and os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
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

    summary = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "runner_id": owner_id,
        "shard": shard_label,
        "shard_index": shard_index,
        "shard_total": shard_total if shard_index is not None else None,
        "cloud_mode": eff_cloud_mode,
        "year": year,
        "runtime_sec": int(round(time.monotonic() - started_monotonic)),
        "completed": completed,
        "unchanged_skipped": unchanged_skipped,
        "maintenance_deferred": maintenance_deferred,
        "year_not_opened": year_not_opened,
        "auth_wall_detected": auth_wall_detected,
        "geo_local_only": geo_local_only,
        "policy_excluded": policy_excluded,
        "crawler_setup_pending": crawler_setup_pending,
        "deferred_next_run": deferred_next_run,
        "partial_time_budget": partial_time_budget,
        "skipped_locked": skipped_locked,
        "failed": failed,
        "paused_by_size_guard": paused_by_size,
        "recommended_rerun_window_jst": "09:00-09:30" if maintenance_deferred else None,
        "universities": per_univ_results,
        "log_path": log_path,
    }
    if maintenance_deferred:
        maint_csv = ",".join(maintenance_deferred)
        print(
            f"[MAINTENANCE_RERUN_SCHEDULE] {len(maintenance_deferred)} university(s) deferred during "
            f"overnight maintenance (00:00~07:00 JST). Re-run at >=09:00-09:30 JST: "
            f"python scripts/komanavi_launcher.py --univ {maint_csv} --year {year} --mode incremental",
            flush=True,
        )

    if not dry_run:
        _atomic_json_dump(CHECKPOINT_PATH, summary)
    _atomic_json_dump(log_path, summary)

    eff_shard_out = shard_output_path or (
        os.path.join(REPO_ROOT, "data", f"shard_result_{shard_index}.json") if shard_index is not None else None
    )

    autofix_emitted: Optional[Dict[str, Any]] = None
    if diagnostic_entries and not dry_run:
        run_tag = shard_label
        autofix_emitted = emit_autofix_outputs(
            diagnostic_entries,
            shard_or_run=run_tag,
            emit_stdout=True,
        )
        if autofix_emitted is not None:
            summary["autofix_payload_path"] = autofix_emitted["json_path"]
            summary["diagnostics_count"] = len(diagnostic_entries)

    if eff_shard_out:
        _atomic_json_dump(eff_shard_out, summary)

    if not dry_run:
        try:
            from pathlib import Path as _Path
            from build_miss_sheet import write_miss_sheet_csv

            write_miss_sheet_csv(_Path(REPO_ROOT) / "data" / "miss_sheet.csv")
        except Exception as exc:
            print(f"[WARN] Auto miss_sheet.csv generation skipped: {exc}", file=sys.stderr)

    if not dry_run and not eff_r2_direct and shard_index is None and completed:
        run_post_crawl_pipeline(completed, year=year, run_cmd_fn=run_cmd_fn)

    return summary


def run_all_self_tests() -> int:
    scripts = [
        os.path.join(SCRIPT_DIR, "lib", "crawler_engines.py"),
        os.path.join(SCRIPT_DIR, "lib", "db_skip_helper.py"),
        os.path.join(SCRIPT_DIR, "lib", "distributed_lock.py"),
        os.path.join(SCRIPT_DIR, "lib", "storage_gc.py"),
        os.path.join(SCRIPT_DIR, "lib", "ast_security_gate.py"),
        os.path.join(SCRIPT_DIR, "lib", "dom_distiller.py"),
        os.path.join(SCRIPT_DIR, "lib", "app_contract_validator.py"),
        os.path.join(SCRIPT_DIR, "lib", "data_integrity_gate.py"),
        os.path.join(SCRIPT_DIR, "komanavi_hybrid_sync.py"),
        os.path.join(SCRIPT_DIR, "komanavi_rakutan_tagger.py"),
        os.path.join(SCRIPT_DIR, "komanavi_v8_cleaner.py"),
    ]
    failures = 0
    for sp in scripts:
        if not os.path.exists(sp):
            continue
        rc = subprocess.run([sys.executable, sp, "--self-test"], cwd=REPO_ROOT).returncode
        if rc != 0:
            failures += 1
    return failures


def interactive_menu(args: argparse.Namespace) -> None:
    while True:
        print("\n" + "=" * 72)
        print("  KomaNavi v13.10 — 1-Click Crawler & Autonomous Operations Launcher")
        print("=" * 72)
        print("  [1] 대학 시라버스 크롤링 실행 (PC 분담 + 펜싱 분산락 + 420MB 안전가드)")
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
            sub = input("  선택 [A:전체 / 1:홀수 / 2:짝수] (기본 A): ").strip().lower() or "a"
            shard = "odd" if sub == "1" else ("even" if sub == "2" else "all")
            summary = run_distributed_crawl(
                shard=shard,
                year=args.year,
                max_pages=args.max_pages,
                delay=args.delay,
                ignore_size_guard=args.ignore_size_guard,
                preflight_skip=args.preflight_skip,
                force_full=args.force_full,
            )
            print(json.dumps(summary, ensure_ascii=False, indent=2))
        elif choice == "2":
            if not os.path.exists(RETRY_QUEUE_PS1_PATH):
                print(f"[INFO] 재시도 큐가 비어 있습니다 ({RETRY_QUEUE_PS1_PATH}).")
            else:
                subprocess.run(["powershell", "-ExecutionPolicy", "Bypass", "-File", RETRY_QUEUE_PS1_PATH], cwd=REPO_ROOT)
        elif choice == "3":
            check_db_size_guard(limit_mb=DB_SIZE_GUARD_MB, ignore_guard=True)
            subprocess.run([sys.executable, os.path.join(SCRIPT_DIR, "check_db_status.py"), "--year", args.year], cwd=REPO_ROOT)
        elif choice == "4":
            univ_arg = input("대상 대학 ID (빈칸 시 self-test): ").strip()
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


def run_self_test() -> None:
    univs = load_crawlable_universities()
    supported_ids = {u["id"] for u in univs}
    assert len(supported_ids) == len(univs) == 55
    assert not (supported_ids & permanently_excluded_ids())

    # Test 1: PC 2-way sharding AND LPT 4-Shard Matrix partitioning
    odd = filter_by_pc_shard(univs, "1")
    even = filter_by_pc_shard(univs, "2")
    assert len({u["id"] for u in odd} & {u["id"] for u in even}) == 0
    assert len(odd) + len(even) == len(univs)

    shards_4 = [partition_universities_lpt(univs, i, 4) for i in range(4)]
    union_4 = set().union(*({u["id"] for u in s} for s in shards_4))
    assert union_4 == supported_ids and sum(len(s) for s in shards_4) == len(univs)
    shard_loads = [sum(estimate_university_weight(u) for u in s) for s in shards_4]
    assert max(shard_loads) - min(shard_loads) <= 450, f"LPT loads unbalanced: {shard_loads}"

    # Test 2: Tier-1 Pre-Flight (`UNCHANGED_SKIP`, `MAINTENANCE_DEFERRED`, `AUTH_WALL_DETECTED`)
    sample_html = (
        "<form action='/s'><input type='hidden' name='__VIEWSTATE' value='V1'/>"
        "<select name='nendo'><option value='2026'>2026</option></select></form>"
        "<p>検索結果 520件 最終更新日: 2026/04/05</p>"
    )
    fp1 = run_tier1_preflight_check(
        {"id": "utokyo", "url": "https://catalog.he.u-tokyo.ac.jp/"},
        "2026",
        http_fetcher=lambda _u, _t: (200, "https://catalog.he.u-tokyo.ac.jp/", sample_html),
    )
    assert fp1["action"] == "PROCEED" and fp1["entry_fingerprint"]

    fp2 = run_tier1_preflight_check(
        {"id": "utokyo", "url": "https://catalog.he.u-tokyo.ac.jp/"},
        "2026",
        previous_fingerprint=fp1["entry_fingerprint"],
        http_fetcher=lambda _u, _t: (
            200,
            "https://catalog.he.u-tokyo.ac.jp/",
            sample_html.replace("V1", "V_CHANGED_TOKEN"),
        ),
    )
    assert fp2["action"] == "SKIP" and fp2["status"] == "UNCHANGED_SKIP"

    fp_maint = run_tier1_preflight_check(
        {"id": "konan", "url": "https://spoon.adm.konan-u.ac.jp/"},
        "2026",
        http_fetcher=lambda _u, _t: (200, "https://spoon.adm.konan-u.ac.jp/maintenance.html", "メンテナンス中"),
    )
    assert fp_maint["status"] == "MAINTENANCE_DEFERRED"

    # Test 3: Legacy lock & 420MB size guard compatibility
    def fake_rpc(name: str, payload: Optional[Dict[str, Any]] = None) -> Any:
        _ = payload
        if name == "acquire_crawl_lock_v10":
            return {"acquired": True}
        if name == "release_crawl_lock_v10":
            return {"released": True}
        if name == "get_db_size_mb_v10":
            return 425.5
        return None

    with DistributedCrawlLock("crawl:2026:utokyo", "pc-test", ttl_sec=1800, heartbeat_sec=10, rpc_fn=fake_rpc) as lk:
        assert lk.acquire() is True
    pause_yes, mb = check_db_size_guard(limit_mb=420.0, ignore_guard=False, rpc_fn=fake_rpc)
    assert pause_yes is True and mb == 425.5

    # Test 4: `-u` flag + `min(remaining_shard, max_univ_seconds)` + live streaming + `PARTIAL_TIME_BUDGET` timeout
    cmd_ut = build_crawl_command({"id": "meiji", "grade": "B"}, year="2026")
    assert "-u" in cmd_ut
    assert compute_effective_univ_timeout(180, 2280.0, 2200.0) == 80.0
    assert compute_effective_univ_timeout(180, 2280.0, 100.0) == 180.0
    assert compute_effective_univ_timeout(0, 0.0, 100.0) is None

    streamed_lines: List[str] = []
    rc_fast, timed_fast = run_streaming_subprocess(
        [sys.executable, "-u", "-c", "print('LINE_1', flush=True); print('LINE_2', flush=True)"],
        univ_id="utokyo",
        timeout_sec=10.0,
        on_output_line=streamed_lines.append,
    )
    assert rc_fast == 0 and timed_fast is False and streamed_lines == ["LINE_1", "LINE_2"]

    rc_slow, timed_slow = run_streaming_subprocess(
        [sys.executable, "-u", "-c", "import time; print('START', flush=True); time.sleep(10)"],
        univ_id="meiji",
        timeout_sec=0.8,
        on_output_line=streamed_lines.append,
    )
    assert timed_slow is True and rc_slow != 0

    # Test 5: Focused JP-IP selection and cloud GEO_LOCAL_ONLY guard
    from unittest.mock import patch as _patch

    with _patch.object(sys.modules[__name__], "blocked_university_ids", return_value=frozenset()):
        filtered_geo = run_distributed_crawl(
            dry_run=True,
            cloud_mode=False,
            allow_jp_ip=True,
            univs_filter=["waseda", "toyo", "tus", "kumamoto"],
            run_cmd_fn=lambda _cmd: 0,
        )
    assert set(filtered_geo["completed"]) == {"waseda", "toyo", "tus", "kumamoto"}
    assert len(filtered_geo["completed"]) == 4

    with _patch.object(sys.modules[__name__], "blocked_university_ids", return_value=frozenset()):
        cloud_geo = run_distributed_crawl(
            dry_run=True,
            cloud_mode=True,
            univs_filter=["waseda", "toyo", "tus", "kumamoto", "kyushu", "utokyo"],
        )
    assert set(cloud_geo["geo_local_only"]) == {"waseda", "toyo", "tus", "kumamoto"}
    assert set(cloud_geo["completed"]) == {"kyushu", "utokyo"} and cloud_geo["failed"] == []

    blocked_targets = [{"id": uid, "name": uid, "grade": "A", "allows_auto_crawl": True}
                       for uid in sorted(permanently_excluded_ids())]
    with _patch.object(sys.modules[__name__], "blocked_university_ids", return_value=frozenset()):
        policy_res = run_distributed_crawl(
            dry_run=True,
            cloud_mode=True,
            univs_filter=[t["id"] for t in blocked_targets] + ["utokyo"],
            targets_override=blocked_targets + [u for u in univs if u["id"] == "utokyo"],
        )
    assert set(policy_res["policy_excluded"]) == permanently_excluded_ids()
    assert policy_res["completed"] == ["utokyo"] and policy_res["failed"] == []

    # Test 6: [SUMMARY_JSON] child output parsing (never collapses into bare exit_code_1)
    csum, creason = parse_child_summary_and_error(
        [
            "[FAILED] univ=tsukuba engine=kdb_excel_csv reason=avg_detail_chars_267_below_500",
            '[SUMMARY_JSON] {"univ_id":"tsukuba","crawled":13491,"synced":0,"avg_detail_chars":267,"error":"avg_detail_chars_267_below_500"}',
        ],
        rc=1,
    )
    assert csum["crawled"] == 13491 and creason == "avg_detail_chars_267_below_500"
    masked_summary = _mask_crawler_output('[SUMMARY_JSON] {"count":12345678,"token":"private","error":"x@example.org"}')
    cleaned = json.loads(masked_summary.split(" ", 1)[1])
    assert cleaned == {"count": 12345678, "token": "[REDACTED]", "error": "[EMAIL_REDACTED]"}
    for school in (u for u in univs if u["id"] in PUBLIC_CATALOG_ENGINES):
        command = build_crawl_command(school, "2026", max_pages=1, dry_run=True)
        assert os.path.basename(command[2]) == "public_catalog_sync.py"
        assert command[command.index("--univ") + 1] == school["id"] and "--dry-run" in command

    # Test 7: Track A includes 48 overseas universities (including kyushu); Track B is 6 JP-IP only.
    tr_over = run_distributed_crawl(dry_run=True, cloud_mode=True, r2_direct=True, track="overseas")
    overseas = {u["id"] for u in univs if u["track"] == "track_a_overseas"}
    pending = {u["id"] for u in univs if u["engine"] == PENDING_ENGINE}
    assert len(overseas) == 48 and "kyushu" in overseas and set(tr_over["completed"]) == overseas - pending
    assert set(tr_over["crawler_setup_pending"]) == pending and tr_over["failed"] == []
    with _patch.object(sys.modules[__name__], "blocked_university_ids", return_value=frozenset()):
        tr_jp = run_distributed_crawl(dry_run=True, cloud_mode=True, r2_direct=True, track="jp_only")
    assert set(tr_jp["completed"]) == {"waseda", "tus", "toyo", "kumamoto", "ynu", "ocha"}

    # Test 8: ritsumeikan routing to ritsumeikan_sync.py (live & dry-run) + --workers + R2 Pre-Flight skip
    rits_u = next(u for u in univs if u["id"] == "ritsumeikan")
    for dr in (False, True):
        rcmd = build_crawl_command(rits_u, year="2026", mode="incremental", workers=4, dry_run=dr)
        assert os.path.basename(rcmd[2]) == "ritsumeikan_sync.py"
        assert "komanavi_v10_async_ritsumei.py" not in " ".join(rcmd)
        assert "--workers" in rcmd and rcmd[rcmd.index("--workers") + 1] == "4"

    utokyo_u = next(u for u in univs if u["id"] == "utokyo")
    fp_r2_html = "<html><body>syllabus V1</body></html>"
    r2_pf = run_tier1_preflight_check(
        utokyo_u, "2026", http_fetcher=lambda _u, _t: (200, utokyo_u["url"], fp_r2_html)
    )
    saved_pf: List[Dict[str, Any]] = []
    skip_r2 = run_distributed_crawl(
        dry_run=False,
        cloud_mode=True,
        r2_direct=True,
        preflight_skip=True,
        targets_override=[utokyo_u],
        r2_preflight_fetcher=lambda _uid, _yr: r2_pf["entry_fingerprint"],
        r2_preflight_saver=lambda **kw: saved_pf.append(kw),
        preflight_http_fetcher=lambda _u, _t: (200, utokyo_u["url"], fp_r2_html),
        run_cmd_fn=lambda _cmd: (_ for _ in ()).throw(AssertionError("should skip before running command")),
    )
    assert skip_r2["unchanged_skipped"] == ["utokyo"] and skip_r2["completed"] == []

    print(
        f"[SELF-TEST PASSED] v13.10 Launcher verified "
        f"({len(univs)}-Univ LPT 4-Shards={[len(s) for s in shards_4]}, PreFlight-Skip=OK, "
        f"Lock+420MB=OK, UnivTimeout+Stream=OK, CloudGeo=OK, R2TrackAB={len(overseas)}+{len(tr_jp['completed'])}, R2Preflight+Rits=OK)."
    )


def main() -> None:
    load_dotenv_files()
    parser = argparse.ArgumentParser(description="KomaNavi v13.10 1-Click & 4/8-Shard Autonomous Launcher")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--max-pages", type=int, default=0, help="0 = auto to last page (max 5000)")
    parser.add_argument("--delay", type=float, default=1.0)
    parser.add_argument("--workers", type=int, default=0, help="Concurrent HTTP detail workers (0 = crawler default 4)")
    parser.add_argument("--shard", choices=["all", "odd", "even", "a", "1", "2"], default="all")
    parser.add_argument("--shard-index", type=int, default=None, help="0-based LPT shard index (0..shard_total-1)")
    parser.add_argument("--shard-total", type=int, default=4, help="Total LPT shards (default: 4)")
    parser.add_argument("--track", choices=["all", "overseas", "jp_only"], default="all", help="University track filter")
    parser.add_argument("--univ", "--univs", dest="univs", default="", help="Comma-separated university IDs to target")
    parser.add_argument("--exclude", default="", help="Comma-separated university IDs to exclude")
    parser.add_argument("--preflight-skip", action="store_true", help="Enable 2s Tier-1 3-part fingerprint skip")
    parser.add_argument("--force-full", action="store_true", help="Bypass preflight skip and run full crawl")
    parser.add_argument("--max-runtime-minutes", type=float, default=0.0, help="Save checkpoint and exit 0 at limit")
    parser.add_argument(
        "--max-univ-seconds",
        type=int,
        default=0,
        help="0 = unlimited (local full crawl); e.g. 2400 in CI to cap per-university runtime",
    )
    parser.add_argument("--shard-output", default=None, help="Output JSON path for shard summary")
    parser.add_argument("--cloud-mode", action="store_true", help="Skip requires_jp_ip=true universities as GEO_LOCAL_ONLY")
    parser.add_argument("--allow-jp-ip", action="store_true", help="Allow requires_jp_ip=true universities in cloud mode (Tokyo runner / JP_PROXY_URL)")
    parser.add_argument("--r2-direct", action="store_true", help="Write directly to Cloudflare R2 (0 MB Supabase DB growth)")
    parser.add_argument("--ignore-size-guard", action="store_true", help="Ignore 420 MB Postgres DB size pause guard")
    parser.add_argument("--auto-crawl", action="store_true", help="Run crawl non-interactively")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--sample-details", type=int, default=12, help="Detail limit for a live --univ/--max-pages dry-run")
    parser.add_argument("--fail-on-crawl-error", action="store_true", help="Exit nonzero after writing the shard report if any crawl failed")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.sample_details < 1:
        parser.error("--sample-details must be positive")

    if args.self_test:
        run_self_test()
        return

    univs_list = [u.strip() for u in str(args.univs or "").split(",") if u.strip()]
    exclude_list = [u.strip() for u in str(args.exclude or "").split(",") if u.strip()]

    if args.auto_crawl or args.shard_index is not None or univs_list or args.track != "all":
        summary = run_distributed_crawl(
            shard=args.shard,
            year=args.year,
            max_pages=args.max_pages,
            delay=args.delay,
            ignore_size_guard=args.ignore_size_guard,
            dry_run=args.dry_run,
            shard_index=args.shard_index,
            shard_total=args.shard_total,
            preflight_skip=args.preflight_skip,
            force_full=args.force_full,
            max_runtime_minutes=args.max_runtime_minutes,
            max_univ_seconds=args.max_univ_seconds,
            shard_output_path=args.shard_output,
            univs_filter=univs_list or None,
            exclude_univs=exclude_list or None,
            cloud_mode=True if args.cloud_mode else None,
            r2_direct=True if args.r2_direct else None,
            track=args.track,
            allow_jp_ip=args.allow_jp_ip,
            workers=args.workers,
            sample_details=args.sample_details,
        )
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        if args.fail_on_crawl_error and summary["failed"]:
            raise SystemExit(1)
        return

    interactive_menu(args)


if __name__ == "__main__":
    main()
