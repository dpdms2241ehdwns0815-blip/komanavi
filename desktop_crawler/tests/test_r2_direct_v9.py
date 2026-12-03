"""
Unit tests for KomaNavi Crawler Studio v9 — Option B (R2-Direct Mode) & PaginationGuard Heartbeat.
"""

from __future__ import annotations

import dataclasses
import gzip
import io
import json
import os
import queue
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from desktop_crawler.crawl_orchestrator import CrawlJobConfig, CrawlOrchestrator, build_worker_env
from desktop_crawler.paths import StudioPaths, ensure_scripts_on_syspath, resolve_studio_paths
from desktop_crawler.supabase_monitor import SupabaseMonitor

REPO_ROOT = Path(__file__).resolve().parents[2]
ensure_scripts_on_syspath(resolve_studio_paths())


class _FakeR2Client:
    """In-memory R2SigV4Client stand-in for deterministic unit tests."""

    def __init__(self) -> None:
        self.config = SimpleNamespace(
            bucket_raw="komanavi-raw-syllabi",
            bucket_catalog="komanavi-catalog",
        )
        self.store: dict[tuple[str, str], bytes] = {}
        self.put_calls: list[tuple[str, str]] = []
        self.delete_calls: list[tuple[str, str]] = []

    def put_object(self, bucket: str, key: str, data: bytes, **_kwargs) -> None:
        self.store[(bucket, key)] = bytes(data)
        self.put_calls.append((bucket, key))

    def get_object(self, bucket: str, key: str) -> bytes:
        if (bucket, key) not in self.store:
            raise FileNotFoundError(f"missing {bucket}/{key}")
        return self.store[(bucket, key)]

    def list_objects(self, bucket: str, prefix: str = "") -> list[dict[str, str]]:
        return [{"key": k} for (b, k) in sorted(self.store.keys()) if b == bucket and k.startswith(prefix)]

    def delete_object(self, bucket: str, key: str) -> None:
        self.store.pop((bucket, key), None)
        self.delete_calls.append((bucket, key))


