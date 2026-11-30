@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================================================
echo   KomaNavi v11.0 - 1-Click Autonomous Launcher
echo ============================================================================

REM 1. Auto-detect Python (python / py -3 / py)
set "PY_CMD="
where python >nul 2>nul
if %errorlevel%==0 (
    set "PY_CMD=python"
) else (
    where py >nul 2>nul
    if %errorlevel%==0 (
        py -3 -c "import sys" >nul 2>nul
        if !errorlevel!==0 (
            set "PY_CMD=py -3"
        ) else (
            set "PY_CMD=py"
        )
    )
)

if "%PY_CMD%"=="" (
    echo [ERROR] Python 3.11+ was not found in PATH. Please install Python first.
    goto :END
)
echo [INFO] Detected Python: %PY_CMD%

REM 2. Safe Git sync (fetch + ff-only pull; continue with local code on conflict/offline)
where git >nul 2>nul
if %errorlevel%==0 (
    echo [GIT] Checking latest updates from origin/main...
    git fetch origin main --quiet
    if !errorlevel!==0 (
        git pull --ff-only origin main
        if !errorlevel!==0 (
            echo [WARN] Fast-forward pull skipped due to local changes or divergence. Continuing with local code...
        ) else (
            echo [GIT] Repository is up to date with origin/main.
        )
    ) else (
        echo [WARN] git fetch failed (offline or remote unreachable). Continuing with local code...
    )
) else (
    echo [WARN] git not found. Continuing with local code...
)

REM 3. Run KomaNavi v11.0 Launcher
echo.
%PY_CMD% scripts\komanavi_launcher.py %*
set "EXIT_CODE=%errorlevel%"
echo.
echo [INFO] Launcher exited with code %EXIT_CODE%.

:END
echo.
pause
endlocal
