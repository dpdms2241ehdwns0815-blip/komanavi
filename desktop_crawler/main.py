#!/usr/bin/env python3
"""
KomaNavi Crawler Studio — Main Entrypoint (`desktop_crawler/main.py`)
=====================================================================
Strict startup order:
  1. `--worker <script.py> [args...]` dispatch FIRST (before single-instance mutex, DPI, or GUI!)
  2. `--selftest-boot` headless bootstrap verification
  3. Windows single-instance mutex (`Local\\KomaNaviCrawlerStudio`) + DPI awareness
  4. Zero-typing DPAPI seed auto-import + Playwright browser bootstrap + CustomTkinter GUI
"""

from __future__ import annotations

import ctypes
from ctypes import wintypes
import os
from pathlib import Path
import runpy
import sys
from typing import List, Optional

# Ensure repo root is importable when invoked as `python desktop_crawler/main.py`
_THIS_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _THIS_DIR.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))


def _ensure_safe_stdio() -> None:
    """Guard None stdout/stderr under `--noconsole` and enforce UTF-8 on redirected streams."""
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    elif hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")
    elif hasattr(sys.stderr, "reconfigure"):
        try:
            sys.stderr.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def _dispatch_worker(argv: List[str]) -> int:
    """
    Execute a child crawler script in-process under `--worker` without acquiring the GUI mutex.
    Works identically in both Python dev mode and PyInstaller frozen `.exe` mode!
    """
    from desktop_crawler.config_store import ConfigStore, apply_secrets_to_environ
    from desktop_crawler.paths import ensure_scripts_on_syspath, resolve_studio_paths
    from desktop_crawler.playwright_bootstrap import resolve_playwright_browsers_path

    if len(argv) < 2:
        sys.stderr.write("Usage: KomaNaviCrawler --worker <script_path> [script_args...]\n")
        return 2

    target_raw = argv[1]
    script_args = argv[2:]
    paths = resolve_studio_paths()
    ensure_scripts_on_syspath(paths)

    # Ensure Playwright browser path and DPAPI/seed secrets are available even if `--worker` is called standalone
    if not (os.environ.get("PLAYWRIGHT_BROWSERS_PATH") or "").strip():
        os.environ["PLAYWRIGHT_BROWSERS_PATH"] = str(resolve_playwright_browsers_path(paths))
    if not (os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY")):
        try:
            loaded = ConfigStore(paths).load_secrets(auto_bootstrap_seed=True)
            apply_secrets_to_environ(loaded, overwrite=False)
        except Exception:
            pass

    target_path = Path(target_raw)
    if not target_path.is_absolute():
        for cand in (
            paths.workspace_root / target_path,
            paths.scripts_dir / target_path.name,
            paths.scripts_dir / "crawlers" / target_path.name,
        ):
            if cand.exists():
                target_path = cand
                break

    if not target_path.exists():
        sys.stderr.write(f"[WORKER_ERROR] Target script not found: {target_path}\n")
        return 2

    os.chdir(str(paths.workspace_root))
    target_parent = str(target_path.resolve().parent)
    if target_parent not in sys.path:
        sys.path.insert(0, target_parent)

    old_argv = sys.argv
    sys.argv = [str(target_path), *script_args]
    try:
        runpy.run_path(str(target_path), run_name="__main__")
        return 0
    except SystemExit as exc:
        code = exc.code
        return int(code) if isinstance(code, int) else (0 if code is None else 1)
    except Exception:
        # CRITICAL in PyInstaller `--windowed` mode: catch unhandled exceptions so the bootloader
        # never blocks invisibly on a hidden GUI exception dialog until watchdog timeout!
        import traceback

        traceback.print_exc(file=sys.stderr)
        try:
            sys.stderr.flush()
            sys.stdout.flush()
        except Exception:
            pass
        return 1
    finally:
        sys.argv = old_argv


def _acquire_single_instance_mutex() -> Optional[int]:
    """Acquire `Local\\KomaNaviCrawlerStudio` mutex (64-bit safe ctypes); returns None if already running."""
    if os.name != "nt":
        return 1
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR]
    kernel32.CreateMutexW.restype = wintypes.HANDLE
    handle = kernel32.CreateMutexW(None, False, "Local\\KomaNaviCrawlerStudio")
    err = ctypes.get_last_error()
    # ERROR_ALREADY_EXISTS = 183
    if not handle or err == 183:
        return None
    return int(handle)


