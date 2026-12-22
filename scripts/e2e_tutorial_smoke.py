#!/usr/bin/env python3
"""Playwright E2E verification for BOTH Guest (7-step) and Member (10-step) interactive tutorials.

Verifies in real headless Chromium (390x844 mobile viewport):
1. Guest (non-member) 7-step tutorial:
   - Auto-launches intro after cold guest university selection
   - Step 1 -> Step 2 transition keeps TutorialLiveCoachHud alive
   - "前のステップ" from Step 2 -> Step 1 resets sub-action back to 操作 1/2 (no stale subIdx lockup)
   - Every target across all 7 steps is visible, spotlighted, unobstructed, and clickable
   - Post-tutorial guest registration popup appears cleanly after completion
2. Member (authenticated .ac.jp) 10-step tutorial:
   - Launches 10-step intro from MyPage "使い方ガイド"
   - "前のステップ" works cleanly without killing HUD
   - Every target across all 10 steps (including AI Tutor, Professor Pentagon, DM Location Pin, Board Sort, KomaTomo)
     is visible, spotlighted, unobstructed, and clickable
   - Completion banner "全10ステップ完了" appears cleanly with zero uncaught page errors

Usage:
  python scripts/e2e_tutorial_smoke.py
  KOMANAVI_E2E_URL=http://127.0.0.1:3299 python scripts/e2e_tutorial_smoke.py
"""

from __future__ import annotations

import base64
import json
import os
import socket
import subprocess
import sys
import time
import urllib.request
from contextlib import suppress
from pathlib import Path

from playwright.sync_api import Page, Route, sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
FAILURE_DIR = REPO_ROOT / "data" / "diagnostics"


def find_free_port(preferred: int = 3299) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", preferred)) != 0:
            return preferred
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def wait_for_http_ready(url: str, timeout_sec: float = 90.0) -> None:
    deadline = time.monotonic() + timeout_sec
    last_err = None
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=15) as resp:
                if 200 <= resp.status < 500:
                    return
        except Exception as exc:  # noqa: BLE001
            last_err = exc
        time.sleep(0.4)
    raise RuntimeError(f"Server at {url} did not become ready within {timeout_sec}s: {last_err}")


def make_mock_jwt(sub: str, email: str) -> str:
    def b64(obj: dict) -> str:
        raw = json.dumps(obj, separators=(",", ":")).encode("utf-8")
        return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")

    return (
        f"{b64({'alg': 'HS256', 'typ': 'JWT'})}."
        f"{b64({'aud': 'authenticated', 'exp': int(time.time()) + 86400, 'iat': int(time.time()) - 60, 'sub': sub, 'email': email, 'role': 'authenticated'})}."
        "mock_signature"
    )


def inspect_hud_state(page: Page) -> dict:
    return page.evaluate(
        """() => {
            const layer = document.getElementById('komanavi-tutorial-layer');
            const hud = document.querySelector('[data-tutorial-hud="true"]');
            const spot = document.querySelector('.tutorial-ring-static');
            const hudText = hud ? hud.innerText.replace(/\\s+/g, ' ').trim() : '';
            return {
                hasLayer: Boolean(layer),
                hasHud: Boolean(hud),
                hasSpot: Boolean(spot),
                hudText: hudText.slice(0, 220),
            };
        }"""
    )


