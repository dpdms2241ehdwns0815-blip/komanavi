"""
KomaNavi Crawler Studio — Windows Job Object & Safe Process Guard (`desktop_crawler/process_guard.py`)
======================================================================================================
- Assigns every spawned crawler subprocess into a Windows Job Object configured with
  `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (0x2000) so orphan Python/Chromium trees never survive crashes.
- All Win32 `ctypes` functions explicitly define `argtypes` and `restype` (`HANDLE`) for 64-bit safety.
- Graceful termination: `terminate()` -> 10s grace wait -> silent `taskkill /PID <pid> /T /F` fallback.
"""

from __future__ import annotations

import ctypes
from ctypes import wintypes
import os
import subprocess
from typing import Any, Optional

CREATE_NO_WINDOW = 0x08000000 if os.name == "nt" else 0
JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000
JobObjectExtendedLimitInformation = 9
PROCESS_SET_QUOTA = 0x0100
PROCESS_TERMINATE = 0x0001


class _IO_COUNTERS(ctypes.Structure):
    _fields_ = [
        ("ReadOperationCount", ctypes.c_uint64),
        ("WriteOperationCount", ctypes.c_uint64),
        ("OtherOperationCount", ctypes.c_uint64),
        ("ReadTransferCount", ctypes.c_uint64),
        ("WriteTransferCount", ctypes.c_uint64),
        ("OtherTransferCount", ctypes.c_uint64),
    ]


class _JOBOBJECT_BASIC_LIMIT_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("PerProcessUserTimeLimit", ctypes.c_int64),
        ("PerJobUserTimeLimit", ctypes.c_int64),
        ("LimitFlags", wintypes.DWORD),
        ("MinimumWorkingSetSize", ctypes.c_size_t),
        ("MaximumWorkingSetSize", ctypes.c_size_t),
        ("ActiveProcessLimit", wintypes.DWORD),
        ("Affinity", ctypes.c_size_t),
        ("PriorityClass", wintypes.DWORD),
        ("SchedulingClass", wintypes.DWORD),
    ]


class _JOBOBJECT_EXTENDED_LIMIT_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("BasicLimitInformation", _JOBOBJECT_BASIC_LIMIT_INFORMATION),
        ("IoInfo", _IO_COUNTERS),
        ("ProcessMemoryLimit", ctypes.c_size_t),
        ("JobMemoryLimit", ctypes.c_size_t),
        ("PeakProcessMemoryUsed", ctypes.c_size_t),
        ("PeakJobMemoryUsed", ctypes.c_size_t),
    ]


_JOB_API_BOUND = False
_kernel32: Any = None


def _bind_job_api() -> None:
    global _JOB_API_BOUND, _kernel32
    if _JOB_API_BOUND or os.name != "nt":
        return
    _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

    _kernel32.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
    _kernel32.CreateJobObjectW.restype = wintypes.HANDLE

    _kernel32.SetInformationJobObject.argtypes = [
        wintypes.HANDLE,
        ctypes.c_int,
        ctypes.c_void_p,
        wintypes.DWORD,
    ]
    _kernel32.SetInformationJobObject.restype = wintypes.BOOL

    _kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    _kernel32.OpenProcess.restype = wintypes.HANDLE

    _kernel32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    _kernel32.AssignProcessToJobObject.restype = wintypes.BOOL

    _kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    _kernel32.CloseHandle.restype = wintypes.BOOL

    _JOB_API_BOUND = True


class WindowsJobGuard:
    """Maintains a single KILL_ON_JOB_CLOSE Job Object for all child crawler workers."""

    def __init__(self) -> None:
        self._handle: Optional[int] = None
        if os.name == "nt":
            try:
                _bind_job_api()
                h = _kernel32.CreateJobObjectW(None, None)
                if h:
                    info = _JOBOBJECT_EXTENDED_LIMIT_INFORMATION()
                    info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                    ok = _kernel32.SetInformationJobObject(
                        wintypes.HANDLE(h),
                        JobObjectExtendedLimitInformation,
                        ctypes.byref(info),
                        ctypes.sizeof(info),
                    )
                    if ok:
                        self._handle = int(h)
                    else:
                        _kernel32.CloseHandle(wintypes.HANDLE(h))
            except Exception:
                self._handle = None

    @property
    def active(self) -> bool:
        return self._handle is not None

    def assign_pid(self, pid: int) -> bool:
        if self._handle is None or os.name != "nt" or pid <= 0:
            return False
        proc_h = _kernel32.OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, False, wintypes.DWORD(pid))
        if not proc_h:
            return False
        try:
            return bool(_kernel32.AssignProcessToJobObject(wintypes.HANDLE(self._handle), wintypes.HANDLE(proc_h)))
        finally:
            _kernel32.CloseHandle(wintypes.HANDLE(proc_h))

    def close(self) -> None:
        if self._handle is not None and os.name == "nt":
            try:
                _kernel32.CloseHandle(wintypes.HANDLE(self._handle))
            finally:
                self._handle = None


def kill_process_tree_silent(pid: int) -> None:
    """Kill a process and all its Chromium/Node descendants silently via `taskkill /T /F`."""
    if pid <= 0:
        return
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/PID", str(pid), "/T", "/F"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=CREATE_NO_WINDOW,
            timeout=10,
            check=False,
        )


def terminate_process_safely(proc: subprocess.Popen[Any], *, grace_seconds: float = 10.0) -> None:
    """Gracefully terminate `proc`, wait up to `grace_seconds`, then force-kill entire process tree."""
    if proc.poll() is not None:
        return
    try:
        proc.terminate()
    except Exception:
        pass
    try:
        proc.wait(timeout=max(0.5, float(grace_seconds)))
        return
    except subprocess.TimeoutExpired:
        pass
    kill_process_tree_silent(proc.pid)
    try:
        proc.kill()
        proc.wait(timeout=3.0)
    except Exception:
        pass
