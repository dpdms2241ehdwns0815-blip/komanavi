"""
KomaNavi Crawler Studio — Error Report & Patch Approval Tab (`desktop_crawler/ui/error_report_tab.py`)
=======================================================================================================
- 4 clickable error-category count cards (`SUPABASE_5XX`, `NIGHT_MAINTENANCE`,
  `NETWORK_TIMEOUT`, `DOM_SELECTOR_ZERO`) + All filter.
- Failed university list & detailed guidance panel (`reason`, `recommendation`, `geo_suspected`).
- `[실패 HTML 보기]` (`os.startfile`), `[이 대학만 AI 복구 재시도]`, and `[패치 diff 보기/승인]`
  (shows `data/studio_patches/<uid>.diff`; never auto-edits custom crawlers without explicit user approval).
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from tkinter import ttk
from typing import Any, Callable, Dict, List, Optional

import customtkinter as ctk

from desktop_crawler.error_classifier import CATEGORY_LABELS
from desktop_crawler.paths import StudioPaths
from desktop_crawler.ui.theme import ui_font


class ErrorReportTab(ctk.CTkFrame):
    """4-Category Error Report tab with HTML inspection, single AI retry, and custom patch diff viewer."""

    def __init__(
        self,
        parent: ctk.CTkBaseClass,
        *,
        paths: StudioPaths,
        on_retry_single_ai: Callable[[str, Dict[str, Any]], None],
    ) -> None:
        super().__init__(parent, fg_color="transparent")
        self.paths = paths
        self.on_retry_single_ai = on_retry_single_ai

        self._errors: List[Dict[str, Any]] = []
        self._active_category: str = "ALL"
        self._card_labels: Dict[str, ctk.CTkLabel] = {}
        self._selected_error: Optional[Dict[str, Any]] = None

        self._build_ui()
        self.load_from_disk()

    def _build_ui(self) -> None:
        # Top: 4 Category Cards + All Button
        cards_row = ctk.CTkFrame(self, fg_color="transparent")
        cards_row.pack(fill="x", padx=6, pady=(6, 8))
        for i in range(5):
            cards_row.columnconfigure(i, weight=1)

        card_specs = [
            ("ALL", "전체 오류", "#3B82F6"),
            ("SUPABASE_5XX", "Supabase 5xx/520", "#EF4444"),
            ("NIGHT_MAINTENANCE", "심야 점검(00~06 JST)", "#F59E0B"),
            ("NETWORK_TIMEOUT", "네트워크/타임아웃", "#FB923C"),
            ("DOM_SELECTOR_ZERO", "DOM/셀렉터 0건", "#A855F7"),
        ]
        for idx, (cat, title, accent) in enumerate(card_specs):
            card = ctk.CTkFrame(cards_row, corner_radius=8)
            card.grid(row=0, column=idx, sticky="nsew", padx=(0 if idx == 0 else 6, 0))
            btn = ctk.CTkButton(
                card,
                text=title,
                height=26,
                fg_color=accent,
                hover_color=accent,
                font=ui_font(11, "bold"),
                command=lambda c=cat: self._set_category(c),
            )
            btn.pack(fill="x", padx=8, pady=(8, 2))
            cnt_lbl = ctk.CTkLabel(card, text="0건", font=ui_font(17, "bold"))
            cnt_lbl.pack(pady=(2, 8))
            self._card_labels[cat] = cnt_lbl

        # Split pane: Left Treeview, Right Detail Panel
        split = ctk.CTkFrame(self, fg_color="transparent")
        split.pack(fill="both", expand=True, padx=6, pady=(0, 6))
        split.columnconfigure(0, weight=3)
        split.columnconfigure(1, weight=2)
        split.rowconfigure(0, weight=1)

        left = ctk.CTkFrame(split, fg_color="transparent")
        left.grid(row=0, column=0, sticky="nsew", padx=(0, 8))

        cols = ("uid", "cat", "geo", "crawled", "ts")
        self.tree = ttk.Treeview(left, columns=cols, show="headings", style="Studio.Treeview", selectmode="browse")
        for cid, heading, width, anchor in (
            ("uid", "대학 ID", 110, "w"),
            ("cat", "오류 유형", 185, "w"),
            ("geo", "해외 IP 의심", 95, "center"),
            ("crawled", "수집 건수", 75, "e"),
            ("ts", "분류 시각(JST)", 140, "center"),
        ):
            self.tree.heading(cid, text=heading)
            self.tree.column(cid, width=width, anchor=anchor)

        vsb = ttk.Scrollbar(left, orient="vertical", command=self.tree.yview)
        self.tree.configure(yscrollcommand=vsb.set)
        self.tree.pack(side="left", fill="both", expand=True)
        vsb.pack(side="right", fill="y")
        self.tree.bind("<<TreeviewSelect>>", self._on_select)

        # Right Detail Panel
        right = ctk.CTkFrame(split, corner_radius=8)
        right.grid(row=0, column=1, sticky="nsew")

        ctk.CTkLabel(right, text="선택 오류 상세 및 조치", font=ui_font(14, "bold"), anchor="w").pack(
            fill="x", padx=12, pady=(12, 6)
        )
        self.lbl_meta = ctk.CTkLabel(
            right,
            text="좌측 목록에서 실패 대학을 선택하세요.",
            font=ui_font(11),
            text_color="#94A3B8",
            anchor="w",
            justify="left",
            wraplength=360,
        )
        self.lbl_meta.pack(fill="x", padx=12, pady=(0, 8))

        self.txt_detail = ctk.CTkTextbox(right, font=ui_font(12), wrap="word")
        self.txt_detail.pack(fill="both", expand=True, padx=12, pady=(0, 10))
        self.txt_detail.configure(state="disabled")

        btn_col = ctk.CTkFrame(right, fg_color="transparent")
        btn_col.pack(fill="x", padx=12, pady=(0, 12))

        self.btn_open_html = ctk.CTkButton(btn_col, text="실패 HTML 보기", height=32, fg_color="gray35", command=self._open_failed_html)
        self.btn_open_html.pack(fill="x", pady=(0, 6))

        self.btn_retry_ai = ctk.CTkButton(btn_col, text="이 대학만 AI 복구 재시도", height=34, command=self._trigger_single_ai)
        self.btn_retry_ai.pack(fill="x", pady=(0, 6))

        self.btn_patch_diff = ctk.CTkButton(
            btn_col,
            text="패치 diff 보기 / 승인",
            height=32,
            fg_color="#7C3AED",
            hover_color="#6D28D9",
            command=self._open_patch_diff_modal,
        )
        self.btn_patch_diff.pack(fill="x")

        self.lbl_action_msg = ctk.CTkLabel(right, text="", font=ui_font(11), text_color="#22C55E", anchor="w", wraplength=360)
        self.lbl_action_msg.pack(fill="x", padx=12, pady=(0, 10))

    def load_from_disk(self) -> None:
        report_file = self.paths.data_dir / "crawl_error_report.json"
        if not report_file.exists():
            self.set_errors([])
            return
        try:
            raw = json.loads(report_file.read_text(encoding="utf-8"))
            errs = raw.get("errors") if isinstance(raw, dict) else []
            self.set_errors(list(errs or []))
        except Exception:
            self.set_errors([])

    def set_errors(self, errors: List[Dict[str, Any]]) -> None:
        self._errors = list(errors or [])
        counts = {"ALL": len(self._errors), **{k: 0 for k in CATEGORY_LABELS}}
        for e in self._errors:
            cat = str(e.get("category") or "")
            if cat in counts:
                counts[cat] += 1
        for k, lbl in self._card_labels.items():
            lbl.configure(text=f"{counts.get(k, 0)}건")
        self._render_tree()

    def _set_category(self, category: str) -> None:
        self._active_category = category
        self._render_tree()

    def _render_tree(self) -> None:
        for item in self.tree.get_children():
            self.tree.delete(item)
        for idx, e in enumerate(self._errors):
            if self._active_category != "ALL" and e.get("category") != self._active_category:
                continue
            uid = str(e.get("univ_id") or "")
            lbl = str(e.get("category_label") or e.get("category") or "")
            geo = "⚠ 의심" if e.get("geo_suspected") else "-"
            crawled = int(e.get("crawled") or 0)
            ts = str(e.get("classified_at_jst") or "")[:19].replace("T", " ")
            self.tree.insert("", "end", iid=str(idx), values=(uid, lbl, geo, str(crawled), ts))

    def _on_select(self, _event: Any) -> None:
        sel = self.tree.selection()
        if not sel:
            return
        idx = int(sel[0])
        if idx < 0 or idx >= len(self._errors):
            return
        e = self._errors[idx]
        self._selected_error = e
        uid = str(e.get("univ_id") or "")
        geo_tag = " | ⚠ 해외 IP 차단 의심" if e.get("geo_suspected") else ""
        patch_p = self.paths.patches_dir / f"{uid}.diff"
        patch_tag = " | 패치 diff 대기 중" if patch_p.exists() else ""
        self.lbl_meta.configure(text=f"대학: {uid} | {e.get('category_label', '')}{geo_tag}{patch_tag}")

        body = (
            f"[실제 오류 원인]\n{e.get('reason', '-')}\n\n"
            f"[권장 조치]\n{e.get('recommendation', '-')}\n\n"
            f"[실패 DOM 경로]\n{e.get('failed_dom_path') or str(self.paths.data_dir / 'failed_dom' / f'{uid}.html')}\n\n"
            f"[패치 제안 파일]\n{str(patch_p) if patch_p.exists() else '없음 (AI 복구 실행 시 생성)'}"
        )
        self.txt_detail.configure(state="normal")
        self.txt_detail.delete("1.0", "end")
        self.txt_detail.insert("1.0", body)
        self.txt_detail.configure(state="disabled")
        self.lbl_action_msg.configure(text="")

    def _resolve_failed_dom_path(self, err: Dict[str, Any]) -> Optional[Path]:
        uid = str(err.get("univ_id") or "")
        raw_p = str(err.get("failed_dom_path") or "").strip()
        candidates = []
        if raw_p:
            p = Path(raw_p)
            candidates.append(p if p.is_absolute() else (self.paths.workspace_root / p))
        candidates.append(self.paths.data_dir / "failed_dom" / f"{uid}.html")
        for c in candidates:
            if c.exists():
                return c
        return None

    def _open_failed_html(self) -> None:
        if not self._selected_error:
            self.lbl_action_msg.configure(text="먼저 실패 대학을 선택하세요.", text_color="#F59E0B")
            return
        dom_p = self._resolve_failed_dom_path(self._selected_error)
        if not dom_p:
            self.lbl_action_msg.configure(text="저장된 실패 HTML 파일이 없습니다.", text_color="#F59E0B")
            return
        try:
            os.startfile(str(dom_p))
            self.lbl_action_msg.configure(text=f"✓ HTML 열기 완료: {dom_p.name}", text_color="#22C55E")
        except Exception as exc:
            self.lbl_action_msg.configure(text=f"파일 열기 실패: {exc}", text_color="#EF4444")

    def _trigger_single_ai(self) -> None:
        if not self._selected_error:
            self.lbl_action_msg.configure(text="먼저 실패 대학을 선택하세요.", text_color="#F59E0B")
            return
        uid = str(self._selected_error.get("univ_id") or "")
        if uid:
            self.on_retry_single_ai(uid, dict(self._selected_error))

    def _open_patch_diff_modal(self) -> None:
        if not self._selected_error:
            self.lbl_action_msg.configure(text="먼저 실패 대학을 선택하세요.", text_color="#F59E0B")
            return
        uid = str(self._selected_error.get("univ_id") or "")
        diff_p = self.paths.patches_dir / f"{uid}.diff"
        if not diff_p.exists():
            self.lbl_action_msg.configure(
                text=f"'{uid}.diff' 파일이 없습니다. 먼저 [이 대학만 AI 복구 재시도]를 실행하세요.",
                text_color="#F59E0B",
            )
            return

        content = diff_p.read_text(encoding="utf-8", errors="replace")
        dlg = ctk.CTkToplevel(self)
        dlg.title(f"커스텀 크롤러 패치 diff 검토 — {uid}")
        dlg.geometry("780x560")
        dlg.transient(self.winfo_toplevel())
        dlg.grab_set()

        wrap = ctk.CTkFrame(dlg, fg_color="transparent")
        wrap.pack(fill="both", expand=True, padx=16, pady=14)
        ctk.CTkLabel(
            wrap,
            text=f"파일: {diff_p} (자동 수정되지 않음 — 검토 후 수동 반영 또는 승인 기록)",
            font=ui_font(12, "bold"),
            anchor="w",
            wraplength=730,
        ).pack(fill="x", pady=(0, 8))

        box = ctk.CTkTextbox(wrap, font=ctk.CTkFont(family="Consolas", size=11))
        box.insert("1.0", content)
        box.configure(state="disabled")
        box.pack(fill="both", expand=True, pady=(0, 10))

        btns = ctk.CTkFrame(wrap, fg_color="transparent")
        btns.pack(fill="x")

        def _mark_approved() -> None:
            approved_p = self.paths.patches_dir / f"{uid}.approved.diff"
            approved_p.write_text(content, encoding="utf-8")
            self.lbl_action_msg.configure(
                text=f"✓ 승인본 저장 완료: {approved_p.name} (원본 .py는 안전을 위해 수동 검토 후 적용하세요)",
                text_color="#22C55E",
            )
            dlg.destroy()

        ctk.CTkButton(btns, text="패치 폴더 열기", width=130, fg_color="gray35", command=lambda: os.startfile(str(self.paths.patches_dir))).pack(
            side="left"
        )
        ctk.CTkButton(btns, text="닫기", width=90, fg_color="gray35", command=dlg.destroy).pack(side="right", padx=(8, 0))
        ctk.CTkButton(btns, text="승인 기록 저장", width=140, fg_color="#16A34A", hover_color="#15803D", command=_mark_approved).pack(
            side="right"
        )
        dlg.focus_force()
