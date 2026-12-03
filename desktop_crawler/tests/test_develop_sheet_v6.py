"""Offline unit tests covering Develop Sheet #8-#15 features (v6)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
import urllib.parse

from desktop_crawler.crawl_orchestrator import (
    CrawlJobConfig,
    CrawlOrchestrator,
    get_system_memory_load_pct,
)
from desktop_crawler.paths import resolve_studio_paths
from desktop_crawler.report_exporter import build_run_summary, send_run_summary_notification
from desktop_crawler.supabase_monitor import SupabaseMonitor

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import export_r2_catalog as r2exp  # noqa: E402
from lib.r2_raw_archive import R2Config, R2SigV4Client  # noqa: E402

JST = timezone(timedelta(hours=9))


class TestDevelopSheetV6(unittest.TestCase):
    def test_08_monitor_uses_fast_rpc_and_falls_back(self) -> None:
        paths = resolve_studio_paths(force_frozen=False)
        calls: list[str] = []

        def fake_rpc_ok(_base: str, _key: str, pq: str, **_kw):
            calls.append(pq)
            if "get_course_counts_by_univ_v14" in pq:
                payload = {"utokyo": {"count": 15169, "last_synced_at": None}, "chuo": {"count": 14678, "last_synced_at": None}}
                return 200, {}, json.dumps(payload).encode("utf-8")
            if "get_db_size_mb_v10" in pq:
                return 200, {}, b"272.2"
            if "storage_usage_rpc_v14" in pq:
                return 200, {}, json.dumps({"total_mb": 116.3, "object_count": 1306}).encode("utf-8")
            return 200, {"Content-Range": "0-0/1"}, b"[]"

        mon = SupabaseMonitor("https://demo.supabase.co", "dummy_key_0001", paths=paths, request_fn=fake_rpc_ok)
        snap = mon.collect_snapshot(academic_year=2026)
        self.assertTrue(snap.connected)
        by_id = {u.univ_id: u.course_count for u in snap.universities}
        self.assertEqual(by_id["utokyo"], 15169)
        self.assertEqual(by_id["chuo"], 14678)
        # Ensure we did NOT issue 46 individual `/rest/v1/courses?select=id&university_id=` queries
        per_univ_calls = [c for c in calls if "university_id=eq." in c]
        self.assertEqual(per_univ_calls, [])

        # Verify seamless fallback when RPC returns 404
        def fake_rpc_404(_base: str, _key: str, pq: str, **_kw):
            if "get_course_counts_by_univ_v14" in pq:
                raise RuntimeError("404 not found")
            if "get_db_size_mb_v10" in pq:
                return 200, {}, b"100.0"
            if "storage_usage_rpc_v14" in pq:
                return 404, {}, b""
            if "university_id=eq.utokyo" in pq and "select=id" in pq:
                return 200, {"Content-Range": "0-0/77"}, b"[]"
            return 200, {"Content-Range": "0-0/0"}, b"[]"

        mon_fb = SupabaseMonitor("https://demo.supabase.co", "dummy_key_0001", paths=paths, request_fn=fake_rpc_404)
        snap_fb = mon_fb.collect_snapshot(academic_year=2026)
        self.assertTrue(snap_fb.connected)
        by_id_fb = {u.univ_id: u.course_count for u in snap_fb.universities}
        self.assertEqual(by_id_fb["utokyo"], 77)

    def test_09_and_15_r2_incremental_diff_and_quality_report(self) -> None:
        # Quality evaluation test (#15)
        q = r2exp.evaluate_catalog_quality(
            {
                "good_u": (
                    "Good Univ",
                    [
                        {"professor": "山田 太郎", "day_period": "月2", "syllabus_url": "https://a.ac.jp/1"},
                        {"professor": "佐藤 花子", "day_period": "火3", "syllabus_url": "https://a.ac.jp/2"},
                    ],
                ),
                "warn_u": (
                    "Warn Univ",
                    [
                        {"professor": "未定", "day_period": "その他", "syllabus_url": ""},
                        {"professor": "未定", "day_period": "その他", "syllabus_url": ""},
                    ],
                ),
            }
        )
        self.assertEqual(q["per_university"]["good_u"]["quality_score"], 100.0)
        self.assertEqual(q["per_university"]["warn_u"]["quality_score"], 0.0)
        self.assertEqual(q["warning_count"], 1)
        self.assertEqual(q["warnings"][0]["university_id"], "warn_u")

        # Incremental diff test (#9): unchanged SHA-256 skipped, changed university uploaded
        stored: dict[tuple[str, str], bytes] = {}
        put_keys: list[str] = []

        def transport(method: str, url: str, _hdrs: dict, body: bytes, _t: float):
            parsed = urllib.parse.urlparse(url)
            bkt, key = parsed.path.lstrip("/").split("/", 1)
            if method.upper() == "GET":
                if (bkt, key) in stored:
                    return 200, {}, stored[(bkt, key)]
                return 404, {}, b""
            stored[(bkt, key)] = body
            put_keys.append(key)
            return 200, {"ETag": '"ok"'}, b""

        r2 = R2SigV4Client(R2Config("acc", "ak", "sk"), transport_fn=transport)
        t1 = datetime(2026, 12, 3, 10, 0, tzinfo=JST)
        rows_state = {
            "ritsumei": [
                {"id": "1", "university_id": "ritsumei", "course_code": "R1", "title": "経済学", "professor_name": "A", "day": 0, "period": 1, "syllabus_url": "https://r.ac.jp/1"}
            ],
            "osaka": [
                {"id": "2", "university_id": "osaka", "course_code": "O1", "title": "物理学", "professor_name": "B", "day": 1, "period": 2, "syllabus_url": "https://o.ac.jp/1"}
            ],
        }
        res1 = r2exp.export_catalog(
            2026,
            univ_filter="ritsumeikan,osaka",
            dry_run=False,
            incremental=True,
            r2_client=r2,
            fetch_fn=lambda uid, _y: rows_state.get(uid, []),
            now_jst=t1,
        )
        self.assertEqual(len(res1["uploaded_keys"]), 3)  # 2 bundles + manifest

        # Modify only osaka; ritsumei must be skipped!
        rows_state["osaka"][0]["title"] = "量子物理学"
        put_keys.clear()
        res2 = r2exp.export_catalog(
            2026,
            univ_filter="ritsumeikan,osaka",
            dry_run=False,
            incremental=True,
            r2_client=r2,
            fetch_fn=lambda uid, _y: rows_state.get(uid, []),
            now_jst=t1 + timedelta(minutes=5),
        )
        self.assertEqual(res2["skipped_unchanged"], ["ritsumei"])
        self.assertEqual(len(put_keys), 2)  # only osaka bundle + manifest
        self.assertTrue(any("osaka.v202612031005.json" in k for k in put_keys))
        self.assertFalse(any("ritsumei" in k for k in put_keys))

    def test_10_overseas_jp_ip_auto_skip(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            paths = resolve_studio_paths(force_frozen=False)
            ran: list[str] = []

            def fake_run(_cmd, _env, uid):
                ran.append(uid)
                return 0, ['[SUMMARY_JSON] {"crawled": 10, "synced": 10}']

            univs = [
                {"id": "osaka", "name": "大阪大学", "requires_jp_ip": False, "engine": "campussquare"},
                {"id": "waseda", "name": "早稲田大学", "requires_jp_ip": True, "engine": "static_ssr_get"},
            ]
            orch = CrawlOrchestrator(
                paths,
                subprocess_runner=fake_run,
                lock_factory=lambda _u, _o: None,
                country_code_fn=lambda: "KR",
                memory_pct_fn=lambda: 40,
            )
            orch._log_file_path = Path(td) / "test.log"
            # Redirect session file to temp dir by overriding paths.data_dir via subclass-free patch
            orig_sf = CrawlOrchestrator.session_file
            try:
                CrawlOrchestrator.session_file = property(lambda _self: Path(td) / "session.json")  # type: ignore
                state, errs = orch.run_batch(univs, CrawlJobConfig(workers=2, prevent_sleep=False, auto_skip_jp_ip_when_overseas=True))
                self.assertEqual(ran, ["osaka"])
                self.assertIn("waseda", state.skipped_ids)
                self.assertEqual(state.outcomes["waseda"]["status"], "GEO_SKIPPED_OVERSEAS")
                self.assertEqual(errs, [])

                # When IP is JP, both must execute
                ran.clear()
                orch_jp = CrawlOrchestrator(
                    paths,
                    subprocess_runner=fake_run,
                    lock_factory=lambda _u, _o: None,
                    country_code_fn=lambda: "JP",
                    memory_pct_fn=lambda: 40,
                )
                state_jp, _ = orch_jp.run_batch(univs, CrawlJobConfig(workers=2, prevent_sleep=False, auto_skip_jp_ip_when_overseas=True))
                self.assertEqual(sorted(ran), ["osaka", "waseda"])
                self.assertEqual(state_jp.skipped_ids, [])
            finally:
                CrawlOrchestrator.session_file = orig_sf  # type: ignore

    def test_11_ram_backpressure_caps_concurrency(self) -> None:
        pct = get_system_memory_load_pct()
        self.assertIsInstance(pct, int)
        self.assertGreaterEqual(pct, 0)
        self.assertLessEqual(pct, 100)

        with tempfile.TemporaryDirectory() as td:
            paths = resolve_studio_paths(force_frozen=False)
            active = 0
            peak_active = 0
            lock = threading.Lock()

            def slow_runner(_cmd, _env, _uid):
                nonlocal active, peak_active
                with lock:
                    active += 1
                    peak_active = max(peak_active, active)
                time.sleep(0.15)
                with lock:
                    active -= 1
                return 0, ['[SUMMARY_JSON] {"crawled": 5, "synced": 5}']

            univs = [{"id": f"u{i}", "name": f"U{i}", "requires_jp_ip": False, "engine": "static_ssr_get"} for i in range(5)]
            orch = CrawlOrchestrator(
                paths,
                subprocess_runner=slow_runner,
                lock_factory=lambda _u, _o: None,
                country_code_fn=lambda: "JP",
                memory_pct_fn=lambda: 92,  # >= 85% triggers RAM backpressure!
            )
            orig_sf = CrawlOrchestrator.session_file
            try:
                CrawlOrchestrator.session_file = property(lambda _self: Path(td) / "session.json")  # type: ignore
                state, errs = orch.run_batch(
                    univs,
                    CrawlJobConfig(workers=5, prevent_sleep=False, ram_guard_pct=85),
                )
                self.assertEqual(len(state.completed_ids), 5)
                self.assertEqual(errs, [])
                self.assertLessEqual(peak_active, 2)
            finally:
                CrawlOrchestrator.session_file = orig_sf  # type: ignore

    def test_13_base_sync_transient_retry(self) -> None:
        sys.path.insert(0, str(SCRIPTS_DIR / "crawlers"))
        import _base_sync as base

        attempts = {"n": 0}

        def flaky_crawl(**_kw):
            attempts["n"] += 1
            if attempts["n"] == 1:
                raise RuntimeError("Page.evaluate: Execution context was destroyed, most likely because of a navigation")
            return (
                [
                    {
                        "university_id": "testu",
                        "academic_year": "2026",
                        "semester": "春学期",
                        "course_code": f"T-{i}",
                        "title": f"テスト講義 {i}",
                        "professor_name": "試験 太郎",
                        "raw_syllabus_text": "授業概要：テスト用の詳細なシラバス本文です。評価はレポート100%。" * 20,
                    }
                    for i in range(5)
                ],
                {"http_status": 200, "final_url": "https://example.ac.jp"},
            )

        # Speed up retry wait during unit test
        orig_retry = base.run_with_transient_retry
        base.run_with_transient_retry = lambda fn, max_retries=1, wait_sec=5.0, label="": orig_retry(fn, max_retries=max_retries, wait_sec=0.01, label=label)
        try:
            summary = base.run_crawler_pipeline(
                univ_id="testu",
                engine_name="playwright",
                grade="B",
                year="2026",
                mode="incremental",
                skip_existing=False,
                max_faculties=0,
                max_pages=0,
                max_details=0,
                delay=0.0,
                dry_run=True,
                crawl_fn=flaky_crawl,
            )
            self.assertEqual(attempts["n"], 2)
            self.assertEqual(summary["status"], "ok")
            self.assertEqual(summary["crawled"], 5)
        finally:
            base.run_with_transient_retry = orig_retry

    def test_14_send_run_summary_notification(self) -> None:
        report = build_run_summary(
            academic_year=2026,
            before_counts={"osaka": 100},
            after_counts={"osaka": 150},
            univ_names={"osaka": "大阪大学"},
            outcomes={"osaka": {"status": "HEALTHY"}},
            elapsed_sec=12.5,
        )
        ok_empty, msg_empty = send_run_summary_notification(report, {})
        self.assertFalse(ok_empty)
        self.assertIn("ALERT_WEBHOOK_URL", msg_empty)

        posted: list[tuple[str, dict, dict]] = []

        def fake_post(url: str, hdrs: dict, payload: dict, _t: float):
            posted.append((url, hdrs, payload))
            return 200, '{"id":"ok"}'

        secrets = {
            "ALERT_WEBHOOK_URL": "https://discord.com/api/webhooks/000/fake_webhook_tok",
            "RESEND_API_KEY": "re_FAKE_UNIT_TEST_KEY_1234567890",
            "ALERT_EMAIL_TO": "ops@example.com",
        }
        ok, msg = send_run_summary_notification(report, secrets, post_json_fn=fake_post)
        self.assertTrue(ok)
        self.assertIn("Webhook", msg)
        self.assertIn("Resend", msg)
        self.assertEqual(len(posted), 2)
        self.assertIn("content", posted[0][2])
        self.assertEqual(posted[1][0], "https://api.resend.com/emails")

        # Verify secret masking on error
        def failing_post(url: str, _hdrs: dict, _payload: dict, _t: float):
            return 500, f"failed with re_FAKE_UNIT_TEST_KEY_1234567890 on {url}"

        ok_err, msg_err = send_run_summary_notification(report, secrets, post_json_fn=failing_post)
        self.assertFalse(ok_err)
        self.assertNotIn("re_FAKE_UNIT_TEST_KEY_1234567890", msg_err)


if __name__ == "__main__":
    unittest.main()
