#!/usr/bin/env python3
"""
KomaNavi v13.10 — Bidirectional Crawler <-> Frontend/RPC Contract Validator
===========================================================================
Implements `scripts/lib/app_contract_validator.py`:
  1. Canonical `semester` normalization (13 allowed values) and `category`
     normalization (8 allowed values) matching `public.courses` v13 constraints.
  2. Full `V10StructuredTags` & `SyllabusFactCard.tsx` contract enforcement:
       - `rakutan_score`: int in 10..100
       - `has_final_exam`: bool
       - `delivery_mode`: '対面' | 'オンライン' | 'ハイブリッド'
       - `attendance_required`: bool
       - `open_book_exam`: bool
       - `textbook_required`: bool
       - `exam_ratio`: int | None in 0..100
       - `report_ratio`: int | None in 0..100
       - `participation_ratio`: int | None in 0..100
       - `language`: str (non-empty, defaults to '日本語')
  3. Automatic 100% proportional ratio normalization when `exam_ratio + report_ratio +
     participation_ratio > 100`, absorbing rounding residuals into the largest item.
  4. Bidirectional AI tips cache contract helper matching `search_courses_v9`
     (`has_ai_tips = (status == 'ready')`) and `promote_university_batch_v13`
     (`syllabus_hash` change -> `status = 'stale'`).

Usage:
  python scripts/lib/app_contract_validator.py --self-test
"""

from __future__ import annotations

import argparse
import json
import unicodedata
from typing import Any, Dict, Optional, Tuple

ALLOWED_SEMESTERS: Tuple[str, ...] = (
    "春学期",
    "秋学期",
    "通年",
    "Sセメスター",
    "Aセメスター",
    "前期",
    "後期",
    "集中",
    "第1クォーター",
    "第2クォーター",
    "第3クォーター",
    "第4クォーター",
    "その他",
)

ALLOWED_CATEGORIES: Tuple[str, ...] = (
    "教養",
    "外国語",
    "専門必修",
    "専門選択",
    "ゼミ・演習",
    "教職・資格",
    "自由",
    "その他",
)

ALLOWED_DELIVERY_MODES: Tuple[str, ...] = (
    "対面",
    "オンライン",
    "ハイブリッド",
)


class AppContractViolationError(ValueError):
    """Raised when a course record or structured_tags payload violates the KomaNavi app contract."""


def normalize_semester_v13(raw_semester: Optional[str]) -> str:
    """Normalize arbitrary Japanese university semester labels into the 13 canonical values."""
    s = unicodedata.normalize("NFKC", (raw_semester or "")).strip()
    if not s:
        return "その他"
    if s in ALLOWED_SEMESTERS:
        return s

    mapping_rules: Tuple[Tuple[Tuple[str, ...], str], ...] = (
        (("第1クォーター", "1Q", "１Q", "第1ターム", "春1期", "前1期"), "第1クォーター"),
        (("第2クォーター", "2Q", "２Q", "第2ターム", "春2期", "前2期"), "第2クォーター"),
        (("第3クォーター", "3Q", "３Q", "第3ターム", "秋1期", "後1期"), "第3クォーター"),
        (("第4クォーター", "4Q", "４Q", "第4ターム", "秋2期", "後2期"), "第4クォーター"),
        (("Sセメ", "S1", "S2"), "Sセメスター"),
        (("Aセメ", "A1", "A2"), "Aセメスター"),
        (("通年", "年間"), "通年"),
        (("集中", "オンデマンド随時", "夏季集中", "冬季集中"), "集中"),
        (("前期", "前学期"), "前期"),
        (("後期", "後学期"), "後期"),
        (("春学期", "春期", "春"), "春学期"),
        (("秋学期", "秋期", "秋"), "秋学期"),
    )
    for keywords, target in mapping_rules:
        if any(k in s for k in keywords):
            return target
    return "その他"


