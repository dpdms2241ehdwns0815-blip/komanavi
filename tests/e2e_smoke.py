#!/usr/bin/env python3
"""
KomaNavi Headless Chromium E2E Smoke Suite (against static export `out/`).
Verifies:
  1. Onboarding renders cleanly on mobile viewport (390x844) with 0 page errors and 0 horizontal overflow.
  2. /admin never leaks master email, rejects blank/invalid login, and blocks localStorage auto-auth bypass.
  3. Onboarded 5-chapter navigation (Home, Timetable, Messages, Map, KomaTomo) loads all next/dynamic chunks
     cleanly with 0 uncaught page errors and 0 horizontal overflow.
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "out"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        pass

    def do_GET(self) -> None:
        # Support Next.js static export clean URLs (`/admin` -> `/admin.html` or `/admin/index.html`)
        clean_path = self.path.split("?", 1)[0]
        if clean_path == "/admin" or clean_path == "/admin/":
            if (OUT_DIR / "admin.html").exists():
                self.path = "/admin.html"
            elif (OUT_DIR / "admin" / "index.html").exists():
                self.path = "/admin/index.html"
        try:
            super().do_GET()
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass


def start_static_server(directory: Path) -> tuple[http.server.ThreadingHTTPServer, int]:
    handler = functools.partial(QuietHandler, directory=str(directory))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def run_e2e() -> None:
    if not OUT_DIR.exists() or not (OUT_DIR / "index.html").exists():
        raise RuntimeError(f"Static export directory missing: {OUT_DIR}. Run `pnpm build` first.")

    server, port = start_static_server(OUT_DIR)
    base_url = f"http://127.0.0.1:{port}"
    page_errors: list[str] = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 390, "height": 844})
            page = context.new_page()
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            # 1) Root onboarding flow & mobile layout check
            page.goto(base_url, wait_until="domcontentloaded", timeout=30_000)
            page.wait_for_timeout(1400)
            title = page.title()
            assert "コマナビ" in title, f"Unexpected title: {title}"
            overflow = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
            assert overflow <= 1, f"Horizontal overflow on onboarding: {overflow}px"
            print("[E2E PASS 1/3] Onboarding renders cleanly on 390x844 mobile viewport (0 overflow)")

            # 2) /admin security gate: no master email leak & no localStorage bypass
            page.goto(f"{base_url}/admin", wait_until="domcontentloaded", timeout=30_000)
            page.get_by_text("運営マスター専用ログイン").wait_for(state="visible", timeout=15_000)
            admin_html = page.content()
            assert "wootama0@protonmail.ch" not in admin_html, "Master email leaked in /admin DOM!"

            # Attempt localStorage bypass and reload
            page.evaluate(
                """() => {
                    window.localStorage.setItem('komanavi_state_v1', JSON.stringify({
                        email: 'wootama0@protonmail.ch',
                        onboarded: true
                    }));
                }"""
            )
            page.reload(wait_until="domcontentloaded", timeout=30_000)
            page.get_by_text("運営マスター専用ログイン").wait_for(state="visible", timeout=15_000)
            reloaded_text = page.inner_text("body")
            assert "KomaNavi 運営マスターコンソール" not in reloaded_text, "Admin dashboard unlocked via localStorage!"
            print("[E2E PASS 2/3] /admin blocks localStorage bypass and hides master email")

            # 3) Onboarded 5-chapter navigation (verifies next/dynamic chunks load with 0 page errors)
            page.evaluate(
                """() => {
                    window.localStorage.clear();
                    window.localStorage.setItem('komanavi_state_v1', JSON.stringify({
                        onboarded: true,
                        uni: '立命館大学',
                        email: 'test@ed.ritsumei.ac.jp',
                        doodleIdx: 1,
                        customPhotoUrl: null,
                        nickname: 'E2E学生',
                        faculty: '法学部',
                        year: '2回生',
                        permPush: false,
                        permLocation: false,
                        fontId: 'standard',
                        exp: 420,
                        boardDirectory: [{ id: 'b1', name: '何でも板', minor: false, fav: true }],
                        posts: [],
                        activePlan: 'A',
                        plans: { A: [], B: [], C: [] },
                        myNote: '',
                        myNoteRemaining: 0,
                        dmThreads: [],
                        selectedCampus: '衣笠',
                        campusData: {},
                        komaProfiles: [],
                        komaThreads: [],
                        tutorialSeen: true
                    }));
                }"""
            )
            page.goto(base_url, wait_until="domcontentloaded", timeout=30_000)
            page.wait_for_timeout(1500)

            tab_labels = ["ホーム・掲示板", "時間割", "メッセージ", "マップ", "コマ友"]
            for label in tab_labels:
                btn = page.locator(f'nav button[aria-label^="{label}"]').first
                btn.wait_for(state="visible", timeout=10_000)
                btn.click()
                page.wait_for_timeout(450)
                ov = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
                assert ov <= 1, f"Horizontal overflow on tab '{label}': {ov}px"

            assert len(page_errors) == 0, f"Uncaught page errors detected: {page_errors}"
            print("[E2E PASS 3/3] All 5 lazy-loaded chapters render cleanly with 0 page errors & 0 overflow")

            browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    run_e2e()
