#!/usr/bin/env python3
"""
KomaNavi v6 Operations Toolkit (Features #1, #3, #7, #10)
=========================================================
- #1: 시라버스 HTML 변경 감지 및 Gemini 4 Neon 자가 복구 셀렉터 제안 (CrawlerHealthMonitor)
- #3: 교수명 표기 흔들림(表記ゆれ) 정규화 및 professor_aliases 매핑 생성
- #7: Gemini Batch API(50% 할인) + 프롬프트 캐싱 기반 신학기 상위 5% 사전 워밍업 JSONL 빌더
- #10: 시라버스 본문 기반 선수과목·연계강의 그래프(course_edges) 자동 추출기
"""

from __future__ import annotations

import json
import os
import re
import unicodedata
from collections import defaultdict
from typing import Any, Dict, List, Tuple


# =============================================================================
# [#1] 시라버스 HTML 변경 감지 & 자가 복구 셀렉터 제안
# =============================================================================

def check_crawl_health_and_suggest_fix(
    univ_id: str,
    prev_count: int,
    curr_count: int,
    sample_html: str,
    drop_threshold: float = 0.20,
) -> Dict[str, Any]:
    """수집 건수가 전주 대비 drop_threshold(20%) 이상 급감 시 자가 복구 진단 실행"""
    if prev_count <= 0:
        return {"status": "ok", "univ_id": univ_id, "curr_count": curr_count}

    drop_ratio = (prev_count - curr_count) / prev_count
    if drop_ratio < drop_threshold:
        return {
            "status": "ok",
            "univ_id": univ_id,
            "prev_count": prev_count,
            "curr_count": curr_count,
            "drop_ratio": round(drop_ratio, 4),
        }

    report: Dict[str, Any] = {
        "status": "alert_selector_drift",
        "univ_id": univ_id,
        "prev_count": prev_count,
        "curr_count": curr_count,
        "drop_ratio": round(drop_ratio, 4),
        "suggested_selectors": None,
    }

    api_key = os.environ.get("GEMINI_API_KEY")
    if api_key and sample_html:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=api_key)
        prompt = (
            f"大学ID={univ_id}のシラバスHTML構造が変更され、取得件数が{prev_count}件から{curr_count}件に急減しました。"
            "以下のHTML断片から、講義一覧リンク・講義タイトル・担当教員・曜時限を抽出するための"
            "BeautifulSoup CSSセレクタ修正案をJSON形式({listLinkSelector, titleSelector, professorSelector, slotSelector, note})で返してください。\n\n"
            + sample_html[:6000]
        )
        resp = client.models.generate_content(
            model="gemini-4-neon",
            contents=prompt,
            config=types.GenerateContentConfig(response_mime_type="application/json"),
        )
        report["suggested_selectors"] = json.loads(resp.text)
    return report


# =============================================================================
# [#3] 교수명 표기 흔들림(表記ゆれ) 정규화
# =============================================================================

KANJI_VARIANT_MAP = str.maketrans({
    "髙": "高", "﨑": "崎", "邊": "辺", "邉": "辺", "齋": "斎", "齊": "斉",
    "澤": "沢", "櫻": "桜", "廣": "広", 
})


def normalize_professor_name_jp(name: str) -> str:
    """全角/半角スペース・旧字体・記号揺れを統一して正規化キーを返す"""
    s = unicodedata.normalize("NFKC", name or "").strip()
    s = s.translate({ord("髙"): "高", ord("﨑"): "崎", ord("邊"): "辺", ord("邉"): "辺", ord("齋"): "斎", ord("齊"): "斉", ord("澤"): "沢", ord("櫻"): "桜", ord("廣"): "広"})
    s = re.sub(r"[\s\u3000・,，.．/／]+", "", s).lower()
    return s


def deduplicate_professors(raw_names: List[str]) -> Dict[str, List[str]]:
    """正規化キーごとに表記ゆれリストを統合"""
    groups: Dict[str, List[str]] = defaultdict(list)
    for n in raw_names:
        key = normalize_professor_name_jp(n)
        if key and n not in groups[key]:
            groups[key].append(n)
    return dict(groups)


