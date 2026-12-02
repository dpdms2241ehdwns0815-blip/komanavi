from datetime import datetime, timezone
import json
from pathlib import Path
import random
import tempfile
import unittest

from desktop_crawler.ai_healer import (
    StudioAiHealer,
    compute_retry_backoff_seconds,
    seconds_until_0900_jst,
)
from desktop_crawler.paths import resolve_studio_paths


SAMPLE_HTML = """
<html><body>
  <form id="searchForm">
    <select name="fac"><option value="01">経済学部</option></select>
    <button class="btn-search-v2" type="submit">検索</button>
  </form>
  <table><tr><td><a href="/syllabus/detail/2026_EC101.html">経済学入門</a></td></tr></table>
</body></html>
"""

VALID_SAMPLE_COURSE = {
    "university_id": "toyo",
    "academic_year": "2026",
    "course_code": "EC101",
    "title": "経済学入門",
    "professor_name": "東洋 太郎",
    "semester": "春学期",
    "day": 0,
    "period": 2,
    "credits": 2.0,
    "syllabus_url": "https://g-sys.toyo.ac.jp/syllabus/detail/2026_EC101.html",
    "raw_syllabus_text": "授業概要：経済学の基礎と市場メカニズムを学ぶ。定期試験60%、レポート40%。" * 10,
    "structured_tags": {"rakutan_score": 72, "exam_ratio": 60, "report_ratio": 40},
}


class TestStudioAiHealer(unittest.TestCase):
    def test_backoff_and_0900_jst(self) -> None:
        b0 = compute_retry_backoff_seconds(0, rng=random.Random(1))
        b1 = compute_retry_backoff_seconds(1, rng=random.Random(1))
        b2 = compute_retry_backoff_seconds(2, rng=random.Random(1))
        self.assertTrue(15.0 <= b0 <= 18.0)
        self.assertTrue(45.0 <= b1 <= 54.0)
        self.assertTrue(120.0 <= b2 <= 144.0)
        # 2026-12-02 22:00 UTC == 2026-12-03 07:00 JST -> 7200s until 09:00 JST
        secs = seconds_until_0900_jst(datetime(2026, 12, 2, 22, 0, 0, tzinfo=timezone.utc))
        self.assertEqual(secs, 7200)

    def test_valid_override_heals_and_keeps_history(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            paths = resolve_studio_paths(studio_home_override=Path(td))
            # Pre-seed an older override so history tracking is verified
            (paths.data_dir / "selector_overrides.json").write_text(
                json.dumps({"toyo": {"pw_params": {"submit_sel": "button.old"}}}),
                encoding="utf-8",
            )
            good_json = json.dumps(
                {
                    "univ_id": "toyo",
                    "diagnosis": "Search button class changed to btn-search-v2",
                    "pw_params": {"submit_sel": "button.btn-search-v2", "detail_re": r"/syllabus/detail/"},
                    "selectors": ["button.btn-search-v2"],
                    "wait_ms": 2000,
                    "pagination": "next_link",
                    "confidence": 0.91,
                }
            )
            healer = StudioAiHealer(
                paths=paths,
                llm_caller_fn=lambda _m, _p: good_json,
                smoke_verify_fn=lambda _u, _ov: (True, [dict(VALID_SAMPLE_COURSE)]),
                live_verify_fn=lambda _u: (True, 150),
            )
            out = healer.heal_dom_selector_failure("toyo", failed_dom_html=SAMPLE_HTML, before_db_count=0)
            self.assertEqual(out.status, "HEALED")
            self.assertTrue(out.override_applied)
            saved = json.loads(healer.overrides_path.read_text(encoding="utf-8"))
            self.assertEqual(saved["toyo"]["pw_params"]["submit_sel"], "button.btn-search-v2")
            self.assertEqual(len(saved["toyo"]["history"]), 1)

    def test_broken_json_low_conf_bad_css_zero_match_quarantine_and_rollback(self) -> None:
        cases = [
            "NOT VALID JSON {{{",
            json.dumps({"univ_id": "toyo", "diagnosis": "missing fields"}),
            json.dumps(
                {
                    "univ_id": "toyo",
                    "diagnosis": "low confidence",
                    "pw_params": {"submit_sel": "button.btn-search-v2"},
                    "selectors": ["button.btn-search-v2"],
                    "wait_ms": 1500,
                    "pagination": "next",
                    "confidence": 0.3,
                }
            ),
            json.dumps(
                {
                    "univ_id": "toyo",
                    "diagnosis": "bad css",
                    "pw_params": {"submit_sel": "button[invalid:::"},
                    "selectors": ["button[invalid:::"],
                    "wait_ms": 1500,
                    "pagination": "next",
                    "confidence": 0.9,
                }
            ),
            json.dumps(
                {
                    "univ_id": "toyo",
                    "diagnosis": "no match",
                    "pw_params": {"submit_sel": "div.nonexistent-selector-999"},
                    "selectors": ["div.nonexistent-selector-999"],
                    "wait_ms": 1500,
                    "pagination": "next",
                    "confidence": 0.9,
                }
            ),
        ]
        for idx, raw_reply in enumerate(cases):
            with tempfile.TemporaryDirectory() as td:
                paths = resolve_studio_paths(studio_home_override=Path(td))
                orig = {"toyo": {"pw_params": {"submit_sel": "button.original"}}}
                (paths.data_dir / "selector_overrides.json").write_text(json.dumps(orig), encoding="utf-8")

                healer = StudioAiHealer(paths=paths, llm_caller_fn=lambda _m, _p, r=raw_reply: r)
                out = healer.heal_dom_selector_failure("toyo", failed_dom_html=SAMPLE_HTML)
                self.assertEqual(out.status, "QUARANTINED_ROLLED_BACK", f"case {idx} failed: {out}")
                # Rolled back to original!
                restored = json.loads(healer.overrides_path.read_text(encoding="utf-8"))
                self.assertEqual(restored["toyo"]["pw_params"]["submit_sel"], "button.original")
                failed_store = json.loads(healer.failed_overrides_path.read_text(encoding="utf-8"))
                self.assertIn("toyo", failed_store)

    def test_custom_crawler_never_auto_edited_creates_patch_for_approval(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            paths = resolve_studio_paths(studio_home_override=Path(td))
            healer = StudioAiHealer(paths=paths, llm_caller_fn=lambda _m, _p: "Update selector to table.new-rows")
            out = healer.heal_dom_selector_failure("utokyo", failed_dom_html=SAMPLE_HTML)
            self.assertEqual(out.status, "PATCH_PENDING_APPROVAL")
            self.assertFalse(out.override_applied)
            self.assertIsNotNone(out.patch_file)
            assert out.patch_file is not None
            self.assertTrue(Path(out.patch_file).exists())


if __name__ == "__main__":
    unittest.main()
