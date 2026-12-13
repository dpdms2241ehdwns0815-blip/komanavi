"""Offline operating-policy regression tests; no remote writes or credentials."""
from datetime import datetime, timezone
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from komanavi_v2_factory import factory_academic_year, prepare
from lib.crawl_denylist import blocked_university_ids
from lib.r2_direct_store import publish_r2_university_catalog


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


if __name__ == '__main__':
    unittest.main()