# =============================================================================
# [#7] Gemini Batch API (50% 할인) 사전 워밍업 JSONL 빌더
# =============================================================================

BATCH_SYSTEM_INSTRUCTION_JP = (
    "あなたは日本の大学履修・試験対策データベース「KomaNavi」の専門アナリストです。"
    "100%日本語のみ（韓国語・英語の解説禁止）で、summaryJp(180〜250字)・tags(4個の#タグ)・"
    "sampleReview・aiStudyTips(①〜⑧の8項目、各150〜250字)を厳密なJSONで出力してください。"
)


def build_gemini_batch_warmup_jsonl(
    courses: List[Dict[str, Any]],
    university_name: str,
    top_ratio: float = 0.05,
    min_courses: int = 50,
    output_path: str = "gemini_batch_warmup_jp.jsonl",
) -> int:
    """
    教養必修・専門必修・人気科目を優先して上位5%(最低50件)を抽出し、
    Gemini Batch API投入用 JSONL を生成します（標準API比50%コスト削減）。
    """
    priority_rank = {"専門必修": 0, "教養": 1, "外国語": 2, "専門選択": 3, "自由": 4}
    sorted_courses = sorted(
        courses,
        key=lambda c: (priority_rank.get(c.get("category", "専門選択"), 5), -(c.get("credits", 2))),
    )
    target_n = min(len(sorted_courses), max(min_courses, int(len(sorted_courses) * top_ratio)))
    selected = sorted_courses[:target_n]

    with open(output_path, "w", encoding="utf-8") as fout:
        for c in selected:
            req = {
                "key": f"{c.get('university_id', 'univ')}_{c.get('course_code', 'code')}",
                "request": {
                    "system_instruction": {"parts": [{"text": BATCH_SYSTEM_INSTRUCTION_JP}]},
                    "contents": [{
                        "role": "user",
                        "parts": [{
                            "text": (
                                f"大学名: {university_name}\n講義名: {c.get('title')}\n"
                                f"教員: {c.get('professor_name')}\n学期: {c.get('semester')}\n"
                                f"シラバス抜粋:\n{str(c.get('raw_syllabus_text', ''))[:3000]}"
                            )
                        }],
                    }],
                    "generation_config": {
                        "response_mime_type": "application/json",
                        "thinking_config": {"thinking_level": "HIGH"},
                    },
                },
            }
            fout.write(json.dumps(req, ensure_ascii=False) + "\n")
    return len(selected)


# =============================================================================
# [#10] 先修科目・連携講義グラフ抽出 (course_edges)
# =============================================================================

PREREQ_PATTERNS = [
    re.compile(r"(?:履修済|先修|前提|受講済|基礎となる科目)[^。.\n]{0,40}「([^」]{2,30})」"),
    re.compile(r"([ァ-ヶ一-龠A-Za-z0-9]{2,20})\s*(?:を履修していること|の単位を修得していること)"),
]


def build_prerequisite_edges(courses: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """シラバス本文の履修条件から先修科目エッジを自動抽出"""
    title_to_code = {c["title"]: c["course_code"] for c in courses if c.get("title") and c.get("course_code")}
    edges: List[Dict[str, Any]] = []
    seen: set[Tuple[str, str]] = set()

    for c in courses:
        text = c.get("raw_syllabus_text", "") or ""
        target_code = c.get("course_code", "")
        if not text or not target_code:
            continue
        for pat in PREREQ_PATTERNS:
            for m in pat.finditer(text):
                cand = m.group(1).strip()
                if cand in title_to_code and title_to_code[cand] != target_code:
                    pair = (title_to_code[cand], target_code)
                    if pair not in seen:
                        seen.add(pair)
                        edges.append({
                            "source_course_code": pair[0],
                            "target_course_code": pair[1],
                            "edge_type": "prerequisite",
                            "weight": 0.90,
                        })
    return edges


if __name__ == "__main__":
    print("KomaNavi v6 Ops Toolkit ready (#1 Monitor, #3 Prof Normalize, #7 Batch Warmup, #10 Prereq Graph).")
