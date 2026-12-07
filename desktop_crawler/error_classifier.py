"""
KomaNavi Crawler Studio — 4-Category Error Classifier (`desktop_crawler/error_classifier.py`)
=============================================================================================
Strict priority classification:
  1. `SUPABASE_5XX`      : `[Supabase 5xx/520]`
  2. `NIGHT_MAINTENANCE` : `[심야 점검(00:00~06:00 JST, 일부 07:00 JST)]` (fixed UTC+9, injectable `now_utc`)
  3. `NETWORK_TIMEOUT`   : `[네트워크/타임아웃]` (adds `geo_suspected=True` when `requires_jp_ip` or blocked)
  4. `DOM_SELECTOR_ZERO` : `[DOM/셀렉터 0건 실패]`

Merges actionable guidance from `build_miss_sheet.classify_error_and_action()` and
`komanavi_v12_self_healer._classify_failure_hint()` and saves `data/crawl_error_report.json`.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
import json
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

from desktop_crawler.paths import StudioPaths, ensure_scripts_on_syspath, resolve_studio_paths

JST = timezone(timedelta(hours=9))

CATEGORY_LABELS: Dict[str, str] = {
    "SUPABASE_5XX": "[Supabase 5xx/520]",
    "NIGHT_MAINTENANCE": "[심야 점검(00:00~06:00 JST, 일부 07:00 JST)]",
    "NETWORK_TIMEOUT": "[네트워크/타임아웃]",
    "DOM_SELECTOR_ZERO": "[DOM/셀렉터 0건 실패]",
}

_SUPABASE_5XX_RE = re.compile(
    r"(?:supabase_http_err|supabase\.co|postgrest|cloudflare|db_skip_helper).{0,180}\b(500|502|503|504|520|522|524)\b"
    r"|\bhttp\s*(?:error\s*)?(500|502|503|504|520|522|524)\b.{0,120}(?:supabase|rest/v1|storage/v1|internal server error)"
    r"|\bsupabase\b.{0,80}\b5\d\d\b",
    re.I | re.S,
)
_MAINT_TEXT_RE = re.compile(r"(?:メンテナンス|maintenance|システム停止|サービス停止|休止中|点検中|02:00|05:30)", re.I)
_NETWORK_RE = re.compile(
    r"(?:connecttimeouterror|read timed out|timed out|timeout\s*\d*ms|err_connection_reset|err_timed_out"
    r"|newconnectionerror|10061|10054|connection refused|connection aborted|connectionreseterror"
    r"|remotedisconnected|brokenpipeerror|chunkedencodingerror|exit_code_124|watchdog_timeout"
    r"|dns|name or service not known|sslerror|503 service unavailable|403 forbidden|429)",
    re.I,
)


@dataclass
class ClassifiedError:
    univ_id: str
    category: str
    category_label: str
    geo_suspected: bool
    http_status: Optional[int]
    crawled: int
    reason: str
    recommendation: str
    failed_dom_path: Optional[str]
    classified_at_jst: str

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def _merge_recommendations(univ_id: str, reason: str, dom_text: str, requires_jp_ip: bool, paths: StudioPaths) -> str:
    ensure_scripts_on_syspath(paths)
    parts: List[str] = []
    try:
        from build_miss_sheet import classify_error_and_action  # type: ignore

        _, act1 = classify_error_and_action(univ_id, "BROKEN", reason, requires_jp_ip=requires_jp_ip)
        if act1:
            parts.append(act1)
    except Exception:
        pass
    try:
        from komanavi_v12_self_healer import _classify_failure_hint  # type: ignore

        _, act2 = _classify_failure_hint(reason, dom_text)
        if act2 and act2 not in parts:
            parts.append(act2)
    except Exception:
        pass
    return " / ".join(parts) if parts else "실패 HTML 확인 후 재시도 또는 AI 자가복구를 실행하세요."


def classify_crawl_failure(
    univ_id: str,
    reason: str,
    *,
    http_status: Optional[int] = None,
    crawled: int = 0,
    dom_snippet: str = "",
    failed_dom_path: Optional[str] = None,
    requires_jp_ip: bool = False,
    blocked_history: bool = False,
    now_utc: Optional[datetime] = None,
    paths: Optional[StudioPaths] = None,
) -> ClassifiedError:
    """Classify a single crawl failure strictly respecting priority: 1) Supabase 5xx -> 2) Night Maint -> 3) Network -> 4) DOM."""
    p = paths or resolve_studio_paths()
    ref_utc = now_utc or datetime.now(timezone.utc)
    now_jst = ref_utc.astimezone(JST)
    combined = f"{reason or ''}\n{dom_snippet or ''}"
    is_night_jst = 0 <= now_jst.hour < 6

    # Priority 1: Supabase 5xx/520 (takes precedence EVEN during 00:00~06:00 JST!)
    if _SUPABASE_5XX_RE.search(combined) or (
        http_status in (500, 502, 503, 504, 520, 522, 524) and "supabase" in combined.lower()
    ):
        category = "SUPABASE_5XX"
        geo_suspected = False
    # Priority 2: Night maintenance (00:00~06:00 JST or explicit maintenance notice)
    elif is_night_jst or _MAINT_TEXT_RE.search(combined) or "maintenance_deferred" in combined.lower():
        category = "NIGHT_MAINTENANCE"
        geo_suspected = False
    # Priority 3: Network/Timeout (with geo_suspected tag for JP-IP-only universities)
    elif _NETWORK_RE.search(combined) or (http_status in (403, 429, 502, 503, 504, 520, 522, 524)):
        category = "NETWORK_TIMEOUT"
        geo_suspected = bool(requires_jp_ip or blocked_history)
    # Priority 4: DOM / Selector 0-course failure
    else:
        category = "DOM_SELECTOR_ZERO"
        geo_suspected = bool(requires_jp_ip or blocked_history) and ("empty_course_list" in combined.lower() and crawled == 0)

    rec = _merge_recommendations(univ_id, reason, dom_snippet, requires_jp_ip=(requires_jp_ip or geo_suspected), paths=p)
    if category == "NIGHT_MAINTENANCE":
        rec = f"심야 점검(00:00~06:00 JST, 일부 대학 07:00 JST) 종료 후 09:00~09:30 JST 이후 재실행·예약하세요. ({rec})"
    return ClassifiedError(
        univ_id=univ_id,
        category=category,
        category_label=CATEGORY_LABELS[category],
        geo_suspected=geo_suspected,
        http_status=http_status,
        crawled=int(crawled),
        reason=str(reason or "unknown_error")[:400],
        recommendation=rec,
        failed_dom_path=failed_dom_path,
        classified_at_jst=now_jst.isoformat(timespec="seconds"),
    )


def save_error_report(
    errors: Sequence[ClassifiedError],
    *,
    report_path: Optional[Path] = None,
    paths: Optional[StudioPaths] = None,
) -> Path:
    """Persist structured 4-category error report atomically to `data/crawl_error_report.json`."""
    p = paths or resolve_studio_paths()
    out_path = report_path or (p.data_dir / "crawl_error_report.json")
    counts = {k: 0 for k in CATEGORY_LABELS}
    for e in errors:
        if e.category in counts:
            counts[e.category] += 1

    payload = {
        "generated_at_jst": datetime.now(JST).isoformat(timespec="seconds"),
        "total_errors": len(errors),
        "counts_by_category": counts,
        "errors": [e.to_dict() for e in errors],
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, out_path)
    return out_path
