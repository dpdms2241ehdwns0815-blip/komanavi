"""
KomaNavi Crawler Studio — Windows Sleep Prevention (`desktop_crawler/windows_power.py`)
=======================================================================================
Uses 64-bit-safe `kernel32.SetThreadExecutionState` with explicit `argtypes`/`restype`
and automatic `atexit` restoration so Windows never stays stuck awake after exit/crash.
"""

from __future__ import annotations

import atexit
import ctypes
from ctypes import wintypes
import os
from typing import Any

ES_CONTINUOUS = 0x80000000
ES_SYSTEM_REQUIRED = 0x00000001
ES_KEEP_AWAKE = ES_CONTINUOUS | ES_SYSTEM_REQUIRED

_BOUND = False
_kernel32: Any = None
_ACTIVE = False


def _bind_power_api() -> None:
    global _BOUND, _kernel32
    if _BOUND or os.name != "nt":
        return
    _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    _kernel32.SetThreadExecutionState.argtypes = [wintypes.DWORD]
    _kernel32.SetThreadExecutionState.restype = wintypes.DWORD
    _BOUND = True


def set_prevent_sleep(enable: bool) -> bool:
    """Enable (`0x80000001`) or restore (`0x80000000`) Windows system sleep prevention."""
    global _ACTIVE
    if os.name != "nt":
        _ACTIVE = bool(enable)
        return True
    try:
        _bind_power_api()
        flags = ES_KEEP_AWAKE if enable else ES_CONTINUOUS
        res = _kernel32.SetThreadExecutionState(wintypes.DWORD(flags))
        _ACTIVE = bool(enable) and (res != 0)
        return res != 0
    except Exception:
        return False


def _atexit_restore() -> None:
    if _ACTIVE:
        set_prevent_sleep(False)


atexit.register(_atexit_restore)


class PowerKeepAwakeGuard:
    """Context manager guaranteeing sleep state restoration on normal exit or exception."""

    def __init__(self, enabled: bool = True) -> None:
        self.enabled = bool(enabled)
        self.active = False

    def __enter__(self) -> "PowerKeepAwakeGuard":
        if self.enabled:
            self.active = set_prevent_sleep(True)
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        if self.active:
            set_prevent_sleep(False)
            self.active = False
