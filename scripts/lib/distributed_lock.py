#!/usr/bin/env python3
"""
KomaNavi v13.10 — Monotonic Fencing Token Distributed Lock & Livelock Watchdog
==============================================================================
Implements `scripts/lib/distributed_lock.py`:
  - Acquires 120s lease & monotonic `fencing_token` via `acquire_crawl_lock_v13`.
  - Background daemon thread (`threading.Thread(daemon=True)`) renews every 30s
    via `renew_crawl_lock_v13`.
  - Livelock Watchdog: if the main crawling thread fails to call `touch_progress()`
    for >= 600s (10 minutes, e.g. frozen headless browser), the daemon thread stops
    renewing heartbeats so another worker can reclaim the expired lease after 120s.
  - Registers `atexit` and `SIGTERM`/`SIGINT` handlers to release immediately via
    `release_crawl_lock_v13`.
  - `verify_fencing_token()` blocks zombie workers right before any Storage/DB write.

Usage:
  python scripts/lib/distributed_lock.py --self-test
"""

from __future__ import annotations

import argparse
import atexit
import gzip
import json
import os
import signal
import socket
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

SCRIPT_LIB_DIR = Path(__file__).resolve().parent
SCRIPTS_DIR = SCRIPT_LIB_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from lib.db_skip_helper import decode_http_body, get_supabase_env  # noqa: E402

DEFAULT_LEASE_TTL_SEC = 120
DEFAULT_HEARTBEAT_SEC = 30.0
DEFAULT_WATCHDOG_TIMEOUT_SEC = 600.0


class FencingTokenError(RuntimeError):
    """Raised when a zombie worker attempts to write with an expired, stolen, or unacquired fencing token."""


@dataclass(frozen=True)
class LockLeaseSnapshot:
    university_id: str
    owner_id: str
    fencing_token: int
    acquired: bool
    lease_valid: bool
    watchdog_tripped: bool
    seconds_since_progress: float


def make_worker_owner_id(prefix: str = "worker") -> str:
    """Create a collision-free worker identifier including hostname, PID, and random nonce."""
    return f"{prefix}-{socket.gethostname()}-{os.getpid()}-{uuid.uuid4().hex[:8]}"


def call_v13_rpc(
    rpc_name: str,
    payload: Dict[str, Any],
    *,
    base_url: Optional[str] = None,
    service_key: Optional[str] = None,
    timeout: float = 15.0,
    retries: int = 3,
) -> Any:
    """Invoke a Supabase PostgREST RPC endpoint with gzip support and exponential retry."""
    if not base_url or not service_key:
        resolved_url, resolved_key = get_supabase_env()
    else:
        resolved_url, resolved_key = base_url.rstrip("/"), service_key

    endpoint = f"{resolved_url}/rest/v1/rpc/{rpc_name}"
    body_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    headers = {
        "apikey": resolved_key,
        "Authorization": f"Bearer {resolved_key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
    }

    last_exc: Optional[Exception] = None
    for attempt in range(max(1, retries)):
        req = urllib.request.Request(endpoint, data=body_bytes, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
                text = decode_http_body(raw, resp.headers.get("Content-Encoding"))
                return json.loads(text) if text.strip() else None
        except urllib.error.HTTPError as exc:
            last_exc = exc
            if exc.code in (429, 500, 502, 503, 504) and attempt + 1 < retries:
                time.sleep(0.4 * (2**attempt))
                continue
            err_detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"RPC {rpc_name} failed (HTTP {exc.code}): {err_detail[:300]}") from exc
        except (urllib.error.URLError, TimeoutError) as exc:
            last_exc = exc
            if attempt + 1 < retries:
                time.sleep(0.4 * (2**attempt))
                continue
            raise RuntimeError(f"RPC {rpc_name} network failure: {exc}") from exc

    if last_exc is not None:
        raise RuntimeError(f"RPC {rpc_name} exhausted retries: {last_exc}") from last_exc
    return None


