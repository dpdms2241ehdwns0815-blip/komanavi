"""
KomaNavi Crawler Studio — DPAPI Secret Store & Auto-Seed Config (`desktop_crawler/config_store.py`)
===================================================================================================
- Encrypts/decrypts API keys using 64-bit-safe Windows DPAPI (`crypt32.CryptProtectData` /
  `CryptUnprotectData`, CurrentUser scope, zero external dependencies).
- Zero-typing portability on another PC: if `secrets.enc` is missing or undecryptable on a new PC,
  automatically imports keys from `studio_seed.env` / `.env` next to the `.exe` and encrypts them
  immediately into that PC's DPAPI `secrets.enc`!
- Optional `[.env에도 동기화]`: creates `.env.bak` backup first, updates only managed keys, and
  preserves all unrelated lines, comments, and ordering.
"""

from __future__ import annotations

import base64
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
import re
import shutil
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

from desktop_crawler.paths import StudioPaths, resolve_studio_paths

MANAGED_SECRET_KEYS: Tuple[str, ...] = (
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "GEMINI_API_KEY",
    "AI_MODEL_BULK",
    "AI_MODEL_QUALITY",
    "AI_MODEL_PATCH",
    "R2_ACCOUNT_ID",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET_RAW",
    "R2_BUCKET_CATALOG",
    "R2_BUCKET_MEDIA",
    "R2_PUBLIC_MEDIA_URL",
    "R2_PUBLIC_CATALOG_URL",
    "ALERT_WEBHOOK_URL",
    "RESEND_API_KEY",
    "ALERT_EMAIL_TO",
    "RESEND_FROM_EMAIL",
)

REQUIRED_CORE_KEYS: Tuple[str, ...] = (
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "GEMINI_API_KEY",
)

DEFAULT_SETTINGS: Dict[str, Any] = {
    "theme": "dark",
    "academic_year": 2026,
    "default_threshold": 100,
    "workers": 3,
    "crawl_profile": "continue",
    "r2_direct_mode": True,
    "auto_r2_catalog_sync": True,
    "wait_0900_jst": False,
    "prevent_sleep": True,
    "r2_raw_archive": True,
    "diff_hash_upsert": True,
    "auto_skip_jp_ip_when_overseas": True,
    "db_guard_manual_override": False,
    "delete_seed_after_import": False,
}

_SECRET_MASK_PATTERNS: Tuple[Tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bsb_secret_[A-Za-z0-9_\-]{10,}\b"), "[REDACTED_SB_SECRET]"),
    (re.compile(r"\beyJ[A-Za-z0-9_\-]{12,}\.[A-Za-z0-9_\-]{12,}\.[A-Za-z0-9_\-]{8,}\b"), "[REDACTED_JWT]"),
    (re.compile(r"\bre_[0-9A-Za-z_]{16,}\b"), "[REDACTED_RESEND_KEY]"),
    (re.compile(r"\b(?:AIza[0-9A-Za-z_\-]{20,}|AQ\.[0-9A-Za-z_\-.]{20,})\b"), "[REDACTED_GEMINI_KEY]"),
    (re.compile(r"(?i)(Bearer\s+)[A-Za-z0-9_\-.=]{12,}"), r"\1[REDACTED_BEARER]"),
)


class _DATA_BLOB(ctypes.Structure):
    _fields_ = [
        ("cbData", wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_byte)),
    ]


_DPAPI_BOUND = False
_crypt32: Any = None
_kernel32: Any = None


def _bind_dpapi_functions() -> None:
    global _DPAPI_BOUND, _crypt32, _kernel32
    if _DPAPI_BOUND or os.name != "nt":
        return
    _crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
    _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

    _crypt32.CryptProtectData.argtypes = [
        ctypes.POINTER(_DATA_BLOB),
        wintypes.LPCWSTR,
        ctypes.POINTER(_DATA_BLOB),
        ctypes.c_void_p,
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.POINTER(_DATA_BLOB),
    ]
    _crypt32.CryptProtectData.restype = wintypes.BOOL

    _crypt32.CryptUnprotectData.argtypes = [
        ctypes.POINTER(_DATA_BLOB),
        ctypes.POINTER(wintypes.LPWSTR),
        ctypes.POINTER(_DATA_BLOB),
        ctypes.c_void_p,
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.POINTER(_DATA_BLOB),
    ]
    _crypt32.CryptUnprotectData.restype = wintypes.BOOL

    _kernel32.LocalFree.argtypes = [wintypes.HLOCAL]
    _kernel32.LocalFree.restype = wintypes.HLOCAL
    _DPAPI_BOUND = True


