import unittest
from unittest.mock import patch
import urllib.error

import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[2] / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from desktop_crawler.supabase_monitor import SupabaseMonitor
import export_r2_catalog as r2_export


class TestMonitorAndR2ExportFixes(unittest.TestCase):
    def test_supabase_monitor_count_survives_updated_at_sort_timeout(self) -> None:
        calls: list[str] = []

        def fake_req(_base: str, _key: str, path_q: str, **_kw):
            calls.append(path_q)
            if "order=updated_at.desc" in path_q:
                raise TimeoutError("simulated updated_at sort timeout")
            return 200, {"Content-Range": "0-0/14678"}, b'[{"id":"1"}]'

        mon = SupabaseMonitor("https://demo.supabase.co", "sb_secret_demo", request_fn=fake_req)
        cnt, ts = mon.fetch_university_count_and_sync("chuo", 2026)
        self.assertEqual(cnt, 14678)
        self.assertEqual(ts, "")
        self.assertEqual(len(calls), 2)
        self.assertNotIn("order=updated_at.desc", calls[0])

    def test_r2_fetch_uses_keyset_pagination_and_retries_http_500(self) -> None:
        attempts = {"count": 0}
        seen_urls: list[str] = []

        class _FakeResp:
            def __init__(self, data: bytes) -> None:
                self._data = data
                self.headers = {}

            def read(self) -> bytes:
                return self._data

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def fake_urlopen(req, timeout=35):
            attempts["count"] += 1
            seen_urls.append(req.full_url)
            if attempts["count"] == 1:
                raise urllib.error.HTTPError(req.full_url, 500, "Internal Server Error", {}, None)
            if "C02" in req.full_url:
                return _FakeResp(b'[{"id":"003","university_id":"chuo","course_code":"C03","title":"Math"}]')
            return _FakeResp(
                b'[{"id":"001","university_id":"chuo","course_code":"C01","title":"Law"},'
                b'{"id":"002","university_id":"chuo","course_code":"C02","title":"Econ"}]'
            )

        with patch("urllib.request.urlopen", side_effect=fake_urlopen), patch("time.sleep", return_value=None):
            rows = r2_export.fetch_university_courses_from_supabase(
                "chuo",
                2026,
                base_url="https://demo.supabase.co",
                service_key="sb_secret_demo",
                page_size=2,
            )

        self.assertEqual(len(rows), 3)
        self.assertEqual([r["course_code"] for r in rows], ["C01", "C02", "C03"])
        self.assertGreaterEqual(attempts["count"], 3)
        self.assertTrue(any("order=course_code.asc" in u for u in seen_urls))


if __name__ == "__main__":
    unittest.main()
