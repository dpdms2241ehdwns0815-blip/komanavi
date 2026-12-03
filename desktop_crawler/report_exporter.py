"""
KomaNavi Crawler Studio — Run Summary & CSV/Markdown Exporter (`desktop_crawler/report_exporter.py`)
====================================================================================================
Builds before/after comparison summaries and exports:
  - Excel-compatible UTF-8 with BOM (`utf-8-sig`, `EF BB BF`) CSV for Korean/Japanese text
  - Clean Markdown report table
"""

from __future__ import annotations

import csv
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple
import urllib.error
import urllib.request

from desktop_crawler.config_store import mask_secrets_text

JST = timezone(timedelta(hours=9))


@dataclass
class RunComparisonRow:
    univ_id: str
    name: str
    before_count: int
    after_count: int
    net_delta: int
    status: str
    ai_healed: bool = False
    error_category: str = ""
    note: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class RunSummaryReport:
    academic_year: int
    generated_at_jst: str
    elapsed_sec: float
    total_targets: int
    succeeded_count: int
    failed_count: int
    ai_healed_count: int
    before_total_courses: int
    after_total_courses: int
    net_added_courses: int
    success_rate_pct: float
    gemini_calls: int
    est_gemini_cost_usd: float
    rows: List[RunComparisonRow] = field(default_factory=list)
    manual_attention_univs: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            **asdict(self),
            "rows": [r.to_dict() for r in self.rows],
        }


def build_run_summary(
    *,
    academic_year: int,
    before_counts: Dict[str, int],
    after_counts: Dict[str, int],
    univ_names: Dict[str, str],
    outcomes: Dict[str, Dict[str, Any]],
    elapsed_sec: float,
    gemini_calls: int = 0,
    est_gemini_cost_usd: float = 0.0,
) -> RunSummaryReport:
    rows: List[RunComparisonRow] = []
    manual: List[str] = []
    succeeded = 0
    failed = 0
    healed = 0

    all_ids = sorted(set(outcomes.keys()) | set(before_counts.keys()) | set(after_counts.keys()))
    for uid in all_ids:
        if uid not in outcomes and uid not in before_counts:
            continue
        out = outcomes.get(uid) or {}
        st = str(out.get("status") or "SKIPPED")
        b_cnt = int(before_counts.get(uid, 0))
        a_cnt = int(after_counts.get(uid, b_cnt))
        is_healed = bool(out.get("ai_healed"))
        if st in ("HEALTHY", "OK", "HEALED"):
            succeeded += 1
            if is_healed:
                healed += 1
        elif st in ("BROKEN", "FAILED", "NEEDS_MANUAL"):
            failed += 1
            manual.append(uid)

        rows.append(
            RunComparisonRow(
                univ_id=uid,
                name=str(univ_names.get(uid) or uid),
                before_count=b_cnt,
                after_count=a_cnt,
                net_delta=a_cnt - b_cnt,
                status=st,
                ai_healed=is_healed,
                error_category=str(out.get("error_category") or ""),
                note=str(out.get("reason") or ""),
            )
        )

    total_targets = max(1, succeeded + failed)
    b_tot = sum(r.before_count for r in rows)
    a_tot = sum(r.after_count for r in rows)
    return RunSummaryReport(
        academic_year=int(academic_year),
        generated_at_jst=datetime.now(JST).isoformat(timespec="seconds"),
        elapsed_sec=round(float(elapsed_sec), 1),
        total_targets=len(rows),
        succeeded_count=succeeded,
        failed_count=failed,
        ai_healed_count=healed,
        before_total_courses=b_tot,
        after_total_courses=a_tot,
        net_added_courses=a_tot - b_tot,
        success_rate_pct=round((succeeded / float(total_targets)) * 100.0, 1),
        gemini_calls=int(gemini_calls),
        est_gemini_cost_usd=round(float(est_gemini_cost_usd), 4),
        rows=rows,
        manual_attention_univs=manual,
    )


