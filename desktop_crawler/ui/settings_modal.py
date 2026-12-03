"""
KomaNavi Crawler Studio — Settings & API Key Modal (`desktop_crawler/ui/settings_modal.py`)
============================================================================================
- DPAPI encrypted secret storage + optional `[.env에도 동기화]` (with `.env.bak` backup).
- Masked key inputs with visibility toggle and per-service `[연결 테스트]` buttons
  (Supabase, Gemini API, Cloudflare R2) running on background threads.
- Studio preferences: academic year, default threshold, 09:00 JST wait default,
  manual DB 420MB guard override, and auto-delete seed file option.
"""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable, Dict, Optional, Tuple

import customtkinter as ctk

from desktop_crawler.config_store import ConfigStore, mask_secrets_text
from desktop_crawler.supabase_monitor import SupabaseMonitor
from desktop_crawler.ui.theme import ui_font


def _test_gemini_key(api_key: str) -> Tuple[bool, str]:
    key = (api_key or "").strip()
    if not key:
        return False, "GEMINI_API_KEY가 비어 있습니다."
    url = f"https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key={urllib.parse.quote(key)}"
    req = urllib.request.Request(url, headers={"Accept": "application/json"}, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=10.0) as resp:
            if 200 <= resp.status < 300:
                data = json.loads(resp.read().decode("utf-8") or "{}")
                cnt = len(data.get("models") or [])
                return True, f"Gemini API 연결 성공 (응답 모델 {cnt}개 확인)"
            return False, f"HTTP {resp.status}"
    except urllib.error.HTTPError as exc:
        msg = mask_secrets_text(f"HTTP {exc.code}: {exc.reason}", {"GEMINI_API_KEY": key})
        return False, msg
    except Exception as exc:
        return False, mask_secrets_text(str(exc), {"GEMINI_API_KEY": key})[:180]


def _test_r2_connection(secrets: Dict[str, str]) -> Tuple[bool, str]:
    acc = (secrets.get("R2_ACCOUNT_ID") or "").strip()
    ak = (secrets.get("R2_ACCESS_KEY_ID") or "").strip()
    sk = (secrets.get("R2_SECRET_ACCESS_KEY") or "").strip()
    bkt = (secrets.get("R2_BUCKET_CATALOG") or "komanavi-catalog").strip()
    if not (acc and ak and sk):
        return False, "R2 Account ID / Access Key / Secret Key를 모두 입력해 주세요."
    try:
        from lib.r2_raw_archive import R2Config, R2SigV4Client  # type: ignore

        cfg = R2Config(
            account_id=acc,
            access_key_id=ak,
            secret_access_key=sk,
            bucket_raw=(secrets.get("R2_BUCKET_RAW") or "komanavi-raw-syllabi").strip(),
            bucket_catalog=bkt,
        )
        client = R2SigV4Client(cfg)
        meta = client.head_object(bkt, "catalog/2026/manifest.json")
        detail = "manifest.json 존재" if meta is not None else "버킷 인증 성공(초기 배포 전)"
        return True, f"Cloudflare R2 연결 성공 ({bkt}: {detail})"
    except Exception as exc:
        return False, mask_secrets_text(str(exc), secrets)[:180]