def walk_tutorial_steps(page: Page, mode_label: str, expected_steps: list[tuple[str, list[str]]]) -> None:
    tested_prev = False

    for step_idx, (step_id, sub_targets) in enumerate(expected_steps):
        # Verify "前のステップ" on Step 2 resets cleanly to Step 1 操作 1/2 without killing HUD
        if step_idx == 1 and not tested_prev:
            tested_prev = True
            prev_btn = page.locator('[data-tutorial-hud="true"] button:has-text("前のステップ")').first
            prev_btn.wait_for(state="visible", timeout=5000)
            prev_btn.click()
            page.wait_for_timeout(450)
            st_prev = inspect_hud_state(page)
            if not st_prev.get("hasLayer"):
                raise AssertionError(f"[{mode_label}] Clicking '前のステップ' killed TutorialLiveCoachHud")
            if "操作 1/2" not in st_prev.get("hudText", ""):
                raise AssertionError(
                    f"[{mode_label}] '前のステップ' did not reset Step 1 to 操作 1/2: {st_prev.get('hudText')}"
                )
            skip_btn = page.locator('[data-tutorial-hud="true"] button:has-text("このステップを飛ばす")').first
            skip_btn.wait_for(state="visible", timeout=5000)
            skip_btn.click()
            page.wait_for_timeout(450)

        for sub_idx, target_id in enumerate(sub_targets):
            deadline = time.monotonic() + 10.0
            clicked = False
            last_state: dict = {}

            while time.monotonic() < deadline:
                state = inspect_hud_state(page)
                last_state = state

                beat_next = page.locator('[data-tutorial-hud="true"] button:has-text("次へ ›")').first
                if beat_next.is_visible():
                    txt = (beat_next.inner_text() or "").strip()
                    if "(" in txt and "/" in txt:
                        beat_next.click()
                        page.wait_for_timeout(220)
                        continue

                target_loc = page.locator(f'[data-tutorial-target="{target_id}"]')
                target_el = None
                for i in range(target_loc.count()):
                    cand = target_loc.nth(i)
                    with suppress(Exception):
                        box = cand.bounding_box()
                        if box and box["width"] > 0 and box["height"] > 0 and -10 <= box["x"] < 400:
                            target_el = cand

                if target_el is not None and state.get("hasSpot"):
                    # Wait briefly for HUD 240ms dock slide transition to settle before hit-testing
                    page.wait_for_timeout(280)
                    tbox = target_el.bounding_box()
                    if tbox:
                        cx = tbox["x"] + tbox["width"] / 2
                        cy = tbox["y"] + tbox["height"] / 2
                        hit_ok = page.evaluate(
                            """([x, y, tid]) => {
                                const topEl = document.elementFromPoint(x, y);
                                return Boolean(topEl && topEl.closest(`[data-tutorial-target="${tid}"]`));
                            }""",
                            [cx, cy, target_id],
                        )
                        if not hit_ok:
                            raise AssertionError(
                                f"[{mode_label}] Step {step_idx + 1} ({step_id}) sub {sub_idx + 1} ({target_id}) is obscured at ({round(cx)},{round(cy)})"
                            )
                    target_el.click(timeout=4000)
                    clicked = True
                    wait_ms = 800 if any(k in target_id for k in ("sample", "apply", "tutor-run")) else 420
                    page.wait_for_timeout(wait_ms)
                    break

                page.wait_for_timeout(180)

            if not clicked:
                raise AssertionError(
                    f"[{mode_label}] Step {step_idx + 1} ({step_id}) sub {sub_idx + 1} ({target_id}) not ready within 10s. hud={last_state.get('hudText')}"
                )

        # Advance through explain_popup for action steps (timetable_course is chain mode)
        if step_id != "timetable_course":
            pop_deadline = time.monotonic() + 8.0
            saw_popup = False
            while time.monotonic() < pop_deadline:
                next_explain = page.locator('[data-tutorial-hud="true"] button:has-text("次の説明")').first
                next_sub = page.locator('[data-tutorial-hud="true"] button:has-text("補足を見る")').first
                next_step = page.locator('[data-tutorial-hud="true"] button:has-text("次へ進む")').first
                finish_btn = page.locator('[data-tutorial-hud="true"] button:has-text("完了して始める")').first
                peek_btn = page.locator('[data-tutorial-hud="true"] button:has-text("画面を見る")').first

                if peek_btn.is_visible():
                    saw_popup = True
                    if next_explain.is_visible():
                        next_explain.click()
                        page.wait_for_timeout(260)
                        continue
                    if next_sub.is_visible():
                        next_sub.click()
                        page.wait_for_timeout(260)
                        continue
                    if finish_btn.is_visible():
                        finish_btn.click()
                        page.wait_for_timeout(550)
                        break
                    if next_step.is_visible():
                        next_step.click()
                        page.wait_for_timeout(500)
                        break
                page.wait_for_timeout(140)

            if not saw_popup:
                raise AssertionError(
                    f"[{mode_label}] Step {step_idx + 1} ({step_id}) explain popup did not appear"
                )
        else:
            page.wait_for_timeout(450)

        print(f"  [PASS] [{mode_label}] Step {step_idx + 1}/{len(expected_steps)} ({step_id})")


