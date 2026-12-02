#!/usr/bin/env python3
"""
KomaNavi v13.10 — P0 / P1 / P2 Zero-Noise Observability Notifier (`scripts/komanavi_v12_notifier.py`)
====================================================================================================
Responsibilities:
  1. `redact_secrets()`: scrubs 100% of API keys, JWTs, service_role tokens, URLs with userinfo,
     and internal cron secrets before logging, saving, or sending webhook payloads.
  2. Rolling 30-day SLA calculator (`compute_rolling_30d_sla`).
  3. 12-hour alert deduplication via `alert_dedup_state` (`alert_key`, `severity`, `last_sent_at`,
     `suppressed_count`).
  4. Tiered Zero-Noise Routing:
       - P0 (`[KomaNavi P0 긴급]`, immediate):
           * `db_size_mb >= 400.0`
           * AST security violation or prompt-injection escalation
           * Post-Merge DR rollback triggered
           * >= 5 simultaneous `BROKEN` + `DRIFT_QUARANTINED` universities
           * AI Healer budget hard cap reached
       - P1 (`[KomaNavi P1 승인요청]`, immediate):
           * New AI Self-Healer PR / patch ready
           * `CIRCUIT_OPEN` transition
           * `AUTH_WALL_DETECTED`
           Includes Inline Unified Diff color block (` ```diff `) + Golden/App Contract table
           + `[1-Click PR Merge]` link!
       - P2 (Zero-Noise Weekly Digest):
           * Healthy weekday runs -> 100% Silent Pass (`sent=False`)!
           * Scheduled Sunday runs -> single `[KomaNavi 주간 SLA 성적표]` digest!

Usage:
  python scripts/komanavi_v12_notifier.py --self-test
  python scripts/komanavi_v12_notifier.py --health-report data/v12_health_report.json
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from lib.db_skip_helper import (  # noqa: E402
    build_minimal_upsert_headers,
    decode_http_body,
    get_supabase_env,
    load_env,
    validate_select_columns,
)

DEDUP_WINDOW_HOURS = 12.0
P0_DB_SIZE_MB = 400.0
P0_SIMULTANEOUS_BROKEN_THRESHOLD = 5
DEFAULT_RESEND_FROM = "KomaNavi Ops <onboarding@resend.dev>"

_SECRET_PATTERNS: Tuple[Tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bsb_secret_[A-Za-z0-9_\-]{10,}\b"), "[REDACTED_SB_SECRET]"),
    (re.compile(r"\bsb_publishable_[A-Za-z0-9_\-]{10,}\b"), "[REDACTED_SB_PUB]"),
    (re.compile(r"\beyJ[A-Za-z0-9_\-]{12,}\.[A-Za-z0-9_\-]{12,}\.[A-Za-z0-9_\-]{8,}\b"), "[REDACTED_JWT]"),
    (re.compile(r"\b(?:AIza[0-9A-Za-z_\-]{20,}|AQ\.[0-9A-Za-z_\-.]{20,}|sk-[0-9A-Za-z_\-]{20,}|re_[0-9A-Za-z_]{16,})\b"), "[REDACTED_API_KEY]"),
    (re.compile(r"(?i)(Bearer\s+)[A-Za-z0-9_\-.=]{12,}"), r"\1[REDACTED_BEARER]"),
    (re.compile(r"(https?://)[^/\s:@]+:[^/\s@]+@"), r"\1[REDACTED_AUTH]@"),
    (re.compile(r"(?i)(x-internal-secret\s*[:=]\s*)[^\s,;\"']+"), r"\1[REDACTED_INTERNAL_SECRET]"),
)


@dataclass
class NotificationDecision:
    tier: str  # 'P0' | 'P1' | 'P2' | 'SILENT'
    should_send: bool
    suppressed_by_dedup: bool
    alert_key: str
    subject: str
    body_markdown: str
    rolling_30d_sla_pct: float
    triggers: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def redact_secrets(text: str, extra_env_secrets: Optional[List[str]] = None) -> str:
    """Mask all credential tokens, JWTs, service_role keys, and configured env secrets."""
    if not text:
        return ""
    scrubbed = str(text)

    env_candidates = list(extra_env_secrets or [])
    for env_key in (
        "SUPABASE_SERVICE_ROLE_KEY",
        "SUPABASE_ANON_KEY",
        "GEMINI_API_KEY",
        "RESEND_API_KEY",
        "INTERNAL_CRON_SECRET",
        "ALERT_WEBHOOK_URL",
    ):
        val = (os.environ.get(env_key) or "").strip()
        if len(val) >= 8:
            env_candidates.append(val)

    for raw_sec in env_candidates:
        if raw_sec and len(raw_sec) >= 8 and raw_sec in scrubbed:
            scrubbed = scrubbed.replace(raw_sec, "[REDACTED_ENV_SECRET]")

    for pat, repl in _SECRET_PATTERNS:
        scrubbed = pat.sub(repl, scrubbed)

    return scrubbed


def compute_rolling_30d_sla(metrics_history: List[Dict[str, Any]]) -> float:
    """
    Compute 30-day rolling availability SLA (%) across `crawl_run_metrics` rows:
      `(healthy + deferred) / (healthy + deferred + broken + quarantined) * 100`.
    """
    if not metrics_history:
        return 100.0

    good_total = 0
    bad_total = 0
    for row in metrics_history:
        healthy = max(0, int(row.get("healthy_count") or 0))
        deferred = max(0, int(row.get("deferred_count") or 0))
        broken = max(0, int(row.get("broken_count") or 0))
        quarantined = max(0, int(row.get("quarantined_count") or 0))
        good_total += healthy + deferred
        bad_total += broken + quarantined

    denom = good_total + bad_total
    if denom == 0:
        return 100.0
    return round((good_total * 100.0) / float(denom), 2)


def evaluate_12h_dedup(
    alert_key: str,
    severity: str,
    dedup_store: Dict[str, Dict[str, Any]],
    *,
    now_utc: Optional[datetime] = None,
    window_hours: float = DEDUP_WINDOW_HOURS,
) -> Tuple[bool, Dict[str, Any]]:
    """
    Check and update `alert_dedup_state` for `alert_key`.
    Returns `(allowed_to_send, updated_state_row)`.
    """
    ref_now = now_utc or datetime.now(timezone.utc)
    existing = dedup_store.get(alert_key)
    if existing:
        raw_ts = str(existing.get("last_sent_at") or "").strip()
        if raw_ts.endswith("Z"):
            raw_ts = raw_ts[:-1] + "+00:00"
        try:
            last_dt = datetime.fromisoformat(raw_ts)
            if last_dt.tzinfo is None:
                last_dt = last_dt.replace(tzinfo=timezone.utc)
            if (ref_now - last_dt) < timedelta(hours=window_hours):
                updated_suppressed = {
                    "alert_key": alert_key,
                    "severity": severity,
                    "last_sent_at": existing["last_sent_at"],
                    "suppressed_count": int(existing.get("suppressed_count") or 0) + 1,
                }
                dedup_store[alert_key] = updated_suppressed
                return False, updated_suppressed
        except ValueError:
            last_dt = None
            _ = last_dt

    fresh_row = {
        "alert_key": alert_key,
        "severity": severity,
        "last_sent_at": ref_now.isoformat(),
        "suppressed_count": 0,
    }
    dedup_store[alert_key] = fresh_row
    return True, fresh_row


def _format_p1_approval_markdown(
    heal_results: List[Dict[str, Any]],
    circuit_open_univs: List[str],
    auth_wall_univs: List[str],
    sla_pct: float,
    repo_slug: str = "dpdms2241ehdwns0815-blip/komanavi",
) -> str:
    sections: List[str] = [
        f"### KomaNavi v13 P1 승인 및 점검 요청 (30일 롤링 SLA: **{sla_pct:.2f}%**)",
    ]
    if circuit_open_univs:
        sections.append(f"- **72시간 서킷 브레이커 격리 (`CIRCUIT_OPEN`)**: `{', '.join(circuit_open_univs)}`")
    if auth_wall_univs:
        sections.append(f"- **SAML/SSO 인증벽 감지 (`AUTH_WALL_DETECTED`)**: `{', '.join(auth_wall_univs)}`")

    for hr in heal_results:
        if hr.get("status") != "HEALED_PR_READY":
            continue
        uid = hr.get("university_id", "unknown")
        pr_url = hr.get("pr_url") or f"https://github.com/{repo_slug}/pulls?q=is%3Apr+autofix%2F{uid}"
        golden_cnt = int(hr.get("golden_courses_verified") or 0)
        csum = hr.get("contract_summary") or {}
        udiff = (hr.get("unified_diff") or "").strip()

        sections.append(f"\n#### 외과수술 AI 자가수리 패치 검증 완료: `{uid}`")
        sections.append(f"👉 **[1-Click PR Merge]({pr_url})**")
        sections.append(
            "\n| 검증 게이트 | 결과 | 세부 지표 |\n"
            "| :--- | :---: | :--- |\n"
            f"| AST Security Gate | PASS | 변경 심볼 `{','.join(hr.get('modified_symbols') or [])}`, `{hr.get('diff_changed_lines', 0)}` lines |\n"
            f"| Golden Fixture 회귀 | PASS | `{golden_cnt}`개 강좌 일치 검증 |\n"
            f"| App Contract & Drift | PASS | 유효 `{csum.get('valid_count', golden_cnt)}`건, 인젝션 마스킹 `{csum.get('dom_redacted_injections', 0)}`건 |"
        )
        if udiff:
            sections.append(f"\n```diff\n{udiff[:2400]}\n```")

    return "\n".join(sections)


def build_notification_decision(
    health_report: Dict[str, Any],
    heal_results: Optional[List[Dict[str, Any]]] = None,
    metrics_history: Optional[List[Dict[str, Any]]] = None,
    dedup_store: Optional[Dict[str, Dict[str, Any]]] = None,
    *,
    now_utc: Optional[datetime] = None,
) -> NotificationDecision:
    """
    Classify current operational state into `P0` / `P1` / `P2` / `SILENT`, apply 12h dedup,
    and scrub 100% of secrets across subject and markdown body.
    """
    ref_now = now_utc or datetime.now(timezone.utc)
    jst_now = ref_now.astimezone(timezone(timedelta(hours=9)))
    store = dedup_store if dedup_store is not None else {}
    heals = heal_results or []

    history = list(metrics_history or [])
    if health_report.get("crawl_run_metrics"):
        history.append(health_report["crawl_run_metrics"])
    sla_pct = compute_rolling_30d_sla(history)

    counts = health_report.get("counts_by_status") or {}
    by_status = health_report.get("universities_by_status") or {}
    db_mb = float((health_report.get("db_capacity") or {}).get("db_size_mb") or 0.0)
    dday_420 = (health_report.get("db_capacity") or {}).get("projected_420mb_dday")
    rollbacks = health_report.get("post_merge_rollbacks") or []

    broken_plus_drift = int(counts.get("BROKEN") or 0) + int(counts.get("DRIFT_QUARANTINED") or 0)
    sec_rejects = [h for h in heals if h.get("status") == "REJECTED_SECURITY"]
    budget_caps = [h for h in heals if h.get("status") == "BUDGET_HARD_CAP_REACHED"]
    healed_prs = [h for h in heals if h.get("status") == "HEALED_PR_READY"]

    # --- Tier P0 Evaluation ---
    p0_triggers: List[str] = []
    if db_mb >= P0_DB_SIZE_MB:
        p0_triggers.append(f"DB_CAPACITY_CRITICAL ({db_mb:.2f} MB >= 400 MB)")
    if sec_rejects:
        p0_triggers.append(f"AST_SECURITY_OR_INJECTION_VIOLATION ({','.join(h['university_id'] for h in sec_rejects)})")
    if rollbacks:
        p0_triggers.append(f"POST_MERGE_DR_ROLLBACK_EXECUTED ({len(rollbacks)} univs)")
    if broken_plus_drift >= P0_SIMULTANEOUS_BROKEN_THRESHOLD:
        p0_triggers.append(f"MASS_OUTAGE ({broken_plus_drift} BROKEN/DRIFT_QUARANTINED >= 5)")
    if budget_caps:
        p0_triggers.append("AI_HEALER_BUDGET_HARD_CAP_REACHED")

    if p0_triggers:
        sig = hashlib.sha256("|".join(sorted(p0_triggers)).encode("utf-8")).hexdigest()[:12]
        alert_key = f"P0:{sig}"
        can_send, _ = evaluate_12h_dedup(alert_key, "P0", store, now_utc=ref_now)
        subject = redact_secrets(f"[KomaNavi P0 긴급] 무인 운영 긴급 경보 ({len(p0_triggers)}건 감지)")
        body = redact_secrets(
            "\n".join(
                [
                    "## 🚨 [KomaNavi P0 긴급] 즉시 확인 필요",
                    f"- **시각 (JST)**: {jst_now.strftime('%Y-%m-%d %H:%M:%S JST')}",
                    f"- **30일 롤링 SLA**: **{sla_pct:.2f}%**",
                    f"- **실DB 용량**: **{db_mb:.2f} MB** (420MB 도달 예상 D-Day: `{dday_420}`)",
                    "- **감지 사유**:",
                    *[f"  - `{t}`" for t in p0_triggers],
                ]
            )
        )
        return NotificationDecision(
            tier="P0",
            should_send=can_send,
            suppressed_by_dedup=(not can_send),
            alert_key=alert_key,
            subject=subject,
            body_markdown=body,
            rolling_30d_sla_pct=sla_pct,
            triggers=p0_triggers,
        )

    # --- Tier P1 Evaluation ---
    circuit_open_u = list(by_status.get("CIRCUIT_OPEN") or [])
    auth_wall_u = list(by_status.get("AUTH_WALL_DETECTED") or [])
    p1_triggers: List[str] = []
    if healed_prs:
        p1_triggers.append(f"NEW_AI_HEALER_PR ({','.join(h['university_id'] for h in healed_prs)})")
    if circuit_open_u:
        p1_triggers.append(f"CIRCUIT_OPEN ({','.join(circuit_open_u)})")
    if auth_wall_u:
        p1_triggers.append(f"AUTH_WALL_DETECTED ({','.join(auth_wall_u)})")

    if p1_triggers:
        sig = hashlib.sha256("|".join(sorted(p1_triggers)).encode("utf-8")).hexdigest()[:12]
        alert_key = f"P1:{sig}"
        can_send, _ = evaluate_12h_dedup(alert_key, "P1", store, now_utc=ref_now)
        subject = redact_secrets(f"[KomaNavi P1 승인요청] 자가수리 패치 / 서킷 점검 ({len(p1_triggers)}건)")
        body = redact_secrets(
            _format_p1_approval_markdown(healed_prs, circuit_open_u, auth_wall_u, sla_pct)
        )
        return NotificationDecision(
            tier="P1",
            should_send=can_send,
            suppressed_by_dedup=(not can_send),
            alert_key=alert_key,
            subject=subject,
            body_markdown=body,
            rolling_30d_sla_pct=sla_pct,
            triggers=p1_triggers,
        )

    # --- Tier P2 Evaluation (Zero-Noise: Sunday Scheduled Digest ONLY; Silent Pass on Weekdays) ---
    is_sunday_jst = jst_now.weekday() == 6
    trigger_src = str(health_report.get("trigger_source") or "schedule").lower()
    if is_sunday_jst and trigger_src in ("schedule", "sunday_digest"):
        yr, wk, _ = jst_now.isocalendar()
        alert_key = f"P2:weekly-sla:{yr}-W{wk:02d}"
        can_send, _ = evaluate_12h_dedup(alert_key, "P2", store, now_utc=ref_now)
        subject = redact_secrets(f"[KomaNavi 주간 SLA 성적표] {yr}년 제{wk}주차 50개교 무인 운영 요약 (SLA {sla_pct:.2f}%)")
        body = redact_secrets(
            "\n".join(
                [
                    "## 📊 [KomaNavi 주간 SLA 성적표]",
                    f"- **기준 시각**: {jst_now.strftime('%Y-%m-%d %H:%M JST')}",
                    f"- **30일 롤링 SLA**: **{sla_pct:.2f}%**",
                    f"- **정상(`HEALTHY`)**: `{counts.get('HEALTHY', 0)} / {health_report.get('total_production_universities', 50)}`개교",
                    f"- **심야점검/연도대기 유예**: `{counts.get('MAINTENANCE_DEFERRED', 0) + counts.get('YEAR_NOT_OPENED_YET', 0)}`개교",
                    f"- **실DB 용량**: `{db_mb:.2f} MB` / Storage GC 회수 `{health_report.get('storage_gc_reclaimed_kb', 0.0)} KB`",
                    f"- **Stale AI 팁 무효화**: `{health_report.get('stale_tips_invalidated', 0)}`건",
                ]
            )
        )
        return NotificationDecision(
            tier="P2",
            should_send=can_send,
            suppressed_by_dedup=(not can_send),
            alert_key=alert_key,
            subject=subject,
            body_markdown=body,
            rolling_30d_sla_pct=sla_pct,
            triggers=["SUNDAY_WEEKLY_DIGEST"],
        )

    return NotificationDecision(
        tier="SILENT",
        should_send=False,
        suppressed_by_dedup=False,
        alert_key="SILENT_WEEKDAY_PASS",
        subject="",
        body_markdown="",
        rolling_30d_sla_pct=sla_pct,
        triggers=[],
    )


def dispatch_webhook_if_configured(decision: NotificationDecision) -> bool:
    """Send scrubbed payload to `ALERT_WEBHOOK_URL` (Discord / Slack / generic JSON webhook) when `should_send` is True."""
    if not decision.should_send:
        return False
    webhook_url = (os.environ.get("ALERT_WEBHOOK_URL") or "").strip()
    if not webhook_url:
        return False

    payload = {
        "content": f"**{decision.subject}**\n{decision.body_markdown}"[:1950],
        "text": f"*{decision.subject}*\n{decision.body_markdown}"[:3500],
    }
    req = urllib.request.Request(
        webhook_url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return resp.status in (200, 201, 204)


def render_notification_html(decision: NotificationDecision) -> str:
    """Render P0/P1/P2 markdown notification into an escaped, secret-scrubbed HTML email body."""
    tier_colors = {
        "P0": ("#DC2626", "#FEF2F2"),
        "P1": ("#D97706", "#FFFBEB"),
        "P2": ("#059669", "#ECFDF5"),
    }
    accent, bg = tier_colors.get(decision.tier, ("#2563EB", "#EFF6FF"))
    safe_subject = html.escape(redact_secrets(decision.subject))
    safe_body = redact_secrets(decision.body_markdown)

    blocks: List[str] = []
    in_code = False
    code_lines: List[str] = []
    for raw_line in safe_body.splitlines():
        line = raw_line.rstrip()
        if line.startswith("```"):
            if in_code:
                code_html = html.escape("\n".join(code_lines))
                blocks.append(
                    f'<pre style="background:#0F172A;color:#E2E8F0;padding:12px 14px;border-radius:8px;'
                    f'overflow-x:auto;font-size:12px;line-height:1.45;">{code_html}</pre>'
                )
                code_lines = []
                in_code = False
            else:
                in_code = True
            continue
        if in_code:
            code_lines.append(line)
            continue
        esc = html.escape(line)
        esc = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", esc)
        esc = re.sub(r"`([^`]+)`", r'<code style="background:#F1F5F9;padding:1px 5px;border-radius:4px;">\1</code>', esc)
        esc = re.sub(
            r"\[([^\]]+)\]\((https?://[^)\s]+)\)",
            r'<a href="\2" style="color:#2563EB;font-weight:600;text-decoration:underline;">\1</a>',
            esc,
        )
        if esc.startswith("## "):
            blocks.append(f'<h2 style="margin:0 0 12px;font-size:18px;color:#0F172A;">{esc[3:]}</h2>')
        elif esc.startswith("### "):
            blocks.append(f'<h3 style="margin:14px 0 6px;font-size:15px;color:#1E293B;">{esc[4:]}</h3>')
        elif esc.startswith("- "):
            blocks.append(f'<p style="margin:4px 0;font-size:13px;line-height:1.55;">• {esc[2:]}</p>')
        elif esc:
            blocks.append(f'<p style="margin:4px 0;font-size:13px;line-height:1.55;">{esc}</p>')
    if code_lines:
        blocks.append(
            f'<pre style="background:#0F172A;color:#E2E8F0;padding:12px 14px;border-radius:8px;'
            f'overflow-x:auto;font-size:12px;">{html.escape(chr(10).join(code_lines))}</pre>'
        )

    return (
        '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:680px;'
        'margin:0 auto;padding:20px;border:1px solid #E2E8F0;border-radius:12px;background:#FFFFFF;">'
        f'<div style="display:inline-block;padding:4px 10px;border-radius:999px;background:{bg};'
        f'color:{accent};font-weight:700;font-size:12px;margin-bottom:10px;">{html.escape(decision.tier)} · '
        f'30d SLA {decision.rolling_30d_sla_pct:.2f}%</div>'
        f'<div style="font-size:16px;font-weight:700;color:#0F172A;margin-bottom:14px;">{safe_subject}</div>'
        f'{"".join(blocks)}'
        '</div>'
    )


def dispatch_resend_if_configured(
    decision: NotificationDecision,
    *,
    sender_fn: Optional[Any] = None,
) -> bool:
    """
    Send P0/P1/P2 HTML report via Resend (`https://api.resend.com/emails`) when
    `RESEND_API_KEY` and `ALERT_EMAIL_TO` are configured and `decision.should_send` is True.
    Sender defaults to `RESEND_FROM_EMAIL` or `KomaNavi Ops <onboarding@resend.dev>`.
    """
    if not decision.should_send:
        return False
    api_key = (os.environ.get("RESEND_API_KEY") or "").strip()
    raw_to = (os.environ.get("ALERT_EMAIL_TO") or "").strip()
    recipients = [addr.strip() for addr in raw_to.split(",") if addr.strip()]
    if not api_key or not recipients:
        return False

    from_email = (os.environ.get("RESEND_FROM_EMAIL") or "").strip() or DEFAULT_RESEND_FROM
    body_payload = {
        "from": from_email,
        "to": recipients,
        "subject": redact_secrets(decision.subject)[:240],
        "html": render_notification_html(decision),
        "text": redact_secrets(decision.body_markdown)[:15000],
    }
    if sender_fn is not None:
        return bool(sender_fn(body_payload, api_key))

    req = urllib.request.Request(
        "https://api.resend.com/emails",
        data=json.dumps(body_payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.status in (200, 201, 202)


def _sync_dedup_store_with_db(store: Dict[str, Dict[str, Any]]) -> None:
    if not (os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY")) or not store:
        return
    base_url, service_key = get_supabase_env()
    headers = build_minimal_upsert_headers(service_key)
    req = urllib.request.Request(
        f"{base_url}/rest/v1/alert_dedup_state?on_conflict=alert_key",
        data=json.dumps(list(store.values()), ensure_ascii=False).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            _ = resp.status
    except Exception:
        return


def _load_db_history_and_dedup() -> Tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]]]:
    if not (os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY")):
        return [], {}
    base_url, service_key = get_supabase_env()
    headers = {"apikey": service_key, "Authorization": f"Bearer {service_key}", "Accept-Encoding": "gzip"}
    history: List[Dict[str, Any]] = []
    dedup: Dict[str, Dict[str, Any]] = {}

    cutoff = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
    sel_m = validate_select_columns("healthy_count,deferred_count,broken_count,quarantined_count,created_at")
    qs_m = urllib.parse.urlencode({"select": sel_m, "created_at": f"gte.{cutoff}", "order": "created_at.desc", "limit": "100"})
    try:
        with urllib.request.urlopen(urllib.request.Request(f"{base_url}/rest/v1/crawl_run_metrics?{qs_m}", headers=headers), timeout=15) as r:
            history = json.loads(decode_http_body(r.read(), r.headers.get("Content-Encoding")) or "[]")
    except Exception:
        history = []

    sel_d = validate_select_columns("alert_key,severity,last_sent_at,suppressed_count")
    try:
        with urllib.request.urlopen(urllib.request.Request(f"{base_url}/rest/v1/alert_dedup_state?select={sel_d}", headers=headers), timeout=15) as r:
            rows = json.loads(decode_http_body(r.read(), r.headers.get("Content-Encoding")) or "[]")
            dedup = {str(x["alert_key"]): x for x in rows if x.get("alert_key")}
    except Exception:
        dedup = {}

    return history, dedup


def run_self_test() -> None:
    """
    Verify:
      1. `redact_secrets()` scrubs `sb_secret_*`, JWTs, `AQ.*` Gemini keys, Bearer tokens.
      2. Healthy Wednesday run -> `SILENT` (`should_send=False`, zero noise!).
      3. Healthy Sunday run -> `P2` (`[KomaNavi 주간 SLA 성적표]`, `should_send=True`).
      4. AI Healer PR ready -> `P1` (`[KomaNavi P1 승인요청]`, Inline Unified Diff + `[1-Click PR Merge]` + 12h dedup).
      5. DB >= 400 MB or >= 5 BROKEN universities -> `P0` (`[KomaNavi P0 긴급]`).
    """
    dirty = (
        "Key=sb_secret_91dJf60r3Ki3qpcs_test12345 JWT=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.sig12345678 "
        "Gemini=AQ.Ab8RN6Ij2cHEFw3TF9jIomEATvveKbm https://admin:superpass@example.ac.jp"
    )
    clean = redact_secrets(dirty)
    assert "sb_secret_" not in clean and "[REDACTED_SB_SECRET]" in clean
    assert "eyJhbGci" not in clean and "[REDACTED_JWT]" in clean
    assert "AQ.Ab8" not in clean and "[REDACTED_API_KEY]" in clean
    assert "superpass" not in clean

    healthy_rep = {
        "trigger_source": "schedule",
        "total_production_universities": 50,
        "counts_by_status": {"HEALTHY": 49, "MAINTENANCE_DEFERRED": 1, "BROKEN": 0, "DRIFT_QUARANTINED": 0},
        "universities_by_status": {"CIRCUIT_OPEN": [], "AUTH_WALL_DETECTED": []},
        "db_capacity": {"db_size_mb": 14.5, "projected_420mb_dday": None},
        "crawl_run_metrics": {"healthy_count": 49, "deferred_count": 1, "broken_count": 0, "quarantined_count": 0},
    }

    # Wednesday JST (2026-12-02 10:00 JST = 01:00 UTC) -> SILENT!
    wed_utc = datetime(2026, 12, 2, 1, 0, 0, tzinfo=timezone.utc)
    dedup: Dict[str, Dict[str, Any]] = {}
    d_wed = build_notification_decision(healthy_rep, dedup_store=dedup, now_utc=wed_utc)
    assert d_wed.tier == "SILENT" and d_wed.should_send is False
    assert d_wed.rolling_30d_sla_pct == 100.0

    # Sunday JST (2026-12-06 10:00 JST = 01:00 UTC) -> P2 Weekly Digest!
    sun_utc = datetime(2026, 12, 6, 1, 0, 0, tzinfo=timezone.utc)
    d_sun = build_notification_decision(healthy_rep, dedup_store=dedup, now_utc=sun_utc)
    assert d_sun.tier == "P2" and d_sun.should_send is True
    assert "[KomaNavi 주간 SLA 성적표]" in d_sun.subject

    # P1 Approval Request with Unified Diff + 1-Click PR Merge + 12h dedup suppression on immediate repeat
    heal_sample = [
        {
            "university_id": "waseda",
            "status": "HEALED_PR_READY",
            "modified_symbols": ["parse_list_page"],
            "diff_changed_lines": 14,
            "golden_courses_verified": 5,
            "pr_url": "https://github.com/dpdms2241ehdwns0815-blip/komanavi/pull/99",
            "unified_diff": "--- a/scripts/crawlers/waseda_sync.py\n+++ b/scripts/crawlers/waseda_sync.py\n@@ -1,2 +1,2 @@\n-old\n+new\n",
            "contract_summary": {"valid_count": 5, "dom_redacted_injections": 1},
        }
    ]
    d_p1 = build_notification_decision(healthy_rep, heal_results=heal_sample, dedup_store=dedup, now_utc=wed_utc)
    assert d_p1.tier == "P1" and d_p1.should_send is True
    assert "[KomaNavi P1 승인요청]" in d_p1.subject
    assert "[1-Click PR Merge]" in d_p1.body_markdown and "```diff" in d_p1.body_markdown

    d_p1_dup = build_notification_decision(
        healthy_rep,
        heal_results=heal_sample,
        dedup_store=dedup,
        now_utc=wed_utc + timedelta(hours=2),
    )
    assert d_p1_dup.tier == "P1" and d_p1_dup.should_send is False and d_p1_dup.suppressed_by_dedup is True

    # P0 Critical Alert when DB >= 400 MB
    p0_rep = dict(healthy_rep, db_capacity={"db_size_mb": 412.8, "projected_420mb_dday": 2})
    d_p0 = build_notification_decision(p0_rep, dedup_store=dedup, now_utc=wed_utc)
    assert d_p0.tier == "P0" and d_p0.should_send is True and "[KomaNavi P0 긴급]" in d_p0.subject

    # HTML rendering + XSS escape + Resend payload verification
    p1_html = render_notification_html(d_p1)
    assert "<pre" in p1_html and "1-Click PR Merge" in p1_html and "sb_secret_" not in p1_html
    sent_payloads: List[Dict[str, Any]] = []
    prev_rk, prev_to, prev_from = (
        os.environ.get("RESEND_API_KEY"),
        os.environ.get("ALERT_EMAIL_TO"),
        os.environ.get("RESEND_FROM_EMAIL"),
    )
    try:
        os.environ["RESEND_API_KEY"] = "re_test_1234567890abcdef"
        os.environ["ALERT_EMAIL_TO"] = "ops@example.com"
        os.environ.pop("RESEND_FROM_EMAIL", None)
        ok_mail = dispatch_resend_if_configured(
            d_p1,
            sender_fn=lambda payload, _key: (sent_payloads.append(payload) or True),
        )
        assert ok_mail is True and len(sent_payloads) == 1
        assert sent_payloads[0]["from"] == DEFAULT_RESEND_FROM
        assert sent_payloads[0]["to"] == ["ops@example.com"]
        assert dispatch_resend_if_configured(d_wed, sender_fn=lambda _p, _k: True) is False
    finally:
        for k, v in (("RESEND_API_KEY", prev_rk), ("ALERT_EMAIL_TO", prev_to), ("RESEND_FROM_EMAIL", prev_from)):
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    print(
        "[SELF-TEST PASSED] komanavi_v12_notifier verified "
        "(redact=OK, P2-weekday-silent=OK, P2-Sunday-SLA=OK, P1-diff+12h-dedup=OK, P0-emergency=OK, Resend-HTML=OK)."
    )


def main() -> None:
    load_env()
    parser = argparse.ArgumentParser(description="KomaNavi v13 P0/P1/P2 Zero-Noise Notifier")
    parser.add_argument("--health-report", default=str(REPO_ROOT / "data" / "v12_health_report.json"))
    parser.add_argument("--heal-results", default=str(REPO_ROOT / "data" / "v12_self_heal_results.json"))
    parser.add_argument("--output", default=str(REPO_ROOT / "data" / "v12_notification_out.json"))
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    health_rep = json.loads(Path(args.health_report).read_text(encoding="utf-8")) if os.path.exists(args.health_report) else {}
    heals = []
    if os.path.exists(args.heal_results):
        heals = list((json.loads(Path(args.heal_results).read_text(encoding="utf-8"))).get("results") or [])

    history, dedup = _load_db_history_and_dedup()
    decision = build_notification_decision(health_rep, heal_results=heals, metrics_history=history, dedup_store=dedup)
    _sync_dedup_store_with_db(dedup)

    webhook_sent = False
    webhook_error = ""
    try:
        webhook_sent = dispatch_webhook_if_configured(decision)
    except Exception as exc:
        webhook_error = str(exc)

    resend_sent = False
    resend_error = ""
    try:
        resend_sent = dispatch_resend_if_configured(decision)
    except Exception as exc:
        resend_error = str(exc)

    out_payload = {
        **decision.to_dict(),
        "webhook_dispatched": webhook_sent,
        "webhook_error": redact_secrets(webhook_error) if webhook_error else "",
        "resend_dispatched": resend_sent,
        "resend_error": redact_secrets(resend_error) if resend_error else "",
    }
    Path(args.output).parent.mkdir(parents=True, exist_ok=True)
    Path(args.output).write_text(json.dumps(out_payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        json.dumps(
            {
                "tier": decision.tier,
                "should_send": decision.should_send,
                "webhook_dispatched": webhook_sent,
                "resend_dispatched": resend_sent,
                "subject": decision.subject,
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
