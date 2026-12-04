from datetime import datetime, timezone
from pathlib import Path
import queue
import tempfile
import unittest

from desktop_crawler.crawl_orchestrator import (
    MAX_WORKERS,
    CrawlJobConfig,
    CrawlOrchestrator,
    SessionState,
    check_github_actions_schedule_collision,
    load_session_state,
    rewrite_command_for_runtime,
    save_session_state,
)
from desktop_crawler.paths import resolve_studio_paths


class _FakeLock:
    def __init__(self, allow: bool) -> None:
        self._allow = allow
        self.released = False

    def acquire(self) -> int:
        return 1 if self._allow else 0

    def release(self) -> None:
        self.released = True


class TestCrawlOrchestrator(unittest.TestCase):
    def test_frozen_worker_command_rewrite(self) -> None:
        raw = ["C:\\Python311\\python.exe", "-u", "scripts\\crawlers\\chuo_sync.py", "--year", "2026", "--dry-run"]
        rewritten = rewrite_command_for_runtime(
            raw,
            force_frozen=True,
            executable_override="C:\\App\\KomaNaviCrawler.exe",
        )
        self.assertEqual(
            rewritten,
            ["C:\\App\\KomaNaviCrawler.exe", "--worker", "scripts\\crawlers\\chuo_sync.py", "--year", "2026", "--dry-run"],
        )

    def test_session_atomic_save_and_resume_skips_completed(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            paths = resolve_studio_paths(studio_home_override=Path(td))
            seen_uids: list[str] = []

            def fake_run(_cmd: list[str], _env: dict[str, str], uid: str):
                seen_uids.append(uid)
                return 0, [f'[SUMMARY_JSON] {{"univ_id":"{uid}","status":"ok","crawled":50,"synced":50}}']

            initial = SessionState(
                academic_year=2026,
                mode="incremental",
                target_ids=["utokyo", "kyoto", "chuo"],
                completed_ids=["utokyo"],
            )
            save_session_state(initial, paths.data_dir / "studio_session_state.json")
            reloaded = load_session_state(paths.data_dir / "studio_session_state.json")
            self.assertIsNotNone(reloaded)
            assert reloaded is not None
            self.assertEqual(reloaded.pending_ids(), ["kyoto", "chuo"])

            orch = CrawlOrchestrator(
                paths=paths,
                event_queue=queue.Queue(),
                subprocess_runner=fake_run,
            )
            try:
                univs = [
                    {"id": "utokyo", "name": "東京大学", "grade": "A"},
                    {"id": "kyoto", "name": "京都大学", "grade": "B"},
                    {"id": "chuo", "name": "中央大学", "grade": "A"},
                ]
                st, errs = orch.run_batch(univs, CrawlJobConfig(workers=1, prevent_sleep=False), resume_state=reloaded)
                self.assertEqual(seen_uids, ["kyoto", "chuo"])
                self.assertEqual(set(st.completed_ids), {"utokyo", "kyoto", "chuo"})
                self.assertEqual(errs, [])
            finally:
                orch.close()

    def test_db_guard_and_distributed_lock_skip(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            paths = resolve_studio_paths(studio_home_override=Path(td))
            orch_lock = CrawlOrchestrator(
                paths=paths,
                lock_factory=lambda _u, _o: _FakeLock(allow=False),
                subprocess_runner=lambda _c, _e, _u: (0, []),
            )
            try:
                st, errs = orch_lock.run_batch(
                    [{"id": "utokyo", "name": "東京大学", "grade": "A"}],
                    CrawlJobConfig(workers=1, prevent_sleep=False),
                )
                self.assertEqual(st.outcomes["utokyo"]["status"], "LOCKED_BY_OTHER")
                self.assertEqual(errs, [])
            finally:
                orch_lock.close()

            orch_db = CrawlOrchestrator(
                paths=paths,
                db_size_fn=lambda: 425.0,
                subprocess_runner=lambda _c, _e, _u: (0, []),
            )
            try:
                st2, errs2 = orch_db.run_batch(
                    [{"id": "meiji", "name": "明治大学", "grade": "A"}],
                    CrawlJobConfig(workers=1, prevent_sleep=False),
                )
                self.assertEqual(st2.outcomes["meiji"]["status"], "PAUSED_DB_GUARD")
                self.assertEqual(st2.failed_ids, [])
                self.assertEqual(errs2, [])
            finally:
                orch_db.close()

    def test_github_actions_schedule_collision_warning(self) -> None:
        # 09:30 JST == 00:30 UTC on Mar 1, Mar 20, Apr 10, Sep 5
        for month, day in ((3, 1), (3, 20), (4, 10), (9, 5)):
            warn = check_github_actions_schedule_collision(datetime(2027, month, day, 0, 30, 0, tzinfo=timezone.utc))
            self.assertIsNotNone(warn, f"Expected collision warning for {month}/{day} 09:30 JST")
        # Regular Sunday/Wednesday (old weekly schedule) -> no collision
        self.assertIsNone(check_github_actions_schedule_collision(datetime(2026, 12, 5, 18, 0, 0, tzinfo=timezone.utc)))
        self.assertIsNone(check_github_actions_schedule_collision(datetime(2026, 12, 2, 1, 0, 0, tzinfo=timezone.utc)))
        self.assertIsNone(check_github_actions_schedule_collision(datetime(2026, 12, 3, 6, 0, 0, tzinfo=timezone.utc)))

    def test_max_workers_15_concurrency_and_clamp(self) -> None:
        import threading

        self.assertEqual(MAX_WORKERS, 15)
        with tempfile.TemporaryDirectory() as td:
            paths = resolve_studio_paths(studio_home_override=Path(td))
            ev_q: queue.Queue[dict] = queue.Queue()
            lock = threading.Lock()
            all_15_arrived = threading.Event()
            in_flight = 0
            peak_in_flight = 0

            def concurrent_fake(_c: list[str], _e: dict[str, str], uid: str):
                nonlocal in_flight, peak_in_flight
                with lock:
                    in_flight += 1
                    peak_in_flight = max(peak_in_flight, in_flight)
                    if peak_in_flight >= 15:
                        all_15_arrived.set()
                all_15_arrived.wait(timeout=3.0)
                with lock:
                    in_flight -= 1
                return 0, [f'[SUMMARY_JSON] {{"univ_id":"{uid}","status":"ok","crawled":10,"synced":10}}']

            orch = CrawlOrchestrator(
                paths=paths,
                event_queue=ev_q,
                subprocess_runner=concurrent_fake,
                memory_pct_fn=lambda: 40,
            )
            try:
                univs = [{"id": f"u{i}", "name": f"Univ {i}", "grade": "A"} for i in range(18)]
                st, errs = orch.run_batch(univs, CrawlJobConfig(workers=20, prevent_sleep=False))
                self.assertEqual(len(st.completed_ids), 18)
                self.assertEqual(errs, [])
                self.assertEqual(peak_in_flight, 15)
                slots = set()
                while not ev_q.empty():
                    ev = ev_q.get_nowait()
                    if ev.get("type") == "worker_status":
                        slots.add(int(ev.get("slot", -1)))
                self.assertEqual(slots, set(range(15)))
            finally:
                orch.close()

    def test_dynamic_worker_scale_up_and_down_mid_batch(self) -> None:
        import threading

        with tempfile.TemporaryDirectory() as td:
            paths = resolve_studio_paths(studio_home_override=Path(td))
            ev_q: queue.Queue[dict] = queue.Queue()
            lock = threading.Lock()
            first_wave_release = threading.Event()
            scaled_wave_ready = threading.Event()
            peak_concurrent = 0
            in_flight = 0
            started_slots: set[int] = set()
            orch: CrawlOrchestrator

            def dynamic_fake(_c: list[str], _e: dict[str, str], uid: str):
                nonlocal peak_concurrent, in_flight
                with lock:
                    in_flight += 1
                    peak_concurrent = max(peak_concurrent, in_flight)
                    cur = in_flight
                # First 2 items block until we dynamically scale from 2 -> 6 workers!
                if uid in ("u0", "u1"):
                    if cur >= 2:
                        orch.set_target_workers(6)
                    first_wave_release.wait(timeout=3.0)
                else:
                    if cur >= 5:
                        scaled_wave_ready.set()
                        first_wave_release.set()
                    else:
                        scaled_wave_ready.wait(timeout=2.0)
                with lock:
                    in_flight -= 1
                return 0, [f'[SUMMARY_JSON] {{"univ_id":"{uid}","status":"ok","crawled":5,"synced":5}}']

            orch = CrawlOrchestrator(
                paths=paths,
                event_queue=ev_q,
                subprocess_runner=dynamic_fake,
                memory_pct_fn=lambda: 40,
            )
            try:
                univs = [{"id": f"u{i}", "name": f"Univ {i}", "grade": "A"} for i in range(10)]
                st, errs = orch.run_batch(univs, CrawlJobConfig(workers=2, prevent_sleep=False))
                self.assertEqual(len(st.completed_ids), 10)
                self.assertEqual(errs, [])
                self.assertGreaterEqual(peak_concurrent, 5)
                while not ev_q.empty():
                    ev = ev_q.get_nowait()
                    if ev.get("type") == "worker_status" and ev.get("status") == "RUNNING":
                        started_slots.add(int(ev.get("slot", -1)))
                self.assertGreaterEqual(len(started_slots), 5)
            finally:
                orch.close()


if __name__ == "__main__":
    unittest.main()