class FencingDistributedLock:
    """
    Distributed per-university crawl lock backed by `acquire_crawl_lock_v13`,
    `renew_crawl_lock_v13`, and `release_crawl_lock_v13` with a 10-minute Livelock Watchdog.
    """

    def __init__(
        self,
        univ_id: str,
        owner_id: Optional[str] = None,
        *,
        ttl_sec: int = DEFAULT_LEASE_TTL_SEC,
        heartbeat_sec: float = DEFAULT_HEARTBEAT_SEC,
        watchdog_timeout_sec: float = DEFAULT_WATCHDOG_TIMEOUT_SEC,
        base_url: Optional[str] = None,
        service_key: Optional[str] = None,
        rpc_caller: Optional[Callable[[str, Dict[str, Any]], Any]] = None,
        register_signals: bool = True,
    ) -> None:
        if not univ_id or not univ_id.strip():
            raise ValueError("univ_id must be a non-empty string")
        self.univ_id = univ_id.strip()
        self.owner_id = (owner_id or make_worker_owner_id()).strip()
        self.ttl_sec = max(10, int(ttl_sec))
        self.heartbeat_sec = max(0.05, float(heartbeat_sec))
        self.watchdog_timeout_sec = max(0.1, float(watchdog_timeout_sec))
        self.base_url = base_url
        self.service_key = service_key
        self._custom_rpc = rpc_caller
        self._register_signals = register_signals

        self.fencing_token: int = -1
        self._acquired = False
        self._lease_valid = False
        self._watchdog_tripped = False
        self._released = False
        self._last_progress_monotonic = time.monotonic()
        self._state_lock = threading.Lock()
        self._stop_event = threading.Event()
        self._heartbeat_thread: Optional[threading.Thread] = None
        self._atexit_registered = False
        self._prev_sigint: Any = None
        self._prev_sigterm: Any = None
        self._signals_installed = False

    def _invoke_rpc(self, rpc_name: str, payload: Dict[str, Any]) -> Any:
        if self._custom_rpc is not None:
            return self._custom_rpc(rpc_name, payload)
        return call_v13_rpc(
            rpc_name,
            payload,
            base_url=self.base_url,
            service_key=self.service_key,
        )

    def touch_progress(self) -> float:
        """Record forward progress from the main crawling thread to reset the Livelock Watchdog."""
        now_m = time.monotonic()
        with self._state_lock:
            self._last_progress_monotonic = now_m
        return now_m

    def snapshot(self) -> LockLeaseSnapshot:
        """Return an immutable snapshot of current lock & watchdog health."""
        with self._state_lock:
            idle_sec = max(0.0, time.monotonic() - self._last_progress_monotonic)
            return LockLeaseSnapshot(
                university_id=self.univ_id,
                owner_id=self.owner_id,
                fencing_token=self.fencing_token,
                acquired=self._acquired,
                lease_valid=self._lease_valid,
                watchdog_tripped=self._watchdog_tripped,
                seconds_since_progress=idle_sec,
            )

    def acquire(self) -> int:
        """
        Attempt to acquire the distributed lock.
        Returns monotonic `fencing_token >= 1` on success, or `-1` if held by another worker.
        """
        raw_token = self._invoke_rpc(
            "acquire_crawl_lock_v13",
            {
                "p_univ_id": self.univ_id,
                "p_owner_id": self.owner_id,
                "p_ttl_sec": self.ttl_sec,
            },
        )
        token = int(raw_token) if raw_token is not None else -1
        if token < 1:
            with self._state_lock:
                self.fencing_token = -1
                self._acquired = False
                self._lease_valid = False
            return -1

        with self._state_lock:
            self.fencing_token = token
            self._acquired = True
            self._lease_valid = True
            self._watchdog_tripped = False
            self._released = False
            self._last_progress_monotonic = time.monotonic()

        self._install_cleanup_hooks()
        self._start_heartbeat_daemon()
        return token

    def _install_cleanup_hooks(self) -> None:
        if not self._atexit_registered:
            atexit.register(self.release)
            self._atexit_registered = True

        if self._register_signals and threading.current_thread() is threading.main_thread() and not self._signals_installed:
            def _handle_termination(signum: int, frame: Any) -> None:
                self.release()
                prev = self._prev_sigint if signum == signal.SIGINT else self._prev_sigterm
                if callable(prev):
                    prev(signum, frame)
                elif prev == signal.SIG_DFL:
                    raise SystemExit(128 + int(signum))

            self._prev_sigint = signal.getsignal(signal.SIGINT)
            self._prev_sigterm = signal.getsignal(signal.SIGTERM)
            signal.signal(signal.SIGINT, _handle_termination)
            signal.signal(signal.SIGTERM, _handle_termination)
            self._signals_installed = True

    def _restore_signal_handlers(self) -> None:
        if self._signals_installed and threading.current_thread() is threading.main_thread():
            if self._prev_sigint is not None:
                signal.signal(signal.SIGINT, self._prev_sigint)
            if self._prev_sigterm is not None:
                signal.signal(signal.SIGTERM, self._prev_sigterm)
            self._signals_installed = False

    def _start_heartbeat_daemon(self) -> None:
        self._stop_event.clear()

        def _daemon_loop() -> None:
            while not self._stop_event.wait(self.heartbeat_sec):
                with self._state_lock:
                    if not self._acquired or self._released or not self._lease_valid:
                        return
                    idle_sec = time.monotonic() - self._last_progress_monotonic
                    token = self.fencing_token

                if idle_sec >= self.watchdog_timeout_sec:
                    with self._state_lock:
                        self._watchdog_tripped = True
                        self._lease_valid = False
                    sys.stderr.write(
                        f"[LIVELOCK_WATCHDOG] univ={self.univ_id} token={token} "
                        f"no touch_progress() for {idle_sec:.1f}s >= {self.watchdog_timeout_sec:.1f}s; "
                        f"halting heartbeat renewal so lease expires safely.\n"
                    )
                    return

                try:
                    renewed = bool(
                        self._invoke_rpc(
                            "renew_crawl_lock_v13",
                            {
                                "p_univ_id": self.univ_id,
                                "p_owner_id": self.owner_id,
                                "p_fencing_token": token,
                                "p_ttl_sec": self.ttl_sec,
                            },
                        )
                    )
                    if not renewed:
                        with self._state_lock:
                            self._lease_valid = False
                        sys.stderr.write(
                            f"[FENCING_LOST] univ={self.univ_id} token={token} lease rejected during heartbeat.\n"
                        )
                        return
                except Exception as exc:
                    sys.stderr.write(f"[WARN] Heartbeat RPC error for {self.univ_id}: {exc}\n")

        self._heartbeat_thread = threading.Thread(
            target=_daemon_loop,
            daemon=True,
            name=f"komanavi-v13-lock-{self.univ_id}",
        )
        self._heartbeat_thread.start()

    def verify_fencing_token(self, *, raise_on_invalid: bool = True) -> bool:
        """
        Verify immediately before Storage upload or DB promotion that this worker still owns
        the active lease with its exact `fencing_token`. Blocks zombie workers deterministically.
        """
        with self._state_lock:
            acquired = self._acquired
            released = self._released
            valid = self._lease_valid
            tripped = self._watchdog_tripped
            token = self.fencing_token

        if not acquired or released or not valid or tripped or token < 1:
            if raise_on_invalid:
                raise FencingTokenError(
                    f"Zombie write blocked for {self.univ_id}: token={token}, "
                    f"valid={valid}, released={released}, watchdog_tripped={tripped}"
                )
            return False

        renewed = bool(
            self._invoke_rpc(
                "renew_crawl_lock_v13",
                {
                    "p_univ_id": self.univ_id,
                    "p_owner_id": self.owner_id,
                    "p_fencing_token": token,
                    "p_ttl_sec": self.ttl_sec,
                },
            )
        )
        if not renewed:
            with self._state_lock:
                self._lease_valid = False
            if raise_on_invalid:
                raise FencingTokenError(
                    f"Server rejected stale fencing_token={token} for {self.univ_id} (owner={self.owner_id})"
                )
            return False
        return True

    def release(self) -> bool:
        """Stop heartbeat daemon and immediately release the lock via `release_crawl_lock_v13`."""
        self._stop_event.set()
        thread = self._heartbeat_thread
        if thread is not None and thread.is_alive() and thread is not threading.current_thread():
            thread.join(timeout=2.0)

        with self._state_lock:
            if not self._acquired or self._released or self.fencing_token < 1:
                self._lease_valid = False
                self._restore_signal_handlers()
                return False
            token = self.fencing_token
            self._released = True
            self._lease_valid = False

        self._restore_signal_handlers()
        try:
            released = bool(
                self._invoke_rpc(
                    "release_crawl_lock_v13",
                    {
                        "p_univ_id": self.univ_id,
                        "p_owner_id": self.owner_id,
                        "p_fencing_token": token,
                    },
                )
            )
            return released
        except Exception as exc:
            sys.stderr.write(f"[WARN] Failed to release lock for {self.univ_id} (token={token}): {exc}\n")
            return False

    def __enter__(self) -> "FencingDistributedLock":
        self.acquire()
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.release()


