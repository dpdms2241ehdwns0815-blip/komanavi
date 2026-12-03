"""
KomaNavi Crawler Studio — Live Monitor & 3-Round Recovery Tab (`desktop_crawler/ui/monitor_tab.py`)
====================================================================================================
- Strict UI-thread safety: background worker threads ONLY push events to `queue.Queue`,
  polled by `after(100ms)` on the main Tk thread.
- Worker slider (1..15), sleep guard, R2 raw archive, Diff-Hash upsert, and 09:00 JST wait toggles.
- Pause / Safe Stop / Resume (`이어하기` from `studio_session_state.json`).
- Per-worker cards (1..15 in 3x5 dynamic grid), overall progress bar, KPI strip, 5,000-line colored log ring buffer,
  retry/09:00 JST countdown bar with `[지금 바로 재시도]` and `[건너뛰기]`.
- Integrates 3-round recovery loop (`NETWORK_TIMEOUT`/`SUPABASE_5XX` 15/45/120s backoff,
  `NIGHT_MAINTENANCE` 09:00 JST optional wait, `DOM_SELECTOR_ZERO` `StudioAiHealer` with 2-stage
  smoke/live verification for `_pw_helper` universities and diff generation for custom crawlers).
"""

from __future__ import annotations

from collections import deque
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import queue
import subprocess
import tempfile
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Tuple

import customtkinter as ctk

from desktop_crawler.ai_healer import (
    PW_HELPER_UNIVS,
    StudioAiHealer,
    compute_retry_backoff_seconds,
    seconds_until_0900_jst,
)
from desktop_crawler.config_store import ConfigStore, mask_secrets_text
from desktop_crawler.crawl_orchestrator import (
    MAX_WORKERS,
    CrawlJobConfig,
    CrawlOrchestrator,
    SessionState,
    apply_crawl_profile_to_config,
    build_worker_env,
    load_session_state,
    resolve_crawl_profile_label,
    rewrite_command_for_runtime,
)
from desktop_crawler.error_classifier import ClassifiedError, save_error_report
from desktop_crawler.paths import StudioPaths, ensure_scripts_on_syspath
from desktop_crawler.playwright_bootstrap import resolve_playwright_browsers_path
from desktop_crawler.process_guard import CREATE_NO_WINDOW
from desktop_crawler.report_exporter import RunSummaryReport, build_run_summary
from desktop_crawler.supabase_monitor import (
    SupabaseMonitor,
    fetch_r2_manifest_counts_safe,
    load_target_universities,
)
from desktop_crawler.ui.theme import get_palette, ui_font
from desktop_crawler.windows_power import PowerKeepAwakeGuard

JST = timezone(timedelta(hours=9))
MAX_LOG_LINES = 5000


