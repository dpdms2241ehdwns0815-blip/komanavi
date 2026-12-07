"""KomaNavi v11.0 shared crawler engine, DB skip helper, and security utilities (lazy-loaded)."""

from __future__ import annotations

from typing import Any

__all__ = [
    "DEFAULT_TIMEOUT_SEC",
    "MAX_PAGES_HARD_CAP",
    "MIN_AVG_DETAIL_CHARS",
    "QUALITY_GATE_EXEMPT_UNIVS",
    "AspNetWebFormsEngine",
    "CampusSquareEngine",
    "CrawlDeadline",
    "CrawlResult",
    "PaginationGuard",
    "PlaywrightFormEngine",
    "SSRFBlockedError",
    "SessionHttpEngine",
    "build_deterministic_bundles",
    "compute_course_hash",
    "compute_slice_hash",
    "decode_jp_bytes",
    "evaluate_quality_gate",
    "is_allowed_academic_url",
    "japanese_char_ratio",
    "log_crawl_health",
    "mask_personal_contacts",
    "register_retry_queue",
    "resolve_page_limit",
    "supabase_request_with_retry",
    "sync_courses_storage_then_db",
    "validate_japanese_text",
]

_EXPORTED = frozenset(__all__)


def __getattr__(name: str) -> Any:
    if name in _EXPORTED:
        from . import crawler_engines

        return getattr(crawler_engines, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


def __dir__() -> list[str]:
    return sorted(set(globals()) | _EXPORTED)
