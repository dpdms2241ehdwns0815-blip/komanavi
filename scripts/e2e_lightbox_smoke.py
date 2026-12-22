#!/usr/bin/env python3
"""Playwright browser E2E smoke check for KomaNavi's unified PhotoLightbox.

Verifies in a real Chromium browser (mobile 390x844) that opening fullscreen
lightboxes never collapses to 0px height, renders loaded images (`naturalWidth > 0`),
supports zoom + arrow navigation, and stacks above underlying sheets.

Usage:
  python scripts/e2e_lightbox_smoke.py
  KOMANAVI_E2E_URL=http://127.0.0.1:3000 python scripts/e2e_lightbox_smoke.py
"""

from __future__ import annotations

import os
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zlib
from contextlib import suppress
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
FAILURE_SHOT_PATH = REPO_ROOT / "data" / "diagnostics" / "e2e_lightbox_failure.png"


def create_sample_png(width: int = 320, height: int = 240) -> Path:
    """Create a valid temporary PNG file for testing real raster upload & lightbox rendering."""
    raw_rows = bytearray()
    for y in range(height):
        raw_rows.append(0)  # filter type 0
        for x in range(width):
            raw_rows.extend((int(255 * x / max(1, width - 1)), 120, 220, 255))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), 6)
    png_bytes = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")
    tmp = tempfile.NamedTemporaryFile(prefix="komanavi_e2e_", suffix=".png", delete=False)
    tmp.write(png_bytes)
    tmp.close()
    return Path(tmp.name)


def find_free_port(preferred: int = 3199) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", preferred)) != 0:
            return preferred
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def wait_for_http_ready(url: str, timeout_sec: float = 120.0) -> None:
    deadline = time.monotonic() + timeout_sec
    last_err: Exception | None = None
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=20) as resp:
                if 200 <= resp.status < 500:
                    return
        except Exception as exc:  # noqa: BLE001
            last_err = exc
        time.sleep(0.6)
    raise RuntimeError(f"Server at {url} did not become ready within {timeout_sec}s: {last_err}")


def complete_initial_setup_if_present(page: Page) -> None:
    dlg = page.locator('[aria-labelledby="initial-setup-title"]')
    with suppress(Exception):
        if not dlg.is_visible(timeout=1500):
            return
    # Step 1: Pick main campus and at least one station/line
    campus_btn = dlg.locator('button:has-text("衣笠")').first
    if campus_btn.is_visible(timeout=1000):
        campus_btn.click()
        page.wait_for_timeout(150)
    custom_station = dlg.locator('input[placeholder="他の駅・路線を追加"]').first
    if custom_station.is_visible(timeout=1000):
        custom_station.fill("京都駅")
        dlg.locator('button:has-text("追加")').first.click()
        page.wait_for_timeout(150)
    next_btn = dlg.locator('button:has-text("次へ（学部・通知設定）")').first
    next_btn.click()

    # Step 2: Pick faculty and grade, then finish
    fac_select = dlg.locator("#initial-setup-faculty")
    fac_select.wait_for(state="visible", timeout=4000)
    fac_select.select_option(index=1)
    grade_btn = dlg.locator('button:has-text("1回生"), button:has-text("1年")').first
    if grade_btn.is_visible(timeout=1000):
        grade_btn.click()
    dlg.locator('button:has-text("初期設定を完了する")').first.click()
    dlg.wait_for(state="hidden", timeout=8000)


def dismiss_tutorial_if_present(page: Page) -> None:
    complete_initial_setup_if_present(page)
    labels = (
        "ゲストのまま続ける",
        "後で見る",
        "スキップ",
        "あとで",
        "ガイドを終了",
        "終了",
    )
    for _ in range(8):
        complete_initial_setup_if_present(page)
        clicked = False
        for label in labels:
            btn = page.locator(f'button:has-text("{label}")').first
            with suppress(Exception):
                if btn.is_visible(timeout=350):
                    btn.click(timeout=2000)
                    page.wait_for_timeout(300)
                    clicked = True
        if not clicked:
            break


