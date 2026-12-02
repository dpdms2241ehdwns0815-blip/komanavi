#!/usr/bin/env python3
"""
KomaNavi Studio — Env-Gated Selector Overrides Loader (`scripts/lib/selector_overrides.py`)
===========================================================================================
Strictly inactive unless `KOMANAVI_SELECTOR_OVERRIDES=1`.
Loads validated `_pw_helper` parameter overrides from `data/selector_overrides.json`
with full defensive fallback (`None` on unset env, missing file, invalid JSON, or bad schema).

Usage:
  python scripts/lib/selector_overrides.py --self-test
"""

from __future__ import annotations

import argparse
import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any, Dict, Optional

SCRIPT_LIB_DIR = Path(__file__).resolve().parent
SCRIPTS_DIR = SCRIPT_LIB_DIR.parent
REPO_ROOT = SCRIPTS_DIR.parent
DEFAULT_OVERRIDES_PATH = REPO_ROOT / "data" / "selector_overrides.json"

ALLOWED_PW_OVERRIDE_KEYS = frozenset(
    {
        "submit_sel",
        "faculty_select",
        "year_select",
        "year_val",
        "detail_re",
        "code_re",
    }
)


def _validate_override_payload(pw_params: Dict[str, Any]) -> Dict[str, Any]:
    """Keep only whitelisted string keys and verify regex syntax defensively."""
    clean: Dict[str, Any] = {}
    for k, v in pw_params.items():
        if k not in ALLOWED_PW_OVERRIDE_KEYS or v is None:
            continue
        if not isinstance(v, str):
            continue
        val = v.strip()
        if not val:
            continue
        if k in ("detail_re", "code_re"):
            try:
                re.compile(val)
            except re.error:
                continue
        clean[k] = val
    return clean


def load_pw_helper_overrides(
    univ_id: str,
    *,
    overrides_path: Optional[Path] = None,
) -> Optional[Dict[str, Any]]:
    """
    Return sanitized `_pw_helper` kwargs override dict for `univ_id` ONLY when
    `KOMANAVI_SELECTOR_OVERRIDES=1`. Otherwise returns `None` immediately.
    """
    if os.environ.get("KOMANAVI_SELECTOR_OVERRIDES", "").strip() != "1":
        return None
    uid = str(univ_id or "").strip()
    if not uid:
        return None

    path = Path(overrides_path) if overrides_path is not None else Path(
        os.environ.get("KOMANAVI_SELECTOR_OVERRIDES_PATH") or DEFAULT_OVERRIDES_PATH
    )
    if not path.exists():
        return None
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return None
        entry = raw.get(uid)
        if not isinstance(entry, dict):
            return None
        pw_params = entry.get("pw_params") if isinstance(entry.get("pw_params"), dict) else entry
        clean = _validate_override_payload(pw_params)
        return clean or None
    except Exception:
        return None


def dump_studio_sample_if_enabled(univ_id: str, courses: Any) -> Optional[str]:
    """
    When `KOMANAVI_STUDIO_SAMPLE_DUMP=<dir>` is set, write up to 20 normalized course records
    into `<dir>/<univ_id>_sample.json` for `evaluate_batch_integrity()` smoke verification.
    """
    dump_dir = (os.environ.get("KOMANAVI_STUDIO_SAMPLE_DUMP") or "").strip()
    if not dump_dir:
        return None
    try:
        out_dir = Path(dump_dir)
        out_dir.mkdir(parents=True, exist_ok=True)
        safe_uid = re.sub(r"[^A-Za-z0-9_\-]", "_", str(univ_id or "unknown"))
        out_file = out_dir / f"{safe_uid}_sample.json"
        sample_list = list(courses or [])[:20]
        tmp = out_file.with_suffix(f".{os.getpid()}.tmp")
        tmp.write_text(json.dumps(sample_list, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, out_file)
        return str(out_file)
    except Exception:
        return None


def run_self_test() -> None:
    """Verify env-gate isolation, corrupt JSON fallback, whitelist filtering, and sample dumping."""
    with tempfile.TemporaryDirectory() as td:
        ov_p = Path(td) / "selector_overrides.json"
        ov_p.write_text(
            json.dumps(
                {
                    "toyo": {
                        "pw_params": {
                            "submit_sel": "button.search-btn",
                            "detail_re": r"syllabus/\d+",
                            "evil_key": "ignored",
                            "code_re": "[invalid_regex",
                        }
                    }
                }
            ),
            encoding="utf-8",
        )

        prev = os.environ.pop("KOMANAVI_SELECTOR_OVERRIDES", None)
        prev_dump = os.environ.pop("KOMANAVI_STUDIO_SAMPLE_DUMP", None)
        try:
            assert load_pw_helper_overrides("toyo", overrides_path=ov_p) is None
            os.environ["KOMANAVI_SELECTOR_OVERRIDES"] = "1"
            loaded = load_pw_helper_overrides("toyo", overrides_path=ov_p)
            assert loaded == {"submit_sel": "button.search-btn", "detail_re": r"syllabus/\d+"}
            assert "evil_key" not in loaded and "code_re" not in loaded

            bad_p = Path(td) / "corrupt.json"
            bad_p.write_text("{corrupt", encoding="utf-8")
            assert load_pw_helper_overrides("toyo", overrides_path=bad_p) is None

            assert dump_studio_sample_if_enabled("toyo", [{"course_code": "A1"}]) is None
            os.environ["KOMANAVI_STUDIO_SAMPLE_DUMP"] = td
            dumped = dump_studio_sample_if_enabled("toyo", [{"course_code": "A1"}])
            assert dumped and Path(dumped).exists()
            assert json.loads(Path(dumped).read_text(encoding="utf-8"))[0]["course_code"] == "A1"
        finally:
            if prev is not None:
                os.environ["KOMANAVI_SELECTOR_OVERRIDES"] = prev
            else:
                os.environ.pop("KOMANAVI_SELECTOR_OVERRIDES", None)
            if prev_dump is not None:
                os.environ["KOMANAVI_STUDIO_SAMPLE_DUMP"] = prev_dump
            else:
                os.environ.pop("KOMANAVI_STUDIO_SAMPLE_DUMP", None)

    print("[SELF-TEST PASSED] selector_overrides.py verified (EnvGate=OK, CorruptFallback=OK, Whitelist=OK, SampleDump=OK).")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--self-test", action="store_true")
    if p.parse_args().self_test:
        run_self_test()