def setup_member_supabase_mocks(page: Page, user_id: str, email: str) -> None:
    def handle_route(route: Route) -> None:
        url = route.request.url
        method = route.request.method
        if "/auth/v1/user" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({
                    "id": user_id,
                    "aud": "authenticated",
                    "role": "authenticated",
                    "email": email,
                    "email_confirmed_at": "2026-04-01T00:00:00Z",
                    "user_metadata": {"nickname": "テスト会員"},
                    "app_metadata": {"provider": "email"},
                }),
            )
            return
        if "/auth/v1/token" in url:
            jwt = make_mock_jwt(user_id, email)
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({
                    "access_token": jwt,
                    "token_type": "bearer",
                    "expires_in": 86400,
                    "refresh_token": "mock_refresh",
                    "user": {"id": user_id, "email": email, "aud": "authenticated", "role": "authenticated"},
                }),
            )
            return
        if "/rest/v1/users" in url and method == "GET":
            user_row = {
                "id": user_id,
                "email": email,
                "nickname": "テスト会員",
                "university_id": "ritsumeikan",
                "faculty": "情報理工学部",
                "grade": "2回生",
                "doodle_idx": 0,
                "avatar_type": "doodle",
                "custom_photo_url": None,
                "verification_tier": "verified_student",
                "provisional_status": "approved",
                "app_prefs": {"tutorialSeen": True, "initialSetupDone": True},
            }
            accept = route.request.headers.get("accept", "")
            body = json.dumps(user_row if "vnd.pgrst.object+json" in accept else [user_row])
            route.fulfill(status=200, content_type="application/json", body=body)
            return
        if "/functions/v1/course-ai-tips" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({"ok": True, "text": "テスト対策の優先順位：過去問と講義レジュメの重要論点から復習しましょう。"}),
            )
            return
        accept = route.request.headers.get("accept", "")
        route.fulfill(
            status=200,
            content_type="application/json",
            body="{}" if "vnd.pgrst.object+json" in accept else "[]",
        )

    page.route("https://*.supabase.co/**", handle_route)


