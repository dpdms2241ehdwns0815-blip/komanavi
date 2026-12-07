#!/usr/bin/env python3
"""
Read-only Cloudflare R2 status inspector (`scripts/r2_status.py`).

Uses R2 credentials from `.env.local` (fallback `.env`) to inspect:
  - `komanavi-catalog`: `catalog/{year}/manifest.json` & `catalog/{year}/_entries/*.json`
  - `komanavi-raw-syllabi`: `raw_syllabi/` & `legacy_supabase_raw/`

Performs ONLY S3-compatible GET requests (never writes or mutates R2/local state).
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from typing import Any, Dict, List, Optional, Tuple

SCRIPTS_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPTS_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from lib.db_skip_helper import load_env  # noqa: E402
from lib.r2_raw_archive import R2Config, sign_s3_v4_request  # noqa: E402
from lib.university_registry import registered_universities  # noqa: E402

KST = timezone(timedelta(hours=9))


def _http_get(url: str, headers: Dict[str, str], timeout_sec: float = 30.0) -> Tuple[int, bytes]:
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


def r2_get_json_optional(config: R2Config, bucket: str, key: str) -> Optional[Dict[str, Any]]:
    url, headers = sign_s3_v4_request(config, "GET", bucket, key)
    status, body = _http_get(url, headers)
    if status == 404:
        return None
    if status != 200:
        raise RuntimeError(f"R2 GET {bucket}/{key} failed (HTTP {status})")
    parsed = json.loads(body.decode("utf-8"))
    return parsed if isinstance(parsed, dict) else None


def parse_r2_timestamp(raw: Optional[str]) -> Optional[datetime]:
    val = (raw or "").strip()
    if not val:
        return None
    if val.endswith("Z"):
        val = val[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(val)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(KST)


def list_r2_prefix(
    config: R2Config,
    bucket: str,
    prefix: str = "",
    *,
    delimiter: Optional[str] = None,
    max_keys: int = 1000,
) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Read-only S3 ListObjectsV2 returning `(objects_with_mtime, common_prefixes)`."""
    objects: List[Dict[str, Any]] = []
    common_prefixes: List[str] = []
    token: Optional[str] = None

    while True:
        q: Dict[str, str] = {"list-type": "2", "max-keys": str(min(1000, max(1, max_keys)))}
        if prefix:
            q["prefix"] = prefix
        if delimiter:
            q["delimiter"] = delimiter
        if token:
            q["continuation-token"] = token

        url, headers = sign_s3_v4_request(config, "GET", bucket, "", query_params=q)
        status, body = _http_get(url, headers)
        if status != 200:
            raise RuntimeError(f"R2 LIST {bucket} prefix={prefix!r} failed (HTTP {status})")

        root = ET.fromstring(body.decode("utf-8", errors="replace"))
        ns = root.tag.split("}", 1)[0] + "}" if root.tag.startswith("{") else ""

        for item in root.findall(f"{ns}Contents"):
            k_el = item.find(f"{ns}Key")
            s_el = item.find(f"{ns}Size")
            m_el = item.find(f"{ns}LastModified")
            if k_el is not None and k_el.text:
                objects.append(
                    {
                        "key": k_el.text,
                        "size": int(s_el.text) if (s_el is not None and (s_el.text or "").isdigit()) else 0,
                        "last_modified": parse_r2_timestamp(m_el.text if m_el is not None else None),
                    }
                )

        for cp in root.findall(f"{ns}CommonPrefixes"):
            p_el = cp.find(f"{ns}Prefix")
            if p_el is not None and p_el.text:
                common_prefixes.append(p_el.text)

        trunc_el = root.find(f"{ns}IsTruncated")
        next_el = root.find(f"{ns}NextContinuationToken")
        if trunc_el is not None and (trunc_el.text or "").lower() == "true" and next_el is not None and next_el.text:
            token = next_el.text
        else:
            break

    return objects, common_prefixes


