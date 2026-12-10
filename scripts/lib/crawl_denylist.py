"""Shared hard stop for crawler entry points.

Both explicit policy exclusions and the operational blocked-university report
are enforced before a crawl target can reach a subprocess.
"""

import json
from functools import lru_cache
from pathlib import Path

_STATIC_DENYLIST = frozenset({"keio", "omu", "tokai"})
_BLOCKED_POLICY_PATH = Path(__file__).resolve().parents[2] / "data" / "blocked_univs.json"


@lru_cache(maxsize=1)
def blocked_university_ids() -> frozenset[str]:
    try:
        payload = json.loads(_BLOCKED_POLICY_PATH.read_text(encoding="utf-8"))
        rows = payload["blocked"]
        ids = {str(row["univ_id"]).strip().lower() for row in rows}
        if not all(ids):
            raise ValueError("blocked university policy contains an empty ID")
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise RuntimeError("Crawler denylist policy is unavailable or invalid; refusing to crawl") from exc
    return frozenset(ids | _STATIC_DENYLIST)
