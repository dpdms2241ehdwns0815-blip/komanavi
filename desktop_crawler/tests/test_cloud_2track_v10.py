"""
Unit tests for 2-Track Cloud R2-Direct Operations & JP_PROXY_URL / Crawler Fixes.
"""

from __future__ import annotations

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

        def _boom_rpc(*_a, **_kw):
            raise AssertionError("Supabase RPC must NOT be called when r2_direct=True")

        with patch.dict(os.environ, {"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "k"}, clear=False):
            res_a = kl.run_distributed_crawl(dry_run=True, cloud_mode=True, r2_direct=True, track="overseas", rpc_fn=_boom_rpc)
            res_b = kl.run_distributed_crawl(dry_run=True, cloud_mode=True, r2_direct=True, track="jp_only", rpc_fn=_boom_rpc)

        self.assertEqual(len(res_a["completed"]), 41)
        self.assertEqual(res_a["failed"], [])
        self.assertEqual(set(res_b["completed"]), {"kyushu", "waseda", "tus", "toyo", "kumamoto"})
        self.assertEqual(res_b["failed"], [])

    def test_workflow_yaml_valid_and_has_two_tracks(self) -> None:
        repo = resolve_studio_paths().workspace_root
        wf = (repo / ".github" / "workflows" / "v12_autonomous_ops.yml").read_text(encoding="utf-8")
        for cron_expr in ("30 0 1 3 *", "30 0 20 3 *", "30 0 10 4 *", "30 0 5 9 *"):
            self.assertIn(cron_expr, wf)
        self.assertNotIn("0 1 * * 0,3", wf)
        self.assertIn("track_a_overseas:", wf)
        self.assertIn("track_b_jp_proxy:", wf)
        self.assertNotIn("track_b_jp_tokyo:", wf)
        self.assertNotIn("self-hosted", wf)
        self.assertIn("shard: [0, 1, 2, 3, 4, 5, 6, 7]", wf)
        self.assertIn("JP_PROXY_URL", wf)
        self.assertIn("--rebuild-manifest", wf)
        self.assertIn("github.event_name == 'workflow_dispatch'", wf)
        self.assertIn('if [ "$EVENT_NAME" != "workflow_dispatch" ]; then', wf)
        self.assertIn("needs: [prepare, track_a_overseas, track_b_jp_proxy]", wf)
        self.assertIn("merged-autofix-payload", wf)
        self.assertIn("auto_heal_pr:", wf)
        self.assertIn("needs.consolidate_r2_manifest.outputs.has_eligible_fixes == 'true'", wf)
        self.assertIn("pull-requests: write", wf)
        self.assertIn("contents: write", wf)

        legacy_wf = (repo / ".github" / "workflows" / "weekly_syllabus_sync.yml").read_text(encoding="utf-8")
        self.assertNotIn("schedule:", legacy_wf)
        self.assertIn("workflow_dispatch:", legacy_wf)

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


if __name__ == "__main__":
    unittest.main()
