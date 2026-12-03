"""
KomaNavi Crawler Studio — Dashboard Tab (`desktop_crawler/ui/dashboard_tab.py`)
================================================================================
- Interactive `ttk.Treeview` with checkbox selection (`☑`/`☐`) across the 46 `allows_auto_crawl=true`
  universities, showing Japanese university names, course counts, status badges, JP-IP warning,
  and last sync timestamp.
- Search bar + 5 filter pills (`전체`, `0건`, `임계치 미만`, `완료`, `일본 IP 필요`).
- 4 one-click launch buttons (`임계치 미만`, `0건`, `전체 46개교`, `선택 대학`) + `[R2 카탈로그 배포]`.
- Pre-run confirmation dialog displaying target count, rough ETA, JP-IP warning, DB 420MB headroom,
  and GitHub Actions JST schedule collision check.
"""

from __future__ import annotations

import math
from tkinter import ttk
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

import customtkinter as ctk

from desktop_crawler.crawl_orchestrator import (
    CRAWL_PROFILES,
    MAX_WORKERS,
    check_github_actions_schedule_collision,
    resolve_crawl_profile_label,
)
from desktop_crawler.supabase_monitor import MonitorSnapshot, UniversitySnapshot
from desktop_crawler.ui.theme import ui_font


_PROFILE_MENU_ITEMS: Tuple[Tuple[str, str], ...] = (
    ("continue", "이어서 크롤링 (미수집 보충)"),
    ("update", "업데이트 크롤링 (변경분 갱신)"),
    ("full", "전수 크롤링 (전체 재수집)"),
    ("smoke", "빠른 검증 (Dry-Run 점검)"),
)


def _classify_row_status(u: UniversitySnapshot) -> str:
    if u.course_count <= 0:
        return "0건"
    if u.course_count < u.threshold:
        return "임계치 미만"
    return "완료"


