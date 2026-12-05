#!/usr/bin/env python3
"""
KomaNavi Data Pipeline — Gemini AI 3-Tier Model Router & Cost Guard (`scripts/lib/ai_router.py`)
================================================================================================
Env-configurable 3-tier model routing with SHA-256 permanent caching and hard budget protection:
  - Tier `bulk`    (`AI_MODEL_BULK`,    default `gemini-3.1-flash-lite`)  : high-volume parsing / 1st-pass filtering
  - Tier `quality` (`AI_MODEL_QUALITY`, default `gemini-3-flash-preview`) : JP user content / review synthesis / 1st-pass DOM healing
  - Tier `patch`   (`AI_MODEL_PATCH`,   default `gemini-3.1-pro-preview`) : 2nd+ round deep diagnosis / custom crawler code patches

Features:
  - Permanent SHA-256 input cache (`data/ai_router_cache.json`) -> 0 repeat calls for identical raw text
  - `max_output_tokens` cap + minimal thinking budget on `bulk` tier
  - Daily/monthly hard budget circuit breaker via `komanavi_v12_self_healer.reserve_healer_budget()`
  - Review-summary N-count accumulation trigger (`3, 10, 20, 30, ...` +10 increments)
  - Never shrinks or overrides existing AI content generation prompt formats.

Usage:
  python scripts/lib/ai_router.py --self-test
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
import urllib.error
import urllib.request
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, Optional, Tuple

SCRIPT_LIB_DIR = Path(__file__).resolve().parent
SCRIPTS_DIR = SCRIPT_LIB_DIR.parent
REPO_ROOT = SCRIPTS_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from komanavi_v12_self_healer import (  # noqa: E402
    LOCAL_BUDGET_PATH,
    estimate_prompt_tokens_and_cost,
    reserve_healer_budget,
)

DEFAULT_MODEL_BULK = "gemini-3.1-flash-lite"
DEFAULT_MODEL_QUALITY = "gemini-3-flash-preview"
DEFAULT_MODEL_PATCH = "gemini-3.1-pro-preview"

DEFAULT_CACHE_PATH = REPO_ROOT / "data" / "ai_router_cache.json"

DEFAULT_MAX_OUTPUT_BY_TIER: Dict[str, int] = {
    "bulk": 1024,
    "quality": 2048,
    "patch": 4096,
}


def _scrub_ai_secrets(text: str) -> str:
    s = str(text or "")
    for env_k in ("GEMINI_API_KEY", "SUPABASE_SERVICE_ROLE_KEY", "R2_SECRET_ACCESS_KEY"):
        val = (os.environ.get(env_k) or "").strip()
        if len(val) >= 8 and val in s:
            s = s.replace(val, "[REDACTED_SECRET]")
    s = re.sub(r"\b(?:AIza[0-9A-Za-z_\-]{20,}|AQ\.[0-9A-Za-z_\-.]{20,}|sb_secret_[A-Za-z0-9_\-]{10,})\b", "[REDACTED_KEY]", s)
    return s


def resolve_model_for_tier(tier: str) -> str:
    """Resolve active Gemini model name for tier (`bulk` | `quality` | `patch`) from environment."""
    t = (tier or "bulk").strip().lower()
    if t == "bulk":
        return (os.environ.get("AI_MODEL_BULK") or "").strip() or DEFAULT_MODEL_BULK
    if t == "quality":
        return (os.environ.get("AI_MODEL_QUALITY") or os.environ.get("GEMINI_HEALER_MODEL") or "").strip() or DEFAULT_MODEL_QUALITY
    if t == "patch":
        return (os.environ.get("AI_MODEL_PATCH") or "").strip() or DEFAULT_MODEL_PATCH
    raise ValueError(f"Unsupported AI routing tier: {tier!r} (expected 'bulk', 'quality', or 'patch')")


def compute_ai_cache_key(
    tier: str,
    model: str,
    prompt: str,
    system_instruction: str = "",
    schema_version: int = 1,
) -> str:
    """Compute deterministic SHA-256 cache key over model, tier, schema version, and exact prompt text."""
    payload = json.dumps(
        {
            "tier": tier.lower(),
            "model": model,
            "schema_version": int(schema_version),
            "system": system_instruction,
            "prompt": prompt,
        },
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def should_regenerate_review_summary(review_count: int, last_generated_count: int = 0) -> bool:
    """
    N-count accumulation trigger for course review AI summaries:
      - First generation at 3 reviews
      - Next at 10 reviews, then 20, 30, 40, ... (+10 increments)
    """
    cur = max(0, int(review_count))
    prev = max(0, int(last_generated_count))
    if cur <= prev or cur < 3:
        return False
    if prev < 3 <= cur:
        return True
    if cur >= 10:
        cur_bucket = (cur // 10) * 10
        prev_bucket = (prev // 10) * 10
        return cur_bucket > prev_bucket
    return False


def _load_json_dict(path: Path) -> Dict[str, Any]:
    if not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except Exception:
        return {}


def _save_json_dict(path: Path, data: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


@dataclass
class AiRouteResult:
    ok: bool
    tier: str
    model: str
    text: str
    cache_hit: bool
    cache_key: str
    est_tokens: int
    est_cost_usd: float
    error: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def build_gemini_generation_payload(
    prompt: str,
    *,
    tier: str = "bulk",
    system_instruction: str = "",
    max_output_tokens: Optional[int] = None,
    temperature: float = 0.1,
    response_mime_type: Optional[str] = None,
    response_schema: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Build Gemini REST generateContent payload with token caps and minimal thinking on `bulk`."""
    t = tier.strip().lower()
    cap = int(max_output_tokens) if (max_output_tokens and max_output_tokens > 0) else DEFAULT_MAX_OUTPUT_BY_TIER.get(t, 1024)
    gen_cfg: Dict[str, Any] = {
        "temperature": float(temperature),
        "maxOutputTokens": cap,
    }
    if t == "bulk":
        gen_cfg["thinkingConfig"] = {"thinkingBudget": 0}
    if response_mime_type:
        gen_cfg["responseMimeType"] = response_mime_type
    if response_schema:
        gen_cfg["responseSchema"] = response_schema

    body: Dict[str, Any] = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": gen_cfg,
    }
    if system_instruction.strip():
        body["systemInstruction"] = {"parts": [{"text": system_instruction.strip()}]}
    return body