def _enable_dpi_awareness() -> None:
    if os.name != "nt":
        return
    try:
        shcore = ctypes.WinDLL("shcore", use_last_error=True)
        shcore.SetProcessDpiAwareness.argtypes = [ctypes.c_int]
        shcore.SetProcessDpiAwareness.restype = ctypes.c_long
        shcore.SetProcessDpiAwareness(1)
    except Exception:
        pass


def _run_selftest_boot() -> int:
    """Headless boot verification for CI / PyInstaller `.exe --selftest-boot` checks."""
    from desktop_crawler.config_store import ConfigStore
    from desktop_crawler.paths import ensure_scripts_on_syspath, resolve_studio_paths
    from desktop_crawler.playwright_bootstrap import resolve_playwright_browsers_path
    import desktop_crawler.ui.app_window as _ui_app  # noqa: F401
    import desktop_crawler.ui.dashboard_tab as _ui_dash  # noqa: F401
    import desktop_crawler.ui.db_ops_tab as _ui_dbops  # noqa: F401
    import desktop_crawler.ui.error_report_tab as _ui_err  # noqa: F401
    import desktop_crawler.ui.monitor_tab as _ui_mon  # noqa: F401
    import desktop_crawler.ui.settings_modal as _ui_set  # noqa: F401
    import desktop_crawler.ui.summary_modal as _ui_sum  # noqa: F401
    import desktop_crawler.ui.theme as _ui_theme  # noqa: F401

    paths = resolve_studio_paths()
    ensure_scripts_on_syspath(paths)
    store = ConfigStore(paths)
    _ = store.load_settings()
    _ = store.load_secrets(auto_bootstrap_seed=True)
    browsers = resolve_playwright_browsers_path(paths)
    assert paths.workspace_root.exists() and paths.data_dir.exists()
    print(
        f"[SELFTEST-BOOT OK] home={paths.studio_home} workspace={paths.workspace_root} "
        f"browsers={browsers} frozen={paths.is_frozen_mode}"
    )
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    _ensure_safe_stdio()
    args = list(sys.argv[1:] if argv is None else argv)

    # Static hint for PyInstaller dependency analysis (never executed unless frozen)
    if False:  # pragma: no cover
        import desktop_crawler._frozen_imports  # noqa: F401

    # 1. CRITICAL: `--worker` MUST branch BEFORE mutex, DPI, or GUI initialization!
    if args and args[0] == "--worker":
        return _dispatch_worker(args)

    # 2. Headless boot verification
    if "--selftest-boot" in args:
        return _run_selftest_boot()

    # 3. Single-instance mutex & DPI awareness
    mutex_handle = _acquire_single_instance_mutex()
    if mutex_handle is None:
        if os.name == "nt":
            try:
                user32 = ctypes.WinDLL("user32", use_last_error=True)
                user32.MessageBoxW.argtypes = [wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.UINT]
                user32.MessageBoxW.restype = ctypes.c_int
                user32.MessageBoxW(None, "KomaNavi Crawler Studio가 이미 실행 중입니다.", "KomaNavi Crawler Studio", 0x40)
            except Exception:
                pass
        return 0

    _enable_dpi_awareness()

    # 4. Launch CustomTkinter GUI (implemented in Phase D3)
    from desktop_crawler.config_store import ConfigStore, apply_secrets_to_environ
    from desktop_crawler.paths import ensure_scripts_on_syspath, resolve_studio_paths
    from desktop_crawler.playwright_bootstrap import resolve_playwright_browsers_path

    paths = resolve_studio_paths()
    ensure_scripts_on_syspath(paths)
    os.environ["PLAYWRIGHT_BROWSERS_PATH"] = str(resolve_playwright_browsers_path(paths))
    store = ConfigStore(paths)
    loaded_secrets = store.load_secrets(auto_bootstrap_seed=True)
    apply_secrets_to_environ(loaded_secrets, overwrite=True)

    try:
        from desktop_crawler.ui.app_window import launch_studio_app
    except ImportError:
        print("[INFO] Studio GUI module (`desktop_crawler.ui.app_window`) will be initialized in Phase D3.")
        return 0

    launch_studio_app(paths=paths, config_store=store)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