class MonitorTab(ctk.CTkFrame):
    """Real-time crawl monitor, 3-round recovery coordinator, and colored ring-buffer log viewer."""

    def __init__(
        self,
        parent: ctk.CTkBaseClass,
        *,
        paths: StudioPaths,
        config_store: ConfigStore,
        get_secrets: Callable[[], Dict[str, str]],
        get_settings: Callable[[], Dict[str, Any]],
        get_before_counts: Callable[[], Dict[str, int]],
        on_busy_changed: Callable[[bool], None],
        on_batch_complete: Callable[[RunSummaryReport, List[Dict[str, Any]]], None],
        on_single_heal_done: Callable[[str], None],
    ) -> None:
        super().__init__(parent, fg_color="transparent")
        self.paths = paths
        self.config_store = config_store
        self.get_secrets = get_secrets
        self.get_settings = get_settings
        self.get_before_counts = get_before_counts
        self.on_busy_changed = on_busy_changed
        self.on_batch_complete = on_batch_complete
        self.on_single_heal_done = on_single_heal_done

        self.event_queue: queue.Queue[Dict[str, Any]] = queue.Queue()
        self._orchestrator: Optional[CrawlOrchestrator] = None
        self._worker_thread: Optional[threading.Thread] = None
        self._is_running: bool = False
        self._is_paused: bool = False
        self._stop_requested = threading.Event()
        self._wait_wake_event = threading.Event()
        self._wait_skip_flag = False
        self._start_monotonic: float = 0.0
        self._total_targets: int = 0
        self._completed_count: int = 0
        self._failed_count: int = 0
        self._current_round: int = 0
        self._log_lines: deque[Tuple[str, str]] = deque(maxlen=MAX_LOG_LINES)
        self._worker_cards: List[Tuple[ctk.CTkFrame, ctk.CTkLabel, ctk.CTkLabel]] = []
        self._worker_slot_active: Dict[int, Tuple[str, float]] = {}
        self._last_slider_workers: int = max(1, min(MAX_WORKERS, int(self.get_settings().get("workers", 3))))
        self._last_crawl_profile: str = str(self.get_settings().get("crawl_profile", "continue"))
        self._pending_close_cb: Optional[Callable[[], None]] = None

        self._build_ui()
        self.refresh_resume_button()
        self.after(100, self._poll_events)

    @property
    def is_running(self) -> bool:
        return self._is_running

    @property
    def workers_count(self) -> int:
        return max(1, min(MAX_WORKERS, int(round(self.slider_workers.get()))))

    def _build_ui(self) -> None:
        settings = self.get_settings()

        # Row 1: Controls & Toggles
        ctrl = ctk.CTkFrame(self, corner_radius=8)
        ctrl.pack(fill="x", padx=6, pady=(6, 6))

        top_line = ctk.CTkFrame(ctrl, fg_color="transparent")
        top_line.pack(fill="x", padx=10, pady=(8, 4))

        ctk.CTkLabel(top_line, text="병렬 워커:", font=ui_font(12, "bold")).pack(side="left", padx=(0, 6))
        init_workers = max(1, min(MAX_WORKERS, int(settings.get("workers", 3))))
        self.lbl_workers = ctk.CTkLabel(top_line, text=f"{init_workers}개", width=42, font=ui_font(12, "bold"))
        self.lbl_workers.pack(side="left")

        self.slider_workers = ctk.CTkSlider(
            top_line,
            from_=1,
            to=MAX_WORKERS,
            number_of_steps=MAX_WORKERS - 1,
            width=160,
            command=self._on_worker_slider,
        )
        self.slider_workers.set(init_workers)
        self.slider_workers.pack(side="left", padx=(4, 8))

        for preset in (3, 6, 10, 15):
            ctk.CTkButton(
                top_line,
                text=str(preset),
                width=28,
                height=24,
                fg_color="gray35",
                hover_color="#2563EB",
                font=ui_font(10, "bold"),
                command=lambda n=preset: self._apply_worker_preset(n),
            ).pack(side="left", padx=2)

        self.var_sleep = ctk.BooleanVar(value=bool(settings.get("prevent_sleep", True)))
        ctk.CTkSwitch(top_line, text="절전 방지", variable=self.var_sleep, font=ui_font(11), command=self._persist_toggles).pack(
            side="left", padx=6
        )

        self.var_r2_direct = ctk.BooleanVar(value=bool(settings.get("r2_direct_mode", True)))
        ctk.CTkSwitch(
            top_line,
            text="R2 직접 적재 (DB 생략)",
            variable=self.var_r2_direct,
            font=ui_font(11, "bold"),
            progress_color="#16A34A",
            command=self._persist_toggles,
        ).pack(side="left", padx=6)

        self.var_r2_raw = ctk.BooleanVar(value=bool(settings.get("r2_raw_archive", True)))
        ctk.CTkSwitch(top_line, text="R2 원문 아카이브", variable=self.var_r2_raw, font=ui_font(11), command=self._persist_toggles).pack(
            side="left", padx=6
        )

        self.var_diff_hash = ctk.BooleanVar(value=bool(settings.get("diff_hash_upsert", True)))
        ctk.CTkSwitch(top_line, text="Diff-Hash 증분", variable=self.var_diff_hash, font=ui_font(11), command=self._persist_toggles).pack(
            side="left", padx=6
        )

        self.var_wait_jst = ctk.BooleanVar(value=bool(settings.get("wait_0900_jst", False)))
        ctk.CTkSwitch(top_line, text="09:00 JST 대기", variable=self.var_wait_jst, font=ui_font(11), command=self._persist_toggles).pack(
            side="left", padx=6
        )

        self.var_skip_jp = ctk.BooleanVar(value=bool(settings.get("auto_skip_jp_ip_when_overseas", True)))
        ctk.CTkSwitch(
            top_line,
            text="해외 시 JP대학 스킵",
            variable=self.var_skip_jp,
            font=ui_font(11),
            command=self._persist_toggles,
        ).pack(side="left", padx=6)

        self.var_auto_r2 = ctk.BooleanVar(value=bool(settings.get("auto_r2_catalog_sync", True)))
        ctk.CTkSwitch(
            top_line,
            text="완료 시 R2 자동배포",
            variable=self.var_auto_r2,
            font=ui_font(11),
            command=self._persist_toggles,
        ).pack(side="left", padx=6)

        # Control buttons on right
        self.btn_stop = ctk.CTkButton(
            top_line,
            text="안전 중단",
            width=88,
            height=30,
            fg_color="#DC2626",
            hover_color="#B91C1C",
            state="disabled",
            command=self._on_safe_stop,
        )
        self.btn_stop.pack(side="right", padx=(6, 0))

        self.btn_pause = ctk.CTkButton(
            top_line,
            text="일시정지",
            width=88,
            height=30,
            fg_color="#D97706",
            hover_color="#B45309",
            state="disabled",
            command=self._on_toggle_pause,
        )
        self.btn_pause.pack(side="right", padx=4)

        self.btn_resume_session = ctk.CTkButton(
            top_line,
            text="이어하기",
            width=88,
            height=30,
            fg_color="#2563EB",
            hover_color="#1D4ED8",
            state="disabled",
            command=self._on_resume_saved_session,
        )
        self.btn_resume_session.pack(side="right", padx=4)

        # Row 2: Progress + KPI Strip
        prog_bar_row = ctk.CTkFrame(ctrl, fg_color="transparent")
        prog_bar_row.pack(fill="x", padx=10, pady=(4, 8))

        self.progress_bar = ctk.CTkProgressBar(prog_bar_row, height=12)
        self.progress_bar.set(0.0)
        self.progress_bar.pack(fill="x", pady=(0, 6))

        self.lbl_kpi = ctk.CTkLabel(
            prog_bar_row,
            text="대기 중 | 완료: 0/0 | 성공: 0 | 실패: 0 | 라운드: 0/3 | 경과: 00:00",
            font=ui_font(12, "bold"),
            anchor="w",
        )
        self.lbl_kpi.pack(fill="x")

        # Row 3: Per-Worker Cards (up to 15 slots in 3x5 dynamic grid)
        workers_row = ctk.CTkFrame(self, fg_color="transparent")
        workers_row.pack(fill="x", padx=6, pady=(0, 6))
        for col in range(5):
            workers_row.columnconfigure(col, weight=1)
        for i in range(MAX_WORKERS):
            r, c = divmod(i, 5)
            card = ctk.CTkFrame(workers_row, corner_radius=8)
            card.grid(row=r, column=c, sticky="nsew", padx=(0 if c == 0 else 6, 0), pady=(0 if r == 0 else 6, 0))
            lbl_title = ctk.CTkLabel(card, text=f"워커 #{i + 1} · 대기", font=ui_font(11, "bold"), anchor="w")
            lbl_title.pack(fill="x", padx=8, pady=(5, 0))
            lbl_state = ctk.CTkLabel(card, text="-", font=ui_font(10), text_color="#94A3B8", anchor="w")
            lbl_state.pack(fill="x", padx=8, pady=(0, 5))
            self._worker_cards.append((card, lbl_title, lbl_state))
        self._sync_visible_worker_cards(init_workers)

        # Row 4: Countdown Banner (shown during backoff / 09:00 JST wait)
        self.countdown_bar = ctk.CTkFrame(self, corner_radius=8, fg_color="#3B2F12")
        self.lbl_countdown = ctk.CTkLabel(self.countdown_bar, text="", font=ui_font(12, "bold"), text_color="#FBBF24", anchor="w")
        self.lbl_countdown.pack(side="left", fill="x", expand=True, padx=10, pady=8)
        ctk.CTkButton(
            self.countdown_bar,
            text="건너뛰기",
            width=84,
            height=28,
            fg_color="gray35",
            command=self._skip_countdown,
        ).pack(side="right", padx=(6, 10), pady=6)
        ctk.CTkButton(
            self.countdown_bar,
            text="지금 바로 재시도",
            width=124,
            height=28,
            fg_color="#D97706",
            hover_color="#B45309",
            command=self._retry_now_countdown,
        ).pack(side="right", pady=6)

        # Row 5: Colored Log Ring Buffer
        log_frame = ctk.CTkFrame(self, corner_radius=8)
        log_frame.pack(fill="both", expand=True, padx=6, pady=(0, 6))

        log_hdr = ctk.CTkFrame(log_frame, fg_color="transparent")
        log_hdr.pack(fill="x", padx=10, pady=(6, 2))
        ctk.CTkLabel(log_hdr, text="실시간 실행 로그 (최대 5,000줄, 비밀키 자동 마스킹)", font=ui_font(11, "bold")).pack(side="left")
        ctk.CTkButton(log_hdr, text="로그 지우기", width=88, height=24, fg_color="gray35", font=ui_font(11), command=self._clear_logs).pack(
            side="right"
        )

        self.txt_log = ctk.CTkTextbox(log_frame, font=ctk.CTkFont(family="Consolas", size=11), wrap="none")
        self.txt_log.pack(fill="both", expand=True, padx=8, pady=(2, 8))
        self.txt_log.configure(state="disabled")
        self.apply_theme_colors(str(settings.get("theme", "dark")))

    def apply_theme_colors(self, mode: str) -> None:
        pal = get_palette(mode)
        self.txt_log.configure(fg_color=pal["log_bg"])
        tb = getattr(self.txt_log, "_textbox", None)
        if tb is not None:
            tb.tag_config("INFO", foreground=pal["log_info"])
            tb.tag_config("OK", foreground=pal["log_ok"])
            tb.tag_config("WARN", foreground=pal["log_warn"])
            tb.tag_config("ERROR", foreground=pal["log_error"])

    def _sync_visible_worker_cards(self, count: int) -> None:
        visible_rows = max(1, (max(1, min(MAX_WORKERS, count)) + 4) // 5)
        visible_slots = visible_rows * 5
        for i, (card, _lbl_t, _lbl_s) in enumerate(self._worker_cards):
            if i < visible_slots:
                r, c = divmod(i, 5)
                card.grid(row=r, column=c, sticky="nsew", padx=(0 if c == 0 else 6, 0), pady=(0 if r == 0 else 6, 0))
            else:
                card.grid_remove()

    def _apply_worker_preset(self, count: int) -> None:
        clamped = max(1, min(MAX_WORKERS, int(count)))
        self.slider_workers.set(clamped)
        self._on_worker_slider(float(clamped))

    def _on_worker_slider(self, val: float) -> None:
        w = max(1, min(MAX_WORKERS, int(round(val))))
        prev_w = self._last_slider_workers
        self.lbl_workers.configure(text=f"{w}개")
        self._sync_visible_worker_cards(w)
        if w != prev_w:
            self._last_slider_workers = w
            self._persist_toggles()
            orch = self._orchestrator
            if orch is not None and self._is_running:
                orch.set_target_workers(w)
                self._append_log_ui(
                    f"[워커 조정] 병렬 워커 목표 변경: {prev_w}개 → {w}개 (유휴 슬롯 즉시 반영)",
                    "INFO",
                )

    @property
    def auto_r2_sync_enabled(self) -> bool:
        return bool(self.var_auto_r2.get())

    @property
    def r2_direct_enabled(self) -> bool:
        return bool(self.var_r2_direct.get())

    @property
    def last_crawl_profile(self) -> str:
        return self._last_crawl_profile

    def _persist_toggles(self) -> None:
        self.config_store.save_settings(
            {
                "workers": self.workers_count,
                "prevent_sleep": bool(self.var_sleep.get()),
                "r2_direct_mode": bool(self.var_r2_direct.get()),
                "r2_raw_archive": bool(self.var_r2_raw.get()),
                "diff_hash_upsert": bool(self.var_diff_hash.get()),
                "wait_0900_jst": bool(self.var_wait_jst.get()),
                "auto_skip_jp_ip_when_overseas": bool(self.var_skip_jp.get()),
                "auto_r2_catalog_sync": bool(self.var_auto_r2.get()),
            }
        )

    def refresh_resume_button(self) -> None:
        st = load_session_state(self.paths.data_dir / "studio_session_state.json")
        has_pending = bool(st and st.pending_ids())
        if not self._is_running and has_pending:
            self.btn_resume_session.configure(
                state="normal",
                text=f"이어하기 ({len(st.pending_ids())})",
                fg_color="#2563EB",
                hover_color="#1D4ED8",
            )
        else:
            self.btn_resume_session.configure(
                state="disabled",
                text="이어하기",
                fg_color="gray35",
            )

    def _append_log_batch_ui(self, items: List[Tuple[str, str]]) -> None:
        if not items:
            return
        ts = datetime.now(JST).strftime("%H:%M:%S")
        formatted: List[Tuple[str, str]] = []
        for message, level in items:
            tag = level if level in ("INFO", "OK", "WARN", "ERROR") else "INFO"
            line = f"[{ts}] {message}\n"
            self._log_lines.append((tag, line))
            formatted.append((tag, line))

        self.txt_log.configure(state="normal")
        tb = getattr(self.txt_log, "_textbox", None)
        if tb is not None:
            for tag, line in formatted:
                tb.insert("end", line, tag)
            line_count = int(tb.index("end-1c").split(".")[0])
            if line_count > MAX_LOG_LINES:
                tb.delete("1.0", f"{line_count - MAX_LOG_LINES}.0")
            tb.see("end")
        else:
            self.txt_log.insert("end", "".join(line for _, line in formatted))
            self.txt_log.see("end")
        self.txt_log.configure(state="disabled")

    def _append_log_ui(self, message: str, level: str = "INFO") -> None:
        self._append_log_batch_ui([(message, level)])

    def _clear_logs(self) -> None:
        self._log_lines.clear()
        self.txt_log.configure(state="normal")
        self.txt_log.delete("1.0", "end")
        self.txt_log.configure(state="disabled")

    def _reset_worker_cards(self) -> None:
        self._worker_slot_active.clear()
        for i, (_card, lbl_t, lbl_s) in enumerate(self._worker_cards):
            lbl_t.configure(text=f"워커 #{i + 1} · 대기")
            lbl_s.configure(text="-", text_color="#94A3B8")

    def _set_running_ui(self, running: bool) -> None:
        self._is_running = running
        self.on_busy_changed(running)
        if running:
            self.btn_pause.configure(state="normal", text="일시정지")
            self.btn_stop.configure(state="normal")
            self.btn_resume_session.configure(state="disabled", fg_color="gray35")
        else:
            self._is_paused = False
            self.btn_pause.configure(state="disabled", text="일시정지")
            self.btn_stop.configure(state="disabled")
            self.countdown_bar.pack_forget()
            self.refresh_resume_button()

    def _on_toggle_pause(self) -> None:
        if not self._orchestrator:
            return
        if self._is_paused:
            self._orchestrator.resume()
            self._is_paused = False
            self.btn_pause.configure(text="일시정지")
        else:
            self._orchestrator.pause()
            self._is_paused = True
            self.btn_pause.configure(text="재개")

    def _on_safe_stop(self) -> None:
        self._stop_requested.set()
        self._wait_skip_flag = True
        self._wait_wake_event.set()
        if self._orchestrator:
            self._orchestrator.request_safe_stop()
        self.btn_stop.configure(state="disabled")

    def request_safe_stop_and_close(self, on_closed: Callable[[], None]) -> None:
        self._pending_close_cb = on_closed
        self._on_safe_stop()

    def _retry_now_countdown(self) -> None:
        self._wait_skip_flag = False
        self._wait_wake_event.set()

    def _skip_countdown(self) -> None:
        self._wait_skip_flag = True
        self._wait_wake_event.set()

    def _on_resume_saved_session(self) -> None:
        st = load_session_state(self.paths.data_dir / "studio_session_state.json")
        if not st or not st.pending_ids():
            self.refresh_resume_button()
            return
        self.start_crawl(
            st.target_ids,
            "저장된 세션 이어하기",
            crawl_profile=st.crawl_profile or "continue",
            resume_state=st,
        )

    def start_crawl(
        self,
        target_ids: List[str],
        label: str,
        *,
        crawl_profile: str = "continue",
        resume_state: Optional[SessionState] = None,
    ) -> None:
        if self._is_running:
            return
        all_targets = load_target_universities(self.paths, auto_crawl_only=True)
        meta_by_id = {str(u["id"]): u for u in all_targets}
        selected_metas = [meta_by_id[uid] for uid in target_ids if uid in meta_by_id]
        if not selected_metas:
            self._append_log_ui("실행 가능한 대상 대학이 없습니다.", "WARN")
            return

        eff_profile = str(resume_state.crawl_profile if (resume_state and resume_state.crawl_profile) else crawl_profile or "continue")
        prof_label = resolve_crawl_profile_label(eff_profile)
        self._last_crawl_profile = eff_profile

        self._stop_requested.clear()
        self._start_monotonic = time.monotonic()
        self._total_targets = len(selected_metas)
        self._completed_count = len(resume_state.completed_ids) if resume_state else 0
        self._failed_count = 0
        self._current_round = 0
        self._reset_worker_cards()
        self.progress_bar.set(self._completed_count / float(max(1, self._total_targets)))
        self._set_running_ui(True)
        self._append_log_ui(
            f"=== [{label}] {prof_label} 시작 (대상 {len(selected_metas)}개교, 워커 {self.workers_count}개) ===",
            "INFO",
        )

        before_counts = dict(self.get_before_counts())
        secrets = dict(self.get_secrets())
        settings = dict(self.get_settings())
        cfg = CrawlJobConfig(
            academic_year=int(settings.get("academic_year", 2026)),
            delay=0.3 if eff_profile == "smoke" else 0.8,
            workers=self.workers_count,
            prevent_sleep=bool(self.var_sleep.get()),
            selector_overrides=True,
            r2_raw_archive=bool(self.var_r2_raw.get()) and (eff_profile != "smoke"),
            diff_hash_upsert=bool(self.var_diff_hash.get()) and (eff_profile != "smoke"),
            auto_skip_jp_ip_when_overseas=bool(self.var_skip_jp.get()),
            db_guard_manual_override=bool(settings.get("db_guard_manual_override", False)),
            browsers_path=str(resolve_playwright_browsers_path(self.paths)),
            r2_direct_mode=bool(self.var_r2_direct.get()),
        )
        apply_crawl_profile_to_config(cfg, eff_profile)
        wait_jst_enabled = bool(self.var_wait_jst.get())

        self._worker_thread = threading.Thread(
            target=self._run_full_pipeline_thread,
            args=(selected_metas, cfg, secrets, before_counts, wait_jst_enabled, resume_state),
            daemon=True,
        )
        self._worker_thread.start()

    def start_single_ai_heal(self, univ_id: str, error_item: Dict[str, Any]) -> None:
        if self._is_running:
            self._append_log_ui("다른 크롤링이 진행 중입니다. 완료 후 개별 AI 복구를 실행하세요.", "WARN")
            return
        self._stop_requested.clear()
        self._start_monotonic = time.monotonic()
        self._total_targets = 1
        self._completed_count = 0
        self._failed_count = 0
        self._current_round = 1
        self._set_running_ui(True)
        self._append_log_ui(f"=== [{univ_id}] 단일 대학 AI 자가복구 시작 ===", "INFO")

        secrets = dict(self.get_secrets())
        settings = dict(self.get_settings())
        before_cnt = int(self.get_before_counts().get(univ_id, 0))
        year = int(settings.get("academic_year", 2026))

        def _work() -> None:
            try:
                healer = self._create_healer(secrets, year)
                dom_p_raw = str(error_item.get("failed_dom_path") or "").strip()
                dom_p = Path(dom_p_raw) if dom_p_raw else None
                outcome = healer.heal_dom_selector_failure(
                    univ_id,
                    failed_dom_path=dom_p,
                    failure_reason=str(error_item.get("reason") or "empty_course_list"),
                    round_num=1,
                    before_db_count=before_cnt,
                )
                lvl = "OK" if outcome.status == "HEALED" else ("WARN" if outcome.status == "PATCH_PENDING_APPROVAL" else "ERROR")
                self.event_queue.put(
                    {
                        "type": "log",
                        "level": lvl,
                        "message": f"[AI-HEAL] {univ_id} -> {outcome.status} ({outcome.diagnosis or ', '.join(outcome.violations)})",
                    }
                )
                self.event_queue.put({"type": "single_heal_done", "univ_id": univ_id, "status": outcome.status})
            except Exception as exc:
                self.event_queue.put(
                    {
                        "type": "log",
                        "level": "ERROR",
                        "message": f"[AI-HEAL ERROR] {univ_id}: {mask_secrets_text(str(exc), secrets)}",
                    }
                )
                self.event_queue.put({"type": "single_heal_done", "univ_id": univ_id, "status": "FAILED"})

        threading.Thread(target=_work, daemon=True).start()

    def _create_healer(self, secrets: Dict[str, str], academic_year: int) -> StudioAiHealer:
        """Create StudioAiHealer wired with real 2-stage smoke & live verification callbacks."""
        all_targets = load_target_universities(self.paths, auto_crawl_only=True)
        meta_by_id = {str(u["id"]): u for u in all_targets}
        browsers_dir = str(resolve_playwright_browsers_path(self.paths))

        def _smoke_verify(uid: str, _override_path: Path) -> Tuple[bool, List[Dict[str, Any]]]:
            u_meta = meta_by_id.get(uid)
            if not u_meta:
                return False, []
            ensure_scripts_on_syspath(self.paths)
            import komanavi_launcher  # type: ignore

            with tempfile.TemporaryDirectory(prefix=f"studio_smoke_{uid}_") as td:
                cmd = rewrite_command_for_runtime(
                    komanavi_launcher.build_crawl_command(u_meta, year=str(academic_year), max_pages=1, delay=0.5, mode="incremental")
                    + ["--dry-run"]
                )
                env = build_worker_env(
                    secrets,
                    browsers_path=browsers_dir,
                    selector_overrides=True,
                    sample_dump_dir=td,
                )
                proc = subprocess.run(
                    cmd,
                    cwd=str(self.paths.workspace_root),
                    env=env,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    timeout=180,
                    creationflags=CREATE_NO_WINDOW,
                )
                sample_file = Path(td) / f"{uid}.json"
                if proc.returncode != 0 or not sample_file.exists():
                    return False, []
                rows = json.loads(sample_file.read_text(encoding="utf-8"))
                return (isinstance(rows, list) and len(rows) > 0), (rows if isinstance(rows, list) else [])

        def _live_verify(uid: str) -> Tuple[bool, int]:
            u_meta = meta_by_id.get(uid)
            if not u_meta:
                return False, 0
            ensure_scripts_on_syspath(self.paths)
            import komanavi_launcher  # type: ignore

            cmd = rewrite_command_for_runtime(
                komanavi_launcher.build_crawl_command(u_meta, year=str(academic_year), max_pages=0, delay=0.8, mode="incremental")
            )
            env = build_worker_env(secrets, browsers_path=browsers_dir, selector_overrides=True)
            proc = subprocess.run(
                cmd,
                cwd=str(self.paths.workspace_root),
                env=env,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=600,
                creationflags=CREATE_NO_WINDOW,
            )
            if proc.returncode != 0:
                return False, 0
            mon = SupabaseMonitor(secrets.get("SUPABASE_URL", ""), secrets.get("SUPABASE_SERVICE_ROLE_KEY", ""), paths=self.paths)
            db_uid = mon._resolve_db_id(uid)
            cnt, _ = mon.fetch_university_count_and_sync(db_uid, academic_year)
            return True, cnt

        return StudioAiHealer(self.paths, smoke_verify_fn=_smoke_verify, live_verify_fn=_live_verify)

    def _wait_with_countdown(self, total_sec: float, reason_label: str, *, keep_awake: bool = False) -> bool:
        """Wait `total_sec` emitting countdown updates; returns False if user clicked skip or stop."""
        self._wait_wake_event.clear()
        self._wait_skip_flag = False
        deadline = time.monotonic() + max(1.0, float(total_sec))
        with PowerKeepAwakeGuard(enabled=keep_awake):
            while not self._stop_requested.is_set():
                rem = int(round(deadline - time.monotonic()))
                if rem <= 0:
                    break
                mins, secs = divmod(rem, 60)
                hrs, mins = divmod(mins, 60)
                t_str = f"{hrs:02d}:{mins:02d}:{secs:02d}" if hrs > 0 else f"{mins:02d}:{secs:02d}"
                self.event_queue.put({"type": "countdown", "visible": True, "text": f"{reason_label} — 남은 시간 {t_str}"})
                if self._wait_wake_event.wait(timeout=1.0):
                    break
        self.event_queue.put({"type": "countdown", "visible": False, "text": ""})
        return (not self._stop_requested.is_set()) and (not self._wait_skip_flag)

    def _run_full_pipeline_thread(
        self,
        selected_metas: List[Dict[str, Any]],
        cfg: CrawlJobConfig,
        secrets: Dict[str, str],
        before_counts: Dict[str, int],
        wait_jst_enabled: bool,
        resume_state: Optional[SessionState],
    ) -> None:
        meta_by_id = {str(u["id"]): u for u in selected_metas}
        univ_names = {str(u["id"]): str(u.get("name") or u["id"]) for u in selected_metas}

        mon = SupabaseMonitor(secrets.get("SUPABASE_URL", ""), secrets.get("SUPABASE_SERVICE_ROLE_KEY", ""), paths=self.paths)
        db_size_fn = (lambda: mon.fetch_db_size_mb()[0]) if (secrets.get("SUPABASE_URL") and secrets.get("SUPABASE_SERVICE_ROLE_KEY")) else None

        orch = CrawlOrchestrator(
            self.paths,
            secrets=secrets,
            event_queue=self.event_queue,
            db_size_fn=db_size_fn,
        )
        self._orchestrator = orch
        orch.set_target_workers(self.workers_count)
        healer = self._create_healer(secrets, cfg.academic_year)

        all_outcomes: Dict[str, Dict[str, Any]] = {}
        remaining_errors: List[ClassifiedError] = []

        try:
            # Round 0: Initial Crawl
            state, errors = orch.run_batch(selected_metas, cfg, resume_state=resume_state)
            all_outcomes.update(state.outcomes)
            remaining_errors = list(errors)

            # Rounds 1..3: Automated Recovery Engine (skipped during fast dry-run smoke checks)
            for round_num in (() if cfg.dry_run else (1, 2, 3)):
                if self._stop_requested.is_set() or not remaining_errors:
                    break
                self.event_queue.put({"type": "round", "round": round_num})
                self.event_queue.put(
                    {"type": "log", "level": "WARN", "message": f"=== 복구 라운드 {round_num}/3 시작 (실패 {len(remaining_errors)}개교) ==="}
                )

                next_errors: List[ClassifiedError] = []
                net_retry_ids: List[str] = []
                maint_retry_ids: List[str] = []
                dom_errors: List[ClassifiedError] = []

                for err in remaining_errors:
                    if err.category in ("NETWORK_TIMEOUT", "SUPABASE_5XX"):
                        net_retry_ids.append(err.univ_id)
                    elif err.category == "NIGHT_MAINTENANCE":
                        maint_retry_ids.append(err.univ_id)
                    elif err.category == "DOM_SELECTOR_ZERO":
                        dom_errors.append(err)
                    else:
                        next_errors.append(err)

                # A) Network / Supabase 5xx exponential backoff retry
                if net_retry_ids and not self._stop_requested.is_set():
                    wait_s = compute_retry_backoff_seconds(round_num - 1)
                    proceed = self._wait_with_countdown(
                        wait_s, f"[라운드 {round_num}] 네트워크/5xx 지수 백오프 재시도 대기 ({len(net_retry_ids)}개교)"
                    )
                    if proceed:
                        retry_metas = [meta_by_id[u] for u in net_retry_ids if u in meta_by_id]
                        st_r, errs_r = orch.run_batch(retry_metas, cfg)
                        all_outcomes.update(st_r.outcomes)
                        next_errors.extend(errs_r)
                    else:
                        next_errors.extend([e for e in remaining_errors if e.univ_id in net_retry_ids])

                # B) Night Maintenance optional 09:00 JST wait
                if maint_retry_ids and not self._stop_requested.is_set():
                    if wait_jst_enabled:
                        wait_s = seconds_until_0900_jst()
                        proceed = self._wait_with_countdown(
                            wait_s,
                            f"[라운드 {round_num}] 심야 점검 09:00 JST 해제 대기 ({len(maint_retry_ids)}개교)",
                            keep_awake=True,
                        )
                        if proceed:
                            retry_metas = [meta_by_id[u] for u in maint_retry_ids if u in meta_by_id]
                            st_m, errs_m = orch.run_batch(retry_metas, cfg)
                            all_outcomes.update(st_m.outcomes)
                            next_errors.extend(errs_m)
                        else:
                            next_errors.extend([e for e in remaining_errors if e.univ_id in maint_retry_ids])
                    else:
                        self.event_queue.put(
                            {
                                "type": "log",
                                "level": "WARN",
                                "message": f"[심야 점검 보류] {', '.join(maint_retry_ids)} — 09:00 JST 이후 재시도하거나 대기를 활성화하세요.",
                            }
                        )
                        next_errors.extend([e for e in remaining_errors if e.univ_id in maint_retry_ids])

                # C) DOM_SELECTOR_ZERO -> StudioAiHealer
                for derr in dom_errors:
                    if self._stop_requested.is_set():
                        next_errors.append(derr)
                        continue
                    uid = derr.univ_id
                    dom_p = Path(derr.failed_dom_path) if derr.failed_dom_path else None
                    outcome = healer.heal_dom_selector_failure(
                        uid,
                        failed_dom_path=dom_p,
                        failure_reason=derr.reason,
                        round_num=round_num,
                        before_db_count=before_counts.get(uid, 0),
                    )
                    if outcome.status == "HEALED":
                        all_outcomes[uid] = {
                            "status": "HEALED",
                            "ai_healed": True,
                            "reason": f"AI 복구 성공 ({outcome.model})",
                        }
                        self.event_queue.put({"type": "log", "level": "OK", "message": f"[AI-HEALED] {uid}: {outcome.diagnosis}"})
                    elif outcome.status == "PATCH_PENDING_APPROVAL":
                        all_outcomes[uid] = {
                            "status": "NEEDS_MANUAL",
                            "error_category": derr.category,
                            "reason": f"승인 대기 패치 생성됨 ({Path(outcome.patch_file or '').name})",
                        }
                        self.event_queue.put(
                            {
                                "type": "log",
                                "level": "WARN",
                                "message": f"[PATCH_PENDING] {uid}: {outcome.diagnosis} (오류 리포트 탭에서 diff 확인)",
                            }
                        )
                        next_errors.append(derr)
                    else:
                        self.event_queue.put(
                            {
                                "type": "log",
                                "level": "ERROR",
                                "message": f"[AI-FAIL] {uid} -> {outcome.status} ({', '.join(outcome.violations)})",
                            }
                        )
                        next_errors.append(derr)

                remaining_errors = next_errors
                save_error_report(remaining_errors, paths=self.paths)

            # Collect live after counts (R2 manifest in R2-Direct mode, else fast single-RPC Supabase)
            after_counts = dict(before_counts)
            if cfg.r2_direct_mode:
                r2_after = fetch_r2_manifest_counts_safe(self.paths, cfg.academic_year, secrets)
                if r2_after is not None:
                    for uid in meta_by_id:
                        db_uid = mon._resolve_db_id(uid)
                        if db_uid in r2_after:
                            after_counts[uid] = r2_after[db_uid][0]
            elif secrets.get("SUPABASE_URL") and secrets.get("SUPABASE_SERVICE_ROLE_KEY"):
                rpc_after = mon.fetch_all_university_counts_rpc(cfg.academic_year)
                if rpc_after is not None:
                    for uid in meta_by_id:
                        db_uid = mon._resolve_db_id(uid)
                        after_counts[uid] = rpc_after.get(db_uid, (after_counts.get(uid, 0), ""))[0]
                else:
                    for uid in meta_by_id:
                        try:
                            db_uid = mon._resolve_db_id(uid)
                            cnt, _ = mon.fetch_university_count_and_sync(db_uid, cfg.academic_year)
                            after_counts[uid] = cnt
                        except Exception:
                            pass

            elapsed = time.monotonic() - self._start_monotonic
            summary = build_run_summary(
                academic_year=cfg.academic_year,
                before_counts={uid: before_counts.get(uid, 0) for uid in meta_by_id},
                after_counts=after_counts,
                univ_names=univ_names,
                outcomes=all_outcomes,
                elapsed_sec=elapsed,
                gemini_calls=healer.calls_used,
                est_gemini_cost_usd=healer.total_est_cost_usd,
            )
            self.event_queue.put(
                {
                    "type": "pipeline_finished",
                    "summary": summary,
                    "errors": [e.to_dict() for e in remaining_errors],
                }
            )
        finally:
            orch.close()
            self._orchestrator = None

    def _poll_events(self) -> None:
        processed = 0
        pending_logs: List[Tuple[str, str]] = []
        while processed < 400:
            try:
                ev = self.event_queue.get_nowait()
            except queue.Empty:
                break
            processed += 1
            etype = ev.get("type")
            if etype == "log":
                pending_logs.append((str(ev.get("message") or ""), str(ev.get("level") or "INFO")))
                continue

            if pending_logs:
                self._append_log_batch_ui(pending_logs)
                pending_logs.clear()

            if etype == "worker_status":
                slot = int(ev.get("slot", 0))
                uid = str(ev.get("univ_id") or "-")
                st = str(ev.get("status") or "-")
                if 0 <= slot < len(self._worker_cards):
                    _card, lbl_t, lbl_s = self._worker_cards[slot]
                    if st == "IDLE":
                        self._worker_slot_active.pop(slot, None)
                        lbl_t.configure(text=f"워커 #{slot + 1} · 대기")
                        lbl_s.configure(text="-", text_color="#94A3B8")
                    else:
                        if st == "RUNNING":
                            self._worker_slot_active[slot] = (uid, time.monotonic())
                        else:
                            self._worker_slot_active.pop(slot, None)
                        lbl_t.configure(text=f"워커 #{slot + 1} · {uid}")
                        color = {"RUNNING": "#3B82F6", "HEALTHY": "#22C55E", "BROKEN": "#EF4444"}.get(st, "#F59E0B")
                        lbl_s.configure(text=st, text_color=color)
                if st == "HEALTHY":
                    self._completed_count += 1
                elif st == "BROKEN":
                    self._failed_count += 1
            elif etype == "round":
                self._current_round = int(ev.get("round", 0))
            elif etype == "countdown":
                if ev.get("visible"):
                    self.lbl_countdown.configure(text=str(ev.get("text") or ""))
                    if not self.countdown_bar.winfo_ismapped():
                        self.countdown_bar.pack(fill="x", padx=6, pady=(0, 6))
                else:
                    self.countdown_bar.pack_forget()
            elif etype == "single_heal_done":
                self._set_running_ui(False)
                self.on_single_heal_done(str(ev.get("univ_id") or ""))
            elif etype == "pipeline_finished":
                self._set_running_ui(False)
                self._reset_worker_cards()
                self.progress_bar.set(1.0)
                if self._pending_close_cb is not None:
                    cb = self._pending_close_cb
                    self._pending_close_cb = None
                    cb()
                    return
                self.on_batch_complete(ev["summary"], ev["errors"])

        if pending_logs:
            self._append_log_batch_ui(pending_logs)
            pending_logs.clear()

        if self._is_running:
            now_mono = time.monotonic()
            for slot, (uid, started_mono) in list(self._worker_slot_active.items()):
                if 0 <= slot < len(self._worker_cards):
                    _card, _lbl_t, lbl_s = self._worker_cards[slot]
                    w_sec = max(0, int(now_mono - started_mono))
                    wm, ws = divmod(w_sec, 60)
                    lbl_s.configure(text=f"RUNNING · {wm:02d}:{ws:02d}")
            elapsed = int(now_mono - self._start_monotonic)
            mins, secs = divmod(elapsed, 60)
            done = min(self._total_targets, self._completed_count + self._failed_count)
            self.progress_bar.set(done / float(max(1, self._total_targets)))
            self.lbl_kpi.configure(
                text=f"진행 중 | 완료: {done}/{self._total_targets} | 성공: {self._completed_count} | "
                f"실패: {self._failed_count} | 라운드: {self._current_round}/3 | 경과: {mins:02d}:{secs:02d}"
            )

        if self.winfo_exists():
            self.after(100, self._poll_events)