def _call_gemini_rest(model: str, payload: Dict[str, Any], api_key: str, timeout_sec: float = 45.0) -> str:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        err_txt = _scrub_ai_secrets(exc.read().decode("utf-8", errors="replace")[:300])
        raise RuntimeError(f"Gemini HTTP {exc.code}: {err_txt}") from exc
    parts = (((raw.get("candidates") or [{}])[0].get("content") or {}).get("parts") or [{}])
    return "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()


def route_ai_request(
    prompt: str,
    *,
    tier: str = "bulk",
    system_instruction: str = "",
    schema_version: int = 1,
    max_output_tokens: Optional[int] = None,
    temperature: float = 0.1,
    response_mime_type: Optional[str] = None,
    response_schema: Optional[Dict[str, Any]] = None,
    cache_path: Path = DEFAULT_CACHE_PATH,
    ledger_path: Path = LOCAL_BUDGET_PATH,
    budget_rpc_caller: Optional[Callable[[str, Dict[str, Any]], Any]] = None,
    caller_fn: Optional[Callable[[str, Dict[str, Any]], str]] = None,
) -> AiRouteResult:
    """
    Execute a 3-tier routed Gemini call with SHA-256 permanent caching and hard budget circuit breaker.
    """
    t = (tier or "bulk").strip().lower()
    model = resolve_model_for_tier(t)
    cache_key = compute_ai_cache_key(t, model, prompt, system_instruction, schema_version=schema_version)

    cache = _load_json_dict(cache_path)
    cached_entry = cache.get(cache_key)
    if isinstance(cached_entry, dict) and isinstance(cached_entry.get("text"), str):
        return AiRouteResult(
            ok=True,
            tier=t,
            model=model,
            text=cached_entry["text"],
            cache_hit=True,
            cache_key=cache_key,
            est_tokens=0,
            est_cost_usd=0.0,
        )

    eff_max_out = int(max_output_tokens) if (max_output_tokens and max_output_tokens > 0) else DEFAULT_MAX_OUTPUT_BY_TIER.get(t, 1024)
    est_tokens, est_cost = estimate_prompt_tokens_and_cost(system_instruction + "\n" + prompt, max_output_tokens=eff_max_out)
    if not reserve_healer_budget(est_tokens, est_cost, rpc_caller=budget_rpc_caller, ledger_path=ledger_path):
        return AiRouteResult(
            ok=False,
            tier=t,
            model=model,
            text="",
            cache_hit=False,
            cache_key=cache_key,
            est_tokens=est_tokens,
            est_cost_usd=est_cost,
            error="BUDGET_HARD_CAP_REACHED",
        )

    payload = build_gemini_generation_payload(
        prompt,
        tier=t,
        system_instruction=system_instruction,
        max_output_tokens=eff_max_out,
        temperature=temperature,
        response_mime_type=response_mime_type,
        response_schema=response_schema,
    )

    try:
        if caller_fn is not None:
            out_text = str(caller_fn(model, payload) or "").strip()
        else:
            api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
            if not api_key:
                return AiRouteResult(
                    ok=False,
                    tier=t,
                    model=model,
                    text="",
                    cache_hit=False,
                    cache_key=cache_key,
                    est_tokens=est_tokens,
                    est_cost_usd=est_cost,
                    error="GEMINI_API_KEY_MISSING",
                )
            out_text = _call_gemini_rest(model, payload, api_key)
    except Exception as exc:
        return AiRouteResult(
            ok=False,
            tier=t,
            model=model,
            text="",
            cache_hit=False,
            cache_key=cache_key,
            est_tokens=est_tokens,
            est_cost_usd=est_cost,
            error=_scrub_ai_secrets(str(exc))[:300],
        )

    cache[cache_key] = {
        "tier": t,
        "model": model,
        "schema_version": int(schema_version),
        "text": out_text,
        "cached_at": datetime.now(timezone.utc).isoformat(),
    }
    _save_json_dict(cache_path, cache)

    return AiRouteResult(
        ok=True,
        tier=t,
        model=model,
        text=out_text,
        cache_hit=False,
        cache_key=cache_key,
        est_tokens=est_tokens,
        est_cost_usd=est_cost,
    )