def export_summary_csv(summary: RunSummaryReport, out_path: Path) -> Path:
    """Write Excel-friendly UTF-8 with BOM (`utf-8-sig`) CSV preserving Korean and Japanese text."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(f".{os.getpid()}.tmp")
    headers = ["대학ID", "대학명", "실행전", "실행후", "순증가", "상태", "AI복구", "오류유형", "비고"]
    with open(tmp, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(headers)
        for r in summary.rows:
            writer.writerow(
                [
                    r.univ_id,
                    r.name,
                    r.before_count,
                    r.after_count,
                    r.net_delta,
                    r.status,
                    "Y" if r.ai_healed else "N",
                    r.error_category,
                    r.note,
                ]
            )
    os.replace(tmp, out_path)
    return out_path


def export_summary_markdown(summary: RunSummaryReport, out_path: Path) -> Path:
    """Write Markdown summary report with KPI block and before/after table."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    lines = [
        f"# KomaNavi Crawler Studio 실행 결과 리포트 ({summary.academic_year}학년도)",
        "",
        f"- **생성 시각 (JST)**: {summary.generated_at_jst}",
        f"- **성공률**: **{summary.success_rate_pct:.1f}%** (성공 `{summary.succeeded_count}` / 실패 `{summary.failed_count}` / AI 복구 `{summary.ai_healed_count}`)",
        f"- **총 강좌 변화**: `{summary.before_total_courses:,}` → `{summary.after_total_courses:,}` (순증가 `+{summary.net_added_courses:,}`)",
        f"- **소요 시간**: `{summary.elapsed_sec:.1f}s` | **Gemini 호출**: `{summary.gemini_calls}`회 (추정 `${summary.est_gemini_cost_usd:.4f}`)",
        "",
        "| 대학ID | 대학명 | 실행 전 | 실행 후 | 순증가 | 상태 | AI 복구 | 비고 |",
        "| :--- | :--- | ---: | ---: | ---: | :---: | :---: | :--- |",
    ]
    for r in summary.rows:
        delta_s = f"+{r.net_delta:,}" if r.net_delta >= 0 else f"{r.net_delta:,}"
        lines.append(
            f"| `{r.univ_id}` | {r.name} | {r.before_count:,} | {r.after_count:,} | {delta_s} | `{r.status}` | {'O' if r.ai_healed else '-'} | {r.note[:80]} |"
        )
    if summary.manual_attention_univs:
        lines.extend(["", "## 수동 확인 필요 대학", ", ".join(f"`{u}`" for u in summary.manual_attention_univs)])

    tmp = out_path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text("\n".join(lines) + "\n", encoding="utf-8")
    os.replace(tmp, out_path)
    return out_path


