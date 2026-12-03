"""
KomaNavi Crawler Studio — DB · Storage · R2 All-in-One Operations Tab (`desktop_crawler/ui/db_ops_tab.py`)
==========================================================================================================
Gives operators complete 1-program control over Supabase DB, Supabase Storage, and Cloudflare R2:
  - 6 live diagnostic cards (DB/table size, DB junk rows, Storage orphans, R2 catalog status & orphans,
    AI summary queue breakdown, active/expired crawl locks)
  - 1-click unified cleanup (`DB + Storage GC + R2 Superseded Prune`) and individual actions
  - R2 incremental deploy & `--force-all` full rebuild
  - Per-university tools: JSON/CSV backup export, single-univ R2 sync, lock-safe DB reset + full re-crawl
  - Live masked operation console
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import os
import queue
import threading
from typing import Any, Callable, Dict, List, Optional, Tuple

import customtkinter as ctk

from desktop_crawler.config_store import mask_secrets_text
from desktop_crawler.db_ops_service import DbOpsService, DbR2AuditSnapshot
from desktop_crawler.paths import StudioPaths
from desktop_crawler.supabase_monitor import load_target_universities
from desktop_crawler.ui.theme import get_palette, ui_font

JST = timezone(timedelta(hours=9))


class DbOpsTab(ctk.CTkFrame):
    """All-in-one DB, Storage GC, R2 Catalog, and per-university data management tab."""

    def __init__(
        self,
        parent: ctk.CTkBaseClass,
        *,
        paths: StudioPaths,
        get_secrets: Callable[[], Dict[str, str]],
        get_settings: Callable[[], Dict[str, Any]],
        on_deploy_r2: Callable[[bool, Optional[str]], None],
        on_reset_and_recrawl: Callable[[str], None],
        on_refresh_main_dashboard: Callable[[], None],
    ) -> None:
        super().__init__(parent, fg_color="transparent")
        self.paths = paths
        self.get_secrets = get_secrets
        self.get_settings = get_settings
        self.on_deploy_r2 = on_deploy_r2
        self.on_reset_and_recrawl = on_reset_and_recrawl
        self.on_refresh_main_dashboard = on_refresh_main_dashboard

        self._q: queue.Queue[Tuple[str, Any]] = queue.Queue()
        self._busy = False
        self._univ_options: List[str] = []
        self._univ_id_map: Dict[str, str] = {}

        self._load_univ_choices()
        self._build_ui()
        self.after(120, self._poll_queue)

    def _load_univ_choices(self) -> None:
        try:
            all_u = load_target_universities(self.paths, auto_crawl_only=False)
            for u in all_u:
                uid = str(u["id"])
                lbl = f"{uid} — {u.get('name', uid)}"
                self._univ_options.append(lbl)
                self._univ_id_map[lbl] = uid
        except Exception:
            self._univ_options = ["utokyo — 東京大学"]
            self._univ_id_map = {"utokyo — 東京大学": "utokyo"}

    def _build_ui(self) -> None:
        # Row 1: 6 Diagnostic Summary Cards (2x3 grid)
        cards_grid = ctk.CTkFrame(self, fg_color="transparent")
        cards_grid.pack(fill="x", padx=6, pady=(6, 6))
        for col in range(3):
            cards_grid.columnconfigure(col, weight=1)

        self.c_db_v, self.c_db_s = self._make_card(cards_grid, 0, 0, "DB / 강좌 테이블 용량", "- MB", "진단 대기")
        self.c_junk_v, self.c_junk_s = self._make_card(cards_grid, 0, 1, "DB 불필요 데이터 (정리 대상)", "- 건", "만료 락 · 실패 로그 · 휴강/중복원문")
        self.c_stg_v, self.c_stg_s = self._make_card(cards_grid, 0, 2, "Supabase Storage 고아 객체", "- 건", "syllabus-raw 버킷")
        self.c_r2_v, self.c_r2_s = self._make_card(cards_grid, 1, 0, "Cloudflare R2 카탈로그", "미조회", "manifest · 구버전 잔여 파일")
        self.c_ai_v, self.c_ai_s = self._make_card(cards_grid, 1, 1, "AI 요약 파이프라인 큐", "-", "ready / pending / stale / unset")
        self.c_lock_v, self.c_lock_s = self._make_card(cards_grid, 1, 2, "분산 락 & 원문 무결성", "-", "활성 락 · Storage 누락 점검")

        # Row 2: One-Click DB · Storage · R2 Maintenance Bar
        ops_bar = ctk.CTkFrame(self, corner_radius=8)
        ops_bar.pack(fill="x", padx=6, pady=(0, 6))

        row_a = ctk.CTkFrame(ops_bar, fg_color="transparent")
        row_a.pack(fill="x", padx=10, pady=(8, 6))

        self.btn_audit = ctk.CTkButton(
            row_a,
            text="통합 정밀 진단",
            width=130,
            height=32,
            font=ui_font(12, "bold"),
            command=self.trigger_audit,
        )
        self.btn_audit.pack(side="left", padx=(0, 6))

        self.btn_clean_all = ctk.CTkButton(
            row_a,
            text="원클릭 전체 클린업 (DB + Storage + R2)",
            width=260,
            height=32,
            fg_color="#DC2626",
            hover_color="#B91C1C",
            font=ui_font(12, "bold"),
            command=self._run_full_cleanup,
        )
        self.btn_clean_all.pack(side="left", padx=6)

        self.btn_clean_db = ctk.CTkButton(
            row_a,
            text="DB 불필요 항목만 정리",
            width=155,
            height=32,
            fg_color="#D97706",
            hover_color="#B45309",
            font=ui_font(11, "bold"),
            command=self._run_db_purge_only,
        )
        self.btn_clean_db.pack(side="left", padx=6)

        self.btn_gc_storage = ctk.CTkButton(
            row_a,
            text="Storage 고아 파일 정리",
            width=155,
            height=32,
            fg_color="#475569",
            hover_color="#334155",
            font=ui_font(11, "bold"),
            command=self._run_storage_gc_only,
        )
        self.btn_gc_storage.pack(side="left", padx=6)

        self.btn_r2_force = ctk.CTkButton(
            row_a,
            text="R2 전체 강제 재빌드",
            width=150,
            height=32,
            fg_color="#16A34A",
            hover_color="#15803D",
            font=ui_font(11, "bold"),
            command=lambda: self.on_deploy_r2(True, None),
        )
        self.btn_r2_force.pack(side="right", padx=(6, 0))

        # Row 3: Per-University Precision Management & Backup Bar
        univ_bar = ctk.CTkFrame(ops_bar, fg_color="transparent")
        univ_bar.pack(fill="x", padx=10, pady=(0, 8))

        ctk.CTkLabel(univ_bar, text="대학별 데이터 제어:", font=ui_font(12, "bold")).pack(side="left", padx=(0, 8))
        self.var_univ = ctk.StringVar(value=self._univ_options[0] if self._univ_options else "")
        self.opt_univ = ctk.CTkOptionMenu(univ_bar, values=self._univ_options, variable=self.var_univ, width=230, font=ui_font(11))
        self.opt_univ.pack(side="left", padx=(0, 8))

        self.btn_backup_univ = ctk.CTkButton(
            univ_bar,
            text="선택 대학 JSON/CSV 백업",
            width=170,
            height=30,
            fg_color="#2563EB",
            hover_color="#1D4ED8",
            font=ui_font(11, "bold"),
            command=self._run_univ_backup,
        )
        self.btn_backup_univ.pack(side="left", padx=4)

        self.btn_r2_single = ctk.CTkButton(
            univ_bar,
            text="선택 대학 R2 단독 갱신",
            width=160,
            height=30,
            fg_color="#16A34A",
            hover_color="#15803D",
            font=ui_font(11, "bold"),
            command=self._run_single_r2_sync,
        )
        self.btn_r2_single.pack(side="left", padx=4)

        self.btn_reset_recrawl = ctk.CTkButton(
            univ_bar,
            text="선택 대학 초기화 후 전수 재크롤링",
            width=215,
            height=30,
            fg_color="#7C2D12",
            hover_color="#9A3412",
            font=ui_font(11, "bold"),
            command=self._confirm_reset_and_recrawl,
        )
        self.btn_reset_recrawl.pack(side="left", padx=4)

        ctk.CTkButton(
            univ_bar,
            text="백업 폴더 열기",
            width=110,
            height=30,
            fg_color="gray35",
            font=ui_font(11),
            command=self._open_reports_dir,
        ).pack(side="right")

        # Row 4: Live Operations Console
        console_wrap = ctk.CTkFrame(self, corner_radius=8)
        console_wrap.pack(fill="both", expand=True, padx=6, pady=(0, 6))
        hdr = ctk.CTkFrame(console_wrap, fg_color="transparent")
        hdr.pack(fill="x", padx=10, pady=(6, 2))
        ctk.CTkLabel(hdr, text="DB · Storage · R2 작업 콘솔 (실시간 실행 내역)", font=ui_font(11, "bold")).pack(side="left")
        ctk.CTkButton(hdr, text="콘솔 지우기", width=88, height=24, fg_color="gray35", font=ui_font(11), command=self._clear_console).pack(
            side="right"
        )
        self.txt_console = ctk.CTkTextbox(console_wrap, font=ctk.CTkFont(family="Consolas", size=11), wrap="none")
        self.txt_console.pack(fill="both", expand=True, padx=8, pady=(2, 8))
        self.txt_console.configure(state="disabled")
        self.apply_theme_colors(str(self.get_settings().get("theme", "dark")))

    def _make_card(
        self, parent: ctk.CTkFrame, r: int, c: int, title: str, init_val: str, init_sub: str
    ) -> Tuple[ctk.CTkLabel, ctk.CTkLabel]:
        card = ctk.CTkFrame(parent, corner_radius=8)
        card.grid(row=r, column=c, sticky="nsew", padx=(0 if c == 0 else 6, 0), pady=(0 if r == 0 else 6, 0))
        ctk.CTkLabel(card, text=title, font=ui_font(11), text_color="#94A3B8", anchor="w").pack(fill="x", padx=10, pady=(7, 0))
        val = ctk.CTkLabel(card, text=init_val, font=ui_font(15, "bold"), anchor="w")
        val.pack(fill="x", padx=10, pady=(2, 0))
        sub = ctk.CTkLabel(card, text=init_sub, font=ui_font(10), text_color="#94A3B8", anchor="w")
        sub.pack(fill="x", padx=10, pady=(0, 7))
        return val, sub

    def apply_theme_colors(self, mode: str) -> None:
        pal = get_palette(mode)
        self.txt_console.configure(fg_color=pal["log_bg"])

    def _set_busy(self, busy: bool) -> None:
        self._busy = busy
        st = "disabled" if busy else "normal"
        for b in (self.btn_audit, self.btn_clean_all, self.btn_clean_db, self.btn_gc_storage, self.btn_backup_univ, self.btn_reset_recrawl):
            b.configure(state=st)

    def _log(self, msg: str) -> None:
        ts = datetime.now(JST).strftime("%H:%M:%S")
        masked = mask_secrets_text(msg, self.get_secrets())
        self.txt_console.configure(state="normal")
        self.txt_console.insert("end", f"[{ts}] {masked}\n")
        self.txt_console.see("end")
        self.txt_console.configure(state="disabled")

    def _clear_console(self) -> None:
        self.txt_console.configure(state="normal")
        self.txt_console.delete("1.0", "end")
        self.txt_console.configure(state="disabled")

    def _selected_univ_id(self) -> str:
        val = self.var_univ.get()
        return self._univ_id_map.get(val, val.split("—")[0].strip())

    def trigger_audit(self) -> None:
        if self._busy:
            return
        self._set_busy(True)
        year = int(self.get_settings().get("academic_year", 2026))
        sec = dict(self.get_secrets())
        self._log(f"[AUDIT] {year}학년도 Supabase DB · Storage · Cloudflare R2 통합 정밀 진단 시작...")

        def _work() -> None:
            svc = DbOpsService(sec, paths=self.paths)
            snap = svc.audit_all(academic_year=year)
            self._q.put(("audit_done", snap))

        threading.Thread(target=_work, daemon=True).start()

    def _run_full_cleanup(self) -> None:
        if self._busy:
            return
        self._set_busy(True)
        year = int(self.get_settings().get("academic_year", 2026))
        sec = dict(self.get_secrets())
        self._log("=== [원클릭 전체 클린업] DB 불필요 항목 + Storage 고아 파일 + R2 구버전 번들 정리 시작 ===")

        def _work() -> None:
            try:
                svc = DbOpsService(sec, paths=self.paths)
                db_res = svc.purge_db_junk(academic_year=year)
                self._q.put(("log", f"[1/3 DB 정리 완료] 만료락={db_res.get('deleted_expired_locks', 0)}건, 오래된로그={db_res.get('deleted_stale_logs', 0)}건, 휴강/빈강좌={db_res.get('deleted_junk_courses', 0)}건, 인라인원문슬림화={db_res.get('slimmed_inline_raw_rows', 0)}건"))
                gc_res = svc.run_storage_garbage_collection(dry_run=False)
                self._q.put(("log", f"[2/3 Storage GC 완료] 삭제 고아 파일={len(gc_res.get('deleted_objects', []))}건 (회수 {gc_res.get('reclaimed_kb', 0):.1f} KB)"))
                r2_res = svc.prune_r2_superseded_bundles(academic_year=year)
                self._q.put(("log", f"[3/3 R2 구버전 정리 완료] 삭제 구버전 번들={r2_res.get('deleted_count', 0)}건 (회수 {r2_res.get('reclaimed_mb', 0):.2f} MB)"))
                snap = svc.audit_all(academic_year=year)
                self._q.put(("cleanup_done", snap))
            except Exception as exc:
                self._q.put(("op_error", str(exc)))

        threading.Thread(target=_work, daemon=True).start()

    def _run_db_purge_only(self) -> None:
        if self._busy:
            return
        self._set_busy(True)
        year = int(self.get_settings().get("academic_year", 2026))
        sec = dict(self.get_secrets())
        self._log("[DB 정리] 만료 락 · 실패/스킵 로그 · 휴강/빈 강좌 · 중복 인라인 원문 정리를 실행합니다...")

        def _work() -> None:
            try:
                svc = DbOpsService(sec, paths=self.paths)
                res = svc.purge_db_junk(academic_year=year)
                self._q.put(("log", f"✓ DB 정리 완료: {res}"))
                self._q.put(("cleanup_done", svc.audit_all(academic_year=year)))
            except Exception as exc:
                self._q.put(("op_error", str(exc)))

        threading.Thread(target=_work, daemon=True).start()

    def _run_storage_gc_only(self) -> None:
        if self._busy:
            return
        self._set_busy(True)
        year = int(self.get_settings().get("academic_year", 2026))
        sec = dict(self.get_secrets())
        self._log("[Storage GC] 미참조 고아 .json.gz 번들 스캔 및 정리를 실행합니다...")

        def _work() -> None:
            try:
                svc = DbOpsService(sec, paths=self.paths)
                res = svc.run_storage_garbage_collection(dry_run=False)
                self._q.put(("log", f"✓ Storage GC 완료: 스캔={res.get('scanned_objects', 0)}건, 삭제={len(res.get('deleted_objects', []))}건 ({res.get('reclaimed_kb', 0):.1f} KB 회수)"))
                self._q.put(("cleanup_done", svc.audit_all(academic_year=year)))
            except Exception as exc:
                self._q.put(("op_error", str(exc)))

        threading.Thread(target=_work, daemon=True).start()

    def _run_univ_backup(self) -> None:
        if self._busy:
            return
        uid = self._selected_univ_id()
        if not uid:
            return
        self._set_busy(True)
        year = int(self.get_settings().get("academic_year", 2026))
        sec = dict(self.get_secrets())
        self._log(f"[백업 내보내기] {uid} ({year}학년도) JSON + UTF-8 BOM CSV 백업 생성 중...")

        def _work() -> None:
            try:
                svc = DbOpsService(sec, paths=self.paths)
                jp, cp, cnt = svc.export_university_backup(uid, academic_year=year)
                self._q.put(("log", f"✓ 백업 완료 ({cnt:,}건):\n  - JSON: {jp}\n  - CSV : {cp}"))
                self._q.put(("op_ok", None))
            except Exception as exc:
                self._q.put(("op_error", str(exc)))

        threading.Thread(target=_work, daemon=True).start()

    def _run_single_r2_sync(self) -> None:
        uid = self._selected_univ_id()
        if uid:
            self.on_deploy_r2(False, uid)

    def _confirm_reset_and_recrawl(self) -> None:
        if self._busy:
            return
        uid = self._selected_univ_id()
        year = int(self.get_settings().get("academic_year", 2026))
        dlg = ctk.CTkToplevel(self)
        dlg.title("선택 대학 DB 초기화 및 전수 재크롤링 확인")
        dlg.geometry("490x210")
        dlg.transient(self.winfo_toplevel())
        dlg.grab_set()
        ctk.CTkLabel(
            dlg,
            text=f"정말로 '{uid}' ({year}학년도)의 기존 DB 강좌를 초기화한 뒤\n즉시 [전수 크롤링]을 새로 시작할까요?",
            font=ui_font(13, "bold"),
            justify="center",
            wraplength=450,
        ).pack(expand=True, padx=16, pady=(18, 10))
        btns = ctk.CTkFrame(dlg, fg_color="transparent")
        btns.pack(fill="x", padx=16, pady=(0, 16))

        def _proceed() -> None:
            dlg.destroy()
            self._set_busy(True)
            sec = dict(self.get_secrets())
            self._log(f"[대학 초기화] {uid} ({year}학년도) DB 초기화 중...")

            def _work() -> None:
                try:
                    svc = DbOpsService(sec, paths=self.paths)
                    res = svc.reset_university_courses(uid, academic_year=year)
                    self._q.put(("reset_done", (uid, res)))
                except Exception as exc:
                    self._q.put(("op_error", str(exc)))

            threading.Thread(target=_work, daemon=True).start()

        ctk.CTkButton(btns, text="취소", width=100, fg_color="gray35", command=dlg.destroy).pack(side="right", padx=(8, 0))
        ctk.CTkButton(btns, text="초기화 후 전수 재크롤링", width=180, fg_color="#DC2626", hover_color="#B91C1C", command=_proceed).pack(
            side="right"
        )
        dlg.focus_force()

    def _open_reports_dir(self) -> None:
        self.paths.reports_dir.mkdir(parents=True, exist_ok=True)
        try:
            os.startfile(str(self.paths.reports_dir))
        except Exception as exc:
            self._log(f"폴더 열기 오류: {exc}")

    def _apply_audit_ui(self, s: DbR2AuditSnapshot) -> None:
        self.c_db_v.configure(
            text=f"{s.db_size_mb:.1f} MB (강좌 {s.courses_table_mb:.1f} MB)",
            text_color="#22C55E" if s.db_size_mb < 400 else "#F59E0B",
        )
        self.c_db_s.configure(text=f"총 {s.total_courses:,}건 · {s.distinct_universities}개 대학 적재")

        purge_n = s.total_purgeable_db_items
        self.c_junk_v.configure(
            text=f"{purge_n:,} 건",
            text_color="#22C55E" if purge_n == 0 else "#F59E0B",
        )
        self.c_junk_s.configure(
            text=f"만료락 {s.expired_locks} · 로그 {s.stale_health_logs} · 휴강 {s.cancelled_or_empty_rows} · 인라인원문 {s.inline_raw_rows}"
        )

        self.c_stg_v.configure(
            text=f"고아 {s.storage_orphan_objects:,}건 ({s.storage_orphan_mb:.2f} MB)",
            text_color="#22C55E" if s.storage_orphan_objects == 0 else "#F59E0B",
        )
        self.c_stg_s.configure(text=f"전체 {s.storage_total_objects:,}건 ({s.storage_total_mb:.1f} MB)")

        if s.r2_connected:
            self.c_r2_v.configure(
                text=f"{s.r2_universities}개교 · {s.r2_total_courses:,}건",
                text_color="#22C55E" if s.r2_superseded_orphans == 0 else "#F59E0B",
            )
            self.c_r2_s.configure(text=f"구버전 잔여 {s.r2_superseded_orphans}건 ({s.r2_superseded_mb:.1f} MB) | {s.r2_generated_at}")
        else:
            self.c_r2_v.configure(text="미연결 / 미배포", text_color="#94A3B8")
            self.c_r2_s.configure(text="R2 키 확인 또는 최초 배포 필요")

        ready = s.ai_status_counts.get("ready", 0)
        pending = s.ai_status_counts.get("pending", 0)
        stale = s.ai_status_counts.get("stale", 0)
        unset = s.ai_status_counts.get("unset", 0)
        self.c_ai_v.configure(text=f"완료 {ready:,} / 대기 {pending:,}")
        self.c_ai_s.configure(text=f"갱신필요(stale) {stale:,} · 미지정 {unset:,}")

        self.c_lock_v.configure(
            text=f"활성 락 {s.active_locks}개 · 원문누락 {s.missing_storage_rows}건",
            text_color="#22C55E" if s.missing_storage_rows == 0 else "#EF4444",
        )
        self.c_lock_s.configure(text="모든 강좌 Storage 원문 포인터 무결" if s.missing_storage_rows == 0 else "재수집 권장 강좌 존재")

    def _poll_queue(self) -> None:
        while True:
            try:
                kind, payload = self._q.get_nowait()
            except queue.Empty:
                break
            if kind == "log":
                self._log(str(payload))
            elif kind == "audit_done":
                self._set_busy(False)
                snap: DbR2AuditSnapshot = payload
                self._apply_audit_ui(snap)
                if snap.error:
                    self._log(f"[WARN] 진단 일부 경고: {snap.error}")
                else:
                    self._log(
                        f"✓ 통합 진단 완료: DB {snap.db_size_mb:.1f}MB ({snap.total_courses:,}건), "
                        f"DB정리대상={snap.total_purgeable_db_items}건, Storage고아={snap.storage_orphan_objects}건, "
                        f"R2={snap.r2_universities}개교/{snap.r2_total_courses:,}건 (구버전 {snap.r2_superseded_orphans}건)"
                    )
            elif kind == "cleanup_done":
                self._set_busy(False)
                self._apply_audit_ui(payload)
                self._log("✓ 클린업 및 재진단이 모두 완료되었습니다.")
                self.on_refresh_main_dashboard()
            elif kind == "reset_done":
                self._set_busy(False)
                uid, res = payload
                self._log(f"✓ {uid} 초기화 완료 (삭제 {res.get('deleted_courses', 0):,}건) → 전수 재크롤링을 시작합니다.")
                self.on_refresh_main_dashboard()
                self.on_reset_and_recrawl(uid)
            elif kind == "op_ok":
                self._set_busy(False)
            elif kind == "op_error":
                self._set_busy(False)
                self._log(f"✗ 작업 오류: {payload}")
        if self.winfo_exists():
            self.after(120, self._poll_queue)
