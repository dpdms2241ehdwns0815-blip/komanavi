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
    CircuitBreakerTripped,
    FailureGuard,
    classify_failure,
    emit_autofix_outputs,
    mask_sensitive_text,
)
from lib.r2_direct_store import (  # noqa: E402
    R2Config,
    R2SigV4Client,
    publish_r2_university_catalog,
)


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
            + ("<div>padding_block</div>" * 900)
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
        self.assertIn("gh run list --workflow v12_autonomous_ops.yml", skill_txt)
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

        wf_txt = (REPO_ROOT / ".github" / "workflows" / "v12_autonomous_ops.yml").read_text(encoding="utf-8")
        self.assertIn("has_eligible_fixes", wf_txt)
        self.assertIn("eligible_count", wf_txt)
        self.assertIn("merged-autofix-payload", wf_txt)
        self.assertIn("auto_heal_pr:", wf_txt)
        self.assertIn("pull-requests: write", wf_txt)
        self.assertIn("autofix/crawler-auto-heal", wf_txt)
        self.assertNotIn("track_b_jp_tokyo", wf_txt)


if __name__ == "__main__":
    unittest.main(verbosity=2)
