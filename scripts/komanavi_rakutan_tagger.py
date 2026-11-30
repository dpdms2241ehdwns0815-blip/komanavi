#!/usr/bin/env python3
"""
KomaNavi v10.0 — Precision Japanese Syllabus Tag & Rakutan(楽単) Scorer
=======================================================================
Extracts high-precision structured Japanese filter tags from 100%-full
syllabus text across all 47 Japanese universities:
  - exam_ratio / report_ratio / participation_ratio (0-100)
  - has_final_exam (bool)
  - delivery_mode ('対面' | 'オンライン' | 'ハイブリッド')
  - attendance_required (bool)
  - open_book_exam (bool — 持込可 / 参照可)
  - textbook_required (bool — 教科書購入必須 vs 指定なし/配布資料)
  - rakutan_score (0-100 heuristic score for app "楽単フィルター" sorting)

Usage:
  python scripts/komanavi_rakutan_tagger.py --self-test
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from lib.db_skip_helper import get_supabase_env  # noqa: E402

REGISTRY_PATH = os.path.join(SCRIPT_DIR, "komanavi_verified_urls_50.json")
BUCKET_NAME = os.environ.get("KOMANAVI_STORAGE_BUCKET", "syllabus-raw")

_RE_EXAM = re.compile(r"(?:定期試験|期末試験|筆記試験|期末テスト|中間試験|試験)[^\d%％、。なし]{0,12}(\d{1,3})\s*[%％]")
_RE_REPORT = re.compile(r"(?:期末レポート|最終レポート|リサーチペーパー|レポート|課題提出|課題)[^\d%％、。]{0,12}(\d{1,3})\s*[%％]")
_RE_PARTIC = re.compile(r"(?:平常点|リアクションペーパー|小テスト|出席点|授業参加|取組状況|ディスカッション)[^\d%％、。]{0,12}(\d{1,3})\s*[%％]")


def _safe_pct(m: Optional[re.Match]) -> Optional[int]:
    if not m:
        return None
    val = int(m.group(1))
    return val if 0 <= val <= 100 else None


def extract_v10_tags_jp(
    full_text: str,
    eval_breakdown: str = "",
    exam_info: str = "",
    attendance_policy: str = "",
) -> Dict[str, Any]:
    combined = "\n".join(x for x in (eval_breakdown, exam_info, attendance_policy, full_text) if x)

    exam_ratio = _safe_pct(_RE_EXAM.search(combined))
    report_ratio = _safe_pct(_RE_REPORT.search(combined))
    participation_ratio = _safe_pct(_RE_PARTIC.search(combined))

    has_final_exam = bool(
        (exam_ratio is not None and exam_ratio > 0)
        or any(k in combined for k in ("定期試験", "期末試験", "筆記試験", "試験を実施", "試験を行う"))
    )
    if any(k in combined for k in ("試験なし", "定期試験は行わない", "試験は実施しない", "筆記試験は行わない", "レポートのみ", "平常点評価 100", "上記以外の試験・レポート、平常点評価\n100")):
        if exam_ratio is None or exam_ratio == 0:
            has_final_exam = False

    if any(k in combined for k in ("ハイブリッド", "ハイフレックス", "対面とオンライン", "併用")):
        delivery_mode = "ハイブリッド"
    elif any(k in combined for k in ("オンデマンド", "オンライン", "遠隔授業", "Zoom", "Web授業", "VOD授業")):
        delivery_mode = "オンライン"
    else:
        delivery_mode = "対面"

    attendance_required = True
    if any(k in combined for k in ("出席は取らない", "出席点なし", "出席を評価に含めない", "出席確認なし")):
        attendance_required = False

    open_book_exam = bool(
        any(k in combined for k in ("持込可", "持ち込み可", "持込許可", "参照可", "ノート持込", "教科書持込可"))
        and not any(k in combined for k in ("持込不可", "持ち込み不可"))
    )

    textbook_required = True
    if any(k in combined for k in ("教科書は指定しない", "指定教科書なし", "教科書なし", "プリントを配布", "資料を配布", "購入不要")):
        textbook_required = False

    # Compute transparent 0-100 Rakutan (楽単) heuristic score
    score = 50
    if not has_final_exam:
        score += 20
    elif exam_ratio is not None and exam_ratio >= 70:
        score -= 15
    if delivery_mode == "オンライン":
        score += 15
    elif delivery_mode == "ハイブリッド":
        score += 5
    if not attendance_required:
        score += 10
    if open_book_exam:
        score += 10
    if report_ratio is not None and report_ratio >= 60 and not has_final_exam:
        score += 5
    if not textbook_required:
        score += 5
    score = max(0, min(100, score))

    return {
        "exam_ratio": exam_ratio,
        "report_ratio": report_ratio,
        "participation_ratio": participation_ratio,
        "has_final_exam": has_final_exam,
        "delivery_mode": delivery_mode,
        "attendance_required": attendance_required,
        "open_book_exam": open_book_exam,
        "textbook_required": textbook_required,
        "rakutan_score": score,
    }


def _download_bundle_safe(base_url: str, key: str, storage_path: str) -> Dict[str, Any]:
    encoded = "/".join(urllib.parse.quote(seg, safe="") for seg in storage_path.split("/"))
    req = urllib.request.Request(
        f"{base_url}/storage/v1/object/{BUCKET_NAME}/{encoded}",
        headers={"apikey": key, "Authorization": f"Bearer {key}"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(gzip.decompress(resp.read()).decode("utf-8"))


def tag_university_courses(univ_id: str, year: str, apply_changes: bool) -> Dict[str, Any]:
    base_url, key = get_supabase_env()
    offset, page_size = 0, 1000
    bundle_cache: Dict[str, Dict[str, Any]] = {}
    scanned, need_update, updated = 0, 0, 0

    while True:
        qs = urllib.parse.urlencode({
            "select": "id,course_code,eval_breakdown,exam_info,attendance_policy,syllabus_storage_path,structured_tags",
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
            scanned += 1
            sp = r.get("syllabus_storage_path") or ""
            full_text = ""
            if sp:
                if sp not in bundle_cache:
                    try:
                        bundle_cache[sp] = _download_bundle_safe(base_url, key, sp)
                    except Exception:
                        bundle_cache[sp] = {}
                full_text = str(bundle_cache[sp].get(r.get("course_code", ""), {}).get("raw_syllabus_text") or "")

            new_tags = extract_v10_tags_jp(
                full_text=full_text,
                eval_breakdown=str(r.get("eval_breakdown") or ""),
                exam_info=str(r.get("exam_info") or ""),
                attendance_policy=str(r.get("attendance_policy") or ""),
            )
            cur_tags = r.get("structured_tags") if isinstance(r.get("structured_tags"), dict) else {}
            if "language" in cur_tags:
                new_tags["language"] = cur_tags["language"]

            if new_tags != cur_tags:
                need_update += 1
                if apply_changes:
                    preq = urllib.request.Request(
                        f"{base_url}/rest/v1/courses?id=eq.{r['id']}",
                        data=json.dumps({"structured_tags": new_tags}, ensure_ascii=False).encode("utf-8"),
                        headers={
                            "apikey": key,
                            "Authorization": f"Bearer {key}",
                            "Content-Type": "application/json",
                            "Prefer": "return=minimal",
                        },
                        method="PATCH",
                    )
                    with urllib.request.urlopen(preq, timeout=20):
                        updated += 1

        if len(rows) < page_size:
            break
        offset += len(rows)

    return {"univ_id": univ_id, "scanned": scanned, "need_update": need_update, "updated": updated}


def _resolve_target_univs(univ_arg: str) -> List[str]:
    if univ_arg.strip().upper() == "ALL":
        with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
            return [u["id"] for u in json.load(f)["universities"]]
    return [u.strip() for u in univ_arg.split(",") if u.strip()]


def run_self_test() -> None:
    easy = extract_v10_tags_jp("オンデマンド授業。試験なし、レポート100%。出席確認なし。資料を配布するため教科書なし。")
    assert easy["has_final_exam"] is False
    assert easy["delivery_mode"] == "オンライン"
    assert easy["attendance_required"] is False
    assert easy["textbook_required"] is False
    assert easy["rakutan_score"] >= 90, f"Expected high rakutan score, got {easy}"

    hard = extract_v10_tags_jp("対面授業。定期試験 80%、平常点 20%。持込不可。毎回出席確認あり。")
    assert hard["has_final_exam"] is True and hard["exam_ratio"] == 80
    assert hard["open_book_exam"] is False
    assert hard["rakutan_score"] <= 40, f"Expected low rakutan score, got {hard}"
    assert len(_resolve_target_univs("ALL")) == 50
    print(f"[SELF-TEST PASSED] v10 Rakutan Tagger verified (easy={easy['rakutan_score']}, hard={hard['rakutan_score']}).")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v10 Rakutan Tag Batch Scorer")
    parser.add_argument("--univ", default="ALL", help="University ID, comma-separated IDs, or ALL")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--apply", action="store_true", help="Write recomputed structured_tags back to Supabase")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return

    targets = _resolve_target_univs(args.univ)
    results = []
    for uid in targets:
        res = tag_university_courses(uid, args.year, args.apply)
        if res["scanned"] > 0 or len(targets) == 1:
            results.append(res)
    print(json.dumps(results, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