def _max_dt(a: Optional[datetime], b: Optional[datetime]) -> Optional[datetime]:
    if a is None:
        return b
    if b is None:
        return a
    return a if a >= b else b


def _list_raw_subprefixes(config: R2Config, bucket_raw: str, root_prefix: str) -> List[Dict[str, Any]]:
    """Expand one level of subdirectories under `root_prefix` and list all objects in parallel."""
    top_objs, level1_dirs = list_r2_prefix(config, bucket_raw, root_prefix, delimiter="/")
    leaf_dirs: List[str] = []
    direct_objs: List[Dict[str, Any]] = list(top_objs)

    if root_prefix == "raw_syllabi/":
        # Expand raw_syllabi/{year}/ -> raw_syllabi/{year}/{univ_id}/
        for yr_dir in level1_dirs:
            sub_objs, univ_dirs = list_r2_prefix(config, bucket_raw, yr_dir, delimiter="/")
            direct_objs.extend(sub_objs)
            if univ_dirs:
                leaf_dirs.extend(univ_dirs)
            else:
                leaf_dirs.append(yr_dir)
    else:
        leaf_dirs.extend(level1_dirs)

    all_objs: List[Dict[str, Any]] = list(direct_objs)
    if leaf_dirs:
        with ThreadPoolExecutor(max_workers=min(8, len(leaf_dirs))) as pool:
            futs = [pool.submit(list_r2_prefix, config, bucket_raw, d) for d in leaf_dirs]
            for fut in as_completed(futs):
                objs, _ = fut.result()
                all_objs.extend(objs)
    return all_objs