def run_self_test() -> None:
    """Verify 3-tier model resolution, SHA-256 permanent caching, budget cap, thinking cap, and review triggers."""
    assert resolve_model_for_tier("bulk")
    assert resolve_model_for_tier("quality")
    assert resolve_model_for_tier("patch")

    # Review accumulation thresholds: 3, 10, 20, 30...
    assert should_regenerate_review_summary(2, 0) is False
    assert should_regenerate_review_summary(3, 0) is True
    assert should_regenerate_review_summary(9, 3) is False
    assert should_regenerate_review_summary(10, 3) is True
    assert should_regenerate_review_summary(19, 10) is False
    assert should_regenerate_review_summary(20, 10) is True
    assert should_regenerate_review_summary(30, 20) is True

    bulk_payload = build_gemini_generation_payload("test", tier="bulk")
    assert bulk_payload["generationConfig"]["thinkingConfig"]["thinkingBudget"] == 0

    with tempfile.TemporaryDirectory() as td:
        cache_p = Path(td) / "ai_cache.json"
        ledger_p = Path(td) / "ledger.json"
        calls: list[str] = []

        def fake_caller(model_name: str, _payload: Dict[str, Any]) -> str:
            calls.append(model_name)
            return f"RESP:{model_name}"

        r1 = route_ai_request("강의 원문 A", tier="bulk", cache_path=cache_p, ledger_path=ledger_p, caller_fn=fake_caller)
        r2 = route_ai_request("강의 원문 A", tier="bulk", cache_path=cache_p, ledger_path=ledger_p, caller_fn=fake_caller)
        assert r1.ok and r1.cache_hit is False and len(calls) == 1
        assert r2.ok and r2.cache_hit is True and r2.text == r1.text and len(calls) == 1

        # Budget hard cap test
        r_cap = route_ai_request(
            "X" * 300000,
            tier="patch",
            cache_path=cache_p,
            ledger_path=ledger_p,
            caller_fn=fake_caller,
        )
        assert r_cap.ok is False and r_cap.error == "BUDGET_HARD_CAP_REACHED"

    print(
        "[SELF-TEST PASSED] ai_router.py verified "
        "(3Tier=OK, SHA256-Cache=OK, BulkThinking=0, BudgetCap=OK, ReviewTrigger-3/10/20=OK)."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi 3-Tier Gemini AI Router")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
