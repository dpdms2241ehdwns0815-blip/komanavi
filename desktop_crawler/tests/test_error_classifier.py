from datetime import datetime, timezone
import json
from pathlib import Path
import tempfile
import unittest

from desktop_crawler.error_classifier import classify_crawl_failure, save_error_report
from desktop_crawler.paths import resolve_studio_paths


class TestErrorClassifier(unittest.TestCase):
    def test_supabase_5xx_beats_night_maintenance_at_0300_jst(self) -> None:
        # 2026-12-02 18:00 UTC == 2026-12-03 03:00 JST (night maintenance window)
        night_utc = datetime(2026, 12, 2, 18, 0, 0, tzinfo=timezone.utc)
        res = classify_crawl_failure(
            "utokyo",
            "[SUPABASE_HTTP_ERR] POST https://proj.supabase.co/rest/v1/courses -> HTTP 503",
            http_status=503,
            now_utc=night_utc,
        )
        self.assertEqual(res.category, "SUPABASE_5XX")
        self.assertEqual(res.category_label, "[Supabase 5xx/520]")

    def test_night_maintenance_during_0000_0600_jst(self) -> None:
        night_utc = datetime(2026, 12, 2, 18, 30, 0, tzinfo=timezone.utc)  # 03:30 JST
        res = classify_crawl_failure("konan", "empty_course_list", now_utc=night_utc)
        self.assertEqual(res.category, "NIGHT_MAINTENANCE")

    def test_network_timeout_sets_geo_suspected_for_jp_ip_univ(self) -> None:
        day_utc = datetime(2026, 12, 3, 5, 0, 0, tzinfo=timezone.utc)  # 14:00 JST
        res = classify_crawl_failure(
            "waseda",
            "ConnectTimeoutError: Connection to www.wsl.waseda.jp timed out",
            requires_jp_ip=True,
            now_utc=day_utc,
        )
        self.assertEqual(res.category, "NETWORK_TIMEOUT")
        self.assertTrue(res.geo_suspected)

    def test_dom_selector_zero_and_report_save(self) -> None:
        day_utc = datetime(2026, 12, 3, 5, 0, 0, tzinfo=timezone.utc)
        with tempfile.TemporaryDirectory() as td:
            paths = resolve_studio_paths(studio_home_override=Path(td))
            res = classify_crawl_failure(
                "meiji",
                "empty_course_list",
                crawled=0,
                now_utc=day_utc,
                paths=paths,
            )
            self.assertEqual(res.category, "DOM_SELECTOR_ZERO")
            out_p = save_error_report([res], paths=paths)
            saved = json.loads(out_p.read_text(encoding="utf-8"))
            self.assertEqual(saved["total_errors"], 1)
            self.assertEqual(saved["counts_by_category"]["DOM_SELECTOR_ZERO"], 1)


if __name__ == "__main__":
    unittest.main()
