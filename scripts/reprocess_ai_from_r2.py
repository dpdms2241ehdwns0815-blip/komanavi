#!/usr/bin/env python3
"""
KomaNavi Data Pipeline — R2-Backed AI Batch Reprocessor (`scripts/reprocess_ai_from_r2.py`)
===========================================================================================
Re-generates course AI outputs directly from Private R2 (`komanavi-raw-syllabi`) without
re-crawling 46 Japanese universities when `ai_schema_version` increments!

Modes:
  - `--mode batch`: Builds Gemini Batch API JSONL (50% discount) for bulk submission/collection
  - `--mode single`: Runs 3-tier routed `ai_router.route_ai_request()` with SHA-256 permanent caching
  - Preserves existing Japanese AI study tips prompt structure (never forces spec-card compression)

Usage:
  python scripts/reprocess_ai_from_r2.py --self-test
  python scripts/reprocess_ai_from_r2.py --year 2026 --target-schema-version 2 --mode batch --dry-run
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from lib.ai_router import (  # noqa: E402
    build_gemini_generation_payload,
    resolve_model_for_tier,
    route_ai_request,
    should_regenerate_review_summary,
)
from lib.db_skip_helper import load_env  # noqa: E402
from lib.r2_raw_archive import (  # noqa: E402
    R2Config,
    R2SigV4Client,
    archive_course_raw_to_r2,
    fetch_course_raw_from_r2,
)

DEFAULT_BATCH_DIR = REPO_ROOT / "data" / "ai_batches"


def build_course_ai_prompt_from_raw(raw_course: Dict[str, Any]) -> str:
    """
    Build Japanese syllabus analysis prompt from R2 raw syllabus archive while preserving
    existing rich study-tips output format (never forces spec-card shrinkage).
    """
    title = str(raw_course.get("title") or "未定")
    prof = str(raw_course.get("professor_name") or "未定")
    code = str(raw_course.get("course_code") or "")
    eval_txt = str(raw_course.get("eval_breakdown") or "")
    raw_text = str(raw_course.get("raw_syllabus_text") or "")[:6000]
    return (
        f"科目コード: {code}\n"
        f"講義名: {title}\n"
        f"担当教員: {prof}\n"
        f"評価方法: {eval_txt}\n\n"
        "以下は公開シラバス原文です。既存のコマナビAI攻略フォーマット"
        "(summary_jp, tags 4件, ai_study_tips 8項目, sample_review)を保ったまま、"
        "日本語で履修判断と単位取得に役立つ分析JSONを生成してください。\n\n"
        f"<syllabus_raw>\n{raw_text}\n</syllabus_raw>"
    )


def select_keys_needing_reprocess(
    r2_objects: Sequence[Dict[str, Any]],
    db_meta_by_r2_key: Optional[Dict[str, Dict[str, Any]]],
    *,
    target_schema_version: int,
) -> List[str]:
    """Select R2 keys whose `ai_schema_version < target_schema_version` or `ai_status != 'done'`."""
    meta = db_meta_by_r2_key or {}
    selected: List[str] = []
    for obj in r2_objects:
        key = str(obj.get("key") or "").strip()
        if not key.endswith(".json.gz"):
            continue
        info = meta.get(key) or {}
        cur_ver = int(info.get("ai_schema_version") or 0)
        cur_status = str(info.get("ai_status") or "pending").lower()
        if cur_ver < int(target_schema_version) or cur_status != "done":
            selected.append(key)
    return selected


def build_gemini_batch_jsonl(
    records: Sequence[Tuple[str, Dict[str, Any]]],
    *,
    tier: str = "quality",
    out_path: Path,
) -> Dict[str, Any]:
    """Write Gemini Batch API JSONL (50% discount format) to `out_path`."""
    model = resolve_model_for_tier(tier)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(f".{os.getpid()}.tmp")
    count = 0
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        for r2_key, raw_course in records:
            prompt = build_course_ai_prompt_from_raw(raw_course)
            req_body = build_gemini_generation_payload(prompt, tier=tier, temperature=0.2)
            line_obj = {
                "key": r2_key,
                "request": req_body,
            }
            f.write(json.dumps(line_obj, ensure_ascii=False) + "\n")
            count += 1
    os.replace(tmp, out_path)
    return {
        "jsonl_path": str(out_path),
        "model": model,
        "tier": tier,
        "request_count": count,
        "bytes": out_path.stat().st_size,
    }


def reprocess_from_r2(
    academic_year: int = 2026,
    *,
    univ_id: str = "",
    target_schema_version: int = 2,
    mode: str = "batch",
    tier: str = "quality",
    limit: int = 0,
    dry_run: bool = False,
    batch_dir: Path = DEFAULT_BATCH_DIR,
    r2_client: Optional[R2SigV4Client] = None,
    db_meta_by_r2_key: Optional[Dict[str, Dict[str, Any]]] = None,
    ai_caller_fn: Optional[Callable[[str, Dict[str, Any]], str]] = None,
    cache_path: Optional[Path] = None,
    ledger_path: Optional[Path] = None,
) -> Dict[str, Any]:
    """Read Private R2 raw syllabi and either build Batch JSONL or run 3-tier single-item routing."""
    r2 = r2_client or R2SigV4Client(R2Config.from_env())
    prefix = f"raw_syllabi/{academic_year}/{univ_id}/" if univ_id else f"raw_syllabi/{academic_year}/"
    objs = r2.list_objects(r2.config.bucket_raw, prefix=prefix)
    keys = select_keys_needing_reprocess(objs, db_meta_by_r2_key, target_schema_version=target_schema_version)
    if limit > 0:
        keys = keys[:limit]

    loaded: List[Tuple[str, Dict[str, Any]]] = []
    for k in keys:
        loaded.append((k, fetch_course_raw_from_r2(k, client=r2)))

    if mode == "batch":
        ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        out_file = batch_dir / f"batch_{academic_year}_v{target_schema_version}_{ts}.jsonl"
        batch_info = build_gemini_batch_jsonl(loaded, tier=tier, out_path=out_file)
        return {
            "mode": "batch",
            "dry_run": dry_run,
            "prefix": prefix,
            "selected_count": len(keys),
            **batch_info,
        }

    # Single-item routed mode (with permanent SHA-256 cache + hard budget guard)
    succeeded = 0
    cache_hits = 0
    failed = 0
    for _, raw_course in loaded:
        prompt = build_course_ai_prompt_from_raw(raw_course)
        if dry_run:
            succeeded += 1
            continue
        kwargs: Dict[str, Any] = {
            "tier": tier,
            "schema_version": target_schema_version,
            "caller_fn": ai_caller_fn,
        }
        if cache_path is not None:
            kwargs["cache_path"] = cache_path
        if ledger_path is not None:
            kwargs["ledger_path"] = ledger_path
        res = route_ai_request(prompt, **kwargs)
        if res.ok:
            succeeded += 1
            if res.cache_hit:
                cache_hits += 1
        else:
            failed += 1

    return {
        "mode": "single",
        "dry_run": dry_run,
        "prefix": prefix,
        "selected_count": len(keys),
        "succeeded": succeeded,
        "cache_hits": cache_hits,
        "failed": failed,
        "model": resolve_model_for_tier(tier),
    }


def run_self_test() -> None:
    """Verify R2-only AI batch JSONL generation, schema filtering, and single-mode routing offline."""
    import urllib.parse

    store: Dict[Tuple[str, str], bytes] = {}

    def fake_transport(method: str, url: str, _headers: Dict[str, str], body: bytes, _t: float) -> Tuple[int, Dict[str, str], bytes]:
        parsed = urllib.parse.urlparse(url)
        parts = parsed.path.lstrip("/").split("/", 1)
        bkt = parts[0]
        key = parts[1] if len(parts) > 1 else ""
        if method == "PUT":
            store[(bkt, key)] = body
            return 200, {"ETag": '"ok"'}, b""
        if method == "GET" and parsed.query and "list-type=2" in parsed.query:
            qs = urllib.parse.parse_qs(parsed.query)
            pref = (qs.get("prefix") or [""])[0]
            items = [
                f"<Contents><Key>{k}</Key><Size>{len(v)}</Size><ETag>\"ok\"</ETag></Contents>"
                for (b, k), v in sorted(store.items())
                if b == bkt and k.startswith(pref)
            ]
            return 200, {}, f"<ListBucketResult><IsTruncated>false</IsTruncated>{''.join(items)}</ListBucketResult>".encode("utf-8")
        if method == "GET" and (bkt, key) in store:
            return 200, {}, store[(bkt, key)]
        return 404, {}, b"NotFound"

    cfg = R2Config(account_id="acc01", access_key_id="key01", secret_access_key="sec01")
    r2 = R2SigV4Client(cfg, transport_fn=fake_transport)

    k1 = archive_course_raw_to_r2(
        {"university_id": "ritsumei", "academic_year": "2026", "course_code": "C01", "title": "民法Ⅰ", "raw_syllabus_text": "定期試験80%"},
        2026,
        "ritsumei",
        client=r2,
    )["raw_r2_key"]
    k2 = archive_course_raw_to_r2(
        {"university_id": "ritsumei", "academic_year": "2026", "course_code": "C02", "title": "刑法Ⅰ", "raw_syllabus_text": "レポート100%"},
        2026,
        "ritsumei",
        client=r2,
    )["raw_r2_key"]

    db_meta = {
        k1: {"ai_schema_version": 1, "ai_status": "done"},  # needs v2 upgrade
        k2: {"ai_schema_version": 2, "ai_status": "done"},  # already v2 -> skip!
    }
    prompt_preview = build_course_ai_prompt_from_raw(
        {"course_code": "C01", "title": "民法Ⅰ", "professor_name": "山田", "raw_syllabus_text": "定期試験80%"}
    )
    assert "ai_study_tips" in prompt_preview and "民法Ⅰ" in prompt_preview
    picked = select_keys_needing_reprocess([{"key": k1}, {"key": k2}], db_meta, target_schema_version=2)
    assert picked == [k1]

    with tempfile.TemporaryDirectory() as td:
        batch_res = reprocess_from_r2(
            2026,
            univ_id="ritsumei",
            target_schema_version=2,
            mode="batch",
            dry_run=True,
            batch_dir=Path(td),
            r2_client=r2,
            db_meta_by_r2_key=db_meta,
        )
        assert batch_res["selected_count"] == 1 and batch_res["request_count"] == 1
        lines = Path(batch_res["jsonl_path"]).read_text(encoding="utf-8").strip().splitlines()
        assert len(lines) == 1 and json.loads(lines[0])["key"] == k1

        single_res = reprocess_from_r2(
            2026,
            univ_id="ritsumei",
            target_schema_version=2,
            mode="single",
            dry_run=False,
            r2_client=r2,
            db_meta_by_r2_key=db_meta,
            ai_caller_fn=lambda _m, _p: '{"summary_jp":"OK"}',
            cache_path=Path(td) / "cache.json",
            ledger_path=Path(td) / "ledger.json",
        )
        assert single_res["succeeded"] == 1 and single_res["failed"] == 0
        assert should_regenerate_review_summary(10, 3) is True

    print("[SELF-TEST PASSED] reprocess_ai_from_r2.py verified (R2-Only=OK, SchemaFilter=OK, BatchJSONL=OK, SingleRoute=OK).")


def main() -> None:
    load_env()
    parser = argparse.ArgumentParser(description="KomaNavi R2-Backed AI Batch Reprocessor")
    parser.add_argument("--year", type=int, default=2026)
    parser.add_argument("--univ", default="", help="Optional single university ID filter")
    parser.add_argument("--target-schema-version", type=int, default=2)
    parser.add_argument("--mode", choices=["batch", "single"], default="batch")
    parser.add_argument("--tier", choices=["bulk", "quality", "patch"], default="quality")
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    res = reprocess_from_r2(
        academic_year=args.year,
        univ_id=args.univ,
        target_schema_version=args.target_schema_version,
        mode=args.mode,
        tier=args.tier,
        limit=args.limit,
        dry_run=args.dry_run,
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
