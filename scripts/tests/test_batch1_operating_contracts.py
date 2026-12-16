"""Offline operating-policy regression tests; no remote writes or credentials."""
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "crawlers"))
from komanavi_v2_factory import factory_academic_year, prepare
from lib.crawl_denylist import blocked_university_ids
from lib.r2_direct_store import (
    JST,
    R2Config,
    R2SigV4Client,
    compute_faculty_fill_ratio,
    course_to_catalog_record,
    publish_r2_university_catalog,
)


class OperatingContracts(unittest.TestCase):
    def test_jst_march_year_rollover(self):
        self.assertEqual(factory_academic_year(datetime(2027, 2, 28, 14, 59, 59, tzinfo=timezone.utc)), '2026')
        self.assertEqual(factory_academic_year(datetime(2027, 2, 28, 15, tzinfo=timezone.utc)), '2027')
        self.assertEqual(factory_academic_year(datetime(2028, 1, 1, tzinfo=timezone.utc)), '2027')
        result = prepare({'FACTORY_CRAWL_MODE': 'smoke_dry_run', 'FACTORY_YEAR': ''})
        self.assertEqual(result['academic_year'], factory_academic_year())
        self.assertEqual(prepare({'FACTORY_CRAWL_MODE': 'smoke_dry_run', 'FACTORY_YEAR': '2029'})['academic_year'], '2029')

    def test_excluded_publish_is_rejected_before_credentials_or_network(self):
        for university in blocked_university_ids():
            with self.subTest(university=university):
                with self.assertRaisesRegex(ValueError, 'PERMANENTLY_EXCLUDED_UNIVERSITY'):
                    publish_r2_university_catalog(university, 2027)

    def test_kwangaku_faculty_normalization_and_english_fallback(self):
        import _base_sync as base
        import kwansei_sync as kw

        cases = [
            ("22 文学部／School of Humanities", "文学部"),
            ("32 教育学部／School of Education", "教育学部"),
            ("34 国際学部/International Studies／School of International Studie", "国際学部"),
            ("97 経営戦略研究科/IBA／Institute of Business and Accounting", "経営戦略研究科"),
            ("46 国際教育・協力センター（CIEC\u3000JEASP）／Center for International Educatio", "国際教育・協力センター（CIEC JEASP）"),
            ("64 法学研究科前期／Graduate School of Law and Politics Master's Cour", "法学研究科前期"),
            ("School of International Studies", "School of International Studies"),
            ("／School of Humanities", "／School of Humanities"),
            ("GBP", "GBP"),
            ("", None),
        ]
        for raw, expected in cases:
            with self.subTest(raw=raw):
                self.assertEqual(kw.normalize_kwansei_faculty(raw), expected)

        # Verify pipeline normalization cleans kwangaku faculty automatically during chunk flush
        norm = base.normalize_and_tag_courses(
            "kwansei",
            "2026",
            [{
                "course_code": "22001001",
                "title": "日本文学概論",
                "faculty_name": "22 文学部／School of Humanities",
                "raw_syllabus_text": "授業概要：テスト" * 20,
            }],
        )
        self.assertEqual(len(norm), 1)
        self.assertEqual(norm[0]["faculty_name"], "文学部")

    def test_faculty_quality_regression_blocks_clobber(self):
        import urllib.parse

        stored = {}

        def fake_transport(method, url, _hdrs, body, _t):
            parsed = urllib.parse.urlparse(url)
            bkt, key = parsed.path.lstrip("/").split("/", 1)
            m = method.upper()
            if m == "PUT":
                stored[(bkt, key)] = body
                return 200, {"ETag": '"ok"'}, b""
            if m == "GET":
                if (bkt, key) in stored:
                    return 200, {}, stored[(bkt, key)]
                return 404, {}, b"NotFound"
            return 200, {}, b""

        r2 = R2SigV4Client(R2Config("acc", "ak", "sk"), transport_fn=fake_transport)
        t0 = datetime(2026, 12, 16, 12, 0, tzinfo=JST)
        good_idx = {
            f"C{i:03d}": {"record": course_to_catalog_record({"course_code": f"C{i:03d}", "title": f"講義{i}", "faculty_name": "法学部"}, "kwangaku", "2026")}
            for i in range(20)
        }
        bad_idx = {
            f"C{i:03d}": {"record": course_to_catalog_record({"course_code": f"C{i:03d}", "title": f"講義{i}", "faculty_name": "法学部" if i < 10 else ""}, "kwangaku", "2026")}
            for i in range(20)
        }
        self.assertEqual(compute_faculty_fill_ratio([v["record"] for v in good_idx.values()]), (20, 1.0))
        self.assertEqual(compute_faculty_fill_ratio([v["record"] for v in bad_idx.values()]), (10, 0.5))

        with tempfile.TemporaryDirectory() as td:
            lk = Path(td) / "manifest.lock"
            p1 = publish_r2_university_catalog("kwangaku", "2026", index_map=good_idx, r2_client=r2, lock_path=lk, now_jst=t0, prune_superseded=False)
            self.assertTrue(p1["uploaded"])
            self.assertEqual(p1["faculty_fill_ratio"], 1.0)
            p2 = publish_r2_university_catalog("kwangaku", "2026", index_map=bad_idx, r2_client=r2, lock_path=lk, now_jst=t0 + timedelta(minutes=5), prune_superseded=False)
            self.assertFalse(p2["uploaded"])
            self.assertTrue(p2["blocked_no_clobber"])
            self.assertEqual(p2["reason"], "faculty_quality_regression")
            self.assertEqual(p2["count"], 20)

    def test_r2_first_guard_blocks_supabase_courses_write_in_ci(self):
        import _base_sync as base
        import komanavi_launcher as kl

        with patch.dict(os.environ, {"KOMANAVI_R2_DIRECT": "0", "KOMANAVI_BLOCK_SUPABASE_COURSES_WRITE": "1"}, clear=False):
            with self.assertRaisesRegex(RuntimeError, "R2_FIRST_GUARD"):
                base.run_crawler_pipeline(
                    univ_id="utokyo", engine_name="mock", grade="A", year="2026", mode="full",
                    skip_existing=False, max_faculties=0, max_pages=0, max_details=0,
                    delay=0, dry_run=False, crawl_fn=lambda **_: ([], {}),
                )
            with self.assertRaisesRegex(RuntimeError, "R2_FIRST_GUARD"):
                kl.run_distributed_crawl(dry_run=False, r2_direct=False, univs_filter=["utokyo"])

    def test_nihon_multi_faculty_and_chibatech_unipa_regressions(self):
        import nihon_sync as ns
        import kyotosangyo_sync as ksu

        self.assertEqual(ns._format_law_faculty("法学部"), "法学部")
        self.assertEqual(ns._format_law_faculty(""), "法学部")
        self.assertEqual(ns._format_law_faculty("第1部"), "法学部 第1部")
        for u in (
            ns.CHS_SEARCH_URL,
            ns.DLD_ENTRY_URL,
            ns.BRS_ROOT_URL,
            ns.ART_ENTRY_URL,
            ns.ECO_LCU_BASE,
            ns.IR_LCU_BASE,
            ns.BUS_ENTRY_URL,
            ns.LAW_ENTRY_URL,
            ns.RMSS_ENTRY_URL,
            ns.CE_ENTRY_URL,
        ):
            self.assertIn("nihon-u.ac.jp", u)

        niigata_src = (Path(__file__).resolve().parents[1] / "crawlers" / "niigata_sync.py").read_text(encoding="utf-8")
        self.assertIn("最大表示件数", niigata_src)
        self.assertIn("kaikoKubunCode", niigata_src)
        self.assertIn("copy_cookies=False", niigata_src)
        teikyo_src = (Path(__file__).resolve().parents[1] / "crawlers" / "teikyo_sync.py").read_text(encoding="utf-8")
        self.assertIn("最大表示件数", teikyo_src)
        self.assertIn("kaikoKbnCd", teikyo_src)
        hokudai_src = (Path(__file__).resolve().parents[1] / "crawlers" / "hokudai_sync.py").read_text(encoding="utf-8")
        self.assertIn("copy_cookies=False", hokudai_src)
        hitotsubashi_src = (Path(__file__).resolve().parents[1] / "crawlers" / "hitotsubashi_sync.py").read_text(encoding="utf-8")
        self.assertIn("copy_cookies=False", hitotsubashi_src)
        kindai_src = (Path(__file__).resolve().parents[1] / "crawlers" / "kindai_sync.py").read_text(encoding="utf-8")
        self.assertIn("copy_cookies=False", kindai_src)
        konan_src = (Path(__file__).resolve().parents[1] / "crawlers" / "konan_sync.py").read_text(encoding="utf-8")
        self.assertNotIn("dispatchEvent(new Event('change'", konan_src)

        chiba_src = (Path(__file__).resolve().parents[1] / "crawlers" / "chibatech_sync.py").read_text(encoding="utf-8")
        self.assertNotIn("dispatchEvent(new Event('change'", chiba_src)
        self.assertIn("install_playwright_route_guard", chiba_src)

        row = ksu.parse_kyotosangyo_api_row(
            {"rishuuNendo": "2026", "syllabusNo": "2189", "kamokuMei": "特別研究", "kaikouShozokuMei": "理学部", "kikanMei": "通年", "youbiMei": "月", "jigenMei": "１限"},
            "2026",
        )
        self.assertIsNotNone(row)
        self.assertEqual(row["course_code"], "KSU-2026-2189")

    def test_prepare_dynamic_active_shards_and_expected_counts_baselines(self):
        import json

        full_cfg = prepare({"FACTORY_CRAWL_MODE": "smoke_dry_run", "FACTORY_YEAR": "2026", "FACTORY_TARGETS": ""})
        self.assertEqual(json.loads(full_cfg["active_shards"]), list(range(10)))
        self.assertTrue(full_cfg["has_active_shards"])

        one_cfg = prepare({"FACTORY_CRAWL_MODE": "smoke_dry_run", "FACTORY_YEAR": "2026", "FACTORY_TARGETS": "nihon"})
        self.assertEqual(len(json.loads(one_cfg["active_shards"])), 1)
        self.assertTrue(one_cfg["has_active_shards"])

        exp = json.loads((Path(__file__).resolve().parents[2] / "data" / "univ_expected_counts.json").read_text(encoding="utf-8"))["universities"]
        self.assertGreaterEqual(exp["nihon"]["years"]["2026"]["high_water_count"], 19000)
        self.assertGreaterEqual(exp["hokudai"]["years"]["2026"]["high_water_count"], 10000)
        self.assertGreaterEqual(exp["niigata"]["years"]["2026"]["high_water_count"], 6000)
        self.assertGreaterEqual(exp["teikyo"]["years"]["2026"]["high_water_count"], 4100)
        self.assertGreaterEqual(exp["kyotosangyo"]["years"]["2026"]["high_water_count"], 4100)


if __name__ == '__main__':
    unittest.main()