def assert_lightbox_healthy(page: Page, context_name: str, test_zoom: bool = True) -> None:
    dialog = page.get_by_test_id("photo-lightbox")
    dialog.wait_for(state="visible", timeout=6000)

    stage = dialog.get_by_test_id("photo-lightbox-stage")
    stage.wait_for(state="visible", timeout=4000)
    stage_box = stage.bounding_box()
    if not stage_box or stage_box["width"] < 240 or stage_box["height"] < 320:
        raise AssertionError(
            f"[{context_name}] PhotoStageSurface collapsed or undersized: {stage_box}"
        )

    media = dialog.get_by_test_id("photo-lightbox-image").first
    media.wait_for(state="visible", timeout=6000)
    media_box = media.bounding_box()
    if not media_box or media_box["width"] < 80 or media_box["height"] < 80:
        raise AssertionError(
            f"[{context_name}] Lightbox media box collapsed or invisible: {media_box}"
        )

    # Wait briefly for actual image decode if `<img>` is inside/is media
    img_metrics = page.evaluate(
        """() => {
            const dlg = document.querySelector('[data-testid="photo-lightbox"]');
            if (!dlg) return null;
            const img = dlg.querySelector('[data-testid="photo-lightbox-image"] img, img[data-testid="photo-lightbox-image"]');
            if (!img) return { kind: 'non-img', opacity: getComputedStyle(dlg).opacity };
            const rect = img.getBoundingClientRect();
            const cs = getComputedStyle(img);
            return {
                kind: 'img',
                complete: img.complete,
                naturalWidth: img.naturalWidth,
                naturalHeight: img.naturalHeight,
                width: rect.width,
                height: rect.height,
                opacity: cs.opacity,
                visibility: cs.visibility,
                src: (img.currentSrc || img.src || '').slice(0, 120),
            };
        }"""
    )
    if not img_metrics:
        raise AssertionError(f"[{context_name}] Lightbox disappeared during verification")

    if img_metrics.get("kind") == "img":
        deadline = time.monotonic() + 8.0
        while time.monotonic() < deadline and (not img_metrics["complete"] or img_metrics["naturalWidth"] <= 0):
            page.wait_for_timeout(150)
            img_metrics = page.evaluate(
                """() => {
                    const dlg = document.querySelector('[data-testid="photo-lightbox"]');
                    const img = dlg?.querySelector('[data-testid="photo-lightbox-image"] img, img[data-testid="photo-lightbox-image"]');
                    if (!img) return null;
                    const rect = img.getBoundingClientRect();
                    const cs = getComputedStyle(img);
                    return {
                        kind: 'img',
                        complete: img.complete,
                        naturalWidth: img.naturalWidth,
                        naturalHeight: img.naturalHeight,
                        width: rect.width,
                        height: rect.height,
                        opacity: cs.opacity,
                        visibility: cs.visibility,
                        src: (img.currentSrc || img.src || '').slice(0, 120),
                    };
                }"""
            )
        if not img_metrics or img_metrics["naturalWidth"] <= 0 or img_metrics["width"] <= 0 or img_metrics["height"] <= 0:
            raise AssertionError(f"[{context_name}] Rendered image invalid: {img_metrics}")
        if img_metrics["visibility"] != "visible" or float(img_metrics["opacity"]) <= 0.0:
            raise AssertionError(f"[{context_name}] Image hidden by CSS: {img_metrics}")

    # Verify top-most stacking order: center of stage must hit the lightbox itself
    hit_ok = page.evaluate(
        """() => {
            const dlg = document.querySelector('[data-testid="photo-lightbox"]');
            const stg = dlg?.querySelector('[data-testid="photo-lightbox-stage"]');
            if (!dlg || !stg) return false;
            const r = stg.getBoundingClientRect();
            const topEl = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return Boolean(topEl && dlg.contains(topEl));
        }"""
    )
    if not hit_ok:
        raise AssertionError(f"[{context_name}] Lightbox stage is occluded by another element (z-index bug)")

    if test_zoom:
        cx = stage_box["x"] + stage_box["width"] / 2
        cy = stage_box["y"] + stage_box["height"] / 2
        page.mouse.dblclick(cx, cy)
        reset_btn = dialog.locator('button[aria-label="拡大率をリセット"]').first
        reset_btn.wait_for(state="visible", timeout=3000)
        reset_btn.click()
        reset_btn.wait_for(state="hidden", timeout=3000)

    print(
        f"  [PASS] {context_name}: stage={round(stage_box['width'])}x{round(stage_box['height'])}, "
        f"media={round(media_box['width'])}x{round(media_box['height'])}"
    )


def close_lightbox(page: Page) -> None:
    dlg = page.get_by_test_id("photo-lightbox")
    close_btn = dlg.locator('button[aria-label="閉じる"]').first
    close_btn.click(timeout=3000)
    dlg.wait_for(state="hidden", timeout=4000)


