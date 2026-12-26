"""
Unit & Integration Tests for `scripts/lib/failure_guard.py`, FailureGuard Integration,
R2 No-Clobber Guard, and ANTIGRAVITY AUTO-FIX PAYLOAD Generation.
"""

from __future__ import annotations

import io
import json
import os
import sys
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from lib.failure_guard import (  # noqa: E402
    FAIL_DOM_OR_PARSER_ZERO,
    FAIL_GEO_OR_WAF_BLOCKED,
    FAIL_NIGHT_MAINTENANCE,
    FAIL_RATE_LIMIT_429,
    FAIL_RUNTIME_CODE_ERROR,
    FAIL_SESSION_OR_AUTH_EXPIRED,
    FAIL_UPSTREAM_5XX_TRANSIENT,
    FAIL_URL_OR_PARAM_ERROR,
    FAIL_WAF_UA_OR_HEADER_BLOCKED,
    CircuitBreakerTripped,
    FailureGuard,
    build_autofix_payload,
    classify_failure,
    emit_autofix_outputs,
    mask_sensitive_text,
)
from lib.completeness_oracle import (  # noqa: E402
    CompletenessOracle, DETAIL_INCOMPLETE_RATIO, PARTIAL_TIME_BUDGET,
    SLOW_CRAWL_BOTTLENECK, UNDER_CRAWL_THRESHOLD, parse_site_reported_total,
)
from lib.r2_direct_store import (  # noqa: E402
    R2Config,
    R2SigV4Client,
    R2DirectChunkFlusher,
    fetch_published_count_metadata,
    load_r2_university_index,
    publish_r2_university_catalog,
)


class TestCompletenessOracle(unittest.TestCase):
    def setUp(self) -> None:
        env_patch = patch.dict(
            os.environ,
            {
                "KOMANAVI_R2_DIRECT": "0",
                "KOMANAVI_BLOCK_SUPABASE_COURSES_WRITE": "0",
                "GITHUB_ACTIONS": "false",
            },
            clear=False,
        )
        env_patch.start()
        self.addCleanup(env_patch.stop)

    def test_total_parser_and_priority(self):
        for html in (
            "総件数：１，２５０件", "検索結果 <b>1,250</b>件", "該当件数 1,250件",
            "全 1,250 件", "Total items: 1,250", "Showing 1–10 of 1,250",
        ):
            with self.subTest(html=html):
                self.assertEqual(parse_site_reported_total(html), 1250)
        self.assertIsNone(parse_site_reported_total("<p>Page 1 of 20 pages</p>"))
        oracle = CompletenessOracle({"existing": {"override_min_courses": 120, "years": {
            "2026": {"high_water_count": 2400}}}})
        stats = dict(discovered=1000, crawled=1000, detail_completed=1000)
        by_site = oracle.evaluate("existing", "2026", "B", site_reported_total=1250, **stats)
        self.assertEqual((by_site.min_expected_courses, by_site.failure_categories), (1125, (UNDER_CRAWL_THRESHOLD,)))
        self.assertEqual(oracle.evaluate("existing", "2026", "B", **stats).min_expected_courses, 2040)
        self.assertEqual(oracle.evaluate("existing", "2027", "B", **stats).min_expected_courses, 120)

    def test_nihon_minimum_tracks_observed_multi_portal_lower_bound(self):
        oracle = CompletenessOracle()
        result = oracle.evaluate(
            "nihon", "2026", "B", discovered=3383, crawled=3383,
            detail_completed=12, bounded_sample=True,
        )
        self.assertGreaterEqual(result.min_expected_courses, 15000)

    def test_unregistered_coverage_and_detail_boundary(self):
        oracle = CompletenessOracle({})
        result = oracle.evaluate("future_university", "2027", "A", discovered=2800,
                                 crawled=2600, detail_completed=2600)
        self.assertEqual(result.min_expected_courses, 2500)
        self.assertEqual(result.failure_categories, (PARTIAL_TIME_BUDGET, DETAIL_INCOMPLETE_RATIO))
        just_complete = oracle.evaluate("future_university", "2027", "B", discovered=1000,
                                        crawled=1000, detail_completed=950)
        self.assertEqual(just_complete.failure_categories, ())
        timed_out = oracle.evaluate("future_university", "2027", "B", discovered=1000,
                                    crawled=1000, detail_completed=1000, timed_out=True)
        self.assertEqual(timed_out.failure_categories, (PARTIAL_TIME_BUDGET,))

    def test_configured_maintenance_overrides_200_failures(self):
        now = lambda: datetime(2026, 12, 5, 21, 30, tzinfo=timezone.utc)  # 06:30 JST
        guard = FailureGuard(target_id="tohokugakuin", now_fn=now)
        guard.record_failure(http_status=200, failure_category=UNDER_CRAWL_THRESHOLD)
        report = guard.to_diagnostic_entry()
        self.assertEqual(report["category"], FAIL_NIGHT_MAINTENANCE)
        self.assertFalse(report["auto_fix_eligible"])
        after = FailureGuard(target_id="tohokugakuin", now_fn=lambda: now() + timedelta(minutes=31))
        after.record_failure(http_status=200, failure_category=PARTIAL_TIME_BUDGET)
        self.assertTrue(after.to_diagnostic_entry()["auto_fix_eligible"])

    def test_http_200_under_threshold_failed_pipeline_and_masked_list(self):
        from crawlers import _base_sync as base
        from lib.crawler_engines import finalize_crawl_result

        stats = {"course_code": "T1", "title": "テスト科目", "raw_syllabus_text": "学習内容の説明。" * 100}
        url = "https://example.ac.jp/list;jsessionid=PRIVATE_SESSION"
        html = ('<input type="hidden" name="__VIEWSTATE" value="PRIVATE_VALUE">'
                '<div>検索結果 4 件</div><p>test@example.com</p>' + ("講義" * 9000))

        def crawl(**_):
            base.observe_list_page(html, url, method="POST", params={"year": "2026", "token": "PRIVATE_TOKEN"})
            return [stats], {"http_status": 200, "final_url": url}

        with tempfile.TemporaryDirectory() as tmp:
            guard = FailureGuard(target_id="test_univ", failed_dom_dir=tmp)
            with (
                patch.object(base, "load_env"),
                patch.object(base, "FailureGuard", return_value=guard),
                patch.object(base, "normalize_and_tag_courses", side_effect=lambda _, __, rows: rows),
                patch.object(base, "finalize_crawl_result",
                             side_effect=lambda res, **kw: finalize_crawl_result(res, **kw,
                                 failed_dom_dir=tmp, retry_json_path=f"{tmp}/retry.json", retry_ps1_path=f"{tmp}/retry.ps1")),
                patch("lib.crawler_engines.log_crawl_health"),
                patch.dict(os.environ, {"KOMANAVI_R2_DIRECT": "0"}),
                redirect_stdout(io.StringIO()),
            ):
                summary = base.run_crawler_pipeline(
                    univ_id="test_univ", engine_name="mock", grade="B", year="2026", mode="full",
                    skip_existing=False, max_faculties=0, max_pages=0, max_details=0, delay=0,
                    dry_run=False, crawl_fn=crawl,
                )
            self.assertEqual((summary["status"], summary["site_reported_total"]), ("failed", 4))
            report = summary["failure_guard"]
            self.assertEqual(report["category"], UNDER_CRAWL_THRESHOLD)
            self.assertTrue(report["auto_fix_eligible"])
            dom = Path(report["failed_dom_path"])
            self.assertEqual(dom.name, "test_univ_LIST.html")
            self.assertLessEqual(dom.stat().st_size, 12 * 1024)
            payload = build_autofix_payload([report])
            self.assertEqual(payload["targets"][0]["samples"][0]["parameters"], {"year": "2026", "token": "[REDACTED]"})
            self.assertNotRegex(dom.read_text(encoding="utf-8") + json.dumps(payload),
                                r"PRIVATE_|test@example\.com")

    def test_published_ratchet_and_no_clobber_on_all_coverage_failures(self):
        r2 = _InMemoryR2()
        with tempfile.TemporaryDirectory() as tmp:
            def publish(size, **kw):
                return publish_r2_university_catalog(
                    "aoyama", "2026", r2_client=r2, lock_path=Path(tmp) / "lock", prune_superseded=False,
                    index_map={str(i): {"record": {"c": str(i)}} for i in range(size)}, **kw,
                )
            publish(500)
            publish(800)
            publish(700)
            meta = fetch_published_count_metadata("2026", r2_client=r2)["aogaku"]
            self.assertEqual((meta["count"], meta["high_water_count"]), (700, 800))
            result = CompletenessOracle({}).evaluate(
                "aoyama", "2026", "A", discovered=700, crawled=700, detail_completed=700,
                existing_r2_count=meta["high_water_count"],
            )
            self.assertEqual(result.min_expected_courses, 680)
            puts = list(r2.put_calls)
            for category in (UNDER_CRAWL_THRESHOLD, PARTIAL_TIME_BUDGET, DETAIL_INCOMPLETE_RATIO):
                self.assertFalse(publish(100, failure_category=category, enriched_count=100)["uploaded"])
            self.assertEqual(r2.put_calls, puts)

    def test_shared_flusher_add_and_private_checkpoint_retry(self):
        r2 = _InMemoryR2()
        flusher = R2DirectChunkFlusher(univ_id="fukuoka", year="2026", r2_client=r2)
        flusher.add({"course_code": "T001", "title": "テスト", "raw_syllabus_text": "試験の評価方法" * 100})
        with patch("lib.r2_direct_store.save_r2_university_index", side_effect=OSError("fixture write failure")):
            with self.assertRaises(OSError):
                flusher.flush()
        self.assertEqual(flusher.total_synced, 0)
        self.assertEqual(flusher.flush()["synced"], 1)
        self.assertEqual(flusher.flush()["synced"], 0)
        self.assertTrue(all(bucket == r2.config.bucket_raw for bucket, _ in r2.put_calls))

    def test_sigterm_checkpoints_tail_and_returns_failed_summary(self):
        import signal
        from crawlers import _base_sync as base

        r2 = _InMemoryR2()
        before = os.environ.get("KOMANAVI_R2_DIRECT")

        def crawl(**_):
            course = {"course_code": "T001", "title": "テスト科目"}
            base.enrich_course_with_detail_text(course, "授業の概要と評価方法。" * 100)
            signal.raise_signal(signal.SIGTERM)
            raise AssertionError("SIGTERM handler did not stop the crawler")

        def private_flusher(**config):
            return R2DirectChunkFlusher(**config, r2_client=r2)

        def protect_catalog(*args, **kwargs):
            return publish_r2_university_catalog(*args, **kwargs, r2_client=r2, prune_superseded=False)

        def resume_crawl(**kwargs):
            self.assertEqual(kwargs["existing_codes"], {"T001"})
            base.observe_list_page("<p>全1件</p>", "https://example.ac.jp/results")
            return [{"course_code": "T001", "title": "テスト科目"}], {"http_status": 200}

        with (
            patch.object(base, "load_env"),
            patch.object(base, "normalize_and_tag_courses", side_effect=lambda _, __, rows: rows),
            patch("lib.r2_direct_store.load_r2_university_index", side_effect=lambda *args: load_r2_university_index(*args, r2_client=r2)),
            patch("lib.r2_direct_store.fetch_published_count_metadata", return_value={}),
            patch("lib.r2_direct_store.R2DirectChunkFlusher", side_effect=private_flusher),
            patch("lib.r2_direct_store.publish_r2_university_catalog", side_effect=protect_catalog),
            patch("lib.crawler_engines.register_retry_queue"),
            patch.object(base, "clear_retry_queue_entry"),
            patch.dict(os.environ, {"KOMANAVI_R2_DIRECT": "1"}),
            redirect_stdout(io.StringIO()),
        ):
            summary = base.run_crawler_pipeline(
                univ_id="fukuoka", engine_name="mock", grade="A", year="2026", mode="full",
                skip_existing=False, max_faculties=0, max_pages=0, max_details=0,
                delay=0, dry_run=False, crawl_fn=crawl,
            )
            self.assertTrue(r2.put_calls)
            self.assertTrue(all(bucket == r2.config.bucket_raw for bucket, _ in r2.put_calls))
            resumed = base.run_crawler_pipeline(
                univ_id="fukuoka", engine_name="mock", grade="A", year="2026", mode="full",
                skip_existing=True, max_faculties=0, max_pages=0, max_details=0, delay=0,
                dry_run=False, crawl_fn=resume_crawl,
            )
        self.assertEqual((summary["status"], summary["synced"]), ("failed", 1))
        self.assertEqual(summary["failure_guard"]["category"], PARTIAL_TIME_BUDGET)
        self.assertTrue(summary["failure_guard"]["auto_fix_eligible"])
        self.assertEqual((resumed["status"], resumed["detail_completed"]), ("ok", 1))
        self.assertEqual(fetch_published_count_metadata("2026", r2_client=r2)["fukuoka"]["count"], 1)
        self.assertEqual(os.environ.get("KOMANAVI_R2_DIRECT"), before)


