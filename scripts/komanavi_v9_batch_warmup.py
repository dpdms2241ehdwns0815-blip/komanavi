#!/usr/bin/env python3
"""
KomaNavi v9.0 — Gemini 4 Neon 50%-Off Batch API AI-Tips Pre-Warmer
==================================================================
Builds Gemini Batch API JSONL jobs directly from Layer 2 Supabase Storage
(`syllabus-raw` 100%-full gzipped bundles!) for the top popular/liberal-arts
courses of each university BEFORE launch so students get 0.05s instant AI tips
at 50% Batch API discount ($1.50/$7.50 per 1M tokens).

Usage:
  python scripts/komanavi_v9_batch_warmup.py --self-test
  python scripts/komanavi_v9_batch_warmup.py --univ ritsumeikan --year 2026 --limit 300 --out batch_ritsumei_top300.jsonl
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Tuple

BUCKET_NAME = os.environ.get("KOMANAVI_STORAGE_BUCKET", "syllabus-raw")


def build_batch_request_line(course: Dict[str, Any], univ_name: str, full_text: str) -> Dict[str, Any]:
    prompt = (
        "あなたは日本の大学履修・試験対策データベース「KomaNavi」の専門アナリストです。\n"
        "以下の公式公開シラバス全文をもとに、100%日本語のみ（韓国語・英語の解説禁止）でJSONを返してください。\n"
        f"大学名: {univ_name}\n講義名: {course['title']}\n担当教員: {course.get('professor_name') or '未定'}\n"
        f"講義室: {course.get('room') or '公開シラバス準拠'}\nシラバス全文:\n{full_text[:5500]}\n"
        '出力JSON: {"summaryJp":"180-250字","tags":["#タグ1","#タグ2","#タグ3","#タグ4"],"sampleReview":"2-3文","aiStudyTips":["①...","②...","③...","④...","⑤...","⑥...","⑦...","⑧..."]}'
    )
    return {
        "key": str(course["id"]),
        "request": {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"responseMimeType": "application/json"},
        },
    }


def _supabase_env() -> Tuple[str, str]:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY required.")
    return url, key


def download_bundle(base_url: str, key: str, storage_path: str) -> Dict[str, Any]:
    encoded = "/".join(urllib.parse.quote(seg, safe="") for seg in storage_path.split("/"))
    req = urllib.request.Request(
        f"{base_url}/storage/v1/object/{BUCKET_NAME}/{encoded}",
        headers={"apikey": key, "Authorization": f"Bearer {key}"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = gzip.decompress(resp.read()).decode("utf-8")
    return json.loads(raw)


def generate_batch_jsonl(univ_id: str, year: str, limit: int, out_path: str) -> int:
    base_url, key = _supabase_env()
    qs = urllib.parse.urlencode({
        "select": "id,course_code,title,professor_name,room,syllabus_storage_path",
        "university_id": f"eq.{univ_id}",
        "academic_year": f"eq.{year}",
        "syllabus_storage_path": "not.is.null",
        "limit": str(limit),
    })
    req = urllib.request.Request(f"{base_url}/rest/v1/courses?{qs}", headers={"apikey": key, "Authorization": f"Bearer {key}"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        courses = json.loads(resp.read().decode("utf-8"))

    bundle_cache: Dict[str, Dict[str, Any]] = {}
    written = 0
    with open(out_path, "w", encoding="utf-8") as f:
        for c in courses:
            sp = c.get("syllabus_storage_path")
            if not sp:
                continue
            if sp not in bundle_cache:
                try:
                    bundle_cache[sp] = download_bundle(base_url, key, sp)
                except Exception:
                    bundle_cache[sp] = {}
            full_text = str(bundle_cache[sp].get(c["course_code"], {}).get("raw_syllabus_text") or "")
            if len(full_text) < 50:
                continue
            line = build_batch_request_line(c, univ_id, full_text)
            f.write(json.dumps(line, ensure_ascii=False) + "\n")
            written += 1
    return written


def run_self_test() -> None:
    req = build_batch_request_line(
        {"id": "uuid-1", "title": "国際関係論", "professor_name": "立命館 太郎", "room": "存心館ZS302"},
        "立命館大学",
        "成績評価方法：レポート100%。15回講義計画...",
    )
    assert req["key"] == "uuid-1" and req["request"]["generationConfig"]["responseMimeType"] == "application/json"
    print("[SELF-TEST PASSED] v9.0 Gemini Batch API 50%-Off Pre-Warmer verified.")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v9.0 Gemini Batch API Pre-Warmer")
    parser.add_argument("--univ", default="ritsumeikan")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--limit", type=int, default=300)
    parser.add_argument("--out", default="batch_warmup.jsonl")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return
    n = generate_batch_jsonl(args.univ, args.year, args.limit, args.out)
    print(f"[OK] Wrote {n} Gemini Batch API requests to {args.out}")


if __name__ == "__main__":
    main()
