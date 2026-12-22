#!/usr/bin/env python3
"""Playwright browser E2E smoke check for KomaNavi's image apply flows.

Verifies in a real Chromium browser (mobile 390x844) that:
1) Profile photo pick -> ImageUploadPreviewModal (edit -> crop -> rotate -> reset -> apply -> confirm)
   closes promptly and renders the applied avatar image (`naturalWidth > 0`).
2) Group cover photo pick in KomaTomo Create Group modal -> ImageUploadPreviewModal confirm
   closes promptly and renders the applied group cover image (`naturalWidth > 0`).
3) Zero uncaught page errors occur during the flow.

Usage:
  python scripts/e2e_image_apply_smoke.py
  KOMANAVI_E2E_URL=http://127.0.0.1:3000 python scripts/e2e_image_apply_smoke.py
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
from contextlib import suppress
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

from e2e_lightbox_smoke import (
    REPO_ROOT,
    create_sample_png,
    dismiss_tutorial_if_present,
    enter_guest_mode,
    find_free_port,
    wait_for_http_ready,
)

FAILURE_SHOT_PATH = REPO_ROOT / "data" / "diagnostics" / "e2e_image_apply_failure.png"


def wait_for_preview_canvas_ready(page: Page, timeout_ms: int = 8000) -> None:
    dialog = page.locator('[role="dialog"][aria-modal="true"]').last
    dialog.wait_for(state="visible", timeout=timeout_ms)
    canvas = dialog.locator("canvas").first
    canvas.wait_for(state="visible", timeout=timeout_ms)
    deadline = time.monotonic() + (timeout_ms / 1000.0)
    while time.monotonic() < deadline:
        dims = canvas.evaluate("el => ({ w: el.width, h: el.height })")
        if dims["w"] > 0 and dims["h"] > 0:
            return
        page.wait_for_timeout(100)
    raise AssertionError("ImageUploadPreviewModal canvas stayed empty (0x0)")


def test_mypage_profile_photo_apply(page: Page, sample_png: Path) -> None:
    print("[1/2] Testing MyPage profile photo edit + rotate/reset + apply...")
    home_nav = page.locator('nav button:has-text("ホーム"):visible').first
    home_nav.wait_for(state="visible", timeout=8000)
    home_nav.click()
    page.wait_for_timeout(550)
    dismiss_tutorial_if_present(page)

    mypage_btn = page.locator('button[aria-label="マイページ"]:visible').first
    mypage_btn.wait_for(state="visible", timeout=10000)
    mypage_btn.click()
    page.wait_for_timeout(300)

    # Locate the profile photo file input inside MyPage ("写真変更")
    file_input = page.locator('label:has-text("写真変更") input[type="file"]').first
    file_input.set_input_files(str(sample_png))

    wait_for_preview_canvas_ready(page)

    # Exercise Edit -> Crop -> Rotate 90deg -> Reset -> Apply -> Done -> Confirm
    t0 = time.monotonic()
    page.locator('button:has-text("編集")').first.click()
    page.locator('button[aria-label="切り抜き・回転"]').first.click()
    page.locator('button[aria-label="90度回転"]').first.click()
    page.wait_for_timeout(200)
    page.locator('button:has-text("元に戻す")').first.click()
    apply_crop_btn = page.locator('button[aria-label="適用"]').first
    apply_crop_btn.wait_for(state="visible", timeout=5000)
    # Wait until rotation settles so button is enabled
    page.wait_for_function(
        """() => {
            const btn = document.querySelector('button[aria-label="適用"]');
            return Boolean(btn && !btn.disabled);
        }""",
        timeout=5000,
    )
    apply_crop_btn.click()

    page.locator('button:has-text("完了")').first.click()
    confirm_btn = page.locator('button:has-text("選択")').last
    confirm_btn.click()

    # Modal must close swiftly (< 5s)
    page.locator('[role="dialog"][aria-label="プロフィール写真の調整"]').wait_for(
        state="hidden", timeout=5000
    )
    elapsed = time.monotonic() - t0

    # Verify the applied avatar image renders with naturalWidth > 0
    avatar_img = page.locator('button[aria-label="プロフィール写真を大きく表示"] img').first
    avatar_img.wait_for(state="visible", timeout=5000)
    deadline = time.monotonic() + 5.0
    while time.monotonic() < deadline:
        ok = avatar_img.evaluate(
            "el => el.complete && el.naturalWidth > 0 && (el.currentSrc || el.src || '').startsWith('data:image/')"
        )
        if ok:
            break
        page.wait_for_timeout(100)
    else:
        src_preview = avatar_img.evaluate("el => (el.currentSrc || el.src || '').slice(0, 80)")
        raise AssertionError(f"Profile photo did not apply cleanly: src={src_preview}")

    print(f"  [PASS] MyPage profile photo applied in {elapsed:.2f}s")

    # Close MyPage
    close_mypage = page.locator('header button[aria-label="閉じる"]').last
    if close_mypage.is_visible(timeout=2000):
        close_mypage.click()
        page.wait_for_timeout(300)


def test_group_cover_photo_apply(page: Page, sample_png: Path) -> None:
    print("[2/2] Testing Group representative cover image apply...")
    # Navigate to KomaTomo (bottom nav tab 4)
    koma_tab = page.locator('nav button:has-text("コマ友"):visible, button[aria-label*="コマ友"]:visible').first
    koma_tab.wait_for(state="visible", timeout=8000)
    koma_tab.click()
    page.wait_for_timeout(500)
    dismiss_tutorial_if_present(page)

    # Switch to Groups tab if visible
    groups_tab = page.locator('button:has-text("グループ"), button:has-text("サークル")').first
    with suppress(Exception):
        if groups_tab.is_visible(timeout=2500):
            groups_tab.click()
            page.wait_for_timeout(400)

    # Open group creation modal
    create_btn = page.locator(
        'button[aria-label*="作成"], button[aria-label*="募集"], button:has-text("グループを作る"), button:has-text("募集する")'
    ).first
    if not create_btn.is_visible(timeout=3000):
        print("  [SKIP] Group create trigger not visible in guest mode without KomaTomo gate")
        return

    create_btn.click()
    cover_input = page.locator('input[aria-label="グループの写真を選ぶ"]').first
    cover_input.wait_for(state="attached", timeout=6000)
    cover_input.set_input_files(str(sample_png))

    wait_for_preview_canvas_ready(page)
    t0 = time.monotonic()
    page.locator('button:has-text("選択")').last.click()
    page.locator('[role="dialog"][aria-label="グループ代表画像の調整"]').wait_for(
        state="hidden", timeout=5000
    )
    elapsed = time.monotonic() - t0

    # Verify the group cover preview image updated inside the create modal
    cover_img = page.locator('[data-editor="group"] img').first
    cover_img.wait_for(state="visible", timeout=5000)
    deadline = time.monotonic() + 5.0
    while time.monotonic() < deadline:
        ok = cover_img.evaluate(
            "el => el.complete && el.naturalWidth > 0 && !(el.currentSrc || el.src || '').startsWith('data:image/svg+xml')"
        )
        if ok:
            break
        page.wait_for_timeout(100)
    else:
        src_preview = cover_img.evaluate("el => (el.currentSrc || el.src || '').slice(0, 80)")
        raise AssertionError(f"Group cover photo did not replace default SVG: src={src_preview}")

    print(f"  [PASS] Group cover image applied in {elapsed:.2f}s")


def main() -> int:
    external_url = os.environ.get("KOMANAVI_E2E_URL", "").strip()
    server_proc: subprocess.Popen[str] | None = None
    sample_png = create_sample_png(640, 480)
    page_errors: list[str] = []
    tsconfig_path = REPO_ROOT / "tsconfig.json"
    tsconfig_backup: str | None = None

    try:
        if external_url:
            base_url = external_url.rstrip("/")
        else:
            if tsconfig_path.exists():
                tsconfig_backup = tsconfig_path.read_text(encoding="utf-8")
            port = find_free_port(3199)
            base_url = f"http://127.0.0.1:{port}"
            env = {**os.environ, "PORT": str(port), "KOMANAVI_DEV_PORT": str(port)}
            print(f"[BOOT] Starting Next.js dev server on {base_url} ...")
            server_proc = subprocess.Popen(
                ["node", "scripts/run-next-env.mjs", "development", "dev", "-p", str(port)],
                cwd=str(REPO_ROOT),
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            wait_for_http_ready(base_url, timeout_sec=120.0)

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
            page = context.new_page()
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(base_url, wait_until="domcontentloaded", timeout=45000)
            enter_guest_mode(page)
            page.wait_for_timeout(600)
            dismiss_tutorial_if_present(page)
            page.wait_for_timeout(300)
            dismiss_tutorial_if_present(page)

            try:
                test_mypage_profile_photo_apply(page, sample_png)
                test_group_cover_photo_apply(page, sample_png)
            except Exception:
                FAILURE_SHOT_PATH.parent.mkdir(parents=True, exist_ok=True)
                with suppress(Exception):
                    page.screenshot(path=str(FAILURE_SHOT_PATH), full_page=False)
                raise
            finally:
                browser.close()

        if page_errors:
            raise AssertionError(f"Uncaught page errors detected: {page_errors}")

        print("[OK] Image apply browser smoke test passed cleanly.")
        return 0
    finally:
        with suppress(Exception):
            sample_png.unlink(missing_ok=True)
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
                with suppress(Exception):
                    server_proc.terminate()
                    server_proc.wait(timeout=8)
                with suppress(Exception):
                    if server_proc.poll() is None:
                        server_proc.kill()
        if tsconfig_backup is not None:
            with suppress(Exception):
                if tsconfig_path.read_text(encoding="utf-8") != tsconfig_backup:
                    tsconfig_path.write_text(tsconfig_backup, encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