def normalize_category_v13(raw_category: Optional[str], title_hint: str = "") -> str:
    """Normalize course category into the 8 canonical KomaNavi categories."""
    c = unicodedata.normalize("NFKC", (raw_category or "")).strip()
    if c in ALLOWED_CATEGORIES:
        return c

    combined = f"{c} {unicodedata.normalize('NFKC', title_hint or '')}"
    if any(k in combined for k in ("ゼミ", "演習", "卒業論文", "卒業研究", "輪講")):
        return "ゼミ・演習"
    if any(k in combined for k in ("教職", "資格", "司書", "学芸員", "介護")):
        return "教職・資格"
    if any(k in combined for k in ("英語", "外国語", "ドイツ語", "フランス語", "中国語", "韓国語", "朝鮮語", "スペイン語", "語学")):
        return "外国語"
    if any(k in combined for k in ("専門必修", "必修科目", "必修")):
        return "専門必修"
    if any(k in combined for k in ("専門選択", "選択必修", "専門基幹", "専門展開", "専門")):
        return "専門選択"
    if any(k in combined for k in ("教養", "共通教育", "全学共通", "基礎科目", "リベラルアーツ", "一般教育")):
        return "教養"
    if any(k in combined for k in ("自由", "随意")):
        return "自由"
    return "その他"


def _coerce_optional_ratio(val: Any, field_name: str) -> Optional[int]:
    if val is None or val == "":
        return None
    if isinstance(val, bool):
        raise AppContractViolationError(f"{field_name} cannot be boolean")
    try:
        num = float(val)
    except (TypeError, ValueError) as exc:
        raise AppContractViolationError(f"{field_name} must be numeric or null, got {val!r}") from exc
    if num < 0:
        raise AppContractViolationError(f"{field_name} must be >= 0, got {num}")
    return int(round(num))


def normalize_eval_ratios(
    exam_ratio: Any,
    report_ratio: Any,
    participation_ratio: Any,
) -> Tuple[Optional[int], Optional[int], Optional[int]]:
    """
    Validate and proportionally normalize `(exam_ratio, report_ratio, participation_ratio)`.
    If their sum exceeds 100, scales all non-null components proportionally to sum to 100
    and assigns any rounding residual (`100 - sum(rounded)`) to the largest original component.
    """
    r_exam = _coerce_optional_ratio(exam_ratio, "exam_ratio")
    r_report = _coerce_optional_ratio(report_ratio, "report_ratio")
    r_part = _coerce_optional_ratio(participation_ratio, "participation_ratio")

    present = [
        ("exam", r_exam),
        ("report", r_report),
        ("part", r_part),
    ]
    non_null = [(k, v) for k, v in present if v is not None]
    if not non_null:
        return None, None, None

    total = sum(v for _, v in non_null)
    if total <= 100:
        return r_exam, r_report, r_part

    scaled: Dict[str, int] = {k: int(round((v * 100.0) / float(total))) for k, v in non_null}
    residual = 100 - sum(scaled.values())
    if residual != 0:
        # Apply rounding residual to the item with the largest original value (stable tie-break order)
        order_priority = {"exam": 0, "report": 1, "part": 2}
        max_key = max(non_null, key=lambda item: (item[1], -order_priority[item[0]]))[0]
        scaled[max_key] = max(0, min(100, scaled[max_key] + residual))

    return (
        scaled.get("exam") if r_exam is not None else None,
        scaled.get("report") if r_report is not None else None,
        scaled.get("part") if r_part is not None else None,
    )


def _normalize_delivery_mode(raw_mode: Any) -> str:
    m = unicodedata.normalize("NFKC", str(raw_mode or "")).strip()
    if m in ALLOWED_DELIVERY_MODES:
        return m
    if any(k in m for k in ("ハイブリッド", "併用", "ハイフレックス", "対面・オンライン")):
        return "ハイブリッド"
    if any(k in m for k in ("オンライン", "遠隔", "オンデマンド", "Zoom", "Web")):
        return "オンライン"
    return "対面"