def dpapi_encrypt(plaintext: bytes) -> bytes:
    """Encrypt bytes with Windows DPAPI (CurrentUser scope)."""
    if os.name != "nt":
        return base64.b64encode(plaintext)
    _bind_dpapi_functions()
    buf = ctypes.create_string_buffer(plaintext, len(plaintext))
    in_blob = _DATA_BLOB(len(plaintext), ctypes.cast(buf, ctypes.POINTER(ctypes.c_byte)))
    out_blob = _DATA_BLOB()
    # CRYPTPROTECT_UI_FORBIDDEN = 0x01
    ok = _crypt32.CryptProtectData(
        ctypes.byref(in_blob),
        "KomaNaviCrawlerStudio",
        None,
        None,
        None,
        0x01,
        ctypes.byref(out_blob),
    )
    if not ok:
        raise OSError(f"CryptProtectData failed (winerr={ctypes.get_last_error()})")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        if out_blob.pbData:
            _kernel32.LocalFree(out_blob.pbData)


def dpapi_decrypt(ciphertext: bytes) -> bytes:
    """Decrypt Windows DPAPI bytes (raises OSError on mismatch/corrupt data)."""
    if os.name != "nt":
        return base64.b64decode(ciphertext)
    _bind_dpapi_functions()
    buf = ctypes.create_string_buffer(ciphertext, len(ciphertext))
    in_blob = _DATA_BLOB(len(ciphertext), ctypes.cast(buf, ctypes.POINTER(ctypes.c_byte)))
    out_blob = _DATA_BLOB()
    ok = _crypt32.CryptUnprotectData(
        ctypes.byref(in_blob),
        None,
        None,
        None,
        None,
        0x01,
        ctypes.byref(out_blob),
    )
    if not ok:
        raise OSError(f"CryptUnprotectData failed (winerr={ctypes.get_last_error()})")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        if out_blob.pbData:
            _kernel32.LocalFree(out_blob.pbData)


def parse_dotenv_file(path: Path) -> Dict[str, str]:
    """Parse key=value pairs from a `.env` or `studio_seed.env` file safely."""
    out: Dict[str, str] = {}
    if not path.exists():
        return out
    try:
        for raw_line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and v:
                out[k] = v
    except Exception:
        return {}
    return out


def mask_secrets_text(text: str, active_secrets: Optional[Dict[str, str]] = None) -> str:
    """Mask all known API key patterns plus every active loaded secret string."""
    out = str(text or "")
    secret_values: List[str] = []
    if active_secrets:
        for k, v in active_secrets.items():
            if k in ("SUPABASE_URL", "AI_MODEL_BULK", "AI_MODEL_QUALITY", "AI_MODEL_PATCH", "R2_BUCKET_RAW", "R2_BUCKET_CATALOG", "R2_BUCKET_MEDIA", "R2_PUBLIC_MEDIA_URL", "R2_PUBLIC_CATALOG_URL"):
                continue
            sv = str(v or "").strip()
            if len(sv) >= 8:
                secret_values.append(sv)
    for env_k in ("SUPABASE_SERVICE_ROLE_KEY", "GEMINI_API_KEY", "R2_SECRET_ACCESS_KEY", "R2_ACCESS_KEY_ID"):
        sv = (os.environ.get(env_k) or "").strip()
        if len(sv) >= 8:
            secret_values.append(sv)
    for sv in secret_values:
        if sv in out:
            out = out.replace(sv, "[REDACTED_SECRET]")
    for pat, repl in _SECRET_MASK_PATTERNS:
        out = pat.sub(repl, out)
    return out