class _InMemoryR2(R2SigV4Client):
    """Minimal in-memory R2 fake mirroring `_FakeR2` in `r2_direct_store.py`."""

    def __init__(self) -> None:
        super().__init__(
            R2Config(
                account_id="acct",
                access_key_id="ak",
                secret_access_key="sk",
                bucket_raw="komanavi-raw-syllabi",
                bucket_catalog="komanavi-catalog",
            )
        )
        self.store: dict[tuple[str, str], dict] = {}
        self.put_calls: list[tuple[str, str]] = []

    def get_object(self, bucket: str, key: str) -> bytes:
        ent = self.store.get((bucket, key))
        if ent is None:
            raise FileNotFoundError(f"404 NoSuchKey: {bucket}/{key}")
        return ent["body"]

    def get_object_bytes(self, bucket: str, key: str):
        ent = self.store.get((bucket, key))
        return ent["body"] if ent else None

    def put_object(
        self,
        bucket: str,
        key: str,
        body: bytes,
        *,
        content_type: str = "application/octet-stream",
        content_encoding=None,
        cache_control=None,
        metadata=None,
    ) -> None:
        self.put_calls.append((bucket, key))
        self.store[(bucket, key)] = {
            "body": bytes(body),
            "content_type": content_type,
            "content_encoding": content_encoding,
            "cache_control": cache_control,
            "metadata": dict(metadata or {}),
        }

    def list_objects(self, bucket: str, prefix: str = "", max_keys: int = 1000):
        return [
            {"key": k, "size": len(v["body"]), "etag": "e"}
            for (b, k), v in sorted(self.store.items())
            if b == bucket and k.startswith(prefix)
        ]

    def delete_object(self, bucket: str, key: str) -> None:
        self.store.pop((bucket, key), None)