class TestR2DirectV9(unittest.TestCase):
    def setUp(self) -> None:
        self.paths = resolve_studio_paths()

    def test_r2_direct_store_flush_publish_and_prune(self) -> None:
        from lib.r2_direct_store import (  # type: ignore
            R2DirectChunkFlusher,
            fetch_r2_manifest_counts,
            load_r2_university_index,
            publish_r2_university_catalog,
        )

        r2 = _FakeR2Client()
        # Pre-seed an older superseded bundle in catalog bucket
        r2.put_object(
            "komanavi-catalog",
            "catalog/2026/aogaku.v202601010000.json",
            b"[]",
        )

        flusher = R2DirectChunkFlusher(
            univ_id="aoyama",
            year="2026",
            index_map={},
            existing_hashes={},
            existing_codes=set(),
            chunk_size=2,
            r2_client=r2,
        )
        flusher.push(
            {
                "course_code": "AOG101",
                "title": "Introduction to Economics",
                "professor_name": "Prof. Sato",
                "semester": "春学期",
                "syllabus_text": "Full syllabus body text for economics course " * 5,
            }
        )
        flusher.push(
            {
                "course_code": "AOG102",
                "title": "Linear Algebra",
                "professor_name": "Prof. Suzuki",
                "semester": "秋学期",
                "syllabus_text": "Matrix operations and eigenvalues " * 5,
            }
        )
        flusher.flush()
        self.assertEqual(flusher.total_synced, 2)
        self.assertEqual(flusher.chunks_flushed, 1)

        with tempfile.TemporaryDirectory() as td:
            lock_p = Path(td) / "r2_manifest.lock"
            pub1 = publish_r2_university_catalog(
                univ_id="aoyama",
                academic_year="2026",
                index_map=flusher.index_map,
                r2_client=r2,
                lock_path=lock_p,
                prune_superseded=True,
            )
            self.assertTrue(pub1["uploaded"])
            self.assertEqual(pub1["count"], 2)
            self.assertEqual(pub1["pruned"], 1)

            # Second publish with identical data skips upload (SHA-256 unchanged)
            pub2 = publish_r2_university_catalog(
                univ_id="aoyama",
                academic_year="2026",
                index_map=flusher.index_map,
                r2_client=r2,
                lock_path=lock_p,
            )
            self.assertTrue(pub2["skipped_unchanged"])
            self.assertFalse(pub2["uploaded"])

        counts, _man = fetch_r2_manifest_counts(2026, r2_client=r2)
        self.assertIn("aogaku", counts)
        self.assertEqual(counts["aogaku"][0], 2)

        # Reloading index from Private R2 returns both courses
        loaded = load_r2_university_index("aoyama", 2026, r2_client=r2)
        self.assertEqual(set(loaded.keys()), {"AOG101", "AOG102"})

    def test_pagination_guard_emits_heartbeat_every_20_pages(self) -> None:
        from lib.crawler_engines import PaginationGuard  # type: ignore

        guard = PaginationGuard(max_pages=50)
        buf = io.StringIO()
        with redirect_stdout(buf):
            for i in range(1, 22):
                ok = guard.should_continue([{"course_code": f"C{i}", "title": f"Course {i}"}])
                self.assertTrue(ok)
        out = buf.getvalue()
        self.assertIn("[PAGE_HEARTBEAT]", out)
        self.assertIn("pages_seen=20", out)

    def test_orchestrator_r2_direct_bypasses_db_guard_and_lock(self) -> None:
        env = build_worker_env({"R2_ACCOUNT_ID": "acct"}, r2_direct_mode=True)
        self.assertEqual(env.get("KOMANAVI_R2_DIRECT"), "1")

        lock_called = []

        class _BoomLock:
            def __init__(self, *_a, **_kw):
                lock_called.append(True)
                raise AssertionError("Supabase distributed lock must NOT be called in R2-Direct mode")

        ev_q: queue.Queue = queue.Queue()
        with tempfile.TemporaryDirectory() as td:
            p = resolve_studio_paths(studio_home_override=Path(td))
            seen_envs: list[dict[str, str]] = []

            def _fake_run(_cmd: list[str], env_dict: dict[str, str], uid: str):
                seen_envs.append(dict(env_dict))
                return 0, [f'[SUMMARY_JSON] {{"univ_id":"{uid}","status":"ok","crawled":5,"synced":5}}']

            orch = CrawlOrchestrator(
                p,
                secrets={"R2_ACCOUNT_ID": "acct", "R2_ACCESS_KEY_ID": "k", "R2_SECRET_ACCESS_KEY": "s"},
                event_queue=ev_q,
                db_size_fn=lambda: 499.0,  # Well above 420 MB guard!
                lock_factory=_BoomLock,
                subprocess_runner=_fake_run,
            )
            cfg = CrawlJobConfig(workers=1, prevent_sleep=False, r2_direct_mode=True)
            state, errs = orch.run_batch(
                [{"id": "aoyama", "name": "青山学院大学", "engine": "custom", "allows_auto_crawl": True}],
                cfg,
            )
            orch.close()
            self.assertEqual(len(errs), 0)
            self.assertEqual(state.outcomes["aoyama"]["status"], "HEALTHY")
            self.assertEqual(lock_called, [])
            self.assertEqual(len(seen_envs), 1)
            self.assertEqual(seen_envs[0].get("KOMANAVI_R2_DIRECT"), "1")

    def test_supabase_monitor_r2_counts_when_supabase_offline(self) -> None:
        def _offline_req(*_a, **_kw):
            raise OSError("Supabase offline")

        mon = SupabaseMonitor("", "", paths=self.paths, request_fn=_offline_req)
        with patch(
            "desktop_crawler.supabase_monitor.fetch_r2_manifest_counts_safe",
            return_value={"aogaku": (1234, "2026-12-03 22:00"), "waseda": (9876, "2026-12-03 22:05")},
        ):
            snap = mon.collect_snapshot(
                academic_year=2026,
                r2_secrets={"R2_ACCOUNT_ID": "a", "R2_ACCESS_KEY_ID": "b", "R2_SECRET_ACCESS_KEY": "c"},
                prefer_r2_counts=True,
            )
        self.assertEqual(snap.count_source, "r2")
        self.assertFalse(snap.connected)
        self.assertGreaterEqual(snap.total_courses, 1234 + 9876)
        by_id = {u.univ_id: u for u in snap.universities}
        self.assertEqual(by_id["aoyama"].course_count, 1234)
        self.assertEqual(by_id["waseda"].course_count, 9876)


if __name__ == "__main__":
    unittest.main()