def run_self_test() -> None:
    """
    End-to-end verification against an in-process HTTP RPC server:
      1. Monotonic fencing token acquisition & contention rejection (-1).
      2. Release & higher monotonic token assignment on subsequent acquisition.
      3. Livelock Watchdog halting heartbeats when `touch_progress()` stalls -> lease expiry & takeover.
      4. `verify_fencing_token()` blocking zombie worker writes with `FencingTokenError`.
    """
    state_lock = threading.Lock()
    seq = {"val": 0}
    locks: Dict[str, Dict[str, Any]] = {}
    simulated_clock = {"offset": 0.0}

    def _now() -> float:
        return time.monotonic() + simulated_clock["offset"]

    class LockRpcHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            _ = (fmt, args)

        def do_POST(self) -> None:  # noqa: N802
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
            rpc = self.path.rsplit("/", 1)[-1]

            with state_lock:
                now_ts = _now()
                if rpc == "acquire_crawl_lock_v13":
                    uid = str(body.get("p_univ_id", "")).strip()
                    owner = str(body.get("p_owner_id", "")).strip()
                    ttl = float(body.get("p_ttl_sec", 120))
                    cur = locks.get(uid)
                    if cur is not None and cur["locked_until"] >= now_ts and cur["owner_id"] != owner:
                        result: Any = -1
                    else:
                        seq["val"] += 1
                        prev_tok = cur["fencing_token"] if cur else 0
                        tok = max(seq["val"], prev_tok + 1)
                        seq["val"] = tok
                        locks[uid] = {
                            "owner_id": owner,
                            "fencing_token": tok,
                            "locked_until": now_ts + ttl,
                            "heartbeat_at": now_ts,
                        }
                        result = tok
                elif rpc == "renew_crawl_lock_v13":
                    uid = str(body.get("p_univ_id", "")).strip()
                    owner = str(body.get("p_owner_id", "")).strip()
                    tok = int(body.get("p_fencing_token", -1))
                    ttl = float(body.get("p_ttl_sec", 120))
                    cur = locks.get(uid)
                    if cur and cur["owner_id"] == owner and cur["fencing_token"] == tok and cur["locked_until"] >= now_ts:
                        cur["locked_until"] = now_ts + ttl
                        cur["heartbeat_at"] = now_ts
                        result = True
                    else:
                        result = False
                elif rpc == "release_crawl_lock_v13":
                    uid = str(body.get("p_univ_id", "")).strip()
                    owner = str(body.get("p_owner_id", "")).strip()
                    tok = int(body.get("p_fencing_token", -1))
                    cur = locks.get(uid)
                    if cur and cur["owner_id"] == owner and cur["fencing_token"] == tok:
                        del locks[uid]
                        result = True
                    else:
                        result = False
                else:
                    self.send_response(404)
                    self.end_headers()
                    return

            gz = gzip.compress(json.dumps(result).encode("utf-8"))
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Length", str(len(gz)))
            self.end_headers()
            self.wfile.write(gz)

    server = ThreadingHTTPServer(("127.0.0.1", 0), LockRpcHandler)
    port = server.server_address[1]
    srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
    srv_thread.start()

    saved_proxies = {k: os.environ.pop(k, None) for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy")}
    try:
        base_url = f"http://127.0.0.1:{port}"
        key = "service-role-test-key"

        # 1. Normal acquire & contention check
        lock_a = FencingDistributedLock(
            "utokyo",
            "worker-a",
            ttl_sec=10,
            heartbeat_sec=0.08,
            watchdog_timeout_sec=5.0,
            base_url=base_url,
            service_key=key,
        )
        t1 = lock_a.acquire()
        assert t1 == 1, f"Expected first fencing token 1, got {t1}"
        assert lock_a.verify_fencing_token() is True

        lock_b = FencingDistributedLock(
            "utokyo",
            "worker-b",
            ttl_sec=10,
            heartbeat_sec=0.08,
            watchdog_timeout_sec=5.0,
            base_url=base_url,
            service_key=key,
        )
        contended_tok = lock_b.acquire()
        assert contended_tok == -1, f"Expected -1 while held by worker-a, got {contended_tok}"
        assert lock_b.verify_fencing_token(raise_on_invalid=False) is False

        # 2. Explicit release & strictly higher fencing token for worker-b
        assert lock_a.release() is True
        t2 = lock_b.acquire()
        assert t2 > t1, f"Expected strictly monotonic token > {t1}, got {t2}"
        lock_b.touch_progress()
        assert lock_b.verify_fencing_token() is True
        assert lock_b.release() is True

        # 3. Livelock Watchdog trip -> zombie worker write blocked
        zombie = FencingDistributedLock(
            "waseda",
            "worker-zombie",
            ttl_sec=10,
            heartbeat_sec=0.06,
            watchdog_timeout_sec=0.15,
            base_url=base_url,
            service_key=key,
        )
        t3 = zombie.acquire()
        assert t3 > t2
        # Do NOT call touch_progress() -> wait for watchdog to trip
        time.sleep(0.32)
        snap = zombie.snapshot()
        assert snap.watchdog_tripped is True and snap.lease_valid is False

        # Advance simulated server clock past 10s TTL so rescue worker reclaims the lock
        simulated_clock["offset"] += 15.0
        rescuer = FencingDistributedLock(
            "waseda",
            "worker-rescuer",
            ttl_sec=10,
            heartbeat_sec=0.2,
            watchdog_timeout_sec=5.0,
            base_url=base_url,
            service_key=key,
        )
        t4 = rescuer.acquire()
        assert t4 > t3, f"Expected rescuer fencing token > {t3}, got {t4}"

        zombie_blocked = False
        try:
            zombie.verify_fencing_token(raise_on_invalid=True)
        except FencingTokenError:
            zombie_blocked = True
        assert zombie_blocked is True, "Zombie worker must raise FencingTokenError!"
        zombie.release()
        assert rescuer.verify_fencing_token() is True
        assert rescuer.release() is True

        print(
            f"[SELF-TEST PASSED] distributed_lock verified "
            f"(tokens=[{t1}, {t2}, {t3}, {t4}], watchdog_tripped=True, zombie_blocked=True)."
        )
    finally:
        server.shutdown()
        server.server_close()
        for k, v in saved_proxies.items():
            if v is not None:
                os.environ[k] = v


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v13 Fencing Token Distributed Lock")
    parser.add_argument("--self-test", action="store_true", help="Run built-in unit self-test")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return
    parser.error("Use --self-test or import FencingDistributedLock from scripts.lib.distributed_lock")


if __name__ == "__main__":
    main()
