"""
KomaNavi Crawler Studio — Run Summary & Export Modal (`desktop_crawler/ui/summary_modal.py`)
=============================================================================================
Displays before/after comparison table, KPI summary, remaining manual-attention universities,
and one-click actions for CSV (`utf-8-sig`), Markdown, R2 Catalog deploy, and folder open.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import os
import threading
from tkinter import ttk
from typing import Callable, Dict, Optional

import customtkinter as ctk

from desktop_crawler.paths import StudioPaths
from desktop_crawler.report_exporter import (
    RunSummaryReport,
    export_summary_csv,
    export_summary_markdown,
    send_run_summary_notification,
)
from desktop_crawler.ui.theme import ui_font

JST = timezone(timedelta(hours=9))


class SummaryModal(ctk.CTkToplevel):
    """Post-crawl summary modal with KPIs, before/after comparison, and export actions."""

    def __init__(
        self,
        parent: ctk.CTk,
        *,
        report: RunSummaryReport,
        paths: StudioPaths,
        secrets: Optional[Dict[str, str]] = None,
        on_deploy_r2: Optional[Callable[[], None]] = None,
    ) -> None:
        super().__init__(parent)
        self.title(f"실행 결과 요약 ({report.academic_year}학년도)")
        self.geometry("960x640")
        self.minsize(820, 520)
        self.transient(parent)
        self.grab_set()

        self.report = report
        self.paths = paths
        self.secrets = dict(secrets or {})
        self.on_deploy_r2 = on_deploy_r2

        self._build_ui()
        self.focus_force()

    def _build_ui(self) -> None:
        root = ctk.CTkFrame(self, fg_color="transparent")
        root.pack(fill="both", expand=True, padx=16, pady=14)

        ctk.CTkLabel(
            root,
            text=f"크롤링 실행 완료 요약 — {self.report.academic_year}학년도 ({self.report.generated_at_jst})",
            font=ui_font(16, "bold"),
            anchor="w",
        ).pack(fill="x", pady=(0, 10))

        # KPI Cards
        kpi_row = ctk.CTkFrame(root, fg_color="transparent")
        kpi_row.pack(fill="x", pady=(0, 10))
        for i in range(5):
            kpi_row.columnconfigure(i, weight=1)

        delta_sign = "+" if self.report.net_added_courses >= 0 else ""
        kpis = [
            ("성공률", f"{self.report.success_rate_pct:.1f}%", f"성공 {self.report.succeeded_count} / 실패 {self.report.failed_count}"),
            (
                "총 강좌 변화",
                f"{delta_sign}{self.report.net_added_courses:,}",
                f"{self.report.before_total_courses:,} → {self.report.after_total_courses:,}",
            ),
            ("AI 자가복구", f"{self.report.ai_healed_count}개교", f"대상 {self.report.total_targets}개교"),
            ("소요 시간", f"{self.report.elapsed_sec:.1f}초", f"{self.report.elapsed_sec / 60.0:.1f}분"),
            ("Gemini 비용", f"${self.report.est_gemini_cost_usd:.4f}", f"호출 {self.report.gemini_calls}회"),
        ]
        for idx, (lbl, val, sub) in enumerate(kpis):
            card = ctk.CTkFrame(kpi_row, corner_radius=8)
            card.grid(row=0, column=idx, sticky="nsew", padx=(0 if idx == 0 else 6, 0))
            ctk.CTkLabel(card, text=lbl, font=ui_font(11), text_color="#94A3B8").pack(anchor="w", padx=10, pady=(8, 0))
            ctk.CTkLabel(card, text=val, font=ui_font(17, "bold")).pack(anchor="w", padx=10, pady=(2, 0))
            ctk.CTkLabel(card, text=sub, font=ui_font(10), text_color="#94A3B8").pack(anchor="w", padx=10, pady=(0, 8))

        # Comparison Treeview
        table_frame = ctk.CTkFrame(root, fg_color="transparent")
        table_frame.pack(fill="both", expand=True, pady=(0, 10))

        cols = ("uid", "name", "before", "after", "delta", "status", "healed", "note")
        tree = ttk.Treeview(table_frame, columns=cols, show="headings", style="Studio.Treeview")
        specs = [
            ("uid", "대학 ID", 105, "w"),
            ("name", "대학명", 170, "w"),
            ("before", "실행 전", 75, "e"),
            ("after", "실행 후", 75, "e"),
            ("delta", "순증가", 75, "e"),
            ("status", "상태", 105, "center"),
            ("healed", "AI 복구", 65, "center"),
            ("note", "비고", 210, "w"),
        ]
        for cid, heading, width, anchor in specs:
            tree.heading(cid, text=heading)
            tree.column(cid, width=width, anchor=anchor)

        vsb = ttk.Scrollbar(table_frame, orient="vertical", command=tree.yview)
        tree.configure(yscrollcommand=vsb.set)
        tree.pack(side="left", fill="both", expand=True)
        vsb.pack(side="right", fill="y")

        for r in self.report.rows:
            d_str = f"+{r.net_delta:,}" if r.net_delta >= 0 else f"{r.net_delta:,}"
            tree.insert(
                "",
                "end",
                values=(
                    r.univ_id,
                    r.name,
                    f"{r.before_count:,}",
                    f"{r.after_count:,}",
                    d_str,
                    r.status,
                    "O" if r.ai_healed else "-",
                    r.note[:120],
                ),
            )

        # Manual attention notice
        if self.report.manual_attention_univs:
            ctk.CTkLabel(
                root,
                text="수동 확인 필요 대학: " + ", ".join(self.report.manual_attention_univs),
                font=ui_font(12, "bold"),
                text_color="#F59E0B",
                anchor="w",
                wraplength=880,
            ).pack(fill="x", pady=(0, 6))

        self.lbl_export_status = ctk.CTkLabel(root, text="", font=ui_font(11), text_color="#22C55E", anchor="w")
        self.lbl_export_status.pack(fill="x", pady=(0, 6))

        # Action bar
        btns = ctk.CTkFrame(root, fg_color="transparent")
        btns.pack(fill="x")
        ctk.CTkButton(btns, text="CSV 내보내기 (utf-8-sig)", width=180, command=self._export_csv).pack(side="left", padx=(0, 8))
        ctk.CTkButton(btns, text="Markdown 내보내기", width=155, command=self._export_md).pack(side="left", padx=(0, 8))
        ctk.CTkButton(btns, text="리포트 폴더 열기", width=130, fg_color="gray35", command=self._open_folder).pack(
            side="left", padx=(0, 8)
        )
        self.btn_notify = ctk.CTkButton(
            btns,
            text="결과 알림 발송",
            width=125,
            fg_color="#2563EB",
            hover_color="#1D4ED8",
            command=self._send_notification,
        )
        self.btn_notify.pack(side="left", padx=(0, 8))
        if self.on_deploy_r2 is not None:
            ctk.CTkButton(
                btns,
                text="R2 카탈로그 즉시 배포",
                width=165,
                fg_color="#16A34A",
                hover_color="#15803D",
                command=self._trigger_r2_deploy,
            ).pack(side="left")

        ctk.CTkButton(btns, text="닫기", width=90, fg_color="gray35", command=self.destroy).pack(side="right")

    def _export_csv(self) -> None:
        ts = datetime.now(JST).strftime("%Y%m%d_%H%M%S")
        out = self.paths.reports_dir / f"studio_summary_{self.report.academic_year}_{ts}.csv"
        export_summary_csv(self.report, out)
        self.lbl_export_status.configure(text=f"✓ CSV 저장 완료: {out}", text_color="#22C55E")

    def _export_md(self) -> None:
        ts = datetime.now(JST).strftime("%Y%m%d_%H%M%S")
        out = self.paths.reports_dir / f"studio_summary_{self.report.academic_year}_{ts}.md"
        export_summary_markdown(self.report, out)
        self.lbl_export_status.configure(text=f"✓ Markdown 저장 완료: {out}", text_color="#22C55E")

    def _open_folder(self) -> None:
        self.paths.reports_dir.mkdir(parents=True, exist_ok=True)
        try:
            os.startfile(str(self.paths.reports_dir))
        except Exception as exc:
            self.lbl_export_status.configure(text=f"폴더 열기 오류: {exc}", text_color="#EF4444")

    def _send_notification(self) -> None:
        self.btn_notify.configure(state="disabled", text="발송 중...")
        self.lbl_export_status.configure(text="알림 채널(Webhook / Resend)로 요약을 발송하는 중...", text_color="#94A3B8")

        def _work() -> None:
            ok, msg = send_run_summary_notification(self.report, self.secrets)

            def _done() -> None:
                if not self.winfo_exists():
                    return
                self.btn_notify.configure(state="normal", text="결과 알림 발송")
                self.lbl_export_status.configure(text=msg, text_color="#22C55E" if ok else "#EF4444")

            self.after(0, _done)

        threading.Thread(target=_work, daemon=True).start()

    def _trigger_r2_deploy(self) -> None:
        if self.on_deploy_r2 is not None:
            self.on_deploy_r2()
