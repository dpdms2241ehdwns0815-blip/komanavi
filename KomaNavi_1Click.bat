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

REM 3. Run KomaNavi v13.10 Launcher (CLI pass-through OR 1-Click Menu)
echo.
if not "%~1"=="" (
    %PY_CMD% -u scripts\komanavi_launcher.py %*
    set "EXIT_CODE=%errorlevel%"
    goto :DONE_MSG
)

:MENU
echo ============================================================================
echo   KomaNavi v13.10 - 1-Click Parallel Launcher Menu
echo ============================================================================
echo   [1] 49개교 4-Shard 초고속 병렬 풀 크롤링 (로컬 무제한, 4개 창 자동 동시 실행)
echo   [2] 해외차단 5개교(waseda,toyo,kyushu,tus,kumamoto)만 집중 수집
echo   [3] 상세 관리 메뉴 (상태판 / 재시도 큐 / v8 정제 / self-test)
echo   [0] 종료
echo ----------------------------------------------------------------------------
set /p "MENU_CHOICE=메뉴 번호를 선택하세요 [0-3]: "

if "%MENU_CHOICE%"=="1" (
    echo.
    echo [START] 4-Shard 병렬 풀 크롤링 4개 창을 동시에 시작합니다... (각 창은 대학별 100건 청크 실시간 적재)
    start "KomaNavi Shard 0/4" /D "%~dp0" cmd /k "%PY_CMD% -u scripts\komanavi_launcher.py --auto-crawl --shard-index 0 --shard-total 4 --exclude tsukuba --max-univ-seconds 0 --force-full --shard-output data\shard_result_0.json"
    start "KomaNavi Shard 1/4" /D "%~dp0" cmd /k "%PY_CMD% -u scripts\komanavi_launcher.py --auto-crawl --shard-index 1 --shard-total 4 --exclude tsukuba --max-univ-seconds 0 --force-full --shard-output data\shard_result_1.json"
    start "KomaNavi Shard 2/4" /D "%~dp0" cmd /k "%PY_CMD% -u scripts\komanavi_launcher.py --auto-crawl --shard-index 2 --shard-total 4 --exclude tsukuba --max-univ-seconds 0 --force-full --shard-output data\shard_result_2.json"
    start "KomaNavi Shard 3/4" /D "%~dp0" cmd /k "%PY_CMD% -u scripts\komanavi_launcher.py --auto-crawl --shard-index 3 --shard-total 4 --exclude tsukuba --max-univ-seconds 0 --force-full --shard-output data\shard_result_3.json"
    set "EXIT_CODE=0"
    goto :DONE_MSG
)

if "%MENU_CHOICE%"=="2" (
    echo.
    echo [START] 해외차단 5개교 집중 수집 시작 (waseda, toyo, kyushu, tus, kumamoto)...
    %PY_CMD% -u scripts\komanavi_launcher.py --auto-crawl --univs waseda,toyo,kyushu,tus,kumamoto --max-univ-seconds 0 --force-full
    set "EXIT_CODE=%errorlevel%"
    goto :DONE_MSG
)

if "%MENU_CHOICE%"=="3" (
    %PY_CMD% -u scripts\komanavi_launcher.py
    set "EXIT_CODE=%errorlevel%"
    goto :DONE_MSG
)

if "%MENU_CHOICE%"=="0" (
    set "EXIT_CODE=0"
    goto :END
)

echo 올바른 번호(0-3)를 입력해 주세요.
echo.
goto :MENU

:DONE_MSG
echo.
echo [INFO] Launcher exited with code %EXIT_CODE%.

:END
echo.
pause
endlocal
