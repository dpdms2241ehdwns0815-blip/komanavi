"""
Unit tests for 2-Track Cloud R2-Direct Operations & JP_PROXY_URL / Crawler Fixes.
"""

from __future__ import annotations

import os
import unittest
from pathlib import Path
from unittest.mock import patch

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
        self.assertIn("track_a_overseas:", wf)
        self.assertIn("track_b_jp_proxy:", wf)
        self.assertIn("track_b_jp_tokyo:", wf)
        self.assertIn("shard: [0, 1, 2, 3, 4, 5, 6, 7]", wf)
        self.assertIn("[self-hosted, Linux, tokyo]", wf)
        self.assertIn("JP_PROXY_URL", wf)
        self.assertIn("--rebuild-manifest", wf)


if __name__ == "__main__":
    unittest.main()
