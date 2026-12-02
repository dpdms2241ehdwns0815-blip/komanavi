from datetime import datetime, timezone
from pathlib import Path
import queue
import tempfile
import unittest

from desktop_crawler.crawl_orchestrator import (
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
        # 2026-12-06 03:00 JST (Sunday) == 2026-12-05 18:00 UTC
        warn_sun = check_github_actions_schedule_collision(datetime(2026, 12, 5, 18, 0, 0, tzinfo=timezone.utc))
        self.assertIsNotNone(warn_sun)
        # 2026-12-02 10:00 JST (Wednesday) == 2026-12-02 01:00 UTC
        warn_wed = check_github_actions_schedule_collision(datetime(2026, 12, 2, 1, 0, 0, tzinfo=timezone.utc))
        self.assertIsNotNone(warn_wed)
        # 2026-12-03 15:00 JST (Thursday) == 2026-12-03 06:00 UTC -> no collision
        self.assertIsNone(check_github_actions_schedule_collision(datetime(2026, 12, 3, 6, 0, 0, tzinfo=timezone.utc)))


if __name__ == "__main__":
    unittest.main()
