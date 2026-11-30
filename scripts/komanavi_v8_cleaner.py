#!/usr/bin/env python3
"""
KomaNavi v8.0 — Data Quality, Normalization & Auto-Categorizer Engine
=====================================================================
Solves real-world multi-university dirty data problems across 47 universities:
  1. Professor name canonicalization (NFKC + unified single space, removes titles like 教授/准教授/非常勤)
  2. Automatic Japanese course category classification ('教養' | '外国語' | '専門必修' | '専門選択' | '自由')
  3. Cancelled/invalid course filtering ('休講', '閉講', '開講なし')
  4. Audit report & optional in-place Supabase DB cleanup (`--apply`)

Usage:
  python scripts/komanavi_v8_cleaner.py --self-test
  python scripts/komanavi_v8_cleaner.py --univ ritsumeikan --year 2026
  python scripts/komanavi_v8_cleaner.py --univ ritsumeikan --year 2026 --apply
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from lib.db_skip_helper import get_supabase_env  # noqa: E402

REGISTRY_PATH = os.path.join(SCRIPT_DIR, "komanavi_verified_urls_50.json")

_TITLE_SUFFIXES = re.compile(r"(?:特任教授|名誉教授|客員教授|准教授|助教|講師|教授|非常勤講師|先生)\s*$")
_MULTI_SPACE = re.compile(r"[\s\u3000]+")


def normalize_professor_name_jp(name: Optional[str]) -> Optional[str]:
    if not name:
        return None
    s = unicodedata.normalize("NFKC", name).strip()
    s = _TITLE_SUFFIXES.sub("", s).strip()
    s = _MULTI_SPACE.sub(" ", s)
    if not s or s in ("未定", "担当者未定", "-", "—", "公開シラバス準拠"):
        return None
    return s[:80]


def classify_course_category_jp(title: str, faculty_name: Optional[str] = None, raw_text: str = "") -> str:
    t = unicodedata.normalize("NFKC", f"{title} {faculty_name or ''}")
    if any(k in t for k in ("英語", "English", "中国語", "韓国語", "朝鮮語", "フランス語", "ドイツ語", "スペイン語", "イタリア語", "ロシア語", "日本語表現", "語学", "TOEIC", "TOEFL", "IELTS")):
        return "外国語"
    if any(k in t for k in ("教養", "全学共通", "基盤教育", "総合科目", "導入", "リベラルアーツ", "キャリア", "スポーツ実技", "健康科学")):
        return "教養"
    if any(k in f"{title} {raw_text[:400]}" for k in ("必修", "基礎演習", "専門演習", "卒業論文", "卒業研究", "ゼミナール", "実習", "実験")):
        return "専門必修"
    if faculty_name and any(k in faculty_name for k in ("学部", "研究科", "学群", "学域")):
        return "専門選択"
    return "自由"


def is_cancelled_course(title: str) -> bool:
    t = title or ""
    return any(k in t for k in ("休講", "閉講", "開講なし", "不開講", "No Lectures"))


def clean_course_record(row: Dict[str, Any]) -> Tuple[Dict[str, Any], List[str]]:
    """Return (patch_dict, list_of_changes) for a course row."""
    patch: Dict[str, Any] = {}
    changes: List[str] = []

    new_prof = normalize_professor_name_jp(row.get("professor_name"))
    if new_prof and new_prof != row.get("professor_name"):
        patch["professor_name"] = new_prof
        changes.append("professor_normalized")

    if not row.get("category"):
        cat = classify_course_category_jp(str(row.get("title") or ""), row.get("faculty_name"))
        patch["category"] = cat
        changes.append(f"category={cat}")

    return patch, changes


def _supabase_env() -> Tuple[str, str]:
    return get_supabase_env()


def audit_and_clean_db(univ_id: str, year: str, apply_changes: bool) -> Dict[str, Any]:
    base_url, key = _supabase_env()
    offset, page_size = 0, 1000
    total, need_patch, cancelled, applied = 0, 0, 0, 0

    while True:
        qs = urllib.parse.urlencode({
            "select": "id,title,faculty_name,professor_name,category",
            "university_id": f"eq.{univ_id}",
            "academic_year": f"eq.{year}",
            "order": "id.asc",
        })
        req = urllib.request.Request(
            f"{base_url}/rest/v1/courses?{qs}",
            headers={
                "apikey": key,
                "Authorization": f"Bearer {key}",
                "Range-Unit": "items",
                "Range": f"{offset}-{offset + page_size - 1}",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                rows = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            if exc.code == 416:
                break
            raise
        if not rows:
            break
        for r in rows:
            total += 1
            if is_cancelled_course(str(r.get("title") or "")):
                cancelled += 1
            patch, _ = clean_course_record(r)
            if patch:
                need_patch += 1
                if apply_changes:
                    preq = urllib.request.Request(
                        f"{base_url}/rest/v1/courses?id=eq.{r['id']}",
                        data=json.dumps(patch, ensure_ascii=False).encode("utf-8"),
                        headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json", "Prefer": "return=minimal"},
                        method="PATCH",
                    )
                    with urllib.request.urlopen(preq, timeout=20):
                        applied += 1
        if len(rows) < page_size:
            break
        offset += len(rows)

    return {"univ_id": univ_id, "total_scanned": total, "need_cleanup": need_patch, "cancelled_detected": cancelled, "applied": applied}


def _resolve_target_univs(univ_arg: str) -> List[str]:
    if univ_arg.strip().upper() == "ALL":
        with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
            return [u["id"] for u in json.load(f)["universities"]]
    return [u.strip() for u in univ_arg.split(",") if u.strip()]


def run_self_test() -> None:
    assert normalize_professor_name_jp("吉原　雅人　教授") == "吉原 雅人"
    assert classify_course_category_jp("TOEIC実践英語Ⅰ", "法学部") == "外国語"
    assert classify_course_category_jp("専門演習Ⅰ(A1)", "法学部") == "専門必修"
    assert is_cancelled_course("経済学（休講）") is True
    assert len(_resolve_target_univs("ALL")) == 50
    print("[SELF-TEST PASSED] v8.0 Data Quality & Normalization Engine verified.")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v8.0 Data Quality & Normalization Engine")
    parser.add_argument("--univ", default="ritsumeikan", help="University ID, comma-separated IDs, or ALL")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--apply", action="store_true", help="Write cleaned fields back to Supabase")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return
    targets = _resolve_target_univs(args.univ)
    results = []
    for uid in targets:
        res = audit_and_clean_db(uid, args.year, args.apply)
        if res["total_scanned"] > 0 or len(targets) == 1:
            results.append(res)
    payload: Any = results[0] if len(targets) == 1 and results else results
    print(json.dumps(payload, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
