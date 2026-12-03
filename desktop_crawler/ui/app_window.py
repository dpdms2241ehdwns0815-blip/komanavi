"""
KomaNavi Crawler Studio — Main Application Window (`desktop_crawler/ui/app_window.py`)
======================================================================================
- Top bar: 4 live status cards (Supabase health + latency ms, DB size MB with 400/420/450MB warning,
  Storage usage, Total courses) + `academic_year` selector + Manual Refresh + Theme Toggle + Settings.
- 30-second background auto-refresh via daemon thread + `queue.Queue` + `after(100ms)` polling.
- 3 Tabs (`CTkTabview`): 대시보드, 실시간 모니터, 오류 리포트.
- Zero-typing boot: uses auto-imported DPAPI secrets straight into Dashboard; opens `SettingsModal`
  only if required keys are missing or DPAPI decryption failed.
- Automatic Chromium readiness check & non-blocking background install progress modal.
- Window close guard (`WM_DELETE_WINDOW`) preventing orphan crawler processes.
"""

from __future__ import annotations

import queue
import re
import subprocess
import sys
import threading
from tkinter import ttk
from typing import Any, Callable, Dict, List, Optional, Tuple

import customtkinter as ctk

from desktop_crawler.config_store import ConfigStore, apply_secrets_to_environ, mask_secrets_text
from desktop_crawler.crawl_orchestrator import build_worker_env, rewrite_command_for_runtime
from desktop_crawler.paths import StudioPaths, ensure_scripts_on_syspath, resolve_studio_paths
from desktop_crawler.playwright_bootstrap import (
    ensure_chromium_ready,
    is_chromium_installed,
    resolve_playwright_browsers_path,
)
from desktop_crawler.process_guard import CREATE_NO_WINDOW
from desktop_crawler.report_exporter import RunSummaryReport
from desktop_crawler.supabase_monitor import (
    MonitorSnapshot,
    SupabaseMonitor,
    UniversitySnapshot,
    load_blocked_university_ids,
    load_last_sync_fallback,
    load_studio_thresholds,
    load_target_universities,
)
from desktop_crawler.ui.dashboard_tab import DashboardTab
from desktop_crawler.ui.db_ops_tab import DbOpsTab
from desktop_crawler.ui.error_report_tab import ErrorReportTab
from desktop_crawler.ui.monitor_tab import MonitorTab
from desktop_crawler.ui.settings_modal import SettingsModal
from desktop_crawler.ui.summary_modal import SummaryModal
from desktop_crawler.ui.theme import (
    apply_treeview_style,
    show_korean_error_dialog,
    ui_font,
)

AUTO_REFRESH_MS = 30_000


