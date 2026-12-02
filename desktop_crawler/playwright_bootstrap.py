"""
KomaNavi Crawler Studio — Playwright Browser Bootstrap (`desktop_crawler/playwright_bootstrap.py`)
==================================================================================================
Pins `PLAYWRIGHT_BROWSERS_PATH` (`<exe>/browsers` -> `%LOCALAPPDATA%/KomaNaviCrawler/ms-playwright`)
and installs Chromium silently via Playwright's bundled driver when missing on a fresh Windows PC.
"""

from __future__ import annotations

import os
from pathlib import Path
import subprocess
import sys
from typing import Callable, Optional, Tuple

from desktop_crawler.paths import StudioPaths, is_frozen, resolve_studio_paths
from desktop_crawler.process_guard import CREATE_NO_WINDOW


def resolve_playwright_browsers_path(paths: Optional[StudioPaths] = None) -> Path:
    """Resolve deterministic browser cache directory: bundled `<exe>/browsers` if present, else LOCALAPPDATA."""
    p = paths or resolve_studio_paths()
    if is_frozen():
        exe_browsers = Path(sys.executable).resolve().parent / "browsers"
        if exe_browsers.exists() and any(exe_browsers.glob("chromium*")):
            return exe_browsers
    env_override = (os.environ.get("PLAYWRIGHT_BROWSERS_PATH") or "").strip()
    if env_override and env_override != "0":
        return Path(env_override)
    return p.studio_home / "ms-playwright"


def is_chromium_installed(browsers_dir: Path) -> bool:
    if not browsers_dir.exists():
        return False
    for cand in browsers_dir.glob("chromium*"):
        if cand.is_dir() and any(cand.rglob("chrome.exe" if os.name == "nt" else "chrome")):
            return True
    return False


def ensure_chromium_ready(
    *,
    paths: Optional[StudioPaths] = None,
    on_progress: Optional[Callable[[str], None]] = None,
    install_if_missing: bool = True,
) -> Tuple[bool, Path, str]:
    """
    Pin `PLAYWRIGHT_BROWSERS_PATH` and install Chromium silently via Playwright's embedded driver
    (`compute_driver_executable()`) if missing.
    """
    browsers_dir = resolve_playwright_browsers_path(paths)
    browsers_dir.mkdir(parents=True, exist_ok=True)
    os.environ["PLAYWRIGHT_BROWSERS_PATH"] = str(browsers_dir)

    if is_chromium_installed(browsers_dir):
        return True, browsers_dir, "Chromium이 이미 설치되어 있습니다."
    if not install_if_missing:
        return False, browsers_dir, "Chromium 미설치 상태입니다."

    if on_progress:
        on_progress("Chromium 브라우저를 최초 1회 자동 설치 중입니다...")
    try:
        from playwright._impl._driver import compute_driver_executable

        driver_exec = compute_driver_executable()
        if isinstance(driver_exec, tuple):
            cmd = [str(driver_exec[0]), str(driver_exec[1]), "install", "chromium"]
        else:
            cmd = [str(driver_exec), "install", "chromium"]
        env = dict(os.environ)
        env["PLAYWRIGHT_BROWSERS_PATH"] = str(browsers_dir)
        proc = subprocess.Popen(
            cmd,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=CREATE_NO_WINDOW,
        )
        tail: list[str] = []
        if proc.stdout:
            for line in proc.stdout:
                s = line.strip()
                if s:
                    tail.append(s)
                    if on_progress:
                        on_progress(s[:140])
        proc.wait(timeout=600)
        if proc.returncode == 0 and is_chromium_installed(browsers_dir):
            return True, browsers_dir, "Chromium 설치가 완료되었습니다."
        return False, browsers_dir, f"Chromium 설치 실패 (exit={proc.returncode}): {' | '.join(tail[-3:])}"
    except Exception as exc:
        return False, browsers_dir, f"Chromium 설치 오류: {exc}"