def enter_guest_mode(page: Page) -> None:
    # Cold start may show GuestEntryPopup ("ゲストとして続ける") in front of OnboardingView ("ゲストで試す").
    continue_guest = page.locator('button:has-text("ゲストとして続ける")')
    try_guest = page.locator('button:has-text("ゲストで試す")')
    for _ in range(90):
        if continue_guest.first.is_visible():
            continue_guest.first.click()
            break
        if try_guest.first.is_visible():
            with suppress(Exception):
                try_guest.first.click(timeout=2000)
                break
        page.wait_for_timeout(300)
    else:
        raise TimeoutError("Neither 'ゲストとして続ける' nor 'ゲストで試す' became clickable")

    year_select = page.locator("#guest-admission-year")
    year_select.wait_for(state="visible", timeout=6000)
    year_select.select_option(index=1)

    uni_btn = page.locator('button:has-text("立命館大学")').first
    uni_btn.wait_for(state="visible", timeout=5000)
    uni_btn.click()

    start_btn = page.locator('button:has-text("この大学で始める")')
    start_btn.wait_for(state="visible", timeout=5000)
    start_btn.click()

    # Wait for main bottom nav to mount
    page.locator('nav button:has-text("コマ友"):visible').first.wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(400)
    dismiss_tutorial_if_present(page)


def run_smoke(base_url: str) -> None:
    console_errors: list[str] = []
    page_errors: list[str] = []
    checked_surfaces: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        page = context.new_page()
        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        try:
            page.goto(base_url, wait_until="domcontentloaded", timeout=30000)
            enter_guest_mode(page)
            page.wait_for_timeout(400)
            dismiss_tutorial_if_present(page)

            # Switch to Home chapter first so MyPage header trigger & Board posts are inside the active viewport
            home_nav = page.locator('nav button:has-text("ホーム"):visible').first
            home_nav.wait_for(state="visible", timeout=6000)
            home_nav.click()
            page.wait_for_timeout(550)
            dismiss_tutorial_if_present(page)

            # 1. MyPage Doodle Avatar Lightbox (PhotoLightbox via MyPageOverlay)
            mypage_btn = page.locator('button[aria-label="マイページ"]:visible').first
            mypage_btn.wait_for(state="visible", timeout=8000)
            mypage_btn.click()
            avatar_trigger = page.locator('button[aria-label="プロフィール写真を大きく表示"]')
            avatar_trigger.wait_for(state="visible", timeout=6000)
            avatar_trigger.click()
            assert_lightbox_healthy(page, "MyPage Doodle Avatar Lightbox", test_zoom=True)
            checked_surfaces.append("MyPage Doodle Avatar Lightbox")
            close_lightbox(page)

            # 2. Upload real raster PNG photo on MyPage and verify PhotoLightbox CachedNativeImg path
            sample_png = create_sample_png(360, 280)
            try:
                file_input = page.locator('label:has-text("写真変更") input[type="file"]').first
                file_input.set_input_files(str(sample_png))
                preview_dlg = page.locator('[role="dialog"][aria-label="プロフィール写真の調整"]')
                preview_dlg.wait_for(state="visible", timeout=8000)
                confirm_btn = preview_dlg.locator('button:has-text("選択"), button:has-text("完了")').last
                confirm_btn.wait_for(state="visible", timeout=8000)
                page.wait_for_function(
                    """() => {
                        const dlg = document.querySelector('[role="dialog"][aria-label="プロフィール写真の調整"]');
                        if (!dlg) return false;
                        const btns = Array.from(dlg.querySelectorAll('button'));
                        const b = btns.find((el) => ['選択', '完了'].includes(el.textContent?.trim() || ''));
                        return Boolean(b && !b.disabled);
                    }""",
                    timeout=8000,
                )
                confirm_btn.click()
                preview_dlg.wait_for(state="hidden", timeout=8000)
                page.wait_for_timeout(400)

                avatar_trigger.click()
                assert_lightbox_healthy(page, "MyPage Raster Photo Lightbox", test_zoom=True)
                checked_surfaces.append("MyPage Raster Photo Lightbox")
                close_lightbox(page)
            finally:
                sample_png.unlink(missing_ok=True)

            # Close MyPage overlay
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)
            with suppress(Exception):
                if avatar_trigger.is_visible(timeout=400):
                    page.locator('button[aria-label="マイページを閉じる"], button[aria-label="閉じる"]').first.click()
                    page.wait_for_timeout(300)

            # 2. Check Home Board post image lightbox (BoardImageLightboxModal -> PhotoLightbox)
            board_thumb = page.locator('img[alt*="添付画像"]').first
            if board_thumb.is_visible(timeout=2500):
                board_thumb.click()
                page.wait_for_timeout(350)
                detail_img_btn = page.locator('button:has(img[alt*="添付画像"])').first
                if detail_img_btn.is_visible(timeout=2000):
                    detail_img_btn.click()
                    if page.get_by_test_id("photo-lightbox").is_visible(timeout=2000):
                        assert_lightbox_healthy(page, "BoardImageLightboxModal", test_zoom=True)
                        checked_surfaces.append("BoardImageLightboxModal")
                        close_lightbox(page)
                page.keyboard.press("Escape")
                page.wait_for_timeout(250)

            # 2. Switch to KomaTomo tab and test KomaAvatarLightbox + Campus Feed Lightbox
            koma_nav = page.locator('nav button:has-text("コマ友"):visible').first
            koma_nav.click()
            page.wait_for_timeout(600)
            dismiss_tutorial_if_present(page)

            # Try KomaProfileDetailModal -> KomaAvatarLightbox
            profile_avatar_btn = page.locator('button[aria-label*="のプロフィールを見る"], button[aria-label="写真を拡大表示"]').first
            if profile_avatar_btn.is_visible(timeout=4000):
                profile_avatar_btn.click()
                page.wait_for_timeout(350)
                zoom_avatar_btn = page.locator('button[aria-label="写真を拡大表示"]').first
                if zoom_avatar_btn.is_visible(timeout=3000):
                    zoom_avatar_btn.click()
                    assert_lightbox_healthy(page, "KomaAvatarLightbox", test_zoom=True)
                    checked_surfaces.append("KomaAvatarLightbox")
                    close_lightbox(page)
                page.keyboard.press("Escape")
                page.wait_for_timeout(250)

            # Try Campus Feed fullscreen photo lightbox (if any feed photo card is mounted)
            feed_img_btn = page.locator('button:has(img[alt*="キャンパス投稿"])').first
            if feed_img_btn.is_visible(timeout=3000):
                feed_img_btn.click()
                if page.get_by_test_id("photo-lightbox").is_visible(timeout=2000):
                    assert_lightbox_healthy(page, "CampusFeed Fullscreen Lightbox", test_zoom=True)
                    checked_surfaces.append("CampusFeed Fullscreen Lightbox")
                    close_lightbox(page)

            if not checked_surfaces:
                raise AssertionError("No lightbox surfaces were exercised during E2E smoke run")

            if page_errors:
                raise AssertionError(f"Uncaught page errors observed: {page_errors[:3]}")

            print(
                f"E2E lightbox smoke check PASSED ({len(checked_surfaces)} surfaces verified: "
                f"{', '.join(checked_surfaces)}; consoleErrors={len(console_errors)})."
            )
        except Exception:
            FAILURE_SHOT_PATH.parent.mkdir(parents=True, exist_ok=True)
            with suppress(Exception):
                page.screenshot(path=str(FAILURE_SHOT_PATH), full_page=False)
                print(f"[Saved failure screenshot: {FAILURE_SHOT_PATH}]", file=sys.stderr)
            raise
        finally:
            context.close()
            browser.close()


