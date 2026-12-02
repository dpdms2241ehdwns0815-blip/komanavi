import csv
from pathlib import Path
import tempfile
import unittest

from desktop_crawler.report_exporter import (
    build_run_summary,
    export_summary_csv,
    export_summary_markdown,
)


class TestReportExporter(unittest.TestCase):
    def test_csv_utf8_bom_and_markdown_table(self) -> None:
        summary = build_run_summary(
            academic_year=2026,
            before_counts={"ritsumeikan": 100, "toyo": 0},
            after_counts={"ritsumeikan": 4820, "toyo": 0},
            univ_names={"ritsumeikan": "立命館大学", "toyo": "東洋大学"},
            outcomes={
                "ritsumeikan": {"status": "HEALTHY", "ai_healed": True},
                "toyo": {"status": "BROKEN", "error_category": "NETWORK_TIMEOUT", "reason": "JP IP required"},
            },
            elapsed_sec=125.4,
            gemini_calls=2,
            est_gemini_cost_usd=0.0042,
        )
        self.assertEqual(summary.net_added_courses, 4720)
        self.assertEqual(summary.ai_healed_count, 1)
        self.assertEqual(summary.manual_attention_univs, ["toyo"])

        with tempfile.TemporaryDirectory() as td:
            csv_p = export_summary_csv(summary, Path(td) / "report.csv")
            raw_bytes = csv_p.read_bytes()
            self.assertTrue(raw_bytes.startswith(b"\xef\xbb\xbf"), "CSV must start with UTF-8 BOM EF BB BF")
            with open(csv_p, "r", encoding="utf-8-sig", newline="") as f:
                rows = list(csv.reader(f))
            self.assertEqual(rows[0][0], "대학ID")
            self.assertEqual(rows[1][1], "立命館大学")
            self.assertEqual(rows[1][4], "4720")

            md_p = export_summary_markdown(summary, Path(td) / "report.md")
            md_txt = md_p.read_text(encoding="utf-8")
            self.assertIn("立命館大学", md_txt)
            self.assertIn("+4,720", md_txt)
            self.assertIn("## 수동 확인 필요 대학", md_txt)


if __name__ == "__main__":
    unittest.main()
