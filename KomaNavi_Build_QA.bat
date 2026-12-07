@echo off
cd /d "%~dp0"
call "%~dp0scripts\build-android-variant.bat" qa
if errorlevel 1 (
  echo.
  echo [실패] QA APK 빌드 중 오류가 발생했습니다.
  pause
  exit /b 1
)
echo.
pause