def validate_and_normalize_structured_tags(raw_tags: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Validate and normalize `structured_tags` against the exact `V10StructuredTags`
    and `SyllabusFactCard.tsx` contract.
    """
    if raw_tags is None:
        tags: Dict[str, Any] = {}
    elif isinstance(raw_tags, dict):
        tags = dict(raw_tags)
    else:
        raise AppContractViolationError(f"structured_tags must be a JSON object, got {type(raw_tags).__name__}")

    exam_r, report_r, part_r = normalize_eval_ratios(
        tags.get("exam_ratio"),
        tags.get("report_ratio"),
        tags.get("participation_ratio"),
    )

    raw_score = tags.get("rakutan_score", 55)
    if isinstance(raw_score, bool):
        raise AppContractViolationError("rakutan_score cannot be boolean")
    try:
        score_int = int(round(float(raw_score)))
    except (TypeError, ValueError) as exc:
        raise AppContractViolationError(f"rakutan_score must be numeric, got {raw_score!r}") from exc
    rakutan_score = max(10, min(100, score_int))

    delivery_mode = _normalize_delivery_mode(tags.get("delivery_mode"))

    has_final_exam_raw = tags.get("has_final_exam")
    if isinstance(has_final_exam_raw, bool):
        has_final_exam = has_final_exam_raw
    else:
        has_final_exam = bool(exam_r is not None and exam_r > 0)

    attendance_raw = tags.get("attendance_required")
    attendance_required = bool(attendance_raw) if isinstance(attendance_raw, bool) else True

    open_book_raw = tags.get("open_book_exam")
    open_book_exam = bool(open_book_raw) if isinstance(open_book_raw, bool) else False

    textbook_raw = tags.get("textbook_required")
    textbook_required = bool(textbook_raw) if isinstance(textbook_raw, bool) else False

    lang_raw = unicodedata.normalize("NFKC", str(tags.get("language") or "日本語")).strip()
    language = lang_raw if lang_raw else "日本語"

    normalized = {
        "rakutan_score": rakutan_score,
        "has_final_exam": has_final_exam,
        "delivery_mode": delivery_mode,
        "attendance_required": attendance_required,
        "open_book_exam": open_book_exam,
        "textbook_required": textbook_required,
        "exam_ratio": exam_r,
        "report_ratio": report_r,
        "participation_ratio": part_r,
        "language": language,
    }

    # Final strict contract post-check
    assert 10 <= normalized["rakutan_score"] <= 100
    assert normalized["delivery_mode"] in ALLOWED_DELIVERY_MODES
    present_sum = sum(x for x in (exam_r, report_r, part_r) if x is not None)
    if present_sum > 100:
        raise AppContractViolationError(f"Normalized evaluation ratios still exceed 100: {normalized}")

    return normalized


def validate_and_normalize_course_contract(record: Dict[str, Any]) -> Dict[str, Any]:
    """
    Validate and normalize a full course dictionary against the KomaNavi app & RPC contract.
    """
    if not isinstance(record, dict):
        raise AppContractViolationError("Course record must be a dict")

    out = dict(record)
    code = str(out.get("course_code") or "").strip()
    title = unicodedata.normalize("NFKC", str(out.get("title") or "")).strip()
    if not code:
        raise AppContractViolationError("course_code is required")
    if not title:
        raise AppContractViolationError(f"title is required for course_code={code}")

    out["course_code"] = code
    out["title"] = title
    out["semester"] = normalize_semester_v13(out.get("semester"))
    out["category"] = normalize_category_v13(out.get("category"), title_hint=title)
    out["structured_tags"] = validate_and_normalize_structured_tags(out.get("structured_tags"))
    return out


def evaluate_ai_tips_cache_state(
    current_tip_status: Optional[str],
    old_syllabus_hash: Optional[str],
    new_syllabus_hash: Optional[str],
) -> Dict[str, Any]:
    """
    Bidirectional AI tips invalidation & `search_courses_v9.has_ai_tips` contract helper:
      - If `old_syllabus_hash != new_syllabus_hash` and `current_tip_status in ('ready', 'pending')`,
        transitions immediately to `'stale'`.
      - `has_ai_tips` is `True` ONLY when resulting status is `'ready'`.
    """
    status = (current_tip_status or "").strip() or None
    hash_changed = bool(old_syllabus_hash and new_syllabus_hash and old_syllabus_hash != new_syllabus_hash)

    next_status = status
    invalidated = False
    if hash_changed and status in ("ready", "pending"):
        next_status = "stale"
        invalidated = True

    return {
        "previous_status": status,
        "next_status": next_status,
        "invalidated_to_stale": invalidated,
        "has_ai_tips": (next_status == "ready"),
        "requires_regeneration_on_view": (next_status == "stale"),
    }


def run_self_test() -> None:
    """
    Verify:
      1. Semester & category normalization across quarters, S/A semesters, seminars, foreign languages.
      2. Proportional 100% ratio normalization with rounding residual applied to the largest item.
      3. Strict rejection of negative / malformed ratio values (`AppContractViolationError`).
      4. `rakutan_score` clamping (10..100) & full `SyllabusFactCard` key presence.
      5. `stale` AI tips invalidation -> `has_ai_tips == False` & `requires_regeneration_on_view == True`.
    """
    assert normalize_semester_v13("2026年度 1Q") == "第1クォーター"
    assert normalize_semester_v13("S1・S2") == "Sセメスター"
    assert normalize_category_v13("", title_hint="法学専門演習（ゼミ）") == "ゼミ・演習"
    assert normalize_category_v13("教職に関する科目") == "教職・資格"

    # Ratio sum = 150 (70 + 50 + 30) -> 47 + 33 + 20 = 100; test uneven 50 + 50 + 50 = 150 -> 34 + 33 + 33 = 100!
    e1, r1, p1 = normalize_eval_ratios(50, 50, 50)
    assert (e1, r1, p1) == (34, 33, 33) and (e1 + r1 + p1) == 100

    e2, r2, p2 = normalize_eval_ratios(80, 40, None)
    assert (e2, r2, p2) == (67, 33, None) and (e2 + r2) == 100

    # Negative ratio must raise AppContractViolationError
    neg_blocked = False
    try:
        normalize_eval_ratios(-10, 50, 50)
    except AppContractViolationError:
        neg_blocked = True
    assert neg_blocked is True, "Negative exam_ratio must raise AppContractViolationError"

    normalized_course = validate_and_normalize_course_contract(
        {
            "course_code": "LAW-101",
            "title": "憲法基礎演習",
            "semester": "春1期",
            "category": "専門",
            "structured_tags": {
                "rakutan_score": 135,
                "delivery_mode": "Zoom遠隔授業",
                "exam_ratio": 60,
                "report_ratio": 60,
                "participation_ratio": 30,
                "open_book_exam": True,
            },
        }
    )
    st = normalized_course["structured_tags"]
    assert normalized_course["semester"] == "第1クォーター"
    assert normalized_course["category"] == "ゼミ・演習"
    assert st["rakutan_score"] == 100
    assert st["delivery_mode"] == "オンライン"
    assert (st["exam_ratio"] + st["report_ratio"] + st["participation_ratio"]) == 100
    assert st["language"] == "日本語"

    cache_ready = evaluate_ai_tips_cache_state("ready", "hash_v1", "hash_v1")
    assert cache_ready["has_ai_tips"] is True and cache_ready["invalidated_to_stale"] is False

    cache_stale = evaluate_ai_tips_cache_state("ready", "hash_v1", "hash_v2")
    assert cache_stale["next_status"] == "stale"
    assert cache_stale["has_ai_tips"] is False
    assert cache_stale["requires_regeneration_on_view"] is True

    print(
        "[SELF-TEST PASSED] app_contract_validator verified "
        "(13-semesters=OK, 8-categories=OK, ratio-100%-norm=OK, stale-tips=OK)."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v13 Bidirectional App Contract Validator")
    parser.add_argument("--self-test", action="store_true", help="Run built-in unit self-test")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return
    parser.error("Use --self-test or import validate_and_normalize_course_contract")


if __name__ == "__main__":
    main()