def _default_post_json(url: str, headers: Dict[str, str], payload: Dict[str, Any], timeout: float = 15.0) -> Tuple[int, str]:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req_hdrs = {"Content-Type": "application/json", "Accept": "application/json", **headers}
    req = urllib.request.Request(url, data=body, headers=req_hdrs, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return int(resp.status), resp.read().decode("utf-8", errors="replace")[:300]
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")[:300]
        return int(exc.code), err_body


def send_run_summary_notification(
    summary: RunSummaryReport,
    secrets: Dict[str, str],
    *,
    post_json_fn: Optional[Callable[[str, Dict[str, str], Dict[str, Any], float], Tuple[int, str]]] = None,
) -> Tuple[bool, str]:
    """
    Send one-click run summary alert via configured Discord/Slack Webhook (`ALERT_WEBHOOK_URL`)
    and/or Resend Email (`RESEND_API_KEY` + `ALERT_EMAIL_TO`). Masks secrets on all returned strings.
    """
    poster = post_json_fn or _default_post_json
    webhook_url = (secrets.get("ALERT_WEBHOOK_URL") or "").strip()
    resend_key = (secrets.get("RESEND_API_KEY") or "").strip()
    email_to = (secrets.get("ALERT_EMAIL_TO") or "").strip()
    email_from = (secrets.get("RESEND_FROM_EMAIL") or "KomaNavi Ops <onboarding@resend.dev>").strip()

    if not webhook_url and not (resend_key and email_to):
        return False, "설정 메뉴에서 ALERT_WEBHOOK_URL 또는 RESEND_API_KEY + ALERT_EMAIL_TO를 먼저 입력해 주세요."

    delta_s = f"+{summary.net_added_courses:,}" if summary.net_added_courses >= 0 else f"{summary.net_added_courses:,}"
    manual_line = (
        f"\n수동 확인 필요: {', '.join(summary.manual_attention_univs)}"
        if summary.manual_attention_univs
        else "\n수동 확인 필요: 없음"
    )
    text_body = (
        f"[KomaNavi Crawler Studio] {summary.academic_year}학년도 실행 결과 ({summary.generated_at_jst})\n"
        f"- 성공률: {summary.success_rate_pct:.1f}% (성공 {summary.succeeded_count} / 실패 {summary.failed_count} / AI복구 {summary.ai_healed_count})\n"
        f"- 총 강좌: {summary.before_total_courses:,} -> {summary.after_total_courses:,} (순증가 {delta_s})\n"
        f"- 소요 시간: {summary.elapsed_sec:.1f}s | Gemini 비용: ${summary.est_gemini_cost_usd:.4f}"
        f"{manual_line}"
    )

    sent_channels: List[str] = []
    errors: List[str] = []

    if webhook_url:
        try:
            st, resp_txt = poster(webhook_url, {}, {"content": text_body, "text": text_body}, 15.0)
            if 200 <= st < 300:
                sent_channels.append("Webhook")
            else:
                errors.append(f"Webhook HTTP {st}: {mask_secrets_text(resp_txt, secrets)[:100]}")
        except Exception as exc:
            errors.append(f"Webhook 오류: {mask_secrets_text(str(exc), secrets)[:100]}")

    if resend_key and email_to:
        to_list = [addr.strip() for addr in email_to.split(",") if addr.strip()]
        rows_html = "".join(
            f"<tr><td>{r.univ_id}</td><td>{r.name}</td><td align='right'>{r.before_count:,}</td>"
            f"<td align='right'>{r.after_count:,}</td><td align='right'>{r.net_delta:+,}</td><td>{r.status}</td></tr>"
            for r in summary.rows[:60]
        )
        html_body = (
            f"<h2>KomaNavi Crawler Studio 실행 결과 ({summary.academic_year}학년도)</h2>"
            f"<p>성공률: <b>{summary.success_rate_pct:.1f}%</b> (성공 {summary.succeeded_count} / 실패 {summary.failed_count})<br>"
            f"총 강좌: {summary.before_total_courses:,} &rarr; <b>{summary.after_total_courses:,}</b> ({delta_s})<br>"
            f"소요 시간: {summary.elapsed_sec:.1f}s</p>"
            f"<table border='1' cellpadding='4' cellspacing='0'>"
            f"<tr><th>ID</th><th>대학명</th><th>전</th><th>후</th><th>증감</th><th>상태</th></tr>{rows_html}</table>"
        )
        try:
            st, resp_txt = poster(
                "https://api.resend.com/emails",
                {"Authorization": f"Bearer {resend_key}"},
                {
                    "from": email_from,
                    "to": to_list,
                    "subject": f"[KomaNavi] {summary.academic_year} 크롤링 완료 ({summary.succeeded_count}/{summary.total_targets} 성공, {delta_s})",
                    "html": html_body,
                    "text": text_body,
                },
                15.0,
            )
            if 200 <= st < 300:
                sent_channels.append("Resend 이메일")
            else:
                errors.append(f"Resend HTTP {st}: {mask_secrets_text(resp_txt, secrets)[:100]}")
        except Exception as exc:
            errors.append(f"Resend 오류: {mask_secrets_text(str(exc), secrets)[:100]}")

    if sent_channels and not errors:
        return True, f"✓ 알림 발송 완료 ({', '.join(sent_channels)})"
    if sent_channels and errors:
        return True, f"△ 일부 발송 완료 ({', '.join(sent_channels)}) / 실패: {'; '.join(errors)}"
    return False, f"✗ 알림 발송 실패: {'; '.join(errors)}"
