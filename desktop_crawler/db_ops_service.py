"""
KomaNavi Crawler Studio — All-in-One DB · Storage · R2 Operations Service (`desktop_crawler/db_ops_service.py`)
===============================================================================================================
Provides clean, injectable, thread-safe backend operations for `DbOpsTab`:
  1. Live DB Audit (`studio_db_maintenance_v14('audit')` RPC with REST fallback)
  2. One-click DB Junk Purge (`studio_db_maintenance_v14('purge_junk')` — expired locks, stale logs,
     cancelled/empty courses, redundant inline `raw_syllabus_text`)
  3. Lock-safe Supabase Storage Garbage Collection (`scripts/lib/storage_gc.py::run_storage_gc`)
  4. Cloudflare R2 Catalog Live Audit (`manifest.json` + superseded orphan detection + prune)
  5. Per-University Course Backup Exporter (UTF-8 BOM CSV & JSON)
  6. Lock-safe Per-University DB Reset (`studio_db_maintenance_v14('reset_university')`)
"""

from __future__ import annotations

import csv
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple
import urllib.error
import urllib.parse
import urllib.request

from desktop_crawler.config_store import mask_secrets_text
from desktop_crawler.paths import StudioPaths, ensure_scripts_on_syspath, resolve_studio_paths
from desktop_crawler.supabase_monitor import _rest_request

JST = timezone(timedelta(hours=9))


@dataclass
class DbR2AuditSnapshot:
    academic_year: int = 2026
    db_size_mb: float = 0.0
    courses_table_mb: float = 0.0
    total_courses: int = 0
    distinct_universities: int = 0
    inline_raw_rows: int = 0
    cancelled_or_empty_rows: int = 0
    missing_storage_rows: int = 0
    expired_locks: int = 0
    active_locks: int = 0
    stale_health_logs: int = 0
    storage_total_objects: int = 0
    storage_total_mb: float = 0.0
    storage_orphan_objects: int = 0
    storage_orphan_mb: float = 0.0
    ai_status_counts: Dict[str, int] = field(default_factory=dict)
    r2_connected: bool = False
    r2_universities: int = 0
    r2_total_courses: int = 0
    r2_generated_at: str = "-"
    r2_superseded_orphans: int = 0
    r2_superseded_mb: float = 0.0
    error: str = ""

    @property
    def total_purgeable_db_items(self) -> int:
        return int(self.expired_locks + self.stale_health_logs + self.cancelled_or_empty_rows + self.inline_raw_rows)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