class StudioApp(ctk.CTk):
    """Main CustomTkinter application window for KomaNavi Crawler Studio."""

    def __init__(self, *, paths: StudioPaths, config_store: ConfigStore) -> None:
        super().__init__()
        self.paths = paths
        self.config_store = config_store
        self.settings: Dict[str, Any] = self.config_store.load_settings()
        self.secrets: Dict[str, str] = self.config_store.load_secrets(auto_bootstrap_seed=True)
        apply_secrets_to_environ(self.secrets, overwrite=True)
        self._snapshot: Optional[MonitorSnapshot] = None
        self._ui_queue: queue.Queue[Tuple[str, Any]] = queue.Queue()
        self._refresh_in_flight: bool = False
        self._r2_deploy_in_flight: bool = False

        theme_mode = str(self.settings.get("theme", "dark")).lower()
        ctk.set_appearance_mode("Light" if theme_mode == "light" else "Dark")
        ctk.set_default_color_theme("blue")

        self.title("KomaNavi Crawler Studio")
        self.geometry("1280x820")
        self.minsize(1080, 700)

        ico_path = self.paths.assets_dir / "app_icon.ico"
        if ico_path.exists():
            try:
                self.iconbitmap(str(ico_path))
            except Exception:
                pass

        self._ttk_style = ttk.Style(self)
        apply_treeview_style(self._ttk_style, theme_mode, root=self)

        self._build_ui()
        self.protocol("WM_DELETE_WINDOW", self._on_close_window)

        self._load_offline_registry_rows()
        self.after(100, self._poll_ui_queue)
        self.after(200, self._on_startup)

    def _build_ui(self) -> None:
        # Header Bar (Title + Controls)
        header = ctk.CTkFrame(self, fg_color="transparent")
        header.pack(fill="x", padx=14, pady=(10, 6))

        ctk.CTkLabel(header, text="KomaNavi Crawler Studio", font=ui_font(19, "bold")).pack(side="left")
        self.lbl_seed_badge = ctk.CTkLabel(header, text="", font=ui_font(11), text_color="#22C55E")
        self.lbl_seed_badge.pack(side="left", padx=(12, 0))
        if self.config_store.last_import_source:
            self.lbl_seed_badge.configure(text="• 키 자동 연동 완료 (DPAPI)")

        # Right-side global controls
        ctk.CTkButton(header, text="설정", width=74, height=30, fg_color="gray35", command=self._open_settings).pack(
            side="right", padx=(6, 0)
        )
        self.btn_theme = ctk.CTkButton(
            header,
            text="라이트 모드" if self.settings.get("theme", "dark") == "dark" else "다크 모드",
            width=96,
            height=30,
            fg_color="gray35",
            command=self._toggle_theme,
        )
        self.btn_theme.pack(side="right", padx=6)

        self.btn_refresh = ctk.CTkButton(header, text="새로고침", width=86, height=30, command=self.trigger_refresh)
        self.btn_refresh.pack(side="right", padx=6)

        ctk.CTkLabel(header, text="학년도:", font=ui_font(12)).pack(side="right", padx=(10, 4))
        self.var_year = ctk.StringVar(value=str(self.settings.get("academic_year", 2026)))
        self.opt_year = ctk.CTkOptionMenu(
            header,
            values=["2025", "2026", "2027"],
            variable=self.var_year,
            width=86,
            height=30,
            command=self._on_year_changed,
        )
        self.opt_year.pack(side="right")

        # 4 Live Status Cards
        cards = ctk.CTkFrame(self, fg_color="transparent")
        cards.pack(fill="x", padx=14, pady=(0, 8))
        for i in range(4):
            cards.columnconfigure(i, weight=1)

        self.card_sb_val, self.card_sb_sub = self._make_status_card(cards, 0, "Supabase 연결", "확인 중...", "대기")
        self.card_db_val, self.card_db_sub = self._make_status_card(cards, 1, "DB 용량 (가드 420 MB)", "- MB", "무료 티어 500 MB")
        self.card_st_val, self.card_st_sub = self._make_status_card(cards, 2, "Storage 사용량", "확인 중...", "원문/미디어")
        self.card_tot_val, self.card_tot_sub = self._make_status_card(cards, 3, "총 등록 강좌", "- 건", f"{self.var_year.get()}학년도")

        # 4-Tab Workspace (대시보드 · 실시간 모니터 · 오류 리포트 · DB·R2 통합 관리)
        self.tabview = ctk.CTkTabview(self)
        self.tabview.pack(fill="both", expand=True, padx=14, pady=(0, 12))
        tab_dash = self.tabview.add("대시보드")
        tab_mon = self.tabview.add("실시간 모니터")
        tab_err = self.tabview.add("오류 리포트")
        tab_db = self.tabview.add("DB · R2 통합 관리")

        self.monitor_tab = MonitorTab(
            tab_mon,
            paths=self.paths,
            config_store=self.config_store,
            get_secrets=lambda: self.secrets,
            get_settings=lambda: self.settings,
            get_before_counts=self._get_current_course_counts,
            on_busy_changed=self._on_crawl_busy_changed,
            on_batch_complete=self._on_batch_complete,
            on_single_heal_done=self._on_single_heal_done,
        )
        self.monitor_tab.pack(fill="both", expand=True)

        self.dashboard_tab = DashboardTab(
            tab_dash,
            on_start_crawl=self._start_crawl_from_dashboard,
            on_deploy_r2=lambda: self._deploy_r2_catalog(force_all=False, univ_filter=None),
            get_workers_count=lambda: self.monitor_tab.workers_count,
            initial_crawl_profile=str(self.settings.get("crawl_profile", "continue")),
            on_profile_changed=self._on_crawl_profile_changed,
            is_r2_direct=lambda: self.monitor_tab.r2_direct_enabled,
        )
        self.dashboard_tab.pack(fill="both", expand=True)

        self.error_report_tab = ErrorReportTab(
            tab_err,
            paths=self.paths,
            on_retry_single_ai=self._retry_single_ai_from_errors,
        )
        self.error_report_tab.pack(fill="both", expand=True)

        self.db_ops_tab = DbOpsTab(
            tab_db,
            paths=self.paths,
            get_secrets=lambda: self.secrets,
            get_settings=lambda: self.settings,
            on_deploy_r2=lambda force_all, uid: self._deploy_r2_catalog(force_all=force_all, univ_filter=uid),
            on_reset_and_recrawl=self._on_reset_and_full_recrawl,
            on_refresh_main_dashboard=self.trigger_refresh,
        )
        self.db_ops_tab.pack(fill="both", expand=True)

    def _make_status_card(
        self, parent: ctk.CTkFrame, col: int, title: str, initial_val: str, initial_sub: str
    ) -> Tuple[ctk.CTkLabel, ctk.CTkLabel]:
        card = ctk.CTkFrame(parent, corner_radius=8)
        card.grid(row=0, column=col, sticky="nsew", padx=(0 if col == 0 else 8, 0))
        ctk.CTkLabel(card, text=title, font=ui_font(11), text_color="#94A3B8", anchor="w").pack(
            fill="x", padx=12, pady=(8, 0)
        )
        val_lbl = ctk.CTkLabel(card, text=initial_val, font=ui_font(17, "bold"), anchor="w")
        val_lbl.pack(fill="x", padx=12, pady=(2, 0))
        sub_lbl = ctk.CTkLabel(card, text=initial_sub, font=ui_font(10), text_color="#94A3B8", anchor="w")
        sub_lbl.pack(fill="x", padx=12, pady=(0, 8))
        return val_lbl, sub_lbl

    def _load_offline_registry_rows(self) -> None:
        """Populate Dashboard with the 46 auto-crawl universities immediately even before network completes."""
        try:
            targets = load_target_universities(self.paths, auto_crawl_only=True)
            default_thr = int(self.settings.get("default_threshold", 100))
            thresholds = load_studio_thresholds(self.paths, default_threshold=default_thr)
            blocked = load_blocked_university_ids(self.paths)
            syncs = load_last_sync_fallback(self.paths)
            fallback = [
                UniversitySnapshot(
                    univ_id=str(u["id"]),
                    db_univ_id=str(u["id"]),
                    name=str(u.get("name") or u["id"]),
                    grade=str(u.get("grade") or "B"),
                    engine=str(u.get("engine") or ""),
                    allows_auto_crawl=True,
                    requires_jp_ip=bool(u.get("requires_jp_ip")) or (str(u["id"]) in blocked),
                    blocked_history=(str(u["id"]) in blocked),
                    course_count=0,
                    last_synced_at=syncs.get(str(u["id"]), "-"),
                    threshold=thresholds.get(str(u["id"]), default_thr),
                )
                for u in targets
            ]
            self.dashboard_tab.update_snapshot(None, fallback_universities=fallback)
        except Exception:
            pass

    def _on_startup(self) -> None:
        if not self.config_store.has_required_keys(self.secrets) or self.config_store.last_decrypt_failed:
            self._open_settings()
        else:
            self.trigger_refresh()
        self._check_chromium_async()
        self.after(AUTO_REFRESH_MS, self._auto_refresh_tick)

    def _check_chromium_async(self) -> None:
        bdir = resolve_playwright_browsers_path(self.paths)
        if is_chromium_installed(bdir):
            return

        self.dashboard_tab.set_crawl_busy(True)
        dlg = ctk.CTkToplevel(self)
        dlg.title("Playwright Chromium 최초 자동 설치")
        dlg.geometry("520x190")
        dlg.transient(self)
        dlg.grab_set()
        ctk.CTkLabel(
            dlg,
            text="크롤러 실행에 필요한 Chromium 브라우저를 최초 1회 자동 설치합니다.",
            font=ui_font(13, "bold"),
            wraplength=480,
        ).pack(padx=16, pady=(16, 8))
        lbl_prog = ctk.CTkLabel(dlg, text="준비 중...", font=ui_font(11), text_color="#94A3B8", wraplength=480)
        lbl_prog.pack(padx=16, pady=(0, 10))
        pbar = ctk.CTkProgressBar(dlg, mode="indeterminate")
        pbar.pack(fill="x", padx=20, pady=(0, 14))
        pbar.start()

        def _work() -> None:
            ok, _, msg = ensure_chromium_ready(
                paths=self.paths,
                on_progress=lambda m: self._ui_queue.put(("chromium_progress", (lbl_prog, m))),
                install_if_missing=True,
            )
            self._ui_queue.put(("chromium_done", (dlg, pbar, ok, msg)))

        threading.Thread(target=_work, daemon=True).start()

    def _auto_refresh_tick(self) -> None:
        if self.winfo_exists():
            if not self.monitor_tab.is_running and self.config_store.has_required_keys(self.secrets):
                self.trigger_refresh()
            self.after(AUTO_REFRESH_MS, self._auto_refresh_tick)

    def trigger_refresh(self) -> None:
        if self._refresh_in_flight:
            return
        prefer_r2 = bool(self.monitor_tab.r2_direct_enabled) and self._has_r2_keys()
        has_sb = bool(self.secrets.get("SUPABASE_URL") and self.secrets.get("SUPABASE_SERVICE_ROLE_KEY"))
        if not has_sb and not prefer_r2:
            self.card_sb_val.configure(text="키 미설정", text_color="#F59E0B")
            self.card_sb_sub.configure(text="설정에서 Supabase 또는 R2 키를 입력하세요")
            return

        self._refresh_in_flight = True
        self.btn_refresh.configure(state="disabled", text="조회 중...")
        year = int(self.settings.get("academic_year", 2026))
        thr = int(self.settings.get("default_threshold", 100))
        sec = dict(self.secrets)

        def _work() -> None:
            try:
                mon = SupabaseMonitor(sec.get("SUPABASE_URL", ""), sec.get("SUPABASE_SERVICE_ROLE_KEY", ""), paths=self.paths)
                snap = mon.collect_snapshot(
                    academic_year=year,
                    default_threshold=thr,
                    auto_crawl_only=True,
                    r2_secrets=sec if prefer_r2 else None,
                    prefer_r2_counts=prefer_r2,
                )
                self._ui_queue.put(("snapshot", snap))
            except Exception as exc:
                self._ui_queue.put(("refresh_error", mask_secrets_text(str(exc), sec)))

        threading.Thread(target=_work, daemon=True).start()

    def _apply_snapshot_ui(self, snap: MonitorSnapshot) -> None:
        self._snapshot = snap
        r2_direct = bool(self.monitor_tab.r2_direct_enabled)
        if snap.connected:
            self.card_sb_val.configure(text="정상 연결", text_color="#22C55E")
            self.card_sb_sub.configure(text=f"지연 {snap.latency_ms} ms")
        elif snap.count_source == "r2":
            self.card_sb_val.configure(text="R2 Direct", text_color="#22C55E")
            self.card_sb_sub.configure(text="Supabase 미연결 (R2 단독)")
        else:
            self.card_sb_val.configure(text="연결 오류", text_color="#EF4444")
            self.card_sb_sub.configure(text=(snap.error or "응답 없음")[:44])

        est_tag = " (추정값)" if snap.db_size_estimated else ""
        if r2_direct:
            self.card_db_val.configure(text=f"{snap.db_size_mb:.1f} MB{est_tag}", text_color="#38BDF8")
            self.card_db_sub.configure(text="R2 Direct 활성 (DB 쓰기 생략)")
        else:
            db_color = "#EF4444" if snap.db_size_mb >= 450.0 else ("#F59E0B" if snap.db_size_mb >= 400.0 else "#22C55E")
            self.card_db_val.configure(text=f"{snap.db_size_mb:.1f} MB{est_tag}", text_color=db_color)
            guard_note = "⚠ 가드 도달" if snap.db_size_mb >= snap.db_guard_limit_mb else f"안전 가드 {snap.db_guard_limit_mb:.0f} MB"
            self.card_db_sub.configure(text=guard_note)

        self.card_st_val.configure(text=snap.storage_usage_label)
        self.card_st_sub.configure(text="Cloudflare R2 (10 GB 무료)" if r2_direct else "Supabase Storage")

        self.card_tot_val.configure(text=f"{snap.total_courses:,} 건")
        src_lbl = "R2 카탈로그" if snap.count_source == "r2" else "Supabase DB"
        self.card_tot_sub.configure(text=f"{snap.academic_year}학년도 {src_lbl} ({len(snap.universities)}개교)")

        if snap.universities:
            self.dashboard_tab.update_snapshot(snap)

    def _get_current_course_counts(self) -> Dict[str, int]:
        if self._snapshot and self._snapshot.universities:
            return {u.univ_id: u.course_count for u in self._snapshot.universities}
        return {}

    def _on_year_changed(self, value: str) -> None:
        try:
            year = int(value)
        except ValueError:
            year = 2026
        self.settings = self.config_store.save_settings({"academic_year": year})
        self.trigger_refresh()

    def _toggle_theme(self) -> None:
        cur = str(self.settings.get("theme", "dark")).lower()
        nxt = "light" if cur == "dark" else "dark"
        self.settings = self.config_store.save_settings({"theme": nxt})
        ctk.set_appearance_mode("Light" if nxt == "light" else "Dark")
        apply_treeview_style(self._ttk_style, nxt, root=self)
        self.monitor_tab.apply_theme_colors(nxt)
        self.db_ops_tab.apply_theme_colors(nxt)
        self.btn_theme.configure(text="라이트 모드" if nxt == "dark" else "다크 모드")

    def _on_crawl_profile_changed(self, profile_key: str) -> None:
        self.settings = self.config_store.save_settings({"crawl_profile": str(profile_key)})

    def _open_settings(self) -> None:
        def _on_saved(new_secrets: Dict[str, str], new_settings: Dict[str, Any]) -> None:
            self.secrets = dict(new_secrets)
            apply_secrets_to_environ(self.secrets, overwrite=True)
            self.settings = dict(new_settings)
            self.var_year.set(str(self.settings.get("academic_year", 2026)))
            self.trigger_refresh()

        SettingsModal(
            self,
            config_store=self.config_store,
            current_secrets=self.secrets,
            current_settings=self.settings,
            on_saved=_on_saved,
        )

    def _on_crawl_busy_changed(self, busy: bool) -> None:
        self.dashboard_tab.set_crawl_busy(busy)

    def _start_crawl_from_dashboard(self, target_ids: List[str], label: str, crawl_profile: str = "continue") -> None:
        self.tabview.set("실시간 모니터")
        self.monitor_tab.start_crawl(target_ids, label, crawl_profile=crawl_profile)

    def _on_reset_and_full_recrawl(self, univ_id: str) -> None:
        self.tabview.set("실시간 모니터")
        self.monitor_tab.start_crawl([univ_id], f"{univ_id} 초기화 후 전수 재크롤링", crawl_profile="full")

    def _retry_single_ai_from_errors(self, univ_id: str, error_item: Dict[str, Any]) -> None:
        self.tabview.set("실시간 모니터")
        self.monitor_tab.start_single_ai_heal(univ_id, error_item)

    def _on_single_heal_done(self, _univ_id: str) -> None:
        self.error_report_tab.load_from_disk()
        self.trigger_refresh()

    def _has_r2_keys(self) -> bool:
        return bool(
            self.secrets.get("R2_ACCOUNT_ID")
            and self.secrets.get("R2_ACCESS_KEY_ID")
            and self.secrets.get("R2_SECRET_ACCESS_KEY")
        )

    def _on_batch_complete(self, summary: RunSummaryReport, errors: List[Dict[str, Any]]) -> None:
        self.error_report_tab.set_errors(errors)
        self.trigger_refresh()
        if self.monitor_tab.r2_direct_enabled:
            if self.monitor_tab.last_crawl_profile != "smoke" and summary.succeeded_count > 0:
                self.monitor_tab._append_log_ui(
                    "[R2-DIRECT] 각 대학 크롤러가 R2 원문(.json.gz) 및 정적 카탈로그(manifest.json)에 직접 반영 완료 (Supabase DB 증가 0 MB).",
                    "OK",
                )
        elif (
            self.monitor_tab.auto_r2_sync_enabled
            and self.monitor_tab.last_crawl_profile != "smoke"
            and summary.succeeded_count > 0
            and self._has_r2_keys()
        ):
            self._deploy_r2_catalog(force_all=False, univ_filter=None, auto_triggered=True)
        SummaryModal(
            self,
            report=summary,
            paths=self.paths,
            secrets=self.secrets,
            on_deploy_r2=lambda: self._deploy_r2_catalog(force_all=False, univ_filter=None),
        )

    def _deploy_r2_catalog(
        self,
        *,
        force_all: bool = False,
        univ_filter: Optional[str] = None,
        auto_triggered: bool = False,
    ) -> None:
        if self._r2_deploy_in_flight:
            return
        if not self._has_r2_keys():
            if not auto_triggered:
                show_korean_error_dialog(
                    self,
                    "R2 키 미설정",
                    "Cloudflare R2 카탈로그 배포에 필요한 키(R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)가 설정되지 않았습니다.\n상단 [설정] 메뉴에서 입력해 주세요.",
                )
            return

        year = int(self.settings.get("academic_year", 2026))
        self._r2_deploy_in_flight = True
        self.dashboard_tab.btn_deploy_r2.configure(state="disabled", text="R2 배포 중...")

        ui_refs: Optional[Dict[str, Any]] = None
        if auto_triggered:
            self.monitor_tab._append_log_ui(
                f"[R2-AUTO] 크롤링 완료 감지 — {year}학년도 R2 정적 카탈로그 자동 증분 업데이트 및 구버전 정리를 시작합니다.",
                "INFO",
            )
        else:
            mode_desc = "전체 강제 재빌드" if force_all else (f"{univ_filter} 단독 갱신" if univ_filter else "증분 배포")
            dlg = ctk.CTkToplevel(self)
            dlg.title(f"R2 정적 카탈로그 {mode_desc} ({year}학년도)")
            dlg.geometry("660x430")
            dlg.minsize(560, 360)
            dlg.transient(self)

            lbl_title = ctk.CTkLabel(
                dlg,
                text=f"Cloudflare R2 정적 카탈로그 {mode_desc} 중 ({year}학년도)...",
                font=ui_font(14, "bold"),
                anchor="w",
            )
            lbl_title.pack(fill="x", padx=16, pady=(14, 4))

            lbl_stage = ctk.CTkLabel(
                dlg,
                text="Supabase 메타데이터 조회 및 SHA-256 차분 비교 준비 중...",
                font=ui_font(11),
                text_color="#94A3B8",
                anchor="w",
            )
            lbl_stage.pack(fill="x", padx=16, pady=(0, 6))

            pbar = ctk.CTkProgressBar(dlg, height=12)
            pbar.set(0.0)
            pbar.pack(fill="x", padx=16, pady=(0, 8))

            txt_log = ctk.CTkTextbox(dlg, font=ctk.CTkFont(family="Consolas", size=11), wrap="none")
            txt_log.pack(fill="both", expand=True, padx=16, pady=(0, 10))
            txt_log.configure(state="disabled")

            btn_close = ctk.CTkButton(dlg, text="배포 진행 중...", width=120, state="disabled", command=dlg.destroy)
            btn_close.pack(pady=(0, 12))

            ui_refs = {
                "dlg": dlg,
                "lbl_title": lbl_title,
                "lbl_stage": lbl_stage,
                "pbar": pbar,
                "txt_log": txt_log,
                "btn_close": btn_close,
            }

        sec = dict(self.secrets)

        def _work() -> None:
            collected_lines: List[str] = []
            try:
                ensure_scripts_on_syspath(self.paths)
                script_p = self.paths.scripts_dir / "export_r2_catalog.py"
                raw_args = [sys.executable, "-u", str(script_p), "--year", str(year)]
                if force_all:
                    raw_args.append("--force-all")
                if univ_filter:
                    raw_args.extend(["--univ", str(univ_filter)])
                cmd = rewrite_command_for_runtime(raw_args)
                env = build_worker_env(sec)
                proc = subprocess.Popen(
                    cmd,
                    cwd=str(self.paths.workspace_root),
                    env=env,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    bufsize=1,
                    creationflags=CREATE_NO_WINDOW,
                )
                if proc.stdout is not None:
                    for raw_line in proc.stdout:
                        line = mask_secrets_text(raw_line.rstrip("\r\n"), sec)
                        collected_lines.append(line)
                        if len(collected_lines) > 400:
                            del collected_lines[:-400]
                        self._ui_queue.put(("r2_progress", (ui_refs, line)))
                rc = proc.wait(timeout=900)
                out = "\n".join(collected_lines).strip()
                self._ui_queue.put(("r2_done", (ui_refs, rc == 0, year, out)))
            except Exception as exc:
                self._ui_queue.put(("r2_done", (ui_refs, False, year, mask_secrets_text(str(exc), sec))))

        threading.Thread(target=_work, daemon=True).start()

    def _poll_ui_queue(self) -> None:
        while True:
            try:
                kind, payload = self._ui_queue.get_nowait()
            except queue.Empty:
                break
            if kind == "snapshot":
                self._refresh_in_flight = False
                self.btn_refresh.configure(state="normal", text="새로고침")
                self._apply_snapshot_ui(payload)
            elif kind == "refresh_error":
                self._refresh_in_flight = False
                self.btn_refresh.configure(state="normal", text="새로고침")
                self.card_sb_val.configure(text="조회 실패", text_color="#EF4444")
                self.card_sb_sub.configure(text=str(payload)[:44])
            elif kind == "chromium_progress":
                lbl, msg = payload
                if lbl.winfo_exists():
                    lbl.configure(text=str(msg))
            elif kind == "chromium_done":
                dlg, pbar, ok, msg = payload
                pbar.stop()
                if dlg.winfo_exists():
                    dlg.destroy()
                if not self.monitor_tab.is_running:
                    self.dashboard_tab.set_crawl_busy(False)
                if not ok:
                    show_korean_error_dialog(self, "Chromium 자동 설치 실패", "Playwright 브라우저 자동 설치에 실패했습니다.", detail=str(msg), secrets=self.secrets)
            elif kind == "r2_progress":
                refs, line = payload
                if refs is None:
                    if any(tag in line for tag in ("[R2-QUALITY]", "[R2-DIFF]", "[R2-PRUNE]")):
                        self.monitor_tab._append_log_ui(f"[R2-AUTO] {line}", "INFO")
                    continue
                dlg = refs["dlg"]
                if dlg.winfo_exists():
                    txt_box = refs["txt_log"]
                    txt_box.configure(state="normal")
                    txt_box.insert("end", line + "\n")
                    txt_box.see("end")
                    txt_box.configure(state="disabled")
                    m_fetch = re.search(r"\[R2-FETCH\]\s+(\S+):\s+(\d+)\s+courses\s+\((\d+)/(\d+)\)", line)
                    if m_fetch:
                        uid_f, cnt_f, done_n, tot_n = m_fetch.group(1), m_fetch.group(2), int(m_fetch.group(3)), max(1, int(m_fetch.group(4)))
                        refs["pbar"].set(min(0.85, (done_n / float(tot_n)) * 0.85))
                        refs["lbl_stage"].configure(text=f"DB 조회 중: {uid_f} ({cnt_f}건) — {done_n}/{tot_n}개교")
                    elif "[R2-QUALITY]" in line:
                        refs["pbar"].set(0.88)
                        refs["lbl_stage"].configure(text=line.replace("[R2-QUALITY] ", "품질 점검: "))
                    elif "[R2-DIFF]" in line:
                        refs["pbar"].set(0.92)
                        refs["lbl_stage"].configure(text=line.replace("[R2-DIFF] ", "증분 비교: "))
                    elif "[R2-PUT]" in line:
                        refs["pbar"].set(0.96)
                        refs["lbl_stage"].configure(text=line.replace("[R2-PUT] ", "업로드 중: "))
            elif kind == "r2_done":
                refs, ok, year, out_text = payload
                self._r2_deploy_in_flight = False
                self.dashboard_tab.btn_deploy_r2.configure(state="normal", text="R2 카탈로그 배포")
                if refs is None:
                    lvl = "OK" if ok else "ERROR"
                    msg_s = f"[R2-AUTO] {year}학년도 R2 카탈로그 자동 동기화 {'완료' if ok else '실패'}"
                    self.monitor_tab._append_log_ui(msg_s, lvl)
                    continue
                dlg = refs["dlg"]
                if dlg.winfo_exists():
                    refs["pbar"].set(1.0 if ok else 0.0)
                    refs["btn_close"].configure(state="normal", text="확인")
                    if ok:
                        refs["lbl_title"].configure(
                            text=f"✓ {year}학년도 정적 카탈로그가 Cloudflare R2에 배포되었습니다.",
                            text_color="#22C55E",
                        )
                        refs["lbl_stage"].configure(text="배포 완료 — 세부 증분·품질 요약은 아래 로그를 확인하세요.")
                    else:
                        refs["lbl_title"].configure(
                            text=f"✗ {year}학년도 R2 정적 카탈로그 배포 실패",
                            text_color="#EF4444",
                        )
                        refs["lbl_stage"].configure(text="오류 세부 내역을 아래 로그에서 확인해 주세요.")
                        txt_box = refs["txt_log"]
                        txt_box.configure(state="normal")
                        txt_box.insert("end", "\n[ERROR]\n" + out_text[-800:] + "\n")
                        txt_box.see("end")
                        txt_box.configure(state="disabled")
                elif not ok:
                    show_korean_error_dialog(
                        self,
                        "R2 카탈로그 배포 실패",
                        f"{year}학년도 R2 정적 카탈로그 업로드 중 오류가 발생했습니다.",
                        detail=out_text,
                        secrets=self.secrets,
                    )

        if self.winfo_exists():
            self.after(100, self._poll_ui_queue)

    def _on_close_window(self) -> None:
        if not self.monitor_tab.is_running:
            self.destroy()
            return

        dlg = ctk.CTkToplevel(self)
        dlg.title("크롤링 진행 중 종료 확인")
        dlg.geometry("460x185")
        dlg.transient(self)
        dlg.grab_set()
        ctk.CTkLabel(
            dlg,
            text="크롤링이 진행 중입니다.\n실행 중인 워커를 안전 중단하고 세션을 저장한 뒤 종료할까요?",
            font=ui_font(13, "bold"),
            justify="center",
            wraplength=420,
        ).pack(expand=True, padx=16, pady=(18, 12))

        btns = ctk.CTkFrame(dlg, fg_color="transparent")
        btns.pack(fill="x", padx=16, pady=(0, 16))

        def _confirm_stop_and_close() -> None:
            dlg.destroy()
            self.monitor_tab.request_safe_stop_and_close(self.destroy)

        ctk.CTkButton(btns, text="계속 실행", width=110, fg_color="gray35", command=dlg.destroy).pack(side="right", padx=(8, 0))
        ctk.CTkButton(
            btns,
            text="안전 중단 후 종료",
            width=150,
            fg_color="#DC2626",
            hover_color="#B91C1C",
            command=_confirm_stop_and_close,
        ).pack(side="right")
        dlg.focus_force()


def launch_studio_app(*, paths: Optional[StudioPaths] = None, config_store: Optional[ConfigStore] = None) -> None:
    p = paths or resolve_studio_paths()
    ensure_scripts_on_syspath(p)
    store = config_store or ConfigStore(p)
    app = StudioApp(paths=p, config_store=store)
    app.mainloop()
