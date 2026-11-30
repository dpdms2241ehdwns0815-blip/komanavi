@echo off
setlocal EnableExtensions
chcp 65001 > nul
cd /d "%~dp0"

set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"

where python > nul 2>&1
if %errorlevel%==0 (
    set "PY_CMD=python"
    goto :run_launcher
)

where py > nul 2>&1
if %errorlevel%==0 (
    set "PY_CMD=py -3"
    goto :run_launcher
)

echo [ERROR] Python 3 실행 파일을 찾을 수 없습니다. Python 3.11+ 를 설치한 뒤 다시 실행해 주세요.
pause
exit /b 1

:run_launcher
%PY_CMD% "scripts\komanavi_launcher.py" %*
set "EXIT_CODE=%errorlevel%"
echo.
if not "%EXIT_CODE%"=="0" (
    echo [WARN] KomaNavi 런처가 종료 코드 %EXIT_CODE% 으로 종료되었습니다.
    pause
    exit /b %EXIT_CODE%
)
if "%~1"=="" pause
exit /b %EXIT_CODE%
