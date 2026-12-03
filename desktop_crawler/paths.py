"""
KomaNavi Crawler Studio — Unified Dev/EXE Path Policy (`desktop_crawler/paths.py`)
===================================================================================
Single source of truth for workspace, scripts, data, logs, secrets, and seed `.env` paths
across both development mode (repo root) and frozen PyInstaller `.exe` mode.
"""

from __future__ import annotations

import os
import shutil
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional

BUNDLE_VERSION = "2026.12.03-v5"
APP_FOLDER_NAME = "KomaNaviCrawler"


def is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False))


def _bundled_root() -> Path:
    if hasattr(sys, "_MEIPASS"):
        return Path(getattr(sys, "_MEIPASS"))
    if is_frozen():
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


def _exe_dir() -> Path:
    if is_frozen():
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class StudioPaths:
    is_frozen_mode: bool
    studio_home: Path
    workspace_root: Path
    scripts_dir: Path
    data_dir: Path
    logs_dir: Path
    reports_dir: Path
    patches_dir: Path
    secrets_file: Path
    settings_file: Path
    dotenv_file: Path
    assets_dir: Path
    seed_env_candidates: tuple[Path, ...]

    def ensure_dirs(self) -> None:
        for d in (
            self.studio_home,
            self.workspace_root,
            self.data_dir,
            self.logs_dir,
            self.reports_dir,
            self.patches_dir,
        ):
            d.mkdir(parents=True, exist_ok=True)


def _sync_bundled_scripts_if_needed(bundled_scripts: Path, target_scripts: Path) -> None:
    stamp_file = target_scripts.parent / ".bundle_version"
    current_stamp = stamp_file.read_text(encoding="utf-8").strip() if stamp_file.exists() else ""
    if target_scripts.exists() and current_stamp == BUNDLE_VERSION:
        return
    if not bundled_scripts.exists():
        return
    target_scripts.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(bundled_scripts, target_scripts, dirs_exist_ok=True)
    stamp_file.write_text(BUNDLE_VERSION, encoding="utf-8")


def _sync_bundled_seed_data_if_needed(bundled_seed_data: Path, target_data_dir: Path) -> None:
    """Copy non-secret bundled reference data (`blocked_univs.json`, etc.) if not yet present."""
    if not bundled_seed_data.exists():
        return
    target_data_dir.mkdir(parents=True, exist_ok=True)
    for src in bundled_seed_data.iterdir():
        if src.is_file():
            dest = target_data_dir / src.name
            if not dest.exists():
                shutil.copy2(src, dest)


def resolve_studio_paths(
    *,
    studio_home_override: Optional[Path] = None,
    force_frozen: Optional[bool] = None,
) -> StudioPaths:
    """Resolve all Studio paths cleanly, honoring `KOMANAVI_STUDIO_HOME` for test isolation."""
    frozen = is_frozen() if force_frozen is None else bool(force_frozen)
    env_home = (os.environ.get("KOMANAVI_STUDIO_HOME") or "").strip()
    custom_home = studio_home_override or (Path(env_home) if env_home else None)

    bundled = _bundled_root()
    exe_parent = _exe_dir()

    if custom_home is not None:
        studio_home = Path(custom_home).resolve()
        workspace_root = studio_home / "workspace"
        scripts_dir = workspace_root / "scripts"
        if frozen:
            _sync_bundled_scripts_if_needed(bundled / "scripts", scripts_dir)
        elif not scripts_dir.exists():
            src_scripts = Path(__file__).resolve().parent.parent / "scripts"
            if src_scripts.exists():
                scripts_dir = src_scripts
        secrets_file = studio_home / "secrets.enc"
        settings_file = studio_home / "studio_settings.json"
        dotenv_file = workspace_root / ".env"
        assets_dir = (bundled / "assets") if frozen else (Path(__file__).resolve().parent / "assets")
        seed_candidates = (
            (
                exe_parent / "studio_seed.env",
                exe_parent / ".env",
                studio_home / "studio_seed.env",
                studio_home / ".env",
                workspace_root / ".env",
            )
            if frozen
            else (
                studio_home / "studio_seed.env",
                studio_home / ".env",
                workspace_root / ".env",
            )
        )
    elif frozen:
        local_app = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
        studio_home = local_app / APP_FOLDER_NAME
        workspace_root = studio_home / "workspace"
        scripts_dir = workspace_root / "scripts"
        _sync_bundled_scripts_if_needed(bundled / "scripts", scripts_dir)
        secrets_file = studio_home / "secrets.enc"
        settings_file = studio_home / "studio_settings.json"
        dotenv_file = workspace_root / ".env"
        assets_dir = bundled / "assets"
        seed_candidates = (
            exe_parent / "studio_seed.env",
            exe_parent / ".env",
            bundled / "studio_seed.env",
            studio_home / "studio_seed.env",
            workspace_root / ".env",
        )
    else:
        repo_root = Path(__file__).resolve().parent.parent
        studio_home = repo_root / "desktop_crawler"
        workspace_root = repo_root
        scripts_dir = repo_root / "scripts"
        secrets_file = studio_home / ".studio_secrets.enc"
        settings_file = studio_home / "studio_settings.json"
        dotenv_file = repo_root / ".env"
        assets_dir = studio_home / "assets"
        seed_candidates = (
            studio_home / "studio_seed.env",
            repo_root / ".env",
            repo_root / ".env.local",
        )

    data_dir = workspace_root / "data"
    logs_dir = workspace_root / "logs"
    reports_dir = data_dir / "studio_reports"
    patches_dir = data_dir / "studio_patches"

    if frozen:
        _sync_bundled_seed_data_if_needed(bundled / "seed_data", data_dir)

    paths = StudioPaths(
        is_frozen_mode=frozen,
        studio_home=studio_home,
        workspace_root=workspace_root,
        scripts_dir=scripts_dir,
        data_dir=data_dir,
        logs_dir=logs_dir,
        reports_dir=reports_dir,
        patches_dir=patches_dir,
        secrets_file=secrets_file,
        settings_file=settings_file,
        dotenv_file=dotenv_file,
        assets_dir=assets_dir,
        seed_env_candidates=seed_candidates,
    )
    paths.ensure_dirs()
    return paths


def ensure_scripts_on_syspath(paths: StudioPaths) -> List[str]:
    """Insert `scripts/` and `scripts/crawlers/` into `sys.path` once."""
    added: List[str] = []
    for p in (paths.scripts_dir, paths.scripts_dir / "crawlers"):
        s = str(p)
        if p.exists() and s not in sys.path:
            sys.path.insert(0, s)
            added.append(s)
    return added