class SettingsModal(ctk.CTkToplevel):
    """Modal window for API keys (DPAPI), connection tests, and Studio operational defaults."""

    def __init__(
        self,
        parent: ctk.CTk,
        *,
        config_store: ConfigStore,
        current_secrets: Dict[str, str],
        current_settings: Dict[str, Any],
        on_saved: Optional[Callable[[Dict[str, str], Dict[str, Any]], None]] = None,
    ) -> None:
        super().__init__(parent)
        self.title("KomaNavi Crawler Studio — 환경 설정 및 API 키")
        self.geometry("760x720")
        self.minsize(680, 620)
        self.transient(parent)
        self.grab_set()

        self.config_store = config_store
        self.on_saved = on_saved
        self._entries: Dict[str, ctk.CTkEntry] = {}
        self._show_vars: Dict[str, ctk.BooleanVar] = {}
        self._secrets_init = dict(current_secrets or {})
        self._settings_init = dict(current_settings or {})

        self._build_ui()
        self.focus_force()

    def _build_ui(self) -> None:
        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=16, pady=14)

        ctk.CTkLabel(outer, text="환경 설정 및 암호화 키 관리 (Windows DPAPI)", font=ui_font(16, "bold"), anchor="w").pack(
            fill="x", pady=(0, 6)
        )

        # Notice banner if decrypt failed or auto-imported
        if self.config_store.last_decrypt_failed:
            ctk.CTkLabel(
                outer,
                text="⚠ 이전 PC 또는 다른 Windows 계정에서 생성된 암호화 키를 복호화할 수 없습니다. 키를 다시 입력 후 저장해 주세요.",
                font=ui_font(11, "bold"),
                text_color="#F59E0B",
                anchor="w",
                wraplength=700,
            ).pack(fill="x", pady=(0, 6))
        elif self.config_store.last_import_source:
            ctk.CTkLabel(
                outer,
                text=f"✓ 시드 파일에서 키를 자동 불러와 로컬 DPAPI로 암호화했습니다: {self.config_store.last_import_source}",
                font=ui_font(11),
                text_color="#22C55E",
                anchor="w",
                wraplength=700,
            ).pack(fill="x", pady=(0, 6))

        scroll = ctk.CTkScrollableFrame(outer)
        scroll.pack(fill="both", expand=True, pady=(4, 10))

        # Section 1: Required Core Keys
        self._add_section_header(scroll, "1. 필수 연동 키 (Supabase · Gemini AI)")
        self._add_key_row(scroll, "SUPABASE_URL", "Supabase URL", masked=False, placeholder="https://xxxx.supabase.co")
        self._add_key_row(scroll, "SUPABASE_SERVICE_ROLE_KEY", "Supabase Service Role Key", masked=True)
        self._add_key_row(scroll, "GEMINI_API_KEY", "Gemini API Key", masked=True)

        # Connection test row
        test_row = ctk.CTkFrame(scroll, fg_color="transparent")
        test_row.pack(fill="x", padx=6, pady=(6, 10))
        ctk.CTkButton(test_row, text="Supabase 연결 테스트", width=160, command=self._run_supabase_test).pack(
            side="left", padx=(0, 8)
        )
        ctk.CTkButton(test_row, text="Gemini 연결 테스트", width=150, command=self._run_gemini_test).pack(
            side="left", padx=(0, 8)
        )
        ctk.CTkButton(test_row, text="R2 연결 테스트", width=130, fg_color="gray35", command=self._run_r2_test).pack(
            side="left"
        )
        self.lbl_test_status = ctk.CTkLabel(scroll, text="", font=ui_font(11), anchor="w", wraplength=680)
        self.lbl_test_status.pack(fill="x", padx=8, pady=(0, 8))

        # Section 2: AI 3-Tier Models
        self._add_section_header(scroll, "2. Gemini 3단 모델 라우팅")
        self._add_key_row(scroll, "AI_MODEL_BULK", "대량 처리 (Bulk)", masked=False, default_val="gemini-2.5-flash-lite")
        self._add_key_row(scroll, "AI_MODEL_QUALITY", "품질/1차 복구 (Quality)", masked=False, default_val="gemini-2.5-flash")
        self._add_key_row(scroll, "AI_MODEL_PATCH", "정밀 패치 (Patch)", masked=False, default_val="gemini-2.5-pro")

        # Section 3: Cloudflare R2 (Optional)
        self._add_section_header(scroll, "3. Cloudflare R2 데이터 파이프라인 (선택)")
        self._add_key_row(scroll, "R2_ACCOUNT_ID", "R2 Account ID", masked=False)
        self._add_key_row(scroll, "R2_ACCESS_KEY_ID", "R2 Access Key ID", masked=True)
        self._add_key_row(scroll, "R2_SECRET_ACCESS_KEY", "R2 Secret Access Key", masked=True)
        self._add_key_row(scroll, "R2_BUCKET_RAW", "원문 Private 버킷", masked=False, default_val="komanavi-raw-syllabi")
        self._add_key_row(scroll, "R2_BUCKET_CATALOG", "카탈로그 버킷", masked=False, default_val="komanavi-catalog")
        self._add_key_row(scroll, "R2_PUBLIC_CATALOG_URL", "카탈로그 Public URL", masked=False)

        # Section 4: Optional Completion Alert Channels (#14)
        self._add_section_header(scroll, "4. 결과 알림 발송 채널 (선택 — Discord/Slack Webhook · Resend)")
        self._add_key_row(scroll, "ALERT_WEBHOOK_URL", "Webhook URL", masked=True, placeholder="https://discord.com/api/webhooks/...")
        self._add_key_row(scroll, "RESEND_API_KEY", "Resend API Key", masked=True, placeholder="re_...")
        self._add_key_row(scroll, "ALERT_EMAIL_TO", "수신 이메일 (쉼표 구분)", masked=False, placeholder="ops@example.com")
        self._add_key_row(scroll, "RESEND_FROM_EMAIL", "발신자 이메일", masked=False, default_val="KomaNavi Ops <onboarding@resend.dev>")

        # Section 5: Studio Operational Preferences
        self._add_section_header(scroll, "5. 운영 옵션")
        pref_grid = ctk.CTkFrame(scroll, fg_color="transparent")
        pref_grid.pack(fill="x", padx=6, pady=4)

        ctk.CTkLabel(pref_grid, text="대상 학년도:", font=ui_font(12)).grid(row=0, column=0, sticky="w", padx=(0, 8), pady=4)
        self.var_year = ctk.StringVar(value=str(self._settings_init.get("academic_year", 2026)))
        ctk.CTkOptionMenu(pref_grid, values=["2025", "2026", "2027"], variable=self.var_year, width=110).grid(
            row=0, column=1, sticky="w", padx=(0, 20), pady=4
        )

        ctk.CTkLabel(pref_grid, text="기본 임계치 (강좌 수):", font=ui_font(12)).grid(
            row=0, column=2, sticky="w", padx=(0, 8), pady=4
        )
        self.entry_threshold = ctk.CTkEntry(pref_grid, width=90)
        self.entry_threshold.insert(0, str(self._settings_init.get("default_threshold", 100)))
        self.entry_threshold.grid(row=0, column=3, sticky="w", pady=4)

        self.var_sync_dotenv = ctk.BooleanVar(value=False)
        ctk.CTkCheckBox(
            scroll,
            text=".env에도 동기화 (기존 .env.bak 백업 후 관리 키만 갱신)",
            variable=self.var_sync_dotenv,
            font=ui_font(12),
        ).pack(anchor="w", padx=8, pady=4)

        self.var_wait_jst = ctk.BooleanVar(value=bool(self._settings_init.get("wait_0900_jst", False)))
        ctk.CTkCheckBox(
            scroll,
            text="심야 점검(00:00~06:00 JST) 감지 시 09:00 JST까지 자동 대기 기본 활성화",
            variable=self.var_wait_jst,
            font=ui_font(12),
        ).pack(anchor="w", padx=8, pady=4)

        self.var_delete_seed = ctk.BooleanVar(value=bool(self._settings_init.get("delete_seed_after_import", False)))
        ctk.CTkCheckBox(
            scroll,
            text="최초 자동 임포트 완료 후 실행 폴더의 studio_seed.env 자동 삭제",
            variable=self.var_delete_seed,
            font=ui_font(12),
        ).pack(anchor="w", padx=8, pady=4)

        self.var_db_override = ctk.BooleanVar(value=bool(self._settings_init.get("db_guard_manual_override", False)))
        ctk.CTkCheckBox(
            scroll,
            text="⚠ DB 420MB 안전 가드 수동 해제 (Supabase 무료 티어 초과 위험 — 전문가 전용)",
            variable=self.var_db_override,
            font=ui_font(12),
            text_color="#F59E0B",
        ).pack(anchor="w", padx=8, pady=4)

        # Bottom buttons
        footer = ctk.CTkFrame(outer, fg_color="transparent")
        footer.pack(fill="x")
        ctk.CTkButton(footer, text="취소", width=100, fg_color="gray35", command=self.destroy).pack(side="right", padx=(8, 0))
        ctk.CTkButton(footer, text="저장 (DPAPI 암호화)", width=170, command=self._save).pack(side="right")

    def _add_section_header(self, parent: ctk.CTkBaseClass, title: str) -> None:
        ctk.CTkLabel(parent, text=title, font=ui_font(13, "bold"), anchor="w").pack(fill="x", padx=6, pady=(10, 4))

    def _add_key_row(
        self,
        parent: ctk.CTkBaseClass,
        key: str,
        label: str,
        *,
        masked: bool,
        placeholder: str = "",
        default_val: str = "",
    ) -> None:
        row = ctk.CTkFrame(parent, fg_color="transparent")
        row.pack(fill="x", padx=6, pady=3)
        ctk.CTkLabel(row, text=label, width=185, anchor="w", font=ui_font(12)).pack(side="left")

        entry = ctk.CTkEntry(row, placeholder_text=placeholder, show="•" if masked else "")
        init_val = self._secrets_init.get(key) or default_val
        if init_val:
            entry.insert(0, init_val)
        entry.pack(side="left", fill="x", expand=True, padx=(4, 6))
        self._entries[key] = entry

        if masked:
            var = ctk.BooleanVar(value=False)
            self._show_vars[key] = var

            def _toggle(e: ctk.CTkEntry = entry, v: ctk.BooleanVar = var) -> None:
                e.configure(show="" if v.get() else "•")

            ctk.CTkCheckBox(row, text="표시", width=58, variable=var, command=_toggle, font=ui_font(11)).pack(side="left")

    def _collect_secrets(self) -> Dict[str, str]:
        return {k: e.get().strip() for k, e in self._entries.items() if e.get().strip()}

    def _set_test_status(self, text: str, ok: Optional[bool] = None) -> None:
        color = "#94A3B8" if ok is None else ("#22C55E" if ok else "#EF4444")
        if self.winfo_exists():
            self.lbl_test_status.configure(text=text, text_color=color)

    def _run_supabase_test(self) -> None:
        sec = self._collect_secrets()
        self._set_test_status("Supabase 연결 테스트 중...", None)

        def _work() -> None:
            mon = SupabaseMonitor(
                sec.get("SUPABASE_URL", ""),
                sec.get("SUPABASE_SERVICE_ROLE_KEY", ""),
                paths=self.config_store.paths,
            )
            ok, ms, err = mon.test_connection()
            msg = f"✓ Supabase 연결 성공 (응답 {ms} ms)" if ok else f"✗ Supabase 연결 실패: {err}"
            self.after(0, lambda: self._set_test_status(msg, ok))

        threading.Thread(target=_work, daemon=True).start()

    def _run_gemini_test(self) -> None:
        sec = self._collect_secrets()
        self._set_test_status("Gemini API 연결 테스트 중...", None)

        def _work() -> None:
            ok, msg = _test_gemini_key(sec.get("GEMINI_API_KEY", ""))
            prefix = "✓ " if ok else "✗ "
            self.after(0, lambda: self._set_test_status(prefix + msg, ok))

        threading.Thread(target=_work, daemon=True).start()

    def _run_r2_test(self) -> None:
        sec = self._collect_secrets()
        self._set_test_status("Cloudflare R2 연결 테스트 중...", None)

        def _work() -> None:
            ok, msg = _test_r2_connection(sec)
            prefix = "✓ " if ok else "✗ "
            self.after(0, lambda: self._set_test_status(prefix + msg, ok))

        threading.Thread(target=_work, daemon=True).start()

    def _save(self) -> None:
        secrets = self._collect_secrets()
        try:
            threshold = max(1, int(self.entry_threshold.get().strip() or "100"))
        except ValueError:
            threshold = 100
        try:
            year = int(self.var_year.get())
        except ValueError:
            year = 2026

        self.config_store.save_secrets(secrets, sync_dotenv=bool(self.var_sync_dotenv.get()))
        new_settings = self.config_store.save_settings(
            {
                "academic_year": year,
                "default_threshold": threshold,
                "wait_0900_jst": bool(self.var_wait_jst.get()),
                "delete_seed_after_import": bool(self.var_delete_seed.get()),
                "db_guard_manual_override": bool(self.var_db_override.get()),
            }
        )
        if self.on_saved:
            self.on_saved(secrets, new_settings)
        self.destroy()
