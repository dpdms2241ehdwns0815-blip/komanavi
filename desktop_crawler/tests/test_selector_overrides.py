import json
import os
from pathlib import Path
import sys
import tempfile
import unittest

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
if str(REPO_ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "scripts"))

from lib.selector_overrides import dump_studio_sample_if_enabled, load_pw_helper_overrides


class TestSelectorOverrides(unittest.TestCase):
    def test_env_unset_returns_none(self) -> None:
        prev = os.environ.pop("KOMANAVI_SELECTOR_OVERRIDES", None)
        try:
            with tempfile.TemporaryDirectory() as td:
                p = Path(td) / "ov.json"
                p.write_text(json.dumps({"toyo": {"submit_sel": "button.go"}}), encoding="utf-8")
                self.assertIsNone(load_pw_helper_overrides("toyo", overrides_path=p))
        finally:
            if prev is not None:
                os.environ["KOMANAVI_SELECTOR_OVERRIDES"] = prev

    def test_corrupt_json_returns_none_and_valid_loads_safely(self) -> None:
        prev = os.environ.get("KOMANAVI_SELECTOR_OVERRIDES")
        os.environ["KOMANAVI_SELECTOR_OVERRIDES"] = "1"
        try:
            with tempfile.TemporaryDirectory() as td:
                bad = Path(td) / "bad.json"
                bad.write_text("{broken json", encoding="utf-8")
                self.assertIsNone(load_pw_helper_overrides("toyo", overrides_path=bad))

                good = Path(td) / "good.json"
                good.write_text(
                    json.dumps(
                        {
                            "kindai": {
                                "pw_params": {
                                    "submit_sel": "input[type='submit']",
                                    "detail_re": r"sy\d+\.aspx",
                                    "code_re": "[broken_regex",
                                    "unknown_key": "ignored",
                                }
                            }
                        }
                    ),
                    encoding="utf-8",
                )
                loaded = load_pw_helper_overrides("kindai", overrides_path=good)
                self.assertEqual(loaded, {"submit_sel": "input[type='submit']", "detail_re": r"sy\d+\.aspx"})
        finally:
            if prev is None:
                os.environ.pop("KOMANAVI_SELECTOR_OVERRIDES", None)
            else:
                os.environ["KOMANAVI_SELECTOR_OVERRIDES"] = prev

    def test_sample_dump_env_gate(self) -> None:
        prev = os.environ.pop("KOMANAVI_STUDIO_SAMPLE_DUMP", None)
        try:
            self.assertIsNone(dump_studio_sample_if_enabled("toyo", [{"course_code": "T1"}]))
            with tempfile.TemporaryDirectory() as td:
                os.environ["KOMANAVI_STUDIO_SAMPLE_DUMP"] = td
                out = dump_studio_sample_if_enabled("toyo", [{"course_code": "T1"}])
                self.assertIsNotNone(out)
                assert out is not None
                self.assertEqual(json.loads(Path(out).read_text(encoding="utf-8"))[0]["course_code"], "T1")
        finally:
            if prev is None:
                os.environ.pop("KOMANAVI_STUDIO_SAMPLE_DUMP", None)
            else:
                os.environ["KOMANAVI_STUDIO_SAMPLE_DUMP"] = prev


if __name__ == "__main__":
    unittest.main()