def sync_secrets_to_dotenv(dotenv_path: Path, updates: Dict[str, str]) -> Path:
    """
    Create `.env.bak` backup and update ONLY specified keys in `dotenv_path`,
    preserving all other lines, comments, and original ordering.
    """
    dotenv_path.parent.mkdir(parents=True, exist_ok=True)
    existing_lines: List[str] = []
    if dotenv_path.exists():
        bak_path = dotenv_path.with_name(dotenv_path.name + ".bak")
        shutil.copy2(dotenv_path, bak_path)
        existing_lines = dotenv_path.read_text(encoding="utf-8", errors="replace").splitlines()

    filtered = {k: str(v).strip() for k, v in updates.items() if k in MANAGED_SECRET_KEYS and str(v).strip()}
    remaining = dict(filtered)
    new_lines: List[str] = []

    for raw in existing_lines:
        stripped = raw.strip()
        if stripped and not stripped.startswith("#") and "=" in stripped:
            key = stripped.split("=", 1)[0].strip()
            if key in remaining:
                new_lines.append(f"{key}={remaining.pop(key)}")
                continue
        new_lines.append(raw)

    if remaining:
        if new_lines and new_lines[-1].strip():
            new_lines.append("")
        for k, v in remaining.items():
            new_lines.append(f"{k}={v}")

    tmp = dotenv_path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
    os.replace(tmp, dotenv_path)
    return dotenv_path


def apply_secrets_to_environ(secrets: Dict[str, str], *, overwrite: bool = True) -> int:
    """
    Propagate loaded DPAPI secrets into current process `os.environ` so in-process modules
    (`ai_router`, `komanavi_v12_self_healer`, `r2_raw_archive`) work identically on clean PCs
    without a workspace `.env` file.
    """
    applied = 0
    for k, v in (secrets or {}).items():
        if k not in MANAGED_SECRET_KEYS:
            continue
        val = str(v or "").strip()
        if not val:
            continue
        if overwrite or not (os.environ.get(k) or "").strip():
            os.environ[k] = val
            applied += 1
    return applied