def collect_r2_status(year: str = "2026") -> Dict[str, Any]:
    load_env([REPO_ROOT / ".env.local", REPO_ROOT / ".env"], override=True)
    config = R2Config.from_env(load_dotenv=False)
    bkt_cat = config.bucket_catalog
    bkt_raw = config.bucket_raw

    schools = registered_universities()
    alias_to_id: Dict[str, str] = {}
    id_to_db: Dict[str, str] = {}
    name_by_id: Dict[str, str] = {}
    for row in schools:
        uid = str(row["id"])
        db_id = str(row["db_id"])
        alias_to_id[uid] = uid
        alias_to_id[db_id] = uid
        id_to_db[uid] = db_id
        name_by_id[uid] = str(row.get("name") or uid)

    # 1. Inspect komanavi-catalog (manifest.json & _entries/*.json)
    manifest = r2_get_json_optional(config, bkt_cat, f"catalog/{year}/manifest.json") or {}
    manifest_univs = manifest.get("universities") if isinstance(manifest.get("universities"), dict) else {}

    cat_objs, _ = list_r2_prefix(config, bkt_cat, f"catalog/{year}/")
    entry_objs = [o for o in cat_objs if o["key"].startswith(f"catalog/{year}/_entries/") and o["key"].endswith(".json")]

    entries_by_db: Dict[str, Dict[str, Any]] = {}
    entry_mtime_by_db: Dict[str, Optional[datetime]] = {}
    if entry_objs:
        with ThreadPoolExecutor(max_workers=min(8, len(entry_objs))) as pool:
            futs = {
                pool.submit(r2_get_json_optional, config, bkt_cat, obj["key"]): obj
                for obj in entry_objs
            }
            for fut in as_completed(futs):
                obj = futs[fut]
                meta = fut.result()
                db_uid = Path(obj["key"]).stem
                if isinstance(meta, dict):
                    entries_by_db[db_uid] = meta
                entry_mtime_by_db[db_uid] = obj.get("last_modified")

    bundle_mtime_by_file: Dict[str, Optional[datetime]] = {
        obj["key"]: obj.get("last_modified")
        for obj in cat_objs
    }

    # 2. Inspect komanavi-raw-syllabi (raw_syllabi/ & legacy_supabase_raw/)
    with ThreadPoolExecutor(max_workers=2) as pool:
        f_raw = pool.submit(_list_raw_subprefixes, config, bkt_raw, "raw_syllabi/")
        f_legacy = pool.submit(_list_raw_subprefixes, config, bkt_raw, "legacy_supabase_raw/")
        raw_objs = f_raw.result()
        legacy_objs = f_legacy.result()

    # Aggregate raw_syllabi/{yr}/{db_uid}/...
    raw_stats: Dict[str, Dict[str, Any]] = {}
    raw_meta_files = 0
    for obj in raw_objs:
        key = obj["key"]
        parts = key.split("/")
        # Expected: raw_syllabi/{yr}/{db_uid}/{filename}
        if len(parts) < 4:
            continue
        raw_yr, raw_uid_seg, fname = parts[1], parts[2], parts[-1]
        canonical = alias_to_id.get(raw_uid_seg, raw_uid_seg)
        st = raw_stats.setdefault(
            canonical,
            {"course_files": 0, "meta_files": 0, "total_files": 0, "bytes": 0, "last_modified": None, "years": set()},
        )
        st["years"].add(raw_yr)
        st["bytes"] += int(obj.get("size") or 0)
        st["total_files"] += 1
        st["last_modified"] = _max_dt(st["last_modified"], obj.get("last_modified"))
        if fname in ("_index.json.gz", "_preflight.json"):
            st["meta_files"] += 1
            raw_meta_files += 1
        else:
            st["course_files"] += 1

    # Aggregate legacy_supabase_raw/
    legacy_total_bytes = 0
    legacy_by_segment: Dict[str, Dict[str, Any]] = {}
    for obj in legacy_objs:
        key = obj["key"]
        size = int(obj.get("size") or 0)
        mtime = obj.get("last_modified")
        legacy_total_bytes += size
        parts = [p for p in key.split("/") if p]
        seg = parts[1] if len(parts) > 1 else "(root)"
        # Map known university segments if legacy_supabase_raw/{uid}/... or legacy_supabase_raw/{year}/{uid}/...
        mapped = None
        for cand in parts[1:3]:
            if cand in alias_to_id:
                mapped = alias_to_id[cand]
                break
        bucket_key = mapped or seg
        ls = legacy_by_segment.setdefault(bucket_key, {"files": 0, "bytes": 0, "last_modified": None})
        ls["files"] += 1
        ls["bytes"] += size
        ls["last_modified"] = _max_dt(ls["last_modified"], mtime)

    # Combine registered + any extra R2-only IDs
    all_ids = [str(row["id"]) for row in schools]
    extra_ids = sorted(
        (
            {alias_to_id.get(k, k) for k in set(manifest_univs) | set(entries_by_db) | set(raw_stats)}
            - set(all_ids)
        )
    )
    rows: List[Dict[str, Any]] = []
    for uid in all_ids + extra_ids:
        db_uid = id_to_db.get(uid, uid)
        man_meta = manifest_univs.get(db_uid) if isinstance(manifest_univs.get(db_uid), dict) else {}
        ent_meta = entries_by_db.get(db_uid) or {}
        cat_meta = ent_meta or man_meta
        cat_count = ent_meta.get("count") if ent_meta else man_meta.get("count")

        rs = raw_stats.get(uid, {})
        raw_count = int(rs.get("course_files") or 0)
        raw_bytes = int(rs.get("bytes") or 0)

        bundle_file = cat_meta.get("file")
        cat_mtime = _max_dt(entry_mtime_by_db.get(db_uid), bundle_mtime_by_file.get(str(bundle_file or "")))
        latest_mtime = _max_dt(rs.get("last_modified"), cat_mtime)

        rows.append(
            {
                "univ_id": uid,
                "db_id": db_uid,
                "catalog_count": int(cat_count) if cat_count is not None else None,
                "manifest_count": int(man_meta["count"]) if isinstance(man_meta.get("count"), int) else None,
                "entry_count": int(ent_meta["count"]) if isinstance(ent_meta.get("count"), int) else None,
                "raw_files": raw_count,
                "raw_meta_files": int(rs.get("meta_files") or 0),
                "bytes": raw_bytes,
                "mb": round(raw_bytes / (1024 * 1024), 2),
                "last_modified_kst": latest_mtime.strftime("%Y-%m-%d %H:%M:%S") if latest_mtime else "-",
            }
        )

    return {
        "year": year,
        "buckets": {"catalog": bkt_cat, "raw": bkt_raw},
        "manifest_generated_at": manifest.get("generated_at"),
        "manifest_univ_count": len(manifest_univs),
        "entries_univ_count": len(entries_by_db),
        "catalog_total_courses_entries": sum(int(v.get("count") or 0) for v in entries_by_db.values()),
        "catalog_total_courses_manifest": sum(int(v.get("count") or 0) for v in manifest_univs.values() if isinstance(v, dict)),
        "raw_total_course_files": sum(r["raw_files"] for r in rows),
        "raw_total_meta_files": raw_meta_files,
        "raw_total_mb": round(sum(r["bytes"] for r in rows) / (1024 * 1024), 2),
        "legacy_total_files": len(legacy_objs),
        "legacy_total_mb": round(legacy_total_bytes / (1024 * 1024), 2),
        "legacy_segments": [
            {
                "segment": seg,
                "files": vals["files"],
                "mb": round(vals["bytes"] / (1024 * 1024), 2),
                "last_modified_kst": vals["last_modified"].strftime("%Y-%m-%d %H:%M:%S") if vals["last_modified"] else "-",
            }
            for seg, vals in sorted(legacy_by_segment.items())
        ],
        "rows": rows,
    }


