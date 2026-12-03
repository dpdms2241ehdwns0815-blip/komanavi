"""Offline unit tests for v8 multi-mode crawl profiles (`continue`/`update`/`full`/`smoke`) and `DbOpsService`."""

from __future__ import annotations

import json
from pathlib import Path
import tempfile
import unittest

from desktop_crawler.crawl_orchestrator import (
    CrawlJobConfig,
    CrawlOrchestrator,
    apply_crawl_profile_to_config,
)
from desktop_crawler.db_ops_service import DbOpsService
from desktop_crawler.paths import resolve_studio_paths


class TestDbOpsAndCrawlModesV8(unittest.TestCase):
    def test_four_crawl_profiles_generate_distinct_cli_flags(self) -> None:
        paths = resolve_studio_paths(force_frozen=False)
        orch = CrawlOrchestrator(paths)
        u_meta = {"id": "osaka", "name": "大阪大学", "grade": "B", "engine": "campussquare"}

        # 1) continue -> --mode incremental --skip-existing
        cfg_cont = apply_crawl_profile_to_config(CrawlJobConfig(force_frozen=False), "continue")
        cmd_cont = orch._build_command(u_meta, cfg_cont)
        self.assertIn("incremental", cmd_cont)
        self.assertIn("--skip-existing", cmd_cont)
        self.assertNotIn("--dry-run", cmd_cont)

        # 2) update -> --mode incremental WITHOUT --skip-existing!
        cfg_upd = apply_crawl_profile_to_config(CrawlJobConfig(force_frozen=False), "update")
        cmd_upd = orch._build_command(u_meta, cfg_upd)
        self.assertIn("incremental", cmd_upd)
        self.assertNotIn("--skip-existing", cmd_upd)
        self.assertNotIn("--dry-run", cmd_upd)

        # 3) full -> --mode full WITHOUT --skip-existing
        cfg_full = apply_crawl_profile_to_config(CrawlJobConfig(force_frozen=False), "full")
        cmd_full = orch._build_command(u_meta, cfg_full)
        self.assertIn("full", cmd_full)
        self.assertNotIn("--skip-existing", cmd_full)
        self.assertNotIn("--dry-run", cmd_full)

        # 4) smoke -> --max-faculties 1 --max-pages 1 --max-details 4 --dry-run
        cfg_smk = apply_crawl_profile_to_config(CrawlJobConfig(force_frozen=False), "smoke")
        cmd_smk = orch._build_command(u_meta, cfg_smk)
        self.assertIn("--dry-run", cmd_smk)
        self.assertIn("--max-faculties", cmd_smk)
        self.assertIn("--max-details", cmd_smk)

    def test_db_ops_service_audit_purge_r2_prune_and_reset(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            paths = resolve_studio_paths(studio_home_override=Path(td))
            calls: list[tuple[str, dict]] = []

            def fake_rest(_url: str, _key: str, pq: str, *, method: str = "GET", payload=None, **_kw):
                calls.append((pq, dict(payload or {})))
                act = (payload or {}).get("p_action")
                if act == "audit":
                    return (
                        200,
                        {},
                        json.dumps(
                            {
                                "db_size_mb": 339.4,
                                "courses_table_mb": 321.4,
                                "total_courses": 158588,
                                "distinct_universities": 39,
                                "inline_raw_rows": 0,
                                "cancelled_or_empty_rows": 2,
                                "missing_storage_rows": 0,
                                "expired_locks": 3,
                                "active_locks": 0,
                                "stale_health_logs": 10,
                                "storage_total_objects": 1604,
                                "storage_total_mb": 146.6,
                                "storage_orphan_objects": 0,
                                "storage_orphan_mb": 0.0,
                                "ai_status_counts": {"pending": 158588},
                            }
                        ).encode("utf-8"),
                    )
                if act == "purge_junk":
                    return 200, {}, json.dumps({"deleted_expired_locks": 3, "deleted_stale_logs": 10, "deleted_junk_courses": 2}).encode("utf-8")
                if act == "reset_university":
                    return 200, {}, json.dumps({"university_id": payload["p_univ_id"], "deleted_courses": 400}).encode("utf-8")
                return 200, {}, b"{}"

            deleted_r2: list[str] = []

            class FakeR2:
                class config:
                    bucket_catalog = "komanavi-catalog"

                def get_object(self, _bkt: str, _key: str) -> bytes:
                    return json.dumps(
                        {
                            "generated_at": "2026-12-03T16:50:00+09:00",
                            "universities": {
                                "osaka": {"count": 346, "file": "catalog/2026/osaka.v202612031650.json"},
                            },
                        }
                    ).encode("utf-8")

                def list_objects(self, _bkt: str, prefix: str = ""):
                    _ = prefix
                    return [
                        {"key": "catalog/2026/manifest.json", "size": 500},
                        {"key": "catalog/2026/osaka.v202612031650.json", "size": 40000},
                        {"key": "catalog/2026/osaka.v202612030900.json", "size": 1048576},
                    ]

                def delete_object(self, _bkt: str, key: str) -> bool:
                    deleted_r2.append(key)
                    return True

            svc = DbOpsService(
                {"SUPABASE_URL": "https://demo.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "dummy_key_0001"},
                paths=paths,
                rest_fn=fake_rest,
                r2_client_factory=lambda: FakeR2(),
            )
            snap = svc.audit_all(2026)
            self.assertEqual(snap.total_courses, 158588)
            self.assertEqual(snap.total_purgeable_db_items, 15)
            self.assertTrue(snap.r2_connected)
            self.assertEqual(snap.r2_superseded_orphans, 1)
            self.assertEqual(snap.r2_superseded_mb, 1.0)

            p_res = svc.purge_db_junk(2026)
            self.assertEqual(p_res["deleted_stale_logs"], 10)

            r2_res = svc.prune_r2_superseded_bundles(2026)
            self.assertEqual(r2_res["deleted_count"], 1)
            self.assertEqual(deleted_r2, ["catalog/2026/osaka.v202612030900.json"])

            rst = svc.reset_university_courses("ritsumeikan", 2026)
            self.assertEqual(rst["university_id"], "ritsumei")
            self.assertEqual(rst["deleted_courses"], 400)


if __name__ == "__main__":
    unittest.main()
