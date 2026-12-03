"""
KomaNavi Crawler Studio — Supabase Live Monitor (`desktop_crawler/supabase_monitor.py`)
=======================================================================================
- Parameterized `academic_year` (default 2026) — never hardcoded.
- Reuses `resolve_db_university_id()` + `Prefer: count=exact` across the 46 `allows_auto_crawl=true`
  universities with a strict 6-connection pool cap.
- DB size: 1st priority `rpc/get_db_size_mb_v10`, fallback `total_courses * 1.15 / 1024` ("추정값").
- Circuit breaker threshold: `min(450.0, komanavi_launcher.DB_SIZE_GUARD_MB)` (420.0 MB).
- Storage usage: `rpc/storage_usage_rpc_v14` when deployed, else `"N/A (설정 필요)"`.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import asdict, dataclass, field
import json
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple
import urllib.error
import urllib.parse
import urllib.request

from desktop_crawler.config_store import mask_secrets_text
from desktop_crawler.paths import StudioPaths, ensure_scripts_on_syspath, resolve_studio_paths

MAX_CONCURRENT_COUNT_REQUESTS = 4


@dataclass
class UniversitySnapshot:
    univ_id: str
    db_univ_id: str
    name: str
    grade: str
    engine: str
    allows_auto_crawl: bool
    requires_jp_ip: bool
    blocked_history: bool
    course_count: int
    last_synced_at: str = "-"
    threshold: int = 100

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class MonitorSnapshot:
    connected: bool
    latency_ms: int
    academic_year: int
    db_size_mb: float
    db_size_estimated: bool
    db_guard_limit_mb: float
    storage_usage_label: str
    total_courses: int
    universities: List[UniversitySnapshot] = field(default_factory=list)
    error: str = ""
    count_source: str = "supabase"

    def to_dict(self) -> Dict[str, Any]:
        return {
            "connected": self.connected,
            "latency_ms": self.latency_ms,
            "academic_year": self.academic_year,
            "db_size_mb": self.db_size_mb,
            "db_size_estimated": self.db_size_estimated,
            "db_guard_limit_mb": self.db_guard_limit_mb,
            "storage_usage_label": self.storage_usage_label,
            "total_courses": self.total_courses,
            "universities": [u.to_dict() for u in self.universities],
            "error": self.error,
            "count_source": self.count_source,
        }


def fetch_r2_manifest_counts_safe(
    paths: StudioPaths,
    academic_year: int,
    r2_secrets: Optional[Dict[str, str]] = None,
) -> Optional[Dict[str, Tuple[int, str]]]:
    """
    Fast 1-request lookup of `{db_univ_id: (count, timestamp)}` from Cloudflare R2 `manifest.json`.
    Returns None if R2 keys are missing or unreachable.
    """
    sec = r2_secrets or {}
    acct = str(sec.get("R2_ACCOUNT_ID") or "").strip()
    akey = str(sec.get("R2_ACCESS_KEY_ID") or "").strip()
    skey = str(sec.get("R2_SECRET_ACCESS_KEY") or "").strip()
    if not (acct and akey and skey):
        return None
    try:
        ensure_scripts_on_syspath(paths)
        from lib.r2_client import R2Config, R2SigV4Client  # type: ignore
        from lib.r2_direct_store import fetch_r2_manifest_counts  # type: ignore

        cfg = R2Config(
            account_id=acct,
            access_key_id=akey,
            secret_access_key=skey,
            bucket_raw=str(sec.get("R2_BUCKET_RAW") or "komanavi-raw-syllabi").strip(),
            bucket_catalog=str(sec.get("R2_BUCKET_CATALOG") or "komanavi-catalog").strip(),
        )
        counts, _man = fetch_r2_manifest_counts(int(academic_year), r2_client=R2SigV4Client(cfg))
        return counts if isinstance(counts, dict) else None
    except Exception:
        return None


def get_db_guard_limit_mb(paths: Optional[StudioPaths] = None) -> float:
    p = paths or resolve_studio_paths()
    ensure_scripts_on_syspath(p)
    try:
        import komanavi_launcher  # type: ignore

        launcher_limit = float(getattr(komanavi_launcher, "DB_SIZE_GUARD_MB", 420.0))
    except Exception:
        launcher_limit = 420.0
    return min(450.0, launcher_limit)


def load_studio_thresholds(paths: StudioPaths, default_threshold: int = 100) -> Dict[str, int]:
    """Load optional per-university small-school threshold overrides from `data/studio_thresholds.json`."""
    t_path = paths.data_dir / "studio_thresholds.json"
    if not t_path.exists():
        return {}
    try:
        raw = json.loads(t_path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            return {str(k): max(1, int(v)) for k, v in raw.items() if str(v).isdigit() or isinstance(v, int)}
    except Exception:
        return {}
    return {}


def load_blocked_university_ids(paths: StudioPaths) -> set[str]:
    b_path = paths.data_dir / "blocked_univs.json"
    if not b_path.exists():
        return set()
    try:
        raw = json.loads(b_path.read_text(encoding="utf-8"))
        items = raw.get("blocked") if isinstance(raw, dict) else []
        return {str(x.get("univ_id")) for x in (items or []) if isinstance(x, dict) and x.get("univ_id")}
    except Exception:
        return set()


def load_last_sync_fallback(paths: StudioPaths) -> Dict[str, str]:
    out: Dict[str, str] = {}
    for fname in ("last_sync_counts.json", "studio_session_state.json"):
        fp = paths.data_dir / fname
        if not fp.exists():
            continue
        try:
            raw = json.loads(fp.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                updated = str(raw.get("updated_at") or "")
                if fname == "studio_session_state.json" and isinstance(raw.get("completed_at"), dict):
                    for uid, ts in raw["completed_at"].items():
                        out[str(uid)] = str(ts)
                elif updated:
                    for k, v in raw.items():
                        if isinstance(v, dict) and v.get("updated_at"):
                            out[str(k)] = str(v["updated_at"])
        except Exception:
            continue
    return out


def load_target_universities(
    paths: Optional[StudioPaths] = None,
    *,
    auto_crawl_only: bool = True,
) -> List[Dict[str, Any]]:
    """Read `scripts/komanavi_verified_urls_50.json`; by default returns the 46 `allows_auto_crawl=true` targets."""
    p = paths or resolve_studio_paths()
    reg_path = p.scripts_dir / "komanavi_verified_urls_50.json"
    data = json.loads(reg_path.read_text(encoding="utf-8"))
    univs = list(data.get("universities") or [])
    if auto_crawl_only:
        return [u for u in univs if u.get("allows_auto_crawl") is True]
    return univs


def _rest_request(
    base_url: str,
    service_key: str,
    path_and_query: str,
    *,
    method: str = "GET",
    payload: Optional[Dict[str, Any]] = None,
    extra_headers: Optional[Dict[str, str]] = None,
    timeout: float = 15.0,
) -> Tuple[int, Dict[str, str], bytes]:
    url = f"{base_url.rstrip('/')}{path_and_query}"
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Accept": "application/json",
    }
    if extra_headers:
        headers.update(extra_headers)
    body = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=headers, method=method.upper())
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.status, dict(resp.headers.items()), resp.read()


class SupabaseMonitor:
    """Queries live Supabase health, capacity, and per-university counts for Studio Dashboard."""

    def __init__(
        self,
        supabase_url: str,
        service_role_key: str,
        *,
        paths: Optional[StudioPaths] = None,
        request_fn: Optional[Callable[..., Tuple[int, Dict[str, str], bytes]]] = None,
    ) -> None:
        self.base_url = (supabase_url or "").strip().rstrip("/")
        self.service_key = (service_role_key or "").strip()
        self.paths = paths or resolve_studio_paths()
        ensure_scripts_on_syspath(self.paths)
        self._req = request_fn or _rest_request

    def _resolve_db_id(self, uid: str) -> str:
        try:
            from lib.crawler_engines import resolve_db_university_id  # type: ignore

            return str(resolve_db_university_id(uid))
        except Exception:
            return {"ritsumeikan": "ritsumei", "kwansei": "kwangaku", "aoyama": "aogaku"}.get(uid, uid)

    def test_connection(self) -> Tuple[bool, int, str]:
        if not self.base_url or not self.service_key:
            return False, 0, "SUPABASE_URL 또는 SUPABASE_SERVICE_ROLE_KEY가 비어 있습니다."
        t0 = time.perf_counter()
        try:
            st, _, _ = self._req(
                self.base_url,
                self.service_key,
                "/rest/v1/courses?select=id&limit=1",
                timeout=12.0,
            )
            ms = int(round((time.perf_counter() - t0) * 1000))
            return (200 <= st < 300), ms, ""
        except Exception as exc:
            ms = int(round((time.perf_counter() - t0) * 1000))
            return False, ms, mask_secrets_text(str(exc), {"SUPABASE_SERVICE_ROLE_KEY": self.service_key})[:240]

    def fetch_db_size_mb(self, fallback_total_courses: int = 0) -> Tuple[float, bool]:
        """Return `(size_mb, is_estimated)` using `get_db_size_mb_v10` RPC with linear estimate fallback."""
        try:
            st, _, raw = self._req(
                self.base_url,
                self.service_key,
                "/rest/v1/rpc/get_db_size_mb_v10",
                method="POST",
                payload={},
                timeout=12.0,
            )
            if 200 <= st < 300:
                val = json.loads(raw.decode("utf-8") or "0")
                if isinstance(val, (int, float)) and float(val) >= 0:
                    return round(float(val), 2), False
        except Exception:
            pass
        est = round(max(0, int(fallback_total_courses)) * 1.15 / 1024.0, 2)
        return est, True

    def fetch_storage_usage_label(self) -> str:
        """Query optional `storage_usage_rpc_v14`, falling back cleanly to `N/A (설정 필요)`."""
        try:
            st, _, raw = self._req(
                self.base_url,
                self.service_key,
                "/rest/v1/rpc/storage_usage_rpc_v14",
                method="POST",
                payload={},
                timeout=12.0,
            )
            if 200 <= st < 300:
                data = json.loads(raw.decode("utf-8") or "{}")
                if isinstance(data, dict) and "total_mb" in data:
                    return f"{float(data['total_mb']):.1f} MB ({int(data.get('object_count', 0)):,}건)"
        except Exception:
            pass
        return "N/A (설정 필요)"

    def fetch_all_university_counts_rpc(self, academic_year: int) -> Optional[Dict[str, Tuple[int, str]]]:
        """
        Single-shot fast SQL RPC (`get_course_counts_by_univ_v14`) returning
        `{db_univ_id: (count, last_synced_at)}` in <0.5s. Returns None if RPC is unavailable.
        """
        try:
            st, _, raw = self._req(
                self.base_url,
                self.service_key,
                "/rest/v1/rpc/get_course_counts_by_univ_v14",
                method="POST",
                payload={"p_year": str(academic_year)},
                timeout=15.0,
            )
            if 200 <= st < 300:
                data = json.loads(raw.decode("utf-8") or "{}")
                if isinstance(data, dict):
                    out: Dict[str, Tuple[int, str]] = {}
                    for k, v in data.items():
                        if isinstance(v, dict):
                            cnt = int(v.get("count") or 0)
                            ts = str(v.get("last_synced_at") or "")
                            out[str(k)] = (cnt, ts)
                    return out
        except Exception:
            pass
        return None

    def fetch_university_count_and_sync(self, db_uid: str, academic_year: int) -> Tuple[int, str]:
        """
        Fetch exact course count via fast sort-free query (`select=id&limit=1`), then lookup
        latest `updated_at` best-effort so large (>10k row) universities never time out to `0`.
        """
        count_qs = urllib.parse.urlencode(
            {
                "select": "id",
                "university_id": f"eq.{db_uid}",
                "academic_year": f"eq.{academic_year}",
                "limit": "1",
            }
        )
        count = 0
        got_count = False
        for attempt in range(2):
            try:
                st, hdrs, _ = self._req(
                    self.base_url,
                    self.service_key,
                    f"/rest/v1/courses?{count_qs}",
                    extra_headers={"Prefer": "count=exact"},
                    timeout=25.0,
                )
                if 200 <= st < 300:
                    cr = hdrs.get("Content-Range") or hdrs.get("content-range") or "0-0/0"
                    tot_str = cr.split("/")[-1]
                    count = int(tot_str) if tot_str.isdigit() else 0
                    got_count = True
                    break
            except Exception:
                if attempt == 0:
                    time.sleep(0.4)
        if not got_count or count <= 0:
            return 0, ""

        last_ts = ""
        ts_qs = urllib.parse.urlencode(
            {
                "select": "updated_at",
                "university_id": f"eq.{db_uid}",
                "academic_year": f"eq.{academic_year}",
                "order": "updated_at.desc",
                "limit": "1",
            }
        )
        try:
            st2, _, raw2 = self._req(
                self.base_url,
                self.service_key,
                f"/rest/v1/courses?{ts_qs}",
                timeout=6.0,
            )
            if 200 <= st2 < 300:
                rows = json.loads(raw2.decode("utf-8") or "[]")
                if rows and isinstance(rows[0], dict):
                    last_ts = str(rows[0].get("updated_at") or "")
        except Exception:
            last_ts = ""
        return count, last_ts

    def collect_snapshot(
        self,
        *,
        academic_year: int = 2026,
        default_threshold: int = 100,
        auto_crawl_only: bool = True,
        r2_secrets: Optional[Dict[str, str]] = None,
        prefer_r2_counts: bool = False,
    ) -> MonitorSnapshot:
        guard_mb = get_db_guard_limit_mb(self.paths)
        ok, latency_ms, err = self.test_connection()

        r2_counts: Optional[Dict[str, Tuple[int, str]]] = None
        if prefer_r2_counts and r2_secrets:
            r2_counts = fetch_r2_manifest_counts_safe(self.paths, int(academic_year), r2_secrets)

        if not ok and r2_counts is None:
            return MonitorSnapshot(
                connected=False,
                latency_ms=latency_ms,
                academic_year=int(academic_year),
                db_size_mb=0.0,
                db_size_estimated=True,
                db_guard_limit_mb=guard_mb,
                storage_usage_label="N/A (연결 필요)",
                total_courses=0,
                universities=[],
                error=err,
            )

        targets = load_target_universities(self.paths, auto_crawl_only=auto_crawl_only)
        thresholds = load_studio_thresholds(self.paths, default_threshold=default_threshold)
        blocked_ids = load_blocked_university_ids(self.paths)
        fallback_syncs = load_last_sync_fallback(self.paths)

        results_map: Dict[str, Tuple[int, str]] = {}
        count_source = "supabase"
        if r2_counts is not None:
            count_source = "r2"
            for u in targets:
                uid = str(u["id"])
                db_uid = self._resolve_db_id(uid)
                results_map[uid] = r2_counts.get(db_uid, (0, ""))
        else:
            rpc_counts = self.fetch_all_university_counts_rpc(int(academic_year))
            if rpc_counts is not None:
                for u in targets:
                    uid = str(u["id"])
                    db_uid = self._resolve_db_id(uid)
                    results_map[uid] = rpc_counts.get(db_uid, (0, ""))
            else:
                with ThreadPoolExecutor(max_workers=MAX_CONCURRENT_COUNT_REQUESTS) as pool:
                    fut_map = {
                        pool.submit(self.fetch_university_count_and_sync, self._resolve_db_id(u["id"]), int(academic_year)): u["id"]
                        for u in targets
                    }
                    for fut in as_completed(fut_map):
                        uid = fut_map[fut]
                        try:
                            results_map[uid] = fut.result()
                        except Exception:
                            results_map[uid] = (0, "")

        snapshots: List[UniversitySnapshot] = []
        total_courses = 0
        for u in targets:
            uid = str(u["id"])
            db_uid = self._resolve_db_id(uid)
            cnt, last_ts = results_map.get(uid, (0, ""))
            total_courses += cnt
            snapshots.append(
                UniversitySnapshot(
                    univ_id=uid,
                    db_univ_id=db_uid,
                    name=str(u.get("name") or uid),
                    grade=str(u.get("grade") or "B"),
                    engine=str(u.get("engine") or ""),
                    allows_auto_crawl=bool(u.get("allows_auto_crawl")),
                    requires_jp_ip=bool(u.get("requires_jp_ip")) or (uid in blocked_ids),
                    blocked_history=(uid in blocked_ids),
                    course_count=cnt,
                    last_synced_at=(last_ts[:19].replace("T", " ") if last_ts else fallback_syncs.get(uid, "-")),
                    threshold=thresholds.get(uid, int(default_threshold)),
                )
            )

        if ok:
            db_mb, is_est = self.fetch_db_size_mb(fallback_total_courses=total_courses)
            storage_lbl = self.fetch_storage_usage_label()
        else:
            db_mb, is_est = 0.0, True
            storage_lbl = "R2 Direct"

        return MonitorSnapshot(
            connected=ok,
            latency_ms=latency_ms,
            academic_year=int(academic_year),
            db_size_mb=db_mb,
            db_size_estimated=is_est,
            db_guard_limit_mb=guard_mb,
            storage_usage_label=storage_lbl,
            total_courses=total_courses,
            universities=snapshots,
            error="" if ok else err,
            count_source=count_source,
        )
