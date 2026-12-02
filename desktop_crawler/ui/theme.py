"""
KomaNavi Crawler Studio — Theme, Fonts, Treeview Styling & Error Dialog (`desktop_crawler/ui/theme.py`)
========================================================================================================
- Dark / Light mode palettes persisted via `ConfigStore`.
- Korean default font (`Malgun Gothic`) + Japanese university name font (`Yu Gothic UI` -> `Meiryo`).
- `apply_treeview_style()` updates `ttk.Treeview` and headings cleanly on every theme toggle.
- `show_korean_error_dialog()` provides user-friendly Korean messages with secret-masked `[자세히]`.
"""

from __future__ import annotations

import tkinter as tk
from tkinter import font as tkfont
from tkinter import ttk
from typing import Dict, Optional

import customtkinter as ctk

from desktop_crawler.config_store import mask_secrets_text

PALETTES: Dict[str, Dict[str, str]] = {
    "dark": {
        "bg": "#141821",
        "surface": "#1C2230",
        "surface_alt": "#232B3D",
        "border": "#2E384D",
        "text": "#F1F5F9",
        "text_muted": "#94A3B8",
        "accent": "#3B82F6",
        "accent_hover": "#2563EB",
        "ok": "#22C55E",
        "warn": "#F59E0B",
        "danger": "#EF4444",
        "tree_bg": "#1A202E",
        "tree_alt": "#1F2636",
        "tree_fg": "#F1F5F9",
        "tree_sel_bg": "#2563EB",
        "tree_sel_fg": "#FFFFFF",
        "tree_head_bg": "#252E42",
        "tree_head_fg": "#E2E8F0",
        "log_bg": "#0F131B",
        "log_info": "#E2E8F0",
        "log_ok": "#4ADE80",
        "log_warn": "#FBBF24",
        "log_error": "#F87171",
    },
    "light": {
        "bg": "#F1F5F9",
        "surface": "#FFFFFF",
        "surface_alt": "#F8FAFC",
        "border": "#CBD5E1",
        "text": "#0F172A",
        "text_muted": "#475569",
        "accent": "#2563EB",
        "accent_hover": "#1D4ED8",
        "ok": "#16A34A",
        "warn": "#D97706",
        "danger": "#DC2626",
        "tree_bg": "#FFFFFF",
        "tree_alt": "#F8FAFC",
        "tree_fg": "#0F172A",
        "tree_sel_bg": "#DBEAFE",
        "tree_sel_fg": "#1E3A8A",
        "tree_head_bg": "#E2E8F0",
        "tree_head_fg": "#0F172A",
        "log_bg": "#F8FAFC",
        "log_info": "#1E293B",
        "log_ok": "#15803D",
        "log_warn": "#B45309",
        "log_error": "#B91C1C",
    },
}

UI_FONT_FAMILY = "Malgun Gothic"
_CACHED_JP_FONT: Optional[str] = None


def get_palette(mode: str) -> Dict[str, str]:
    key = "light" if str(mode).lower() == "light" else "dark"
    return PALETTES[key]


def resolve_jp_font_family(root: Optional[tk.Misc] = None) -> str:
    """Resolve `Yu Gothic UI` first, falling back to `Meiryo`, then `Malgun Gothic`."""
    global _CACHED_JP_FONT
    if _CACHED_JP_FONT:
        return _CACHED_JP_FONT
    try:
        available = set(tkfont.families(root))
        for cand in ("Yu Gothic UI", "Meiryo", "Malgun Gothic"):
            if cand in available:
                _CACHED_JP_FONT = cand
                return cand
    except Exception:
        pass
    _CACHED_JP_FONT = UI_FONT_FAMILY
    return _CACHED_JP_FONT


def ui_font(size: int = 12, weight: str = "normal") -> ctk.CTkFont:
    return ctk.CTkFont(family=UI_FONT_FAMILY, size=size, weight=weight)