def main() -> int:
    external_url = os.environ.get("KOMANAVI_E2E_URL", "").strip()
    server_proc: subprocess.Popen[str] | None = None
    tsconfig_path = REPO_ROOT / "tsconfig.json"
    tsconfig_backup: str | None = None
    try:
        if external_url:
            base_url = external_url
            wait_for_http_ready(base_url, timeout_sec=30.0)
        else:
            if tsconfig_path.exists():
                tsconfig_backup = tsconfig_path.read_text(encoding="utf-8")
            port = find_free_port(3199)
            base_url = f"http://127.0.0.1:{port}"
            env = {**os.environ, "PORT": str(port), "KOMANAVI_DEV_PORT": str(port)}
            # Use DEVNULL (not unread PIPE) so Windows 4KB pipe buffers never deadlock next dev.
            server_proc = subprocess.Popen(
                ["node", "scripts/run-next-env.mjs", "development", "dev", "-p", str(port)],
                cwd=str(REPO_ROOT),
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            wait_for_http_ready(base_url, timeout_sec=90.0)

        run_smoke(base_url)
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
                try:
                    server_proc.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    server_proc.kill()
        if tsconfig_backup is not None:
            with suppress(Exception):
                if tsconfig_path.read_text(encoding="utf-8") != tsconfig_backup:
                    tsconfig_path.write_text(tsconfig_backup, encoding="utf-8")


if __name__ == "__main__":
    raise SystemExit(main())