def main() -> int:
    external_url = os.environ.get("KOMANAVI_E2E_URL", "").strip()
    server_proc: subprocess.Popen | None = None
    out_index = REPO_ROOT / "out" / "index.html"

    try:
        if external_url:
            base_url = external_url.rstrip("/")
        else:
            if not out_index.exists():
                raise RuntimeError("Static export out/index.html not found. Run `pnpm build:qa` or `pnpm build:release` first.")
            port = find_free_port(3299)
            base_url = f"http://127.0.0.1:{port}"
            cmd = ["cmd", "/c", "npx", "serve", "out", "-l", str(port), "--no-clipboard"] if os.name == "nt" else ["npx", "serve", "out", "-l", str(port), "--no-clipboard"]
            server_proc = subprocess.Popen(cmd, cwd=str(REPO_ROOT), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            wait_for_http_ready(base_url, timeout_sec=30.0)

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)

            # 1) GUEST TUTORIAL (7 steps)
            print("[1/2] Verifying Guest (non-member) 7-step tutorial...")
            g_ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
            g_page = g_ctx.new_page()
            g_errors: list[str] = []
            g_page.on("pageerror", lambda err: g_errors.append(str(err)))
            try:
                g_page.goto(base_url, wait_until="domcontentloaded", timeout=45000)
                cont = g_page.locator('button:has-text("ゲストとして続ける")')
                try_g = g_page.locator('button:has-text("ゲストで試す")')
                year_sel = g_page.locator("#guest-admission-year")
                for _ in range(60):
                    if year_sel.is_visible():
                        break
                    if cont.first.is_visible():
                        with suppress(Exception):
                            cont.first.click(timeout=2000)
                    elif try_g.first.is_visible():
                        with suppress(Exception):
                            try_g.first.click(timeout=2000)
                    g_page.wait_for_timeout(250)
                year_sel.wait_for(state="visible", timeout=8000)
                year_sel.select_option(index=1)
                g_page.locator('button:has-text("立命館大学")').first.click()
                g_page.locator('button:has-text("この大学で始める")').first.click()

                start_btn = g_page.locator('[data-tutorial-hud="true"] button:has-text("始める")').first
                start_btn.wait_for(state="visible", timeout=12000)
                start_btn.click()
                g_page.wait_for_timeout(500)

                guest_steps = [
                    ("course_search", ["tutorial-course-search-btn", "tutorial-course-card"]),
                    ("timetable_import", ["tutorial-timetable-import", "tutorial-tools-import-btn", "tutorial-import-sample-btn", "tutorial-import-sample-read", "tutorial-import-apply-btn"]),
                    ("timetable_course", ["tutorial-timetable-course"]),
                    ("timetable_attendance", ["tutorial-attendance-plus"]),
                    ("past_exam_ai", ["tutorial-detail-tab-ai", "tutorial-past-exam-more"]),
                    ("home_board_sort", ["tutorial-board-sort"]),
                    ("koma_community_entry", ["tutorial-komatomo-entry"]),
                ]
                walk_tutorial_steps(g_page, "GUEST", guest_steps)
                g_page.locator('[aria-labelledby="guest-entry-popup-title"]').first.wait_for(state="visible", timeout=6000)
                if g_errors:
                    raise AssertionError(f"[GUEST] Uncaught page errors: {g_errors}")
                print("  [OK] Guest 7-step tutorial + post-tutorial popup verified!")
            except Exception:
                FAILURE_DIR.mkdir(parents=True, exist_ok=True)
                with suppress(Exception):
                    g_page.screenshot(path=str(FAILURE_DIR / "e2e_tutorial_guest_failure.png"))
                raise
            finally:
                g_ctx.close()

            # 2) MEMBER TUTORIAL (10 steps)
            print("[2/2] Verifying Member (authenticated) 10-step tutorial...")
            uid = "11111111-1111-4111-8111-111111111111"
            email = "test@ed.ritsumei.ac.jp"
            jwt = make_mock_jwt(uid, email)
            m_ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
            m_page = m_ctx.new_page()
            m_errors: list[str] = []
            m_page.on("pageerror", lambda err: m_errors.append(str(err)))
            setup_member_supabase_mocks(m_page, uid, email)
            try:
                m_page.goto(base_url, wait_until="domcontentloaded", timeout=45000)
                m_page.evaluate(
                    """([jwt, uid, email]) => {
                        const session = {
                            access_token: jwt,
                            refresh_token: 'mock_refresh',
                            expires_in: 86400,
                            expires_at: Math.floor(Date.now() / 1000) + 86400,
                            token_type: 'bearer',
                            user: {
                                id: uid,
                                aud: 'authenticated',
                                role: 'authenticated',
                                email: email,
                                email_confirmed_at: '2026-04-01T00:00:00Z',
                                created_at: '2026-04-01T00:00:00Z',
                                updated_at: '2026-04-01T00:00:00Z',
                                app_metadata: { provider: 'email', providers: ['email'] },
                                user_metadata: { nickname: 'テスト会員' },
                            },
                        };
                        localStorage.setItem('sb-bfiwwfvzzgszeiimvnis-auth-token', JSON.stringify(session));
                        localStorage.setItem('sb-omyigmzxoorbbqhhqlpp-auth-token', JSON.stringify(session));
                        const state = {
                            onboarded: true,
                            uni: '立命館大学',
                            email: email,
                            nickname: 'テスト会員',
                            faculty: '情報理工学部',
                            year: '2回生',
                            doodleIdx: 0,
                            tutorialSeen: true,
                            tutorialCompletedSteps: [],
                            plans: { A: [], B: [], C: [] },
                            activePlan: 'A',
                        };
                        localStorage.setItem(`komanavi_state_v1_${uid}`, JSON.stringify(state));
                        localStorage.setItem('komanavi_state_v1', JSON.stringify(state));
                        localStorage.setItem('komanavi_active_state_key_v1', `komanavi_state_v1_${uid}`);
                        localStorage.setItem('komanavi_guest_session_v1', JSON.stringify({ isGuest: false, entryPopupSeen: true }));
                    }""",
                    [jwt, uid, email],
                )
                m_page.reload(wait_until="domcontentloaded", timeout=45000)
                m_page.locator('nav button:has-text("ホーム"):visible').first.wait_for(state="visible", timeout=15000)
                m_page.wait_for_timeout(1200)

                dlg = m_page.locator('[aria-labelledby="initial-setup-title"]')
                with suppress(Exception):
                    dlg.wait_for(state="visible", timeout=3500)
                    campus_btn = dlg.locator('button:has-text("衣笠")').first
                    if campus_btn.is_visible(timeout=1000):
                        campus_btn.click()
                        m_page.wait_for_timeout(150)
                    custom_station = dlg.locator('input[placeholder="他の駅・路線を追加"]').first
                    if custom_station.is_visible(timeout=1000):
                        custom_station.fill("京都駅")
                        dlg.locator('button:has-text("追加")').first.click()
                        m_page.wait_for_timeout(150)
                    dlg.locator('button:has-text("次へ（学部・通知設定）")').first.click()
                    fac_select = dlg.locator("#initial-setup-faculty")
                    fac_select.wait_for(state="visible", timeout=4000)
                    fac_select.select_option(index=1)
                    grade_btn = dlg.locator('button:has-text("1回生"), button:has-text("1年")').first
                    if grade_btn.is_visible(timeout=1000):
                        grade_btn.click()
                    dlg.locator('button:has-text("初期設定を完了する")').first.click()
                    dlg.wait_for(state="hidden", timeout=8000)
                    m_page.wait_for_timeout(300)

                m_page.locator('nav button:has-text("ホーム"):visible').first.click()
                m_page.wait_for_timeout(400)
                m_page.locator('button[aria-label="マイページ"]:visible').first.click()
                m_page.wait_for_timeout(400)
                guide_btn = m_page.locator('button:has-text("使い方ガイド")').first
                guide_btn.scroll_into_view_if_needed()
                guide_btn.click()
                m_page.wait_for_timeout(400)

                m_start = m_page.locator('[data-tutorial-hud="true"] button:has-text("始める")').first
                m_start.wait_for(state="visible", timeout=10000)
                intro_text = m_page.locator('[data-tutorial-hud="true"]').first.inner_text()
                if "全10ステップ" not in intro_text:
                    raise AssertionError(f"[MEMBER] Expected 10-step member intro, got: {intro_text[:100]}")
                m_start.click()
                m_page.wait_for_timeout(500)

                member_steps = [
                    ("course_search", ["tutorial-course-search-btn", "tutorial-course-card"]),
                    ("timetable_import", ["tutorial-timetable-import", "tutorial-tools-import-btn", "tutorial-import-sample-btn", "tutorial-import-sample-read", "tutorial-import-apply-btn"]),
                    ("timetable_course", ["tutorial-timetable-course"]),
                    ("timetable_attendance", ["tutorial-attendance-plus"]),
                    ("past_exam_ai", ["tutorial-detail-tab-ai", "tutorial-past-exam-more"]),
                    ("my_ai_tutor", ["tutorial-ai-tutor-sample", "tutorial-ai-tutor-run"]),
                    ("professor_pentagon", ["tutorial-detail-tab-reviews", "tutorial-prof-profile-btn", "tutorial-prof-style-tag"]),
                    ("messages_meetup_pin", ["tutorial-meetup-pin-btn", "tutorial-meetup-send-btn"]),
                    ("home_board_sort", ["tutorial-board-sort"]),
                    ("koma_community_entry", ["tutorial-komatomo-entry"]),
                ]
                walk_tutorial_steps(m_page, "MEMBER", member_steps)
                m_page.locator('text="全10ステップ完了"').first.wait_for(state="visible", timeout=6000)
                if m_errors:
                    raise AssertionError(f"[MEMBER] Uncaught page errors: {m_errors}")
                print("  [OK] Member 10-step tutorial + completion banner verified!")
            except Exception:
                FAILURE_DIR.mkdir(parents=True, exist_ok=True)
                with suppress(Exception):
                    m_page.screenshot(path=str(FAILURE_DIR / "e2e_tutorial_member_failure.png"))
                raise
            finally:
                m_ctx.close()

            browser.close()

        print("\nE2E tutorial smoke check PASSED (Guest 7 steps + Member 10 steps + prev-step reset).")
        return 0
    finally:
        if server_proc is not None and server_proc.poll() is None:
            if os.name == "nt":
                with suppress(Exception):
                    subprocess.run(
                        ["taskkill", "/T", "/F", "/PID", str(server_proc.pid)],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        timeout=8,
                    )
            else:
                server_proc.terminate()
                with suppress(Exception):
                    server_proc.wait(timeout=8)


if __name__ == "__main__":
    raise SystemExit(main())