class ConfigStore:
    """Manages DPAPI-encrypted Studio secrets, zero-typing seed auto-import, and JSON settings."""

    def __init__(self, paths: Optional[StudioPaths] = None) -> None:
        self.paths = paths or resolve_studio_paths()
        self.last_import_source: Optional[str] = None
        self.last_decrypt_failed: bool = False

    def _compute_seed_bundle(self) -> Tuple[Dict[str, str], List[Path], str]:
        merged: Dict[str, str] = {}
        used_sources: List[Path] = []
        hasher = hashlib.sha256()
        for cand in self.paths.seed_env_candidates:
            if not cand.exists():
                continue
            kv = parse_dotenv_file(cand)
            matched = {k: v for k, v in kv.items() if k in MANAGED_SECRET_KEYS and v}
            if matched:
                for k, v in matched.items():
                    merged.setdefault(k, v)
                used_sources.append(cand)
                if cand.name == "studio_seed.env":
                    hasher.update(cand.read_bytes())
        seed_sha = hasher.hexdigest() if any(s.name == "studio_seed.env" for s in used_sources) else ""
        return merged, used_sources, seed_sha

    def save_secrets(self, secrets: Dict[str, str], *, sync_dotenv: bool = False) -> None:
        clean = {k: str(v).strip() for k, v in secrets.items() if k in MANAGED_SECRET_KEYS and str(v).strip()}
        raw_bytes = json.dumps(clean, ensure_ascii=False, sort_keys=True).encode("utf-8")
        enc_bytes = dpapi_encrypt(raw_bytes)
        self.paths.secrets_file.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.paths.secrets_file.with_suffix(f".{os.getpid()}.tmp")
        tmp.write_bytes(enc_bytes)
        os.replace(tmp, self.paths.secrets_file)
        apply_secrets_to_environ(clean, overwrite=True)
        if sync_dotenv:
            sync_secrets_to_dotenv(self.paths.dotenv_file, clean)

    def load_secrets(self, *, auto_bootstrap_seed: bool = True) -> Dict[str, str]:
        """
        Load DPAPI secrets.
        - On missing/undecryptable file (e.g. fresh PC), auto-imports from `studio_seed.env`/`.env`.
        - If a newer/updated `studio_seed.env` is deployed alongside the EXE (SHA-256 changed),
          automatically merges updated keys into DPAPI `secrets.enc` while preserving user edits
          when the seed file has not changed.
        """
        self.last_decrypt_failed = False
        self.last_import_source = None

        loaded: Dict[str, str] = {}
        if self.paths.secrets_file.exists():
            try:
                raw = dpapi_decrypt(self.paths.secrets_file.read_bytes())
                parsed = json.loads(raw.decode("utf-8"))
                if isinstance(parsed, dict):
                    loaded = {k: str(v).strip() for k, v in parsed.items() if k in MANAGED_SECRET_KEYS and str(v).strip()}
            except Exception:
                self.last_decrypt_failed = True

        if loaded:
            if auto_bootstrap_seed:
                seed_kv, used_sources, seed_sha = self._compute_seed_bundle()
                prev_sha = str(self.load_settings().get("last_imported_seed_sha256") or "")
                updated = False
                if seed_sha and seed_sha != prev_sha:
                    # Newer studio_seed.env deployed -> update managed keys seamlessly
                    loaded.update(seed_kv)
                    self.save_secrets(loaded, sync_dotenv=False)
                    self.save_settings({"last_imported_seed_sha256": seed_sha})
                    self.last_import_source = str(used_sources[0])
                    updated = True
                elif seed_kv:
                    # Fill any newly introduced missing keys without overwriting user settings
                    missing_added = False
                    for k, v in seed_kv.items():
                        if k not in loaded:
                            loaded[k] = v
                            missing_added = True
                    if missing_added:
                        self.save_secrets(loaded, sync_dotenv=False)
                        updated = True
                if not updated:
                    apply_secrets_to_environ(loaded, overwrite=True)
            else:
                apply_secrets_to_environ(loaded, overwrite=True)
            return loaded

        if auto_bootstrap_seed:
            seeded = self.bootstrap_secrets_from_seed()
            if seeded:
                return seeded
        return {}

    def bootstrap_secrets_from_seed(self, *, delete_seed_file: Optional[bool] = None) -> Dict[str, str]:
        """Scan seed `.env` candidates next to the EXE/workspace and encrypt into local DPAPI store."""
        merged, used_sources, seed_sha = self._compute_seed_bundle()
        if not merged:
            return {}

        self.save_secrets(merged, sync_dotenv=False)
        if seed_sha:
            self.save_settings({"last_imported_seed_sha256": seed_sha})
        self.last_import_source = str(used_sources[0])
        self.last_decrypt_failed = False

        should_delete = (
            bool(delete_seed_file)
            if delete_seed_file is not None
            else bool(self.load_settings().get("delete_seed_after_import", False))
        )
        if should_delete:
            for src in used_sources:
                if src.name == "studio_seed.env":
                    try:
                        src.unlink()
                    except OSError:
                        pass
        return merged

    def has_required_keys(self, secrets: Optional[Dict[str, str]] = None) -> bool:
        data = secrets if secrets is not None else self.load_secrets()
        return all(bool((data.get(k) or "").strip()) for k in REQUIRED_CORE_KEYS)

    def load_settings(self) -> Dict[str, Any]:
        settings = dict(DEFAULT_SETTINGS)
        if self.paths.settings_file.exists():
            try:
                raw = json.loads(self.paths.settings_file.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    settings.update(raw)
            except Exception:
                pass
        return settings

    def save_settings(self, updates: Dict[str, Any]) -> Dict[str, Any]:
        merged = self.load_settings()
        merged.update(updates)
        self.paths.settings_file.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.paths.settings_file.with_suffix(f".{os.getpid()}.tmp")
        tmp.write_text(json.dumps(merged, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, self.paths.settings_file)
        return merged