class DashboardTab(ctk.CTkFrame):
    """Main Dashboard tab with university matrix, filters, and one-click crawl launchers."""

    def __init__(
        self,
        parent: ctk.CTkBaseClass,
        *,
        on_start_crawl: Callable[..., None],
        on_deploy_r2: Callable[[], None],
        get_workers_count: Callable[[], int],
        initial_crawl_profile: str = "continue",
        on_profile_changed: Optional[Callable[[str], None]] = None,
        is_r2_direct: Optional[Callable[[], bool]] = None,
    ) -> None:
        super().__init__(parent, fg_color="transparent")
        self.on_start_crawl = on_start_crawl
        self.on_deploy_r2 = on_deploy_r2
        self.get_workers_count = get_workers_count
        self.on_profile_changed = on_profile_changed
        self.is_r2_direct = is_r2_direct

        self._profile_label_to_key = {lbl: k for k, lbl in _PROFILE_MENU_ITEMS}
        self._profile_key_to_label = {k: lbl for k, lbl in _PROFILE_MENU_ITEMS}
        self._crawl_profile: str = initial_crawl_profile if initial_crawl_profile in self._profile_key_to_label else "continue"

        self._snapshot: Optional[MonitorSnapshot] = None
        self._univs: List[UniversitySnapshot] = []
        self._selected_ids: Set[str] = set()
        self._active_filter: str = "전체"
        self._filter_buttons: Dict[str, ctk.CTkButton] = {}
        self._crawl_busy: bool = False

        self._build_ui()

    def _build_ui(self) -> None:
        # Row 1: Search & Filter Pills
        filter_bar = ctk.CTkFrame(self, fg_color="transparent")
        filter_bar.pack(fill="x", padx=6, pady=(6, 6))

        self.entry_search = ctk.CTkEntry(
            filter_bar,
            placeholder_text="대학명 또는 대학 ID 검색 (예: ritsumei, 早稲田)...",
            width=290,
            font=ui_font(12),
        )
        self.entry_search.pack(side="left", padx=(0, 10))
        self.entry_search.bind("<KeyRelease>", lambda _e: self._render_rows())

        for pill in ("전체", "0건", "임계치 미만", "완료", "일본 IP 필요"):
            btn = ctk.CTkButton(
                filter_bar,
                text=pill,
                width=96,
                height=30,
                font=ui_font(11, "bold"),
                command=lambda p=pill: self._set_filter(p),
            )
            btn.pack(side="left", padx=3)
            self._filter_buttons[pill] = btn

        ctk.CTkButton(
            filter_bar,
            text="선택 반전",
            width=74,
            height=30,
            fg_color="gray35",
            font=ui_font(11),
            command=self._invert_visible_selection,
        ).pack(side="right", padx=(4, 0))

        ctk.CTkButton(
            filter_bar,
            text="선택 해제",
            width=74,
            height=30,
            fg_color="gray35",
            font=ui_font(11),
            command=self.clear_selection,
        ).pack(side="right", padx=(4, 0))

        ctk.CTkButton(
            filter_bar,
            text="전체 선택",
            width=74,
            height=30,
            fg_color="#334155",
            hover_color="#1E293B",
            font=ui_font(11, "bold"),
            command=self.select_all_visible,
        ).pack(side="right", padx=(6, 0))

        self.lbl_count_info = ctk.CTkLabel(filter_bar, text="대상: 0개교 | 선택: 0개교", font=ui_font(11), text_color="#94A3B8")
        self.lbl_count_info.pack(side="right", padx=8)

        # Row 2: Crawl Mode Selector + One-Click Action Bar
        action_bar = ctk.CTkFrame(self, corner_radius=8)
        action_bar.pack(fill="x", padx=6, pady=(0, 8))

        ctk.CTkLabel(action_bar, text="모드:", font=ui_font(12, "bold")).pack(side="left", padx=(10, 4), pady=8)
        self.var_profile = ctk.StringVar(value=self._profile_key_to_label[self._crawl_profile])
        self.opt_profile = ctk.CTkOptionMenu(
            action_bar,
            values=[lbl for _, lbl in _PROFILE_MENU_ITEMS],
            variable=self.var_profile,
            width=215,
            height=34,
            font=ui_font(11, "bold"),
            command=self._on_profile_menu_selected,
        )
        self.opt_profile.pack(side="left", padx=(0, 6), pady=8)

        self.btn_run_under = ctk.CTkButton(
            action_bar,
            text="임계치 미만 실행",
            width=135,
            height=34,
            font=ui_font(12, "bold"),
            command=self._launch_under_threshold,
        )
        self.btn_run_under.pack(side="left", padx=4, pady=8)

        self.btn_run_zero = ctk.CTkButton(
            action_bar,
            text="0건 대학 실행",
            width=130,
            height=34,
            font=ui_font(12, "bold"),
            fg_color="#D97706",
            hover_color="#B45309",
            command=self._launch_zero_only,
        )
        self.btn_run_zero.pack(side="left", padx=6, pady=8)

        self.btn_run_all = ctk.CTkButton(
            action_bar,
            text="전체 46개교 실행",
            width=145,
            height=34,
            font=ui_font(12, "bold"),
            fg_color="#2563EB",
            hover_color="#1D4ED8",
            command=self._launch_all_46,
        )
        self.btn_run_all.pack(side="left", padx=6, pady=8)

        self.btn_run_sel = ctk.CTkButton(
            action_bar,
            text="선택 대학 실행",
            width=130,
            height=34,
            font=ui_font(12, "bold"),
            fg_color="#475569",
            hover_color="#334155",
            command=self._launch_selected,
        )
        self.btn_run_sel.pack(side="left", padx=6, pady=8)

        self.btn_deploy_r2 = ctk.CTkButton(
            action_bar,
            text="R2 카탈로그 배포",
            width=155,
            height=34,
            font=ui_font(12, "bold"),
            fg_color="#16A34A",
            hover_color="#15803D",
            command=self.on_deploy_r2,
        )
        self.btn_deploy_r2.pack(side="right", padx=10, pady=8)

        # Row 3: Treeview Matrix
        tree_wrap = ctk.CTkFrame(self, fg_color="transparent")
        tree_wrap.pack(fill="both", expand=True, padx=6, pady=(0, 6))

        cols = ("sel", "name", "univ_id", "count", "status", "jp_ip", "last_sync")
        self.tree = ttk.Treeview(tree_wrap, columns=cols, show="headings", style="Studio.Treeview", selectmode="browse")
        col_specs = [
            ("sel", "☐ 선택", 64, "center"),
            ("name", "대학명", 230, "w"),
            ("univ_id", "대학 ID", 120, "w"),
            ("count", "현재 강의 수", 110, "e"),
            ("status", "상태 배지", 115, "center"),
            ("jp_ip", "일본 IP 필요", 115, "center"),
            ("last_sync", "마지막 동기화", 170, "center"),
        ]
        for cid, label, width, anchor in col_specs:
            self.tree.heading(cid, text=label)
            self.tree.column(cid, width=width, anchor=anchor)

        vsb = ttk.Scrollbar(tree_wrap, orient="vertical", command=self.tree.yview)
        self.tree.configure(yscrollcommand=vsb.set)
        self.tree.pack(side="left", fill="both", expand=True)
        vsb.pack(side="right", fill="y")

        self.tree.bind("<Button-1>", self._on_tree_click)
        self.tree.bind("<space>", self._on_tree_space)
        self.tree.bind("<Double-1>", self._on_tree_double_click)

        self._update_pill_styles()

    def set_crawl_busy(self, busy: bool) -> None:
        self._crawl_busy = bool(busy)
        state = "disabled" if busy else "normal"
        for btn in (self.btn_run_under, self.btn_run_zero, self.btn_run_all, self.btn_run_sel):
            btn.configure(state=state)

    def update_snapshot(self, snapshot: Optional[MonitorSnapshot], fallback_universities: Optional[List[UniversitySnapshot]] = None) -> None:
        self._snapshot = snapshot
        if snapshot and snapshot.universities:
            self._univs = list(snapshot.universities)
        elif fallback_universities is not None:
            self._univs = list(fallback_universities)
        self._render_rows()

    def _set_filter(self, pill: str) -> None:
        self._active_filter = pill
        self._update_pill_styles()
        self._render_rows()

    def _update_pill_styles(self) -> None:
        for pill, btn in self._filter_buttons.items():
            if pill == self._active_filter:
                btn.configure(fg_color="#2563EB", hover_color="#1D4ED8")
            else:
                btn.configure(fg_color="gray30", hover_color="gray40")

    def _filtered_universities(self) -> List[UniversitySnapshot]:
        q = self.entry_search.get().strip().lower()
        out: List[UniversitySnapshot] = []
        for u in self._univs:
            if q and (q not in u.univ_id.lower() and q not in u.name.lower() and q not in u.db_univ_id.lower()):
                continue
            st = _classify_row_status(u)
            if self._active_filter == "0건" and st != "0건":
                continue
            elif self._active_filter == "임계치 미만" and st != "임계치 미만":
                continue
            elif self._active_filter == "완료" and st != "완료":
                continue
            elif self._active_filter == "일본 IP 필요" and not u.requires_jp_ip:
                continue
            out.append(u)
        return out

    def _render_rows(self) -> None:
        for item in self.tree.get_children():
            self.tree.delete(item)
        rows = self._filtered_universities()
        for u in rows:
            checked = "☑" if u.univ_id in self._selected_ids else "☐"
            st = _classify_row_status(u)
            st_badge = {"0건": "● 0건", "임계치 미만": f"▲ 미만(<{u.threshold})", "완료": "✓ 완료"}[st]
            jp_badge = "일본 IP 필요" if u.requires_jp_ip else "-"
            self.tree.insert(
                "",
                "end",
                iid=u.univ_id,
                values=(checked, u.name, u.univ_id, f"{u.course_count:,}", st_badge, jp_badge, u.last_synced_at or "-"),
            )
        all_vis_selected = bool(rows) and all(u.univ_id in self._selected_ids for u in rows)
        self.tree.heading("sel", text="☑ 전체" if all_vis_selected else "☐ 선택")
        self.lbl_count_info.configure(text=f"표시: {len(rows)}/{len(self._univs)}개교 | 선택: {len(self._selected_ids)}개교")

    def _toggle_uid(self, uid: str) -> None:
        if not uid:
            return
        if uid in self._selected_ids:
            self._selected_ids.remove(uid)
        else:
            self._selected_ids.add(uid)
        self._render_rows()

    def _on_tree_click(self, event: Any) -> None:
        region = self.tree.identify("region", event.x, event.y)
        col = self.tree.identify_column(event.x)
        if region == "heading" and col == "#1":
            self._toggle_visible_selection()
            return
        if region != "cell":
            return
        row_id = self.tree.identify_row(event.y)
        if row_id and col == "#1":
            self._toggle_uid(row_id)

    def _on_tree_space(self, _event: Any) -> None:
        sel = self.tree.selection()
        if sel:
            self._toggle_uid(sel[0])

    def _on_tree_double_click(self, _event: Any) -> None:
        sel = self.tree.selection()
        if sel:
            self._toggle_uid(sel[0])

    def select_all_visible(self) -> int:
        visible_ids = [u.univ_id for u in self._filtered_universities()]
        for uid in visible_ids:
            self._selected_ids.add(uid)
        self._render_rows()
        return len(self._selected_ids)

    def clear_selection(self) -> int:
        self._selected_ids.clear()
        self._render_rows()
        return 0

    def _invert_visible_selection(self) -> None:
        for u in self._filtered_universities():
            if u.univ_id in self._selected_ids:
                self._selected_ids.remove(u.univ_id)
            else:
                self._selected_ids.add(u.univ_id)
        self._render_rows()

    def _toggle_visible_selection(self) -> None:
        visible_ids = [u.univ_id for u in self._filtered_universities()]
        if not visible_ids:
            return
        all_selected = all(uid in self._selected_ids for uid in visible_ids)
        if all_selected:
            for uid in visible_ids:
                self._selected_ids.discard(uid)
        else:
            for uid in visible_ids:
                self._selected_ids.add(uid)
        self._render_rows()

    def _launch_under_threshold(self) -> None:
        targets = [u for u in self._univs if u.course_count < u.threshold]
        self._confirm_and_start(targets, "임계치 미만 대학")

    def _launch_zero_only(self) -> None:
        targets = [u for u in self._univs if u.course_count <= 0]
        self._confirm_and_start(targets, "0건 대학")

    def _launch_all_46(self) -> None:
        self._confirm_and_start(list(self._univs), f"전체 {len(self._univs)}개교")

    def _launch_selected(self) -> None:
        targets = [u for u in self._univs if u.univ_id in self._selected_ids]
        self._confirm_and_start(targets, "선택 대학")

    @property
    def selected_crawl_profile(self) -> str:
        return self._crawl_profile

    def _on_profile_menu_selected(self, label_val: str) -> None:
        key = self._profile_label_to_key.get(label_val, "continue")
        self._crawl_profile = key
        if self.on_profile_changed is not None:
            self.on_profile_changed(key)

    def _confirm_and_start(self, targets: List[UniversitySnapshot], label: str) -> None:
        if self._crawl_busy:
            return
        if not targets:
            self._show_info_popup("실행 대상 없음", f"'{label}' 조건에 해당하는 대학이 없습니다.")
            return

        workers = max(1, min(MAX_WORKERS, int(self.get_workers_count())))
        prof_key = self.selected_crawl_profile
        prof_label = resolve_crawl_profile_label(prof_key)
        est_sec = math.ceil(len(targets) / float(workers)) * (18 if prof_key == "smoke" else 35)
        est_min = max(1, math.ceil(est_sec / 60.0))
        jp_list = [u.univ_id for u in targets if u.requires_jp_ip]
        sched_warn = check_github_actions_schedule_collision()

        r2_direct = bool(self.is_r2_direct()) if self.is_r2_direct else False

        db_warn = ""
        if (not r2_direct) and self._snapshot is not None:
            db_mb = self._snapshot.db_size_mb
            limit_mb = self._snapshot.db_guard_limit_mb
            if db_mb >= limit_mb:
                db_warn = f"⚠ DB 용량({db_mb:.1f} MB)이 안전 가드({limit_mb:.0f} MB) 이상입니다! 실행 시 PAUSED_DB_GUARD로 자동 보호됩니다."
            elif db_mb >= 400.0:
                db_warn = f"⚠ DB 용량 주의: 현재 {db_mb:.1f} MB (가드 {limit_mb:.0f} MB, 무료 티어 500 MB)"

        dlg = ctk.CTkToplevel(self)
        dlg.title("크롤링 실행 전 확인")
        dlg.geometry("580x380")
        dlg.transient(self.winfo_toplevel())
        dlg.grab_set()

        wrap = ctk.CTkFrame(dlg, fg_color="transparent")
        wrap.pack(fill="both", expand=True, padx=18, pady=16)

        ctk.CTkLabel(wrap, text=f"{label} 크롤링을 시작할까요?", font=ui_font(16, "bold"), anchor="w").pack(
            fill="x", pady=(0, 10)
        )

        lines = [
            f"• 실행 모드: {prof_label}",
            f"• 대상 대학 수: {len(targets)}개교 (워커 {workers}개 병렬)",
            f"• 예상 소요 시간: 약 {est_min}분 내외 (대학 응답 속도에 따라 변동)",
        ]
        if r2_direct:
            lines.append("• 저장 방식: Cloudflare R2 Direct (무료 10 GB · Supabase DB 증가 0 MB)")
        elif self._snapshot is not None:
            lines.append(
                f"• 현재 DB 사용량: {self._snapshot.db_size_mb:.1f} MB / 가드 {self._snapshot.db_guard_limit_mb:.0f} MB"
                + (" (추정값)" if self._snapshot.db_size_estimated else "")
            )

        ctk.CTkLabel(wrap, text="\n".join(lines), font=ui_font(12), justify="left", anchor="w").pack(fill="x", pady=(0, 8))

        if r2_direct:
            ctk.CTkLabel(
                wrap,
                text="✓ R2 직접 적재 모드 활성: 50개교 전수·전문 데이터가 Cloudflare R2에 직접 저장되며 Supabase 420 MB 용량 제한의 영향을 받지 않습니다.",
                font=ui_font(11, "bold"),
                text_color="#22C55E",
                justify="left",
                anchor="w",
                wraplength=530,
            ).pack(fill="x", pady=(0, 6))

        if jp_list:
            ctk.CTkLabel(
                wrap,
                text=f"⚠ 일본 IP 필요 대학 {len(jp_list)}개교 포함: {', '.join(jp_list)}\n   해외 IP 환경에서는 자동 스킵(기본 ON) 또는 타임아웃이 발생할 수 있습니다.",
                font=ui_font(11, "bold"),
                text_color="#F59E0B",
                justify="left",
                anchor="w",
                wraplength=530,
            ).pack(fill="x", pady=(0, 6))

        if db_warn:
            ctk.CTkLabel(
                wrap,
                text=db_warn,
                font=ui_font(11, "bold"),
                text_color="#EF4444" if "이상" in db_warn else "#F59E0B",
                justify="left",
                anchor="w",
                wraplength=530,
            ).pack(fill="x", pady=(0, 6))

        if sched_warn:
            ctk.CTkLabel(
                wrap,
                text=f"⚠ 스케줄 충돌 주의: {sched_warn}\n   분산 락(Fencing Lock)이 중복 실행을 방지하지만 일부 대학이 건너뛰어질 수 있습니다.",
                font=ui_font(11),
                text_color="#F59E0B",
                justify="left",
                anchor="w",
                wraplength=530,
            ).pack(fill="x", pady=(0, 6))

        btns = ctk.CTkFrame(wrap, fg_color="transparent")
        btns.pack(fill="x", side="bottom", pady=(10, 0))

        def _confirm() -> None:
            dlg.destroy()
            try:
                self.on_start_crawl([u.univ_id for u in targets], label, prof_key)
            except TypeError:
                self.on_start_crawl([u.univ_id for u in targets], label)

        ctk.CTkButton(btns, text="취소", width=100, fg_color="gray35", command=dlg.destroy).pack(side="right", padx=(8, 0))
        ctk.CTkButton(btns, text="실행 시작", width=130, command=_confirm).pack(side="right")
        dlg.focus_force()

    def _show_info_popup(self, title: str, message: str) -> None:
        dlg = ctk.CTkToplevel(self)
        dlg.title(title)
        dlg.geometry("420x160")
        dlg.transient(self.winfo_toplevel())
        dlg.grab_set()
        ctk.CTkLabel(dlg, text=message, font=ui_font(12), wraplength=380).pack(expand=True, padx=16, pady=16)
        ctk.CTkButton(dlg, text="확인", width=90, command=dlg.destroy).pack(pady=(0, 14))
        dlg.focus_force()