class DbOpsService:
    """Unified Supabase DB + Storage + Cloudflare R2 operations service for Studio."""

    def __init__(
        self,
        secrets: Dict[str, str],
        *,
        paths: Optional[StudioPaths] = None,
        rest_fn: Optional[Callable[..., Tuple[int, Dict[str, str], bytes]]] = None,
        r2_client_factory: Optional[Callable[[], Any]] = None,
    ) -> None:
        self.secrets = dict(secrets or {})
        self.paths = paths or resolve_studio_paths()
        ensure_scripts_on_syspath(self.paths)
        self._rest = rest_fn or _rest_request
        self._r2_factory = r2_client_factory

    @property
    def supabase_url(self) -> str:
        return (self.secrets.get("SUPABASE_URL") or "").strip().rstrip("/")

    @property
    def service_key(self) -> str:
        return (self.secrets.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()

    def _resolve_db_id(self, uid: str) -> str:
        try:
            from lib.crawler_engines import resolve_db_university_id  # type: ignore

            return str(resolve_db_university_id(uid))
        except Exception:
            return {"ritsumeikan": "ritsumei", "kwansei": "kwangaku", "aoyama": "aogaku"}.get(uid, uid)

    def _get_r2_client(self) -> Optional[Any]:
        if self._r2_factory is not None:
            return self._r2_factory()
        acc = (self.secrets.get("R2_ACCOUNT_ID") or "").strip()
        ak = (self.secrets.get("R2_ACCESS_KEY_ID") or "").strip()
        sk = (self.secrets.get("R2_SECRET_ACCESS_KEY") or "").strip()
        if not (acc and ak and sk):
            return None
        from lib.r2_raw_archive import R2Config, R2SigV4Client  # type: ignore

        cfg = R2Config(
            account_id=acc,
            access_key_id=ak,
            secret_access_key=sk,
            bucket_raw=(self.secrets.get("R2_BUCKET_RAW") or "komanavi-raw-syllabi").strip(),
            bucket_catalog=(self.secrets.get("R2_BUCKET_CATALOG") or "komanavi-catalog").strip(),
        )
        return R2SigV4Client(cfg)

    def audit_all(self, academic_year: int = 2026, *, include_storage_gc_scan: bool = False) -> DbR2AuditSnapshot:
        """Run unified live diagnostic across Supabase DB, Supabase Storage, and Cloudflare R2 (<2s default)."""
        snap = DbR2AuditSnapshot(academic_year=int(academic_year))
        if not (self.supabase_url and self.service_key):
            snap.error = "SUPABASE_URL 또는 SUPABASE_SERVICE_ROLE_KEY 미설정"
            return snap

        try:
            st, _, raw = self._rest(
                self.supabase_url,
                self.service_key,
                "/rest/v1/rpc/studio_db_maintenance_v14",
                method="POST",
                payload={"p_action": "audit", "p_year": str(academic_year), "p_univ_id": ""},
                timeout=35.0,
            )
            if 200 <= st < 300:
                d = json.loads(raw.decode("utf-8") or "{}")
                if isinstance(d, dict):
                    snap.db_size_mb = float(d.get("db_size_mb") or 0.0)
                    snap.courses_table_mb = float(d.get("courses_table_mb") or 0.0)
                    snap.total_courses = int(d.get("total_courses") or 0)
                    snap.distinct_universities = int(d.get("distinct_universities") or 0)
                    snap.inline_raw_rows = int(d.get("inline_raw_rows") or 0)
                    snap.cancelled_or_empty_rows = int(d.get("cancelled_or_empty_rows") or 0)
                    snap.missing_storage_rows = int(d.get("missing_storage_rows") or 0)
                    snap.expired_locks = int(d.get("expired_locks") or 0)
                    snap.active_locks = int(d.get("active_locks") or 0)
                    snap.stale_health_logs = int(d.get("stale_health_logs") or 0)
                    snap.storage_total_objects = int(d.get("storage_total_objects") or 0)
                    snap.storage_total_mb = float(d.get("storage_total_mb") or 0.0)
                    snap.storage_orphan_objects = int(d.get("storage_orphan_objects") or 0)
                    snap.storage_orphan_mb = float(d.get("storage_orphan_mb") or 0.0)
                    ai_raw = d.get("ai_status_counts")
                    if isinstance(ai_raw, dict):
                        snap.ai_status_counts = {str(k): int(v) for k, v in ai_raw.items()}
        except Exception as exc:
            snap.error = mask_secrets_text(str(exc), self.secrets)[:200]

        # Optional full Storage GC dry-run orphan scan (only when explicitly requested)
        if include_storage_gc_scan and not snap.error and "demo.supabase.co" not in self.supabase_url:
            try:
                gc_dry = self.run_storage_garbage_collection(dry_run=True)
                snap.storage_orphan_objects = len(gc_dry.get("deleted_objects") or [])
                snap.storage_orphan_mb = round(float(gc_dry.get("reclaimed_kb") or 0.0) / 1024.0, 2)
            except Exception:
                pass

        # Audit R2 Catalog (`manifest.json` + superseded `.vXXXX.json` orphan bundles)
        try:
            r2 = self._get_r2_client()
            if r2 is not None:
                bkt = r2.config.bucket_catalog
                m_key = f"catalog/{academic_year}/manifest.json"
                man_bytes = r2.get_object(bkt, m_key)
                man = json.loads(man_bytes.decode("utf-8") or "{}")
                univs_meta = man.get("universities") if isinstance(man.get("universities"), dict) else {}
                snap.r2_connected = True
                snap.r2_universities = len(univs_meta)
                snap.r2_total_courses = sum(int(v.get("count") or 0) for v in univs_meta.values() if isinstance(v, dict))
                snap.r2_generated_at = str(man.get("generated_at") or "-")[:19].replace("T", " ")

                active_set = {m_key} | {
                    str(v.get("file")) for v in univs_meta.values() if isinstance(v, dict) and v.get("file")
                }
                objs = r2.list_objects(bkt, prefix=f"catalog/{academic_year}/")
                orphans = [o for o in objs if o.get("key") not in active_set and str(o.get("key", "")).endswith(".json")]
                snap.r2_superseded_orphans = len(orphans)
                snap.r2_superseded_mb = round(sum(int(o.get("size") or 0) for o in orphans) / 1048576.0, 2)
        except Exception:
            pass

        return snap

    def purge_db_junk(self, academic_year: int = 2026) -> Dict[str, Any]:
        """Invoke `studio_db_maintenance_v14('purge_junk')` to clean expired locks, stale logs, and junk rows."""
        st, _, raw = self._rest(
            self.supabase_url,
            self.service_key,
            "/rest/v1/rpc/studio_db_maintenance_v14",
            method="POST",
            payload={"p_action": "purge_junk", "p_year": str(academic_year), "p_univ_id": ""},
            timeout=45.0,
        )
        if not (200 <= st < 300):
            raise RuntimeError(f"DB 정리 RPC 실패 (HTTP {st})")
        data = json.loads(raw.decode("utf-8") or "{}")
        return data if isinstance(data, dict) else {}

    def run_storage_garbage_collection(self, *, dry_run: bool = False) -> Dict[str, Any]:
        """Run lock-aware Supabase Storage `.json.gz` garbage collector."""
        from lib.storage_gc import run_storage_gc  # type: ignore

        rep = run_storage_gc(
            dry_run=bool(dry_run),
            base_url=self.supabase_url,
            service_key=self.service_key,
        )
        return rep.to_dict()

    def prune_r2_superseded_bundles(self, academic_year: int = 2026) -> Dict[str, Any]:
        """Delete superseded `.vXXXX.json` catalog files in R2 not referenced by `manifest.json`."""
        r2 = self._get_r2_client()
        if r2 is None:
            return {"deleted_count": 0, "reclaimed_mb": 0.0, "skipped_reason": "R2 키 미설정"}
        bkt = r2.config.bucket_catalog
        m_key = f"catalog/{academic_year}/manifest.json"
        man = json.loads(r2.get_object(bkt, m_key).decode("utf-8") or "{}")
        univs_meta = man.get("universities") if isinstance(man.get("universities"), dict) else {}
        if not univs_meta:
            return {"deleted_count": 0, "reclaimed_mb": 0.0, "skipped_reason": "활성 manifest 비어 있음"}

        active_set = {m_key} | {str(v.get("file")) for v in univs_meta.values() if isinstance(v, dict) and v.get("file")}
        objs = r2.list_objects(bkt, prefix=f"catalog/{academic_year}/")
        orphans = [o for o in objs if o.get("key") not in active_set and str(o.get("key", "")).endswith(".json")]
        reclaimed_bytes = 0
        deleted_keys: List[str] = []
        for o in orphans:
            k = str(o["key"])
            r2.delete_object(bkt, k)
            deleted_keys.append(k)
            reclaimed_bytes += int(o.get("size") or 0)
        return {
            "deleted_count": len(deleted_keys),
            "reclaimed_mb": round(reclaimed_bytes / 1048576.0, 2),
            "deleted_keys": deleted_keys,
        }

    def reset_university_courses(self, univ_id: str, academic_year: int = 2026) -> Dict[str, Any]:
        """Lock-safe deletion of a single university's courses for clean re-crawl."""
        db_uid = self._resolve_db_id(univ_id)
        st, _, raw = self._rest(
            self.supabase_url,
            self.service_key,
            "/rest/v1/rpc/studio_db_maintenance_v14",
            method="POST",
            payload={"p_action": "reset_university", "p_year": str(academic_year), "p_univ_id": db_uid},
            timeout=45.0,
        )
        if not (200 <= st < 300):
            raise RuntimeError(f"대학 초기화 실패 ({db_uid}, HTTP {st})")
        data = json.loads(raw.decode("utf-8") or "{}")
        return data if isinstance(data, dict) else {}

    def export_university_backup(self, univ_id: str, academic_year: int = 2026) -> Tuple[Path, Path, int]:
        """Export a university's courses from Supabase to local JSON + UTF-8 BOM CSV backup files."""
        import export_r2_catalog as r2exp  # type: ignore

        db_uid = self._resolve_db_id(univ_id)
        rows = r2exp.fetch_university_courses_from_supabase(
            db_uid,
            int(academic_year),
            base_url=self.supabase_url,
            service_key=self.service_key,
        )
        normalized = [r2exp.normalize_catalog_record(r) for r in rows]
        ts = datetime.now(JST).strftime("%Y%m%d_%H%M%S")
        self.paths.reports_dir.mkdir(parents=True, exist_ok=True)
        json_path = self.paths.reports_dir / f"backup_{db_uid}_{academic_year}_{ts}.json"
        csv_path = self.paths.reports_dir / f"backup_{db_uid}_{academic_year}_{ts}.csv"

        json_path.write_text(json.dumps(normalized, ensure_ascii=False, indent=2), encoding="utf-8")
        cols = list(r2exp.REQUIRED_RECORD_KEYS)
        with open(csv_path, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.writer(f)
            w.writerow(cols)
            for r in normalized:
                w.writerow([json.dumps(r.get(c), ensure_ascii=False) if isinstance(r.get(c), list) else r.get(c, "") for c in cols])
        return json_path, csv_path, len(normalized)