def jp_font(size: int = 12, weight: str = "normal", root: Optional[tk.Misc] = None) -> ctk.CTkFont:
    return ctk.CTkFont(family=resolve_jp_font_family(root), size=size, weight=weight)


def apply_treeview_style(style: ttk.Style, mode: str, root: Optional[tk.Misc] = None) -> None:
    """Configure `Studio.Treeview` and `Studio.Treeview.Heading` for dark/light readability."""
    pal = get_palette(mode)
    jp_fam = resolve_jp_font_family(root)
    try:
        style.theme_use("clam")
    except Exception:
        pass

    style.configure(
        "Studio.Treeview",
        background=pal["tree_bg"],
        fieldbackground=pal["tree_bg"],
        foreground=pal["tree_fg"],
        bordercolor=pal["border"],
        borderwidth=0,
        rowheight=28,
        font=(jp_fam, 10),
    )
    style.map(
        "Studio.Treeview",
        background=[("selected", pal["tree_sel_bg"])],
        foreground=[("selected", pal["tree_sel_fg"])],
    )
    style.configure(
        "Studio.Treeview.Heading",
        background=pal["tree_head_bg"],
        foreground=pal["tree_head_fg"],
        bordercolor=pal["border"],
        relief="flat",
        padding=(6, 6),
        font=(UI_FONT_FAMILY, 10, "bold"),
    )
    style.map(
        "Studio.Treeview.Heading",
        background=[("active", pal["surface_alt"])],
        foreground=[("active", pal["tree_head_fg"])],
    )


def show_korean_error_dialog(
    parent: tk.Misc,
    title: str,
    summary: str,
    *,
    detail: str = "",
    secrets: Optional[Dict[str, str]] = None,
) -> None:
    """Display a Korean error dialog with an expandable secret-masked `[자세히]` panel."""
    dlg = ctk.CTkToplevel(parent)
    dlg.title(title)
    dlg.geometry("540x230")
    dlg.resizable(True, True)
    dlg.transient(parent)
    dlg.grab_set()

    safe_summary = mask_secrets_text(summary, secrets)
    safe_detail = mask_secrets_text(detail, secrets)

    body = ctk.CTkFrame(dlg, fg_color="transparent")
    body.pack(fill="both", expand=True, padx=18, pady=16)

    ctk.CTkLabel(body, text=title, font=ui_font(15, "bold"), anchor="w").pack(fill="x", pady=(0, 8))
    ctk.CTkLabel(
        body,
        text=safe_summary,
        font=ui_font(12),
        justify="left",
        anchor="w",
        wraplength=490,
    ).pack(fill="x", pady=(0, 12))

    detail_frame = ctk.CTkFrame(body, fg_color="transparent")
    detail_box = ctk.CTkTextbox(detail_frame, height=130, font=ctk.CTkFont(family="Consolas", size=11))
    detail_box.insert("1.0", safe_detail or "추가 상세 정보가 없습니다.")
    detail_box.configure(state="disabled")
    detail_box.pack(fill="both", expand=True)

    expanded = {"value": False}

    def _toggle_detail() -> None:
        if expanded["value"]:
            detail_frame.pack_forget()
            btn_detail.configure(text="자세히 보기 ▼")
            dlg.geometry("540x230")
            expanded["value"] = False
        else:
            detail_frame.pack(fill="both", expand=True, pady=(0, 10))
            btn_detail.configure(text="자세히 숨기기 ▲")
            dlg.geometry("560x390")
            expanded["value"] = True

    btn_row = ctk.CTkFrame(body, fg_color="transparent")
    btn_row.pack(fill="x", side="bottom")

    btn_detail = ctk.CTkButton(btn_row, text="자세히 보기 ▼", width=130, fg_color="gray35", command=_toggle_detail)
    if safe_detail:
        btn_detail.pack(side="left")

    ctk.CTkButton(btn_row, text="확인", width=100, command=dlg.destroy).pack(side="right")
    dlg.focus_force()