def format_markdown_table(report: Dict[str, Any]) -> str:
    lines = [
        f"# KomaNavi Cloudflare R2 Status ({report['year']})",
        f"- Buckets: `{report['buckets']['catalog']}` / `{report['buckets']['raw']}`",
        (
            f"- `manifest.json`: {report['manifest_univ_count']}개교 / "
            f"{report['catalog_total_courses_manifest']:,}건 (generated_at={report['manifest_generated_at'] or '-'})"
        ),
        (
            f"- `catalog/{report['year']}/_entries/*.json`: {report['entries_univ_count']}개교 / "
            f"{report['catalog_total_courses_entries']:,}건"
        ),
        (
            f"- `raw_syllabi/`: 원문 {report['raw_total_course_files']:,}개 "
            f"(+ 메타 {report['raw_total_meta_files']}개), 총 {report['raw_total_mb']:,.2f} MB"
        ),
        (
            f"- `legacy_supabase_raw/`: {report['legacy_total_files']:,}개 파일, "
            f"총 {report['legacy_total_mb']:,.2f} MB"
        ),
        "",
        "| 대학 ID | 카탈로그 강의수 | 원문 파일수 | 용량(MB) | 최근 수정시각(KST) |",
        "|---|---:|---:|---:|---|",
    ]
    for r in report["rows"]:
        cat_s = f"{r['catalog_count']:,}" if r["catalog_count"] is not None else "-"
        raw_s = f"{r['raw_files']:,}" if r["raw_files"] else "0"
        mb_s = f"{r['mb']:.2f}"
        label = r["univ_id"] if r["univ_id"] == r["db_id"] else f"{r['univ_id']} ({r['db_id']})"
        lines.append(f"| {label} | {cat_s} | {raw_s} | {mb_s} | {r['last_modified_kst']} |")

    if report["legacy_segments"]:
        lines.extend(
            [
                "",
                "## `legacy_supabase_raw/` 상세",
                "| 접두사/대학 | 파일수 | 용량(MB) | 최근 수정시각(KST) |",
                "|---|---:|---:|---|",
            ]
        )
        for seg in report["legacy_segments"]:
            lines.append(
                f"| {seg['segment']} | {seg['files']:,} | {seg['mb']:.2f} | {seg['last_modified_kst']} |"
            )

    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="Read-only Cloudflare R2 bucket status report")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--json", action="store_true", help="Output JSON instead of Markdown table")
    args = parser.parse_args()

    report = collect_r2_status(year=args.year)
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(format_markdown_table(report))


if __name__ == "__main__":
    main()
