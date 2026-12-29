"""
Unit tests for 2-Track Cloud R2-Direct Operations & JP_PROXY_URL / Crawler Fixes.
"""

from __future__ import annotations

import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

_REPO_ROOT = str(Path(__file__).resolve().parents[2])
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from desktop_crawler.paths import ensure_scripts_on_syspath, resolve_studio_paths

ensure_scripts_on_syspath(resolve_studio_paths())


class TestCloud2TrackV10(unittest.TestCase):
    def test_jp_proxy_parsing_and_session_engine_isolation(self) -> None:
        from lib.crawler_engines import SessionHttpEngine, resolve_playwright_proxy  # type: ignore

        with patch.dict(os.environ, {"JP_PROXY_URL": "http://jpuser:s3cr3t@tokyo.proxy.local:3128"}, clear=False):
            pw_px = resolve_playwright_proxy()
            self.assertEqual(
                pw_px,
                {
                    "server": "http://tokyo.proxy.local:3128",
                    "username": "jpuser",
                    "password": "s3cr3t",
                },
            )
            eng = SessionHttpEngine(delay_sec=0.0)
            self.assertEqual(eng.session.proxies.get("https"), "http://jpuser:s3cr3t@tokyo.proxy.local:3128")
            self.assertNotIn("HTTPS_PROXY", os.environ)

    def test_launcher_2track_split_and_r2_direct_bypass(self) -> None:
        import komanavi_launcher as kl  # type: ignore
        from lib.university_registry import registered_universities

        def _boom_rpc(*_a, **_kw):
            raise AssertionError("Supabase RPC must NOT be called when r2_direct=True")

        # This test asserts Track B selection with JP routing available. No crawl is launched
        # because dry_run has no page limit; use a non-routable placeholder to keep it hermetic.
        with patch.dict(os.environ, {
            "SUPABASE_URL": "https://x.supabase.co",
            "SUPABASE_SERVICE_ROLE_KEY": "k",
            "JP_PROXY_URL": "http://proxy.example.invalid:3128",
        }, clear=False):
            # The checked-in operational denylist currently holds every Track B school;
            # mock it here so this test can isolate track routing and R2-direct lock bypass.
            with patch.object(kl, "blocked_university_ids", return_value=frozenset()):
                res_a = kl.run_distributed_crawl(dry_run=True, cloud_mode=True, r2_direct=True, track="overseas", rpc_fn=_boom_rpc)
                res_b = kl.run_distributed_crawl(dry_run=True, cloud_mode=True, r2_direct=True, track="jp_only", rpc_fn=_boom_rpc)

        schools = registered_universities()
        self.assertEqual(set(res_a["completed"]), {u["id"] for u in schools if u["track"] == "track_a_overseas"})
        self.assertEqual(res_a["failed"], [])
        self.assertEqual(set(res_b["completed"]), {u["id"] for u in schools if u["track"] == "track_b_jp_ip"})
        self.assertEqual(res_b["failed"], [])

    def test_registry_integrity_and_balanced_ten_shards(self) -> None:
        import komanavi_launcher as kl
        from lib.university_registry import MASTER_MANIFEST_PATH, REGISTRY_PATH, permanently_excluded_ids

        master = json.loads(MASTER_MANIFEST_PATH.read_text(encoding="utf-8"))
        compatible = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
        self.assertEqual(master, compatible)
        schools = {school["id"]: school for school in master["universities"]}
        self.assertEqual(len(schools), len(master["universities"]))
        self.assertEqual(len(schools), 55)
        self.assertEqual(len({school["db_id"] for school in schools.values()}), 55)
        excluded = {"keio", "omu", "tokai", "kanagawa", "kansaigaidai", "dokkyo", "nodai", "saitama"}
        self.assertEqual(permanently_excluded_ids(), excluded)
        self.assertTrue(excluded.isdisjoint(set(schools) | {u["db_id"] for u in schools.values()}))
        overseas = [u for u in schools.values() if u["track"] == "track_a_overseas"]
        self.assertEqual(len(overseas), 48)
        self.assertEqual(master["summary"]["track_a_overseas"], len(overseas))
        self.assertIn("kyushu", {u["id"] for u in overseas})
        self.assertEqual([u["id"] for u in schools.values() if u["track"] == "tier0_csv"], ["tsukuba"])
        self.assertEqual({u["id"] for u in schools.values() if u["track"] == "track_b_jp_ip"},
                         {"waseda", "tus", "toyo", "kumamoto", "ynu", "ocha"})
        self.assertEqual(master["summary"]["track_b_jp_ip"], 6)
        shards = [kl.partition_universities_lpt(overseas, i, 10) for i in range(10)]
        self.assertEqual(sum(map(len, shards)), len(overseas))
        self.assertCountEqual([u["id"] for shard in shards for u in shard], [u["id"] for u in overseas])
        meijo_shard = next(shard for shard in shards if any(u["id"] == "meijo" for u in shard))
        self.assertEqual(meijo_shard[-1]["id"], "meijo")

    def test_workflow_yaml_valid_and_has_two_tracks(self) -> None:
        repo = resolve_studio_paths().workspace_root
        wf = (repo / ".github" / "workflows" / "komanavi_v2_55univ_factory.yml").read_text(encoding="utf-8")
        for cron_expr in ("30 0 1,20 3 *", "30 0 10 4 *", "30 0 5 9 *"):
            self.assertIn(cron_expr, wf)
        for identifier in ("track_a_overseas_10shard", "tier0_tsukuba_csv", "track_b_jp_proxy",
                           "consolidate_and_audit", "auto_heal_tier1_api", "escalate_to_antigravity",
                           "auto_relay_partial"):
            self.assertIn(f"  {identifier}:", wf)
        self.assertIn("active_shards: ${{ steps.config.outputs.active_shards }}", wf)
        self.assertIn("shard: ${{ fromJSON(needs.prepare.outputs.active_shards) }}", wf)
        self.assertIn("python -m unittest discover -s scripts/tests", wf)
        self.assertIn("Blank selects all 48.", wf)
        self.assertIn("KOMANAVI_R2_DIRECT: '1'", wf)
        self.assertIn("KOMANAVI_BLOCK_SUPABASE_COURSES_WRITE: '1'", wf)
        self.assertIn("--shard-total 10 --delay 0.5 --max-runtime-minutes 240", wf)
        self.assertIn("options: [incremental, full, smoke_dry_run]", wf)
        self.assertIn("cache: 'pip'", wf)
        self.assertIn("steps.shard_check.outputs.needs_playwright == 'true'", wf)
        self.assertIn("timeout-minutes: 270", wf)
        self.assertIn("timeout-minutes: 210", wf)
        self.assertIn("timeout-minutes: 30", wf)
        self.assertIn("default: '5400'", wf)
        self.assertIn("relay_depth:", wf)
        self.assertIn("partial_univs", wf)
        relay_block = wf.split("  auto_relay_partial:", 1)[1]
        self.assertIn("actions: write", relay_block)
        self.assertIn("GH_TOKEN: ${{ github.token }}", relay_block)
        self.assertNotIn("AUTO_RELAY_TOKEN", wf)
        self.assertIn("needs.prepare.outputs.crawl_mode != 'smoke_dry_run'", wf)
        self.assertIn("needs: [prepare, track_a_overseas_10shard, tier0_tsukuba_csv, track_b_jp_proxy]", wf)
        self.assertIn("concurrency:\n  group: komanavi-v2-factory-${{ inputs.academic_year || 'auto' }}", wf)
        self.assertNotIn("30 0 9 12 *", wf)
        self.assertIn("FACTORY_YEAR: ${{ inputs.academic_year }}", wf)
        self.assertNotIn("self-hosted", wf)
        self.assertIn("python -m playwright install-deps chromium", wf)

        # Legacy/duplicate crawler workflows must remain absent so schedules never collide
        for removed in ("v12_autonomous_ops.yml", "weekly_syllabus_sync.yml", "faculty_backfill_12univ.yml"):
            self.assertFalse((repo / ".github" / "workflows" / removed).exists(), f"Legacy workflow should be removed: {removed}")

    def test_dispatch_inputs_and_proxy_gating(self) -> None:
        from pathlib import Path
        import komanavi_launcher as kl
        from komanavi_v2_factory import dashboard_summary, prepare, render_r2_catalog_summary_table, shard_check

        manual = {"FACTORY_HAS_R2": "true", "GITHUB_EVENT_NAME": "workflow_dispatch"}
        cfg = prepare(manual)
        self.assertEqual(cfg["max_univ_seconds"], 5400)
        self.assertEqual(cfg["relay_depth"], 0)
        self.assertFalse(cfg["run_track_b_proxy"])
        smoke_cfg = prepare({"FACTORY_CRAWL_MODE": "smoke_dry_run", "GITHUB_EVENT_NAME": "workflow_dispatch"})
        self.assertEqual(smoke_cfg["crawl_mode"], "smoke_dry_run")
        self.assertEqual(prepare({**manual, "FACTORY_RELAY_DEPTH": "3"})["relay_depth"], 3)
        with self.assertRaises(ValueError):
            prepare({**manual, "FACTORY_RELAY_DEPTH": "11"})
        self.assertTrue(prepare({**manual, "FACTORY_HAS_PROXY": "true"})["run_track_b_proxy"])
        self.assertFalse(prepare({**manual, "FACTORY_HAS_PROXY": "true", "GITHUB_EVENT_NAME": "schedule"})["run_track_b_proxy"])
        self.assertFalse(prepare({**manual, "FACTORY_HAS_PROXY": "true", "FACTORY_TRACK_B_MODE": "skip"})["run_track_b_proxy"])
        self.assertEqual(prepare({**manual, "FACTORY_TARGETS": "  AOGAKU,tufs,aoyama "})["target_univs"], "aoyama,tufs")
        with self.assertRaises(ValueError):
            prepare({**manual, "FACTORY_TARGETS": "utokyo\nsecond_output=1"})
        with self.assertRaises(ValueError):
            prepare({**manual, "FACTORY_TARGETS": "keio"})

        # Verify shard_check stdlib Playwright classification + dashboard rendering
        s2_ids = shard_check(2, 10, set())
        self.assertEqual(len(s2_ids), 5)
        dash = dashboard_summary(
            "2026",
            {"utokyo": {"status": "HEALTHY", "crawled": 12000}, "meijo": {"status": "BROKEN", "crawled": 1800}},
            {"utokyo": (12000, "f1"), "meijo": (1500, "f2")},
            {"targets": []},
            ["meijo"],
            set(),
            "skipped",
            relay_depth=1,
            shard_telemetry={0: {"runtime_sec": 7800.0}, 2: {"runtime_sec": 4200.0}},
        )
        self.assertIn("KPI Banner", dash)
        self.assertIn("10-Shard Balance", dash)
        self.assertIn("Shard 0", dash)
        self.assertIn("1,800건", dash)
        self.assertIn("relay_depth` 1 → 2/4", dash)
        self.assertIsNotNone(Path(kl.SCRIPT_DIR))

        # Verify R2 summary table (49 automated + published Track B ynu/ocha = 51) + Faculty Quality Gate warning
        summary_tbl = render_r2_catalog_summary_table(
            "2026",
            {"kyushu": {"status": "HEALTHY"}, "kwangaku": {"status": "HEALTHY"}},
            {
                "universities": {
                    "kyushu": {"count": 8868, "faculty_fill_ratio": 1.0},
                    "kwangaku": {"count": 15757, "faculty_fill_ratio": 1.0},
                    "utokyo": {"count": 15169, "faculty_fill_ratio": 0.65},
                    "ynu": {"count": 4443, "faculty_fill_ratio": 1.0},
                    "ocha": {"count": 1540, "faculty_fill_ratio": 1.0},
                }
            },
            set(),
            "skipped",
        )
        self.assertIn("| 대학 ID | 카탈로그 건수 | 학부율(%) | 상태 | 비고 |", summary_tbl)
        self.assertIn("R2 Public Catalog Summary (51개교)", summary_tbl)
        self.assertIn("`kyushu`", summary_tbl)
        self.assertIn("8,868", summary_tbl)
        self.assertIn("100.0%", summary_tbl)
        self.assertIn("Faculty Quality Gate 경고", summary_tbl)
        self.assertIn("`utokyo` (65.0%)", summary_tbl)

    def test_proxy_bandwidth_guard_blocks_images_fonts_and_css(self) -> None:
        from types import SimpleNamespace
        from lib.crawler_engines import install_playwright_route_guard, should_abort_playwright_request  # type: ignore

        def _req(url: str, rtype: str = "other", nav: bool = False):
            return SimpleNamespace(url=url, resource_type=rtype, is_navigation_request=lambda: nav)

        with patch.dict(os.environ, {"JP_PROXY_URL": "http://user:pw@jp.proxy:8080"}, clear=False):
            # All image, font, and stylesheet extensions + resource types must abort under JP_PROXY_URL
            for ext in (".png", ".jpg", ".jpeg", ".gif", ".webp", ".woff", ".woff2", ".css"):
                self.assertTrue(
                    should_abort_playwright_request(_req(f"https://class.admin.tus.ac.jp/assets/app{ext}?v=1")),
                    f"Expected abort for {ext}",
                )
            self.assertTrue(should_abort_playwright_request(_req("https://class.admin.tus.ac.jp/style", rtype="stylesheet")))
            self.assertTrue(should_abort_playwright_request(_req("https://class.admin.tus.ac.jp/img", rtype="image")))
            self.assertTrue(should_abort_playwright_request(_req("https://class.admin.tus.ac.jp/fnt", rtype="font")))
            # HTML/XHR on .ac.jp continues normally
            self.assertFalse(should_abort_playwright_request(_req("https://class.admin.tus.ac.jp/uprx/Pky00101.xhtml", rtype="document", nav=True)))
            self.assertFalse(should_abort_playwright_request(_req("https://class.admin.tus.ac.jp/api/search", rtype="xhr")))

            # Verify install_playwright_route_guard invokes route.abort() vs route.continue_()
            actions: list[str] = []
            handler_holder: list = []

            class _FakeCtx:
                def route(self, _pat, fn):
                    handler_holder.append(fn)

            class _FakeRoute:
                def __init__(self, r):
                    self.request = r

                def abort(self, *_a):
                    actions.append("abort")

                def continue_(self):
                    actions.append("continue")

            install_playwright_route_guard(_FakeCtx())
            handler = handler_holder[0]
            handler(_FakeRoute(_req("https://g-sys.toyo.ac.jp/syllabus/theme.css", rtype="stylesheet")))
            handler(_FakeRoute(_req("https://g-sys.toyo.ac.jp/syllabus/banner.webp")))
            handler(_FakeRoute(_req("https://g-sys.toyo.ac.jp/syllabus/font.woff2")))
            handler(_FakeRoute(_req("https://g-sys.toyo.ac.jp/syllabus/", rtype="document", nav=True)))
            self.assertEqual(actions, ["abort", "abort", "abort", "continue"])

        # Without JP_PROXY_URL, stylesheet CSS is allowed so normal non-proxy rendering stays intact
        with patch.dict(os.environ, {"JP_PROXY_URL": "", "KOMANAVI_JP_PROXY_URL": ""}, clear=False):
            self.assertFalse(should_abort_playwright_request(_req("https://class.admin.tus.ac.jp/style.css", rtype="stylesheet")))

    def test_shibaura_ssl_context_fallback_and_cloud_waf_geo_isolation(self) -> None:
        import ssl
        import komanavi_launcher as kl
        from lib.public_catalogs import _LegacyTlsHttpAdapter, _NativeTlsGetEngine
        from requests.exceptions import SSLError

        # 1) _LegacyTlsHttpAdapter(verify_cert=False) must clear check_hostname before CERT_NONE
        adapter = _LegacyTlsHttpAdapter(verify_cert=False)
        adapter.init_poolmanager(connections=1, maxsize=1)
        ctx = adapter.poolmanager.connection_pool_kw["ssl_context"]
        self.assertFalse(ctx.check_hostname)
        self.assertEqual(ctx.verify_mode, ssl.CERT_NONE)

        eng = _NativeTlsGetEngine("syllabus.sic.shibaura-it.ac.jp", 0.0)
        attempts: list[tuple[bool, bool]] = []

        def _fake_request(**_kw):
            cur_ctx = eng.session.adapters["https://"].poolmanager.connection_pool_kw["ssl_context"]
            attempts.append((eng.session.verify, cur_ctx.check_hostname))
            if eng.session.verify:
                raise SSLError("[SSL: CERTIFICATE_VERIFY_FAILED] unable to get local issuer certificate")
            return type(
                "Resp",
                (),
                {
                    "status_code": 200,
                    "url": "https://syllabus.sic.shibaura-it.ac.jp/",
                    "content": b"<html>ok</html>",
                    "headers": {},
                    "encoding": "utf-8",
                    "apparent_encoding": "utf-8",
                },
            )()

        with patch.object(eng.session, "request", side_effect=_fake_request):
            st, _, body, _ = eng.fetch("https://syllabus.sic.shibaura-it.ac.jp/")
        self.assertEqual(st, 200)
        self.assertIn("ok", body)
        self.assertTrue(eng.insecure_ssl)
        self.assertFalse(eng.fork().session.verify)
        self.assertIn((False, False), attempts)

        # 2) Cloud-mode GEO_OR_WAF_BLOCKED classifies into geo_local_only without failing the shard
        def _fake_stream(_cmd, *, univ_id, timeout_sec=None, on_output_line=None, **_kw):
            payload = {
                "univ_id": univ_id,
                "crawled": 0,
                "synced": 0,
                "avg_detail_chars": 0,
                "http_status": 403,
                "failure_guard": {"category": "GEO_OR_WAF_BLOCKED", "auto_fix_eligible": False},
            }
            if on_output_line:
                on_output_line(f"[SUMMARY_JSON] {json.dumps(payload)}")
            return 1, False

        with patch.dict(os.environ, {"JP_PROXY_URL": "", "KOMANAVI_JP_PROXY_URL": ""}, clear=False):
            with patch.object(kl, "run_streaming_subprocess", side_effect=_fake_stream):
                res = kl.run_distributed_crawl(
                    dry_run=True,
                    cloud_mode=True,
                    r2_direct=True,
                    max_pages=1,
                    univs_filter=["doshisha"],
                )
        self.assertEqual(res["failed"], [])
        self.assertEqual(res["geo_local_only"], ["doshisha"])
        self.assertEqual(res["universities"]["doshisha"]["status"], "GEO_LOCAL_ONLY")


if __name__ == "__main__":
    unittest.main()