class TestFailureGuard(unittest.TestCase):
    def setUp(self) -> None:
        env_patch = patch.dict(
            os.environ,
            {
                "KOMANAVI_R2_DIRECT": "0",
                "KOMANAVI_BLOCK_SUPABASE_COURSES_WRITE": "0",
                "GITHUB_ACTIONS": "false",
            },
            clear=False,
        )
        env_patch.start()
        self.addCleanup(env_patch.stop)

    def test_1_night_maintenance_jst_0300_and_8_cut(self) -> None:
        """① JST 03:00 점검 문구 응답 → NIGHT_MAINTENANCE + auto_fix_eligible=False + 8건 만에 즉시 차단."""
        jst_0300_utc = datetime(2026, 3, 15, 18, 0, tzinfo=timezone.utc)  # 03:00 JST
        cat, fixable, _ = classify_failure(
            url="https://syllabus.example.ac.jp/list",
            http_status=503,
            body_excerpt="ただいま定期メンテナンス中です。サービス時間外のため停止しております。",
            now_utc=jst_0300_utc,
        )
        self.assertEqual(cat, FAIL_NIGHT_MAINTENANCE)
        self.assertFalse(fixable)

        with tempfile.TemporaryDirectory() as td:
            guard = FailureGuard(
                target_id="meiji",
                step="DETAIL",
                failed_dom_dir=td,
                now_fn=lambda: jst_0300_utc,
            )
            buf = io.StringIO()
            tripped_exc = None
            with redirect_stdout(buf):
                for i in range(1, 15):
                    try:
                        guard.record_failure(
                            url=f"https://syllabus.example.ac.jp/detail?id={i}",
                            http_status=503,
                            body_excerpt="定期メンテナンス中につき休止中",
                        )
                    except CircuitBreakerTripped as exc:
                        tripped_exc = exc
                        break
            self.assertIsNotNone(tripped_exc)
            assert tripped_exc is not None
            self.assertEqual(tripped_exc.category, FAIL_NIGHT_MAINTENANCE)
            self.assertFalse(tripped_exc.auto_fix_eligible)
            self.assertEqual(tripped_exc.failed, 8)
            self.assertIn("[CIRCUIT_BREAKER] target=meiji step=DETAIL category=NIGHT_MAINTENANCE fixable=false", buf.getvalue())
            self.assertEqual(len(tripped_exc.report["samples"]), 5)

    def test_2_http_403_waf_geo_blocked_and_8_cut(self) -> None:
        """② HTTP 403 WAF 응답 → GEO_OR_WAF_BLOCKED + auto_fix_eligible=False + 8건 만에 즉시 차단."""
        daytime_utc = datetime(2026, 3, 15, 4, 0, tzinfo=timezone.utc)  # 13:00 JST
        cat, fixable, _ = classify_failure(
            url="https://syllabus.waseda.jp/detail",
            http_status=403,
            headers={"Server": "cloudflare", "cf-mitigated": "challenge"},
            body_excerpt="<html><title>Attention Required! | Cloudflare</title><body>Access Denied (海外からのアクセス制限)</body></html>",
            now_utc=daytime_utc,
        )
        self.assertEqual(cat, FAIL_GEO_OR_WAF_BLOCKED)
        self.assertFalse(fixable)

        with tempfile.TemporaryDirectory() as td:
            guard = FailureGuard(
                target_id="waseda",
                step="DETAIL",
                failed_dom_dir=td,
                now_fn=lambda: daytime_utc,
            )
            tripped_exc = None
            with redirect_stdout(io.StringIO()):
                for i in range(1, 12):
                    try:
                        guard.record_failure(
                            url=f"https://syllabus.waseda.jp/detail/{i}",
                            http_status=403,
                            headers={"cf-mitigated": "challenge"},
                            body_excerpt="Access Denied - Cloudflare WAF",
                        )
                    except CircuitBreakerTripped as exc:
                        tripped_exc = exc
                        break
            self.assertIsNotNone(tripped_exc)
            assert tripped_exc is not None
            self.assertEqual(tripped_exc.category, FAIL_GEO_OR_WAF_BLOCKED)
            self.assertFalse(tripped_exc.auto_fix_eligible)
            self.assertEqual(tripped_exc.failed, 8)

    def test_3_http_200_empty_parse_30_cut_and_12kb_failed_dom(self) -> None:
        """③ HTTP 200 빈 파싱 반복 → DOM_OR_PARSER_ZERO + auto_fix_eligible=True + 30건 만에 차단 + failed_dom 저장."""
        daytime_utc = datetime(2026, 3, 15, 5, 0, tzinfo=timezone.utc)  # 14:00 JST
        sample_html = (
            "<html><head><style>.x{color:red}</style><script>const secret='tok';</script></head>"
            "<body><svg><path d='M0 0'/></svg>"
            "<div class='empty-syllabus'>講義情報が存在しません token=my_secret_val Bearer eyJhbGciOiJIUzI1NiJ9.abcdefghij.klmnop</div>"
            + ("<div>padding_block</div>\n" * 900)
            + "</body></html>"
        )

        with tempfile.TemporaryDirectory() as td:
            guard = FailureGuard(
                target_id="aoyama",
                step="DETAIL",
                failed_dom_dir=td,
                now_fn=lambda: daytime_utc,
            )
            tripped_exc = None
            with redirect_stdout(io.StringIO()):
                for i in range(1, 35):
                    try:
                        guard.record_failure(
                            url=f"https://syllabus.aoyama.ac.jp/course/{i}",
                            http_status=200,
                            final_url=f"https://syllabus.aoyama.ac.jp/course/{i}",
                            content_type="text/html; charset=utf-8",
                            body_excerpt="講義情報が存在しません",
                            raw_html=sample_html,
                            empty_parse=True,
                        )
                    except CircuitBreakerTripped as exc:
                        tripped_exc = exc
                        break

            self.assertIsNotNone(tripped_exc)
            assert tripped_exc is not None
            self.assertEqual(tripped_exc.category, FAIL_DOM_OR_PARSER_ZERO)
            self.assertTrue(tripped_exc.auto_fix_eligible)
            self.assertEqual(tripped_exc.failed, 30)
            dom_path = tripped_exc.report.get("failed_dom_path")
            self.assertIsNotNone(dom_path)
            assert dom_path is not None
            self.assertTrue(os.path.exists(dom_path))
            self.assertTrue(dom_path.endswith("aoyama_DETAIL.html"))
            dom_bytes = Path(dom_path).read_bytes()
            self.assertLessEqual(len(dom_bytes), 12 * 1024)
            dom_text = dom_bytes.decode("utf-8")
            self.assertNotIn("<script", dom_text.lower())
            self.assertNotIn("<style", dom_text.lower())
            self.assertNotIn("<svg", dom_text.lower())
            self.assertNotIn("my_secret_val", dom_text)
            self.assertNotIn("eyJhbGci", dom_text)

    def test_3b_enrich_courses_http_integration_trips_on_empty_200(self) -> None:
        """Verify `_base_sync.enrich_courses_http` routes empty HTTP 200 through FailureGuard without swallowing errors."""
        import crawlers._base_sync as base  # type: ignore

        class _FakeEngine:
            def fetch(self, url: str):
                return 200, url, "<html><body>空ページ</body></html>", "utf-8"

        fake_courses = [
            {"university_id": "utokyo", "course_code": f"C{i:03d}", "syllabus_url": f"https://catalog.he.u-tokyo.ac.jp/{i}"}
            for i in range(35)
        ]
        guard = FailureGuard(
            target_id="utokyo",
            step="DETAIL",
            failed_dom_dir=tempfile.mkdtemp(),
            now_fn=lambda: datetime(2026, 3, 15, 5, 0, tzinfo=timezone.utc),
        )
        with self.assertRaises(CircuitBreakerTripped) as ctx:
            with redirect_stdout(io.StringIO()):
                base.enrich_courses_http(_FakeEngine(), fake_courses, delay_sec=0.0, guard=guard)  # type: ignore[arg-type]
        self.assertEqual(ctx.exception.category, FAIL_DOM_OR_PARSER_ZERO)
        self.assertEqual(ctx.exception.failed, 30)

    def test_4_r2_no_clobber_preserves_existing_snapshot_on_breaker_and_env_blocks(self) -> None:
        """④ 서킷 브레이커 발동 및 점검/WAF/0건 상태 시 기존 R2 정상 스냅샷 미덮어쓰기(No-Clobber) 검증."""
        r2 = _InMemoryR2()
        lk = Path(tempfile.mkdtemp()) / "manifest.lock"
        good_index = {
            f"C{i:03d}": {
                "syllabus_hash": f"h{i}",
                "raw_r2_key": f"raw/2026/meiji/C{i:03d}.json.gz",
                "record": {"c": f"C{i:03d}", "t": f"Course {i}"},
            }
            for i in range(10)
        }
        pub_ok = publish_r2_university_catalog(
            "meiji",
            "2026",
            index_map=good_index,
            r2_client=r2,
            lock_path=lk,
            now_jst=datetime(2026, 3, 15, 12, 0, tzinfo=timezone(timedelta(hours=9))),
        )
        self.assertTrue(pub_ok["uploaded"])
        self.assertEqual(pub_ok["count"], 10)
        puts_before = len(r2.put_calls)

        # Case A: CircuitBreakerTripped with 0 enriched -> blocked
        res_zero = publish_r2_university_catalog(
            "meiji",
            "2026",
            index_map={"C000": good_index["C000"]},
            r2_client=r2,
            lock_path=lk,
            aborted_by_breaker=True,
            failure_category=FAIL_DOM_OR_PARSER_ZERO,
            enriched_count=0,
        )
        self.assertFalse(res_zero["uploaded"])
        self.assertTrue(res_zero.get("blocked_no_clobber"))
        self.assertTrue(res_zero.get("preserved_existing"))
        self.assertEqual(res_zero["count"], 10)

        # Case B: NIGHT_MAINTENANCE -> blocked regardless
        res_maint = publish_r2_university_catalog(
            "meiji",
            "2026",
            index_map=good_index,
            r2_client=r2,
            lock_path=lk,
            aborted_by_breaker=True,
            failure_category=FAIL_NIGHT_MAINTENANCE,
            enriched_count=3,
        )
        self.assertFalse(res_maint["uploaded"])
        self.assertTrue(res_maint.get("preserved_existing"))

        # Case C: GEO_OR_WAF_BLOCKED -> blocked regardless
        res_geo = publish_r2_university_catalog(
            "meiji",
            "2026",
            index_map=good_index,
            r2_client=r2,
            lock_path=lk,
            aborted_by_breaker=True,
            failure_category=FAIL_GEO_OR_WAF_BLOCKED,
            enriched_count=3,
        )
        self.assertFalse(res_geo["uploaded"])
        self.assertTrue(res_geo.get("preserved_existing"))

        # Verify zero R2 PUT calls occurred during all 3 blocked publishes & manifest remains untouched!
        self.assertEqual(len(r2.put_calls), puts_before)
        manifest_raw = r2.get_object_bytes("komanavi-catalog", "catalog/2026/manifest.json")
        self.assertIsNotNone(manifest_raw)
        man = json.loads(manifest_raw.decode("utf-8"))
        self.assertEqual(man["universities"]["meiji"]["count"], 10)
        self.assertEqual(man["universities"]["meiji"]["file"], pub_ok["file"])

    def test_5_autofix_payload_outputs_and_secret_masking(self) -> None:
        """⑤ ANTIGRAVITY AUTO-FIX PAYLOAD JSON 생성(stdout + 파일 + Step Summary) 및 민감정보 마스킹 검증."""
        raw_secret_token = "super_secret_bearer_token_999"
        raw_jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.signaturepart123"
        raw_cookie = "JSESSIONID=ABCD1234EFGH5678; session_id=SECRET99"
        raw_proxy = "http://jpuser:p4ssw0rd@proxy.example.jp:3128"

        masked = mask_sensitive_text(
            f"Bearer {raw_secret_token} | {raw_jwt} | Cookie: {raw_cookie} | {raw_proxy} | admin@example.ac.jp | 03-1234-5678"
        )
        for leak in (raw_secret_token, raw_jwt, "ABCD1234EFGH5678", "SECRET99", "p4ssw0rd", "admin@example.ac.jp", "03-1234-5678"):
            self.assertNotIn(leak, masked)

        entries = [
            {
                "target_id": "hosei",
                "step": "DETAIL",
                "category": FAIL_DOM_OR_PARSER_ZERO,
                "auto_fix_eligible": True,
                "counts": {"attempted": 30, "succeeded": 0, "failed": 30},
                "failed_dom_path": "data/failed_dom/hosei_DETAIL.html",
                "samples": [
                    {
                        "url": f"https://syllabus.hosei.ac.jp/detail?token={raw_secret_token}&code=A100",
                        "method": "GET",
                        "http_status": 200,
                        "final_url": f"https://syllabus.hosei.ac.jp/login?jsessionid=SECRET_JSESS",
                        "content_type": "text/html",
                        "elapsed_ms": 120.5,
                        "exception_type": "",
                        "exception_msg": f"Authorization: Bearer {raw_secret_token}",
                        "category": FAIL_DOM_OR_PARSER_ZERO,
                        "body_excerpt_200": f"Cookie={raw_cookie} contact=test@hosei.ac.jp",
                    }
                ],
            }
        ]

        with tempfile.TemporaryDirectory() as td:
            diag_dir = os.path.join(td, "diagnostics")
            summary_md = os.path.join(td, "step_summary.md")
            out_buf = io.StringIO()
            with redirect_stdout(out_buf):
                emitted = emit_autofix_outputs(
                    entries,
                    shard_or_run="lpt-0-of-8",
                    diagnostics_dir=diag_dir,
                    step_summary_path=summary_md,
                    emit_stdout=True,
                )
            self.assertIsNotNone(emitted)
            assert emitted is not None

            stdout_str = out_buf.getvalue()
            self.assertIn("=== ANTIGRAVITY AUTO-FIX PAYLOAD START ===", stdout_str)
            self.assertIn("=== ANTIGRAVITY AUTO-FIX PAYLOAD END ===", stdout_str)

            json_path = emitted["json_path"]
            self.assertTrue(os.path.exists(json_path))
            self.assertTrue(os.path.exists(summary_md))

            raw_json = Path(json_path).read_text(encoding="utf-8")
            raw_md = Path(summary_md).read_text(encoding="utf-8")
            for blob in (stdout_str, raw_json, raw_md):
                self.assertNotIn(raw_secret_token, blob)
                self.assertNotIn("SECRET_JSESS", blob)
                self.assertNotIn("ABCD1234EFGH5678", blob)
                self.assertNotIn("test@hosei.ac.jp", blob)

            parsed = json.loads(raw_json)
            t0 = parsed["targets"][0]
            self.assertEqual(t0["target_id"], "hosei")
            self.assertEqual(t0["crawler_file"], "scripts/crawlers/hosei_sync.py")
            self.assertEqual(t0["step"], "DETAIL")
            self.assertEqual(t0["category"], FAIL_DOM_OR_PARSER_ZERO)
            self.assertTrue(t0["auto_fix_eligible"])
            self.assertEqual(t0["counts"], {"attempted": 30, "succeeded": 0, "failed": 30})
            self.assertEqual(t0["failed_dom_path"], "data/failed_dom/hosei_DETAIL.html")
            self.assertIn("--univ hosei --dry-run --max-pages 1", t0["repro_cmd"])
            self.assertIn("| `hosei` | `DETAIL` | `DOM_OR_PARSER_ZERO` | YES (`auto_fix`) | 0 / 30 |", raw_md)
            self.assertIn("<details>", raw_md)

    def test_6_additional_categories_rate_limit_backoff_and_ratio_breaker(self) -> None:
        """Verify all 8 categories, 429 backoff (5s -> 15s -> 15x trip), and <5% @ 60+ trip."""
        day_utc = datetime(2026, 3, 15, 5, 0, tzinfo=timezone.utc)
        self.assertEqual(
            classify_failure(http_status=401, final_url="https://x.ac.jp/login", now_utc=day_utc)[0],
            FAIL_SESSION_OR_AUTH_EXPIRED,
        )
        self.assertEqual(
            classify_failure(http_status=404, now_utc=day_utc)[0],
            FAIL_URL_OR_PARAM_ERROR,
        )
        self.assertEqual(
            classify_failure(http_status=502, now_utc=day_utc)[0],
            FAIL_UPSTREAM_5XX_TRANSIENT,
        )
        self.assertEqual(
            classify_failure(exception=KeyError("course_code"), now_utc=day_utc)[0],
            FAIL_RUNTIME_CODE_ERROR,
        )
        cat_ua, fixable_ua, _ = classify_failure(
            url="https://syllabus.doshisha.ac.jp/",
            http_status=403,
            headers={"Server": "Apache"},
            body_excerpt="<html><body><h1>403 Forbidden</h1></body></html>",
            now_utc=day_utc,
            target_id="doshisha",
        )
        self.assertEqual(cat_ua, FAIL_WAF_UA_OR_HEADER_BLOCKED)
        self.assertTrue(fixable_ua)

        # 429 exponential backoff (5s -> 15s) then trip at 15 consecutive
        sleeps: list[float] = []
        g429 = FailureGuard(
            target_id="chuo",
            step="DETAIL",
            now_fn=lambda: day_utc,
            sleep_fn=sleeps.append,
        )
        with redirect_stdout(io.StringIO()):
            with self.assertRaises(CircuitBreakerTripped) as ctx429:
                for _ in range(20):
                    g429.record_failure(url="https://chuo.ac.jp/d", http_status=429)
        self.assertEqual(ctx429.exception.category, FAIL_RATE_LIMIT_429)
        self.assertEqual(ctx429.exception.failed, 15)
        self.assertEqual(sleeps, [5.0, 15.0])

        # <5% success ratio when attempted >= 60 (e.g., 2 successes + 58 failures -> 2/60 = 3.33% < 5%)
        g_ratio = FailureGuard(target_id="sophia", step="DETAIL", now_fn=lambda: day_utc)
        with redirect_stdout(io.StringIO()):
            with self.assertRaises(CircuitBreakerTripped) as ctx_ratio:
                g_ratio.record_success()
                g_ratio.record_success()
                for idx in range(60):
                    # Reset streak cleanly once halfway so 30-consecutive doesn't trigger before 60 attempts
                    if idx == 29:
                        # 2 successes at 1..2 + 1 success at 32 -> total 3/62 = 4.8% < 5%
                        g_ratio.record_success()
                        continue
                    g_ratio.record_failure(
                        url=f"https://sophia.ac.jp/d/{idx}",
                        http_status=200,
                        empty_parse=True,
                    )
        self.assertGreaterEqual(ctx_ratio.exception.attempted, 60)
        self.assertIn("low_success_ratio", ctx_ratio.exception.reason)

    def test_7_self_healer_payload_triage_and_skill_setup(self) -> None:
        """Verify `komanavi_v12_self_healer.triage_autofix_payload` & Antigravity skill/rule files."""
        import komanavi_v12_self_healer as healer  # type: ignore

        payload = {
            "targets": [
                {"target_id": "meiji", "category": FAIL_NIGHT_MAINTENANCE, "auto_fix_eligible": False},
                {"target_id": "waseda", "category": FAIL_GEO_OR_WAF_BLOCKED, "auto_fix_eligible": False},
                {"target_id": "hosei", "category": FAIL_DOM_OR_PARSER_ZERO, "auto_fix_eligible": True},
            ]
        }
        fixable, hold = healer.triage_autofix_payload(payload)
        self.assertEqual([x["target_id"] for x in fixable], ["hosei"])
        self.assertEqual([x["target_id"] for x in hold], ["meiji", "waseda"])

        skill_md = REPO_ROOT / ".agents" / "skills" / "crawler-autofix" / "SKILL.md"
        agents_md = REPO_ROOT / "scripts" / "AGENTS.md"
        self.assertTrue(skill_md.exists())
        self.assertTrue(agents_md.exists())
        skill_txt = skill_md.read_text(encoding="utf-8")
        self.assertIn("auto_fix_eligible", skill_txt)
        self.assertIn("gh run list --workflow komanavi_v2_55univ_factory.yml", skill_txt)
        self.assertIn("gh run download", skill_txt)

    def test_8_auto_heal_whitelist_rollback_and_workflow_gate(self) -> None:
        """Verify path whitelist enforcement, auto_fix_eligible=false hold, gate rollback, and workflow auto_heal_pr gate."""
        import komanavi_v12_self_healer as healer  # type: ignore

        self.assertTrue(healer.is_allowed_patch_path("scripts/crawlers/hosei_sync.py"))
        self.assertTrue(healer.is_allowed_patch_path("scripts/lib/crawler_engines.py"))
        self.assertFalse(healer.is_allowed_patch_path("src/app/page.tsx"))
        self.assertFalse(healer.is_allowed_patch_path("workers/r2-catalog/worker.ts"))
        self.assertFalse(healer.is_allowed_patch_path(".github/workflows/v12_autonomous_ops.yml"))
        self.assertFalse(healer.is_allowed_patch_path("../outside.py"))

        with tempfile.TemporaryDirectory() as td:
            sim_repo = Path(td)
            (sim_repo / "scripts" / "crawlers").mkdir(parents=True)
            crawler_file = sim_repo / "scripts" / "crawlers" / "hosei_sync.py"
            orig_code = "def parse_list_page(html, year):\n    return []\n"
            crawler_file.write_text(orig_code, encoding="utf-8")

            merged_p = sim_repo / "merged.json"
            merged_p.write_text(
                json.dumps(
                    {
                        "targets": [
                            {"target_id": "meiji", "category": FAIL_NIGHT_MAINTENANCE, "auto_fix_eligible": False, "step": "DETAIL"},
                            {"target_id": "bad", "category": FAIL_DOM_OR_PARSER_ZERO, "auto_fix_eligible": True, "crawler_file": "src/bad.ts", "step": "LIST"},
                            {"target_id": "hosei", "category": FAIL_DOM_OR_PARSER_ZERO, "auto_fix_eligible": True, "crawler_file": "scripts/crawlers/hosei_sync.py", "step": "LIST", "repro_cmd": "python scripts/komanavi_launcher.py --univ hosei --dry-run --max-pages 1"},
                        ]
                    }
                ),
                encoding="utf-8",
            )
            rb_calls: list[list[str]] = []

            def _sim_rollback(paths: list[str]) -> None:
                rb_calls.append(list(paths))
                for p in paths:
                    (sim_repo / p).write_text(orig_code, encoding="utf-8")

            res = healer.apply_verified_autofix_payload(
                merged_p,
                max_targets=5,
                repo_root=sim_repo,
                ledger_path=sim_repo / "ledger.json",
                patch_synthesizer=lambda _uid, src, _dom, _item: src + "# temp\n",
                gate_runner=lambda _paths, _uid, _repro: (False, "smoke_failed"),
                rollback_fn=_sim_rollback,
            )
            statuses = {r["university_id"]: r["status"] for r in res["results"]}
            self.assertEqual(statuses["meiji"], f"HOLD_ENV_EXTERNAL:{FAIL_NIGHT_MAINTENANCE}")
            self.assertEqual(statuses["bad"], "REJECTED_PATH_WHITELIST")
            self.assertEqual(statuses["hosei"], "ROLLED_BACK_GATE_FAILED")
            self.assertEqual(rb_calls, [["scripts/crawlers/hosei_sync.py"]])
            self.assertEqual(crawler_file.read_text(encoding="utf-8"), orig_code)

        wf_txt = (REPO_ROOT / ".github" / "workflows" / "komanavi_v2_55univ_factory.yml").read_text(encoding="utf-8")
        self.assertIn("has_eligible_fixes", wf_txt)
        self.assertIn("eligible_count", wf_txt)
        self.assertIn("merged-autofix-payload", wf_txt)
        self.assertIn("auto_heal_tier1_api:", wf_txt)
        self.assertIn("pull-requests: write", wf_txt)
        self.assertIn("autofix/v2-55univ-heal", wf_txt)
        self.assertIn("escalate_to_antigravity:", wf_txt)
        self.assertIn("issues: write", wf_txt)
        self.assertNotIn("track_b_jp_tokyo", wf_txt)

    def test_factory_hand_off_only_unresolved_eligible_targets(self) -> None:
        import komanavi_v2_factory as factory

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shard = root / "v2-crawl-a-0"
            (shard / "failed_dom").mkdir(parents=True)
            (shard / "failed_dom" / "seikei_LIST.html").write_text(
                "<meta name='csrf-token' content='PRIVATE_FORM'><p>fixture</p>", encoding="utf-8",
            )
            factory.write_json(shard / "v2_shard_a_0.json", {
                "year": "2026", "universities": {"seikei": {"status": "BROKEN"}, "keio": {"status": "HEALTHY"}},
            })
            factory.write_json(shard / "autofix_payload_a.json", {"targets": [
                {"target_id": "seikei", "category": UNDER_CRAWL_THRESHOLD, "auto_fix_eligible": True,
                 "crawler_file": "src/app/page.tsx", "repro_cmd": "python -c bogus --dry-run",
                 "failed_dom_path": "/old/runner/data/failed_dom/seikei_LIST.html"},
                {"target_id": "seikei", "category": PARTIAL_TIME_BUDGET, "auto_fix_eligible": True},
                {"target_id": "meiji", "category": FAIL_NIGHT_MAINTENANCE, "auto_fix_eligible": True},
                {"target_id": "keio", "category": UNDER_CRAWL_THRESHOLD, "auto_fix_eligible": True},
            ]})
            with patch.object(factory, "DOM_ROOT", root / "assembled"):
                results, merged = factory.collect_artifacts(root, "2026", {"seikei", "meiji"})
            self.assertEqual(set(results), {"seikei"})
            self.assertEqual(merged["eligible_count"], 1)
            targets = {item["target_id"]: item for item in merged["targets"]}
            self.assertFalse(targets["meiji"]["auto_fix_eligible"])
            selected = targets["seikei"]
            self.assertEqual(selected["category"], UNDER_CRAWL_THRESHOLD)
            self.assertEqual(selected["crawler_file"], "scripts/lib/public_catalogs.py")
            self.assertIn("--univ seikei --year 2026 --dry-run --max-pages 1", selected["repro_cmd"])
            self.assertNotIn("PRIVATE_FORM", Path(selected["failed_dom_path"]).read_text(encoding="utf-8"))
            self.assertEqual(factory.unresolved_payload(merged, {})["eligible_count"], 1)
            self.assertFalse(factory.unresolved_payload(merged, {"results": [
                {"university_id": "seikei", "status": "VERIFIED_PATCH_APPLIED"},
            ]})["has_eligible_fixes"])

    def test_repro_requires_healthy_details(self) -> None:
        from komanavi_v12_self_healer import _repro_has_verified_details

        verified = {"status": "ok", "crawled": 3, "avg_detail_chars": 337, "detail_completed": 2}
        self.assertTrue(_repro_has_verified_details(verified))
        self.assertFalse(_repro_has_verified_details({**verified, "status": "failed"}))
        self.assertFalse(_repro_has_verified_details({**verified, "detail_completed": 0}))
        self.assertFalse(_repro_has_verified_details({**verified, "crawled": 0}))

    def test_auto_relay_partial_time_budget_suppression_and_final_escalation(self) -> None:
        import komanavi_v2_factory as factory

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shard = root / "v2-crawl-a-0"
            shard.mkdir(parents=True)
            factory.write_json(shard / "v2_shard_a_0.json", {
                "year": "2026",
                "universities": {
                    "chiba": {"status": "BROKEN", "category": PARTIAL_TIME_BUDGET},
                    "doshisha": {"status": "HEALTHY"},
                },
            })
            factory.write_json(shard / "autofix_payload_a.json", {"targets": [
                {"target_id": "chiba", "category": PARTIAL_TIME_BUDGET, "auto_fix_eligible": True},
            ]})
            with patch.object(factory, "DOM_ROOT", root / "assembled"):
                res0, merged0 = factory.collect_artifacts(root, "2026", {"chiba", "doshisha"}, relay_depth=0)
                partial_ids = factory.extract_partial_univs(res0, merged0, {"chiba", "doshisha"})
                _, merged4 = factory.collect_artifacts(root, "2026", {"chiba", "doshisha"}, relay_depth=4)
            self.assertEqual(partial_ids, ["chiba"])
            self.assertFalse(merged0["has_eligible_fixes"])
            self.assertEqual(merged0["eligible_count"], 0)
            self.assertTrue(merged4["has_eligible_fixes"])
            self.assertEqual(merged4["eligible_count"], 1)

    def test_enrich_courses_http_parallel_workers4_and_fork_support(self) -> None:
        import threading
        from crawlers import _base_sync as base

        class _ForkableEngine:
            instances: list[int] = []

            def __init__(self) -> None:
                self.tid = threading.get_ident()
                _ForkableEngine.instances.append(self.tid)

            def fork(self):
                return _ForkableEngine()

            def fetch(self, url: str):
                text = "授業概要：マクロ経済学の基礎理論と金融政策を分析する。成績評価は定期試験80%、小テスト20%。" * 6
                return 200, url, f"<html><body>{text}</body></html>", "utf-8"

        guard = FailureGuard(target_id="utokyo", step="DETAIL")
        courses = [
            {"course_code": f"U-{i}", "title": f"Test {i}", "syllabus_url": f"https://example.edu/s/{i}"}
            for i in range(8)
        ]
        enriched = base.enrich_courses_http(
            _ForkableEngine(),
            courses,
            delay_sec=0.0,
            guard=guard,
        )
        self.assertEqual(enriched, 8)
        self.assertEqual(len(guard.detail_codes), 8)
        self.assertGreaterEqual(len(_ForkableEngine.instances), 2)

    def test_slow_crawl_bottleneck_gate_and_autofix_payload_and_post_maint_relay(self) -> None:
        from crawlers import _base_sync as base
        import komanavi_v2_factory as factory

        oracle = CompletenessOracle({})
        # 1) >=20 details AND avg > 1.5s/detail triggers SLOW_CRAWL_BOTTLENECK even when bounded_sample=False/100% covered
        slow = oracle.evaluate(
            "slow_u", "2026", "B",
            discovered=1200, crawled=1200, detail_completed=1200,
            fetched_details=25, detail_elapsed_sec=50.0,
        )
        self.assertIn(SLOW_CRAWL_BOTTLENECK, slow.failure_categories)
        self.assertEqual(slow.per_detail_sec, 2.0)
        self.assertEqual(slow.estimated_full_min, 40.0)

        # 2) <=1.5s/detail but estimated full crawl > 60 min (e.g. 1.0s * 4000 = 66.7 min) triggers SLOW_CRAWL_BOTTLENECK
        over_60m = oracle.evaluate(
            "big_u", "2026", "A",
            discovered=4000, crawled=4000, detail_completed=4000,
            fetched_details=30, detail_elapsed_sec=30.0,
        )
        self.assertIn(SLOW_CRAWL_BOTTLENECK, over_60m.failure_categories)
        self.assertEqual(over_60m.per_detail_sec, 1.0)
        self.assertEqual(over_60m.estimated_full_min, 66.7)

        smoke = oracle.evaluate(
            "big_u", "2026", "A", discovered=26, crawled=26, detail_completed=12,
            site_reported_total=6000, bounded_sample=True, fetched_details=12, detail_elapsed_sec=24.0,
        )
        self.assertEqual(smoke.per_detail_sec, 2.0)
        self.assertEqual(smoke.estimated_full_min, 200.0)
        self.assertEqual(smoke.failure_categories, ())

        # 3) Fast crawl (<1.5s/detail and <=60 min) passes cleanly
        fast = oracle.evaluate(
            "fast_u", "2026", "A",
            discovered=4000, crawled=4000, detail_completed=4000,
            fetched_details=30, detail_elapsed_sec=6.0,
        )
        self.assertEqual(fast.failure_categories, ())

        # 4) Pipeline integration saves _LIST.html and marks SLOW_CRAWL_BOTTLENECK auto_fix_eligible=True
        def slow_crawl(**_):
            base.observe_list_page("<form><input name='page' value='1'/>全30件</form>", "https://example.ac.jp/list")
            courses = []
            for idx in range(30):
                c = {"course_code": f"S-{idx:02d}", "title": f"高速化検証科目 {idx}"}
                base.enrich_course_with_detail_text(c, "シラバス概要：演習とレポート評価100%。" * 20)
                courses.append(c)
            base.record_detail_elapsed(time.monotonic() - 60.0)
            return courses, {"http_status": 200, "final_url": "https://example.ac.jp/list"}

        with (
            tempfile.TemporaryDirectory() as td,
            patch.object(base, "load_env"),
            patch.object(base, "normalize_and_tag_courses", side_effect=lambda _, __, rows: rows),
            patch("lib.failure_guard.DEFAULT_FAILED_DOM_DIR", td),
            patch("lib.crawler_engines.register_retry_queue"),
            patch.object(base, "clear_retry_queue_entry"),
            patch.object(base, "log_crawl_health"),
            redirect_stdout(io.StringIO()),
        ):
            summary = base.run_crawler_pipeline(
                univ_id="ryukoku", engine_name="playwright", grade="B", year="2026", mode="full",
                skip_existing=False, max_faculties=0, max_pages=0, max_details=0,
                delay=0, dry_run=False, crawl_fn=slow_crawl,
            )
        self.assertEqual(summary["status"], "failed")
        self.assertEqual(summary["failure_guard"]["category"], SLOW_CRAWL_BOTTLENECK)
        self.assertTrue(summary["failure_guard"]["auto_fix_eligible"])
        self.assertTrue(str(summary["failure_guard"].get("failed_dom_path") or "").endswith("ryukoku_LIST.html"))
        payload = build_autofix_payload([summary["failure_guard"]], shard_or_run="slow-test")
        cov = payload["targets"][0]["coverage"]
        self.assertGreater(cov["per_detail_sec"], 1.5)
        self.assertIn("estimated_full_min", cov)

        # 5) Post-maintenance relay: tohokugakuin inside (03:00 JST) vs outside (09:30 JST) 02:00-07:00 window
        maint_res = {"tohokugakuin": {"status": "NIGHT_MAINTENANCE"}}
        in_maint_utc = datetime(2026, 12, 5, 18, 0, tzinfo=timezone.utc)  # 03:00 JST
        post_maint_utc = datetime(2026, 12, 6, 0, 30, tzinfo=timezone.utc)  # 09:30 JST
        self.assertEqual(factory.extract_partial_univs(maint_res, {}, {"tohokugakuin"}, now_utc=in_maint_utc), [])
        self.assertEqual(factory.extract_partial_univs(maint_res, {}, {"tohokugakuin"}, now_utc=post_maint_utc), ["tohokugakuin"])

    def test_raw_present_backfill_seikei_initial_5xx_and_reconcile(self) -> None:
        from lib.r2_direct_store import (
            extract_raw_present_codes,
            reconcile_catalog_from_raw_indexes,
            save_r2_university_index,
        )

        # 1) Catalog-seeded entry with empty hash is NOT considered raw-present
        idx = {
            "C1": {"syllabus_hash": "", "raw_present": False, "record": {"code": "C1"}},
            "C2": {"syllabus_hash": "abc123", "raw_present": True, "record": {"code": "C2"}},
        }
        self.assertEqual(extract_raw_present_codes(idx), {"C2"})

        # 2) Initial UPSTREAM_5XX_TRANSIENT with 99.87% completion & prev_cnt=0 publishes safely (seikei case)
        r2 = _InMemoryR2()
        seikei_idx = {
            f"SK{i}": {"syllabus_hash": f"h{i}", "raw_present": True, "record": {"code": f"SK{i}", "title": f"T{i}"}}
            for i in range(10)
        }
        pub = publish_r2_university_catalog(
            "seikei", "2026", index_map=seikei_idx, r2_client=r2,
            failure_category="UPSTREAM_5XX_TRANSIENT", enriched_count=10, completion_ratio=0.9987,
        )
        self.assertFalse(pub.get("blocked_no_clobber", False))
        self.assertEqual(pub["count"], 10)

        # Still blocks if prev_cnt > 0 or completion_ratio < 0.95
        pub_blocked = publish_r2_university_catalog(
            "seikei", "2026", index_map=seikei_idx, r2_client=r2,
            failure_category="UPSTREAM_5XX_TRANSIENT", enriched_count=10, completion_ratio=0.9987,
        )
        self.assertTrue(pub_blocked.get("blocked_no_clobber"))

        # 3) Raw-only index (gakushuin case) is promoted into catalog & manifest by reconcile_catalog_from_raw_indexes
        gaku_idx = {
            f"GK{i}": {"syllabus_hash": f"g{i}", "raw_present": True, "record": {"code": f"GK{i}", "title": f"G{i}"}}
            for i in range(5)
        }
        save_r2_university_index("gakushuin", "2026", gaku_idx, r2_client=r2)
        rec_out = reconcile_catalog_from_raw_indexes("2026", univ_ids=["gakushuin"], r2_client=r2)
        self.assertIn("gakushuin", rec_out["promoted"])
        self.assertEqual(rec_out["promoted"]["gakushuin"]["new_count"], 5)

    def test_r2_preflight_rejects_equal_counts_with_different_course_codes(self) -> None:
        from komanavi_v2_factory import tsukuba_snapshot_count
        from lib.r2_direct_store import fetch_r2_entry_fingerprint, save_r2_preflight_state, save_r2_university_index

        r2 = _InMemoryR2()
        index = {f"C{i}": {"syllabus_hash": "hash", "record": {"code": f"C{i}"}} for i in range(600)}
        publish_r2_university_catalog("seikei", "2027", index_map=index, r2_client=r2)
        save_r2_preflight_state("seikei", "2027", entry_fingerprint="fp", r2_client=r2)
        mismatched = {**index, "UNPUBLISHED": {"syllabus_hash": "hash"}}
        del mismatched["C0"]
        save_r2_university_index("seikei", "2027", mismatched, r2_client=r2)
        self.assertIsNone(fetch_r2_entry_fingerprint("seikei", "2027", r2_client=r2))

        save_r2_university_index("seikei", "2027", index, r2_client=r2)
        self.assertEqual(fetch_r2_entry_fingerprint("seikei", "2027", r2_client=r2), "fp")

        kdb_index = {**index, **{f"C{i}": {"syllabus_hash": "hash", "record": {"code": f"C{i}"}}
                                for i in range(600, 13491)}}
        publish_r2_university_catalog("tsukuba", "2026", index_map=kdb_index, r2_client=r2)
        save_r2_university_index("tsukuba", "2026", {"C0": kdb_index["C0"]}, r2_client=r2)
        self.assertEqual(tsukuba_snapshot_count("2026", client=r2), 0)
        save_r2_university_index("tsukuba", "2026", kdb_index, r2_client=r2)
        self.assertEqual(tsukuba_snapshot_count("2026", client=r2), 13491)

    def test_diag_geo_preservation_override_min_and_incremental_backfill(self) -> None:
        from crawlers import _base_sync as base
        from crawlers import meiji_sync

        # 1) Empty crawl with explicit diag failure_category=FAIL_GEO_OR_WAF_BLOCKED must NOT be overwritten by UNDER_CRAWL_THRESHOLD
        def geo_blocked_crawl(**_):
            return [], {
                "http_status": 403,
                "final_url": "https://duet.doshisha.ac.jp/kokai/html/fi/fi020/FI02001G.html",
                "body_snippet": "403 Forbidden",
                "failure_category": FAIL_GEO_OR_WAF_BLOCKED,
            }

        with (
            tempfile.TemporaryDirectory() as td,
            patch.object(base, "load_env"),
            patch.object(base, "normalize_and_tag_courses", side_effect=lambda _, __, rows: rows),
            patch("lib.failure_guard.DEFAULT_FAILED_DOM_DIR", td),
            patch("lib.crawler_engines.register_retry_queue"),
            patch.object(base, "clear_retry_queue_entry"),
            patch.object(base, "log_crawl_health"),
            redirect_stdout(io.StringIO()),
        ):
            summary = base.run_crawler_pipeline(
                univ_id="doshisha", engine_name="doshisha_web", grade="B", year="2026", mode="full",
                skip_existing=False, max_faculties=0, max_pages=0, max_details=0,
                delay=0, dry_run=False, crawl_fn=geo_blocked_crawl,
            )
        self.assertEqual(summary["status"], "failed")
        self.assertEqual(summary["failure_guard"]["category"], FAIL_GEO_OR_WAF_BLOCKED)

        # 2) override_min_courses raises minimum above stale high_water_count
        oracle = CompletenessOracle({"osaka": {"override_min_courses": 8500, "years": {"2026": {"high_water_count": 846}}}})
        under = oracle.evaluate("osaka", "2026", "B", discovered=846, crawled=846, detail_completed=846)
        self.assertEqual(under.min_expected_courses, 8500)
        self.assertIn(UNDER_CRAWL_THRESHOLD, under.failure_categories)

        # 3) incremental_backfill=True avoids false >60m SLOW_CRAWL_BOTTLENECK extrapolation for small backfills <=1.5s/item
        backfill = oracle.evaluate(
            "rikkyo", "2026", "A",
            discovered=12959, crawled=12959, detail_completed=12959,
            fetched_details=60, detail_elapsed_sec=18.0, incremental_backfill=True,
        )
        self.assertEqual(backfill.per_detail_sec, 0.3)
        self.assertEqual(backfill.estimated_full_min, 0.3)
        self.assertNotIn(SLOW_CRAWL_BOTTLENECK, backfill.failure_categories)

        # 4) Meiji Quill Delta extractor pulls inline setJsonData text
        quill_payload = json.dumps({"ops": [{"insert": "アメリカ法の基本構造と判例法理を学ぶ。\\n"}]})
        html = (
            '<div class="block-title-txt">授業の概要・到達目標</div>'
            f'<div class="lang-ja input-area-ja"><script> _QuillUtil.x.setJsonData({json.dumps(quill_payload)}); </script></div>'
        )
        extracted = meiji_sync.extract_meiji_detail_text(html)
        self.assertIn("アメリカ法の基本構造と判例法理", extracted)

        # 5) Shibaura Matrix9005 compact layout parses title & credits instead of emitting empty title
        from bs4 import BeautifulSoup
        from lib.public_catalogs import _sit_courses

        sit_html = """<table><tr class="subject" id="s165326-0M100300">
        <td><a href="#">0M100300</a></td><td>Global Engineering Management</td><td>2</td><td><br/></td><td>・</td>
        </tr><script>$('tr#s165326-0M100300').on('click',function(){move('Matrix9005','din','900','false','2026','','0M100300','156892','','','','','','','');});</script></table>"""
        sit_rows = list(_sit_courses(
            {"id": "shibaura"}, BeautifulSoup(sit_html, "html.parser"),
            "https://syllabus.sic.shibaura-it.ac.jp/syllabus/2026/Matrix9005.html.en", "2026", "大学院",
        ))
        self.assertEqual(len(sit_rows), 1)
        self.assertEqual(sit_rows[0]["title"], "Global Engineering Management")
        self.assertEqual(sit_rows[0]["credits"], 2.0)

        # 6) Cancelled courses excluded from discovered_codes denominator & max_pages bounded sampling
        def cancelled_crawl(**_):
            rows = []
            for i in range(1440):
                c = {"course_code": f"OK{i:04d}", "title": f"通常講義 {i}"}
                base.enrich_course_with_detail_text(c, "シラバス概要：レポート評価100%。" * 20)
                rows.append(c)
            for i in range(122):
                rows.append({"course_code": f"CX{i:04d}", "title": f"集中講義 {i} (休講)"})
            return rows, {"http_status": 200, "final_url": "https://example.ac.jp"}

        class _DummyFlusher:
            def __init__(self, univ_id: str = "", *_, **__):
                self.univ_id = univ_id
                self.dry_run = False
                self.flushed_codes: set[str] = set()
                self.total_synced = 0
                self.total_skipped_unchanged = 0

            def add(self, *_):
                pass

            def flush(self, *_):
                return {}

        with (
            tempfile.TemporaryDirectory() as td,
            patch.object(base, "load_env"),
            patch.object(base, "normalize_and_tag_courses", side_effect=lambda _, __, rows: [r for r in rows if "休講" not in r["title"]]),
            patch.object(base, "finalize_crawl_result", side_effect=lambda res, **_: res),
            patch.object(base, "IncrementalChunkFlusher", _DummyFlusher),
            patch("lib.failure_guard.DEFAULT_FAILED_DOM_DIR", td),
            patch("lib.crawler_engines.register_retry_queue"),
            patch.object(base, "clear_retry_queue_entry"),
            patch.object(base, "log_crawl_health"),
            redirect_stdout(io.StringIO()),
        ):
            konan_sum = base.run_crawler_pipeline(
                univ_id="konan", engine_name="unipa_guest", grade="B", year="2027", mode="full",
                skip_existing=False, max_faculties=0, max_pages=0, max_details=0,
                delay=0, dry_run=False, crawl_fn=cancelled_crawl,
            )
            smoke_sum = base.run_crawler_pipeline(
                univ_id="shibaura", engine_name="sit_static_public", grade="A", year="2026", mode="full",
                skip_existing=False, max_faculties=0, max_pages=1, max_details=0,
                delay=0, dry_run=False, crawl_fn=lambda **_: ([{
                    "course_code": "S001", "title": "講義",
                    "raw_syllabus_text": "シラバス詳細内容。レポートと試験により総合的に成績評価を行う。" * 15,
                }], {"http_status": 200, "final_url": "https://example.ac.jp"}),
            )
        self.assertEqual(konan_sum["status"], "ok")
        self.assertEqual(konan_sum["discovered"], 1440)
        self.assertEqual(tuple(konan_sum["failure_categories"]), ())
        self.assertEqual(smoke_sum["status"], "ok")
        self.assertEqual(tuple(smoke_sum["failure_categories"]), ())

        # 7) Incremental rate-limited backfill (<=60m) must not falsely block catalog publish with SLOW_CRAWL_BOTTLENECK
        meijo_inc = CompletenessOracle({}).evaluate(
            "meijo", "2026", "B", discovered=8169, crawled=8169, detail_completed=8169,
            site_reported_total=8169, fetched_details=49, detail_elapsed_sec=134.43, incremental_backfill=True,
        )
        self.assertEqual(meijo_inc.estimated_full_min, 2.2)
        self.assertEqual(meijo_inc.failure_categories, ())

    def test_zero_site_reported_total_never_overrides_high_water(self):
        oracle = CompletenessOracle({"kobe": {"years": {"2026": {"high_water_count": 13272}}}})
        cov = oracle.evaluate(
            "kobe", "2026", "B", discovered=4204, crawled=4204, detail_completed=4204,
            site_reported_total=0, existing_r2_count=13272,
        )
        self.assertEqual(cov.threshold_source, "r2_high_water")
        self.assertEqual(cov.min_expected_courses, 13272 * 85 // 100)
        self.assertIn(UNDER_CRAWL_THRESHOLD, cov.failure_categories)
        guard = FailureGuard(target_id="kobe")
        guard.observe_list_page("<p>全0件です。</p>", "https://example.ac.jp/list", global_total=True)
        self.assertIsNone(guard.site_reported_total)
        guard.observe_list_page("<p>全1016件です。</p>", "https://example.ac.jp/list", global_total=True)
        self.assertEqual(guard.site_reported_total, 1016)


if __name__ == "__main__":
    unittest.main(verbosity=2)
