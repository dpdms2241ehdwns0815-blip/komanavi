@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul

set "MODE=%~1"
if /i not "%MODE%"=="qa" if /i not "%MODE%"=="release" (
  echo [ERROR] Usage: scripts\build-android-variant.bat [qa^|release]
  exit /b 1
)

for %%I in ("%~dp0..") do set "ROOT_DIR=%%~fI"
cd /d "%ROOT_DIR%"

echo ============================================================================
if /i "%MODE%"=="qa" (
  echo   KomaNavi [QA / 목업 검증 버전] APK 원클릭 빌드
  echo   - Package: jp.komanavi.app.qa  ^|  App Name: コマナビ QA
  echo   - NEXT_PUBLIC_ENABLE_DEMO_SEED=true ^(풍부한 목업 데이터 + 실시간 시뮬레이션^)
) else (
  echo   KomaNavi [Release / 출시 버전] APK 원클릭 빌드
  echo   - Package: jp.komanavi.app     ^|  App Name: コマナビ
  echo   - NEXT_PUBLIC_ENABLE_DEMO_SEED=false ^(가짜 데이터 0개 / 실서비스용^)
)
echo ============================================================================
echo.

:: 1. Node / pnpm check
where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js가 PATH에 없습니다. Node.js를 설치한 뒤 다시 실행해 주세요.
  exit /b 1
)
where npx >nul 2>&1
if errorlevel 1 (
  echo [ERROR] npx를 찾을 수 없습니다.
  exit /b 1
)

if not exist "%ROOT_DIR%\node_modules" (
  echo [1/5] node_modules가 없어 패키지를 설치합니다...
  call pnpm install
  if errorlevel 1 (
    echo [ERROR] pnpm install 실패
    exit /b 1
  )
)

:: 2. Find compatible JDK (prefer JDK 21 or 17 for Gradle 8.10.2)
set "DETECTED_JDK="
for /d %%D in ("%USERPROFILE%\.jdks\jbr-21*" "%USERPROFILE%\.jdks\*21*" "%USERPROFILE%\.jdks\*17*" "%USERPROFILE%\.gradle\jdks\*21*" "%USERPROFILE%\.gradle\jdks\*17*" "C:\Program Files\Eclipse Adoptium\jdk-21*" "C:\Program Files\Eclipse Adoptium\jdk-17*" "C:\Program Files\Java\jdk-21*" "C:\Program Files\Java\jdk-17*" "C:\Program Files\Microsoft\jdk-21*" "C:\Program Files\Microsoft\jdk-17*") do (
  if not defined DETECTED_JDK if exist "%%~fD\bin\java.exe" set "DETECTED_JDK=%%~fD"
)

if not defined DETECTED_JDK if defined JAVA_HOME if exist "%JAVA_HOME%\bin\java.exe" (
  set "DETECTED_JDK=%JAVA_HOME%"
)

if not defined DETECTED_JDK if exist "C:\Program Files\Android\Android Studio\jbr\bin\java.exe" (
  set "DETECTED_JDK=C:\Program Files\Android\Android Studio\jbr"
)

if not defined DETECTED_JDK (
  echo [ERROR] Java JDK ^(17 또는 21^)를 찾지 못했습니다.
  echo         Android Studio SDK Manager 또는 %USERPROFILE%\.jdks 를 확인해 주세요.
  exit /b 1
)

set "JAVA_HOME=%DETECTED_JDK%"
set "PATH=%JAVA_HOME%\bin;%PATH%"
echo [JDK] %JAVA_HOME%

:: 3. Ensure Android SDK + local.properties
if not defined ANDROID_HOME if exist "%LOCALAPPDATA%\Android\Sdk" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if not defined ANDROID_SDK_ROOT if defined ANDROID_HOME set "ANDROID_SDK_ROOT=%ANDROID_HOME%"

if not exist "%ROOT_DIR%\android\local.properties" if defined ANDROID_HOME (
  set "ESC_SDK=%ANDROID_HOME:\=\\%"
  set "ESC_SDK=!ESC_SDK::=\:!"
  > "%ROOT_DIR%\android\local.properties" echo sdk.dir=!ESC_SDK!
  echo [SDK] android\local.properties 자동 생성 완료
)

:: 4. Load the selected environment, build, and verify out/ before Capacitor packaging.
echo.
if /i "%MODE%"=="qa" (
  echo [1/4] QA 환경으로 정적 빌드 및 서버 ID 검증...
  call pnpm build:qa
) else (
  echo [1/4] Release 환경으로 정적 빌드 및 서버 ID / PII 검증...
  call pnpm build:release
)
if errorlevel 1 (
  echo [ERROR] 환경 로드, 정적 빌드 또는 out/ 서버 검증 실패
  exit /b 1
)

echo.
node scripts\mobile-release.mjs strip-build-admin
if errorlevel 1 (
  echo [ERROR] 정적 out/ 내 admin 경로 제거 실패
  exit /b 1
)

node scripts\mobile-release.mjs verify-build-admin
if errorlevel 1 (
  echo [ERROR] 정적 out/에 admin 경로가 남아 있습니다
  exit /b 1
)

echo [2/4] Capacitor Android 동기화 ^(npx cap sync android^)...
call npx cap sync android
if errorlevel 1 (
  echo [ERROR] npx cap sync android 실패
  exit /b 1
)

node scripts\mobile-release.mjs strip-mobile-admin
if errorlevel 1 (
  echo [ERROR] Android 모바일 자산 admin 경로 제거 실패
  exit /b 1
)

node scripts\mobile-release.mjs verify-android-bundle
if errorlevel 1 (
  echo [ERROR] Android 모바일 번들 admin 제외 검증 실패
  exit /b 1
)

:: 5. Build Android APK via Gradle
echo.
echo [3/4] Android Gradle APK 빌드 중...
cd /d "%ROOT_DIR%\android"

set "GRADLE_TASK="
set "APK_SRC="
set "APK_DEST_NAME="

if /i "%MODE%"=="qa" (
  set "GRADLE_TASK=assembleQaDebug"
  set "APK_SRC=%ROOT_DIR%\android\app\build\outputs\apk\qa\debug\app-qa-debug.apk"
  set "APK_DEST_NAME=KomaNavi-QA.apk"
) else (
  if defined KOMANAVI_KEYSTORE_FILE (
    set "GRADLE_TASK=assembleProdRelease"
    set "APK_SRC=%ROOT_DIR%\android\app\build\outputs\apk\prod\release\app-prod-release.apk"
  set "APK_DEST_NAME=KomaNavi-Release.apk"
  ) else (
    echo [INFO] KOMANAVI_KEYSTORE_FILE 미설정 상태이므로 바로 설치 가능한 서명^(debug-signed^) 출시 콘텐츠 APK로 빌드합니다.
    echo        ^(Play Store 업로드용 서명 빌드는 KOMANAVI_KEYSTORE_FILE 환경변수 설정 시 자동 적용^)
    set "GRADLE_TASK=assembleProdDebug"
    set "APK_SRC=%ROOT_DIR%\android\app\build\outputs\apk\prod\debug\app-prod-debug.apk"
    set "APK_DEST_NAME=KomaNavi-Release.apk"
  )
)

call gradlew.bat %GRADLE_TASK% -Dorg.gradle.java.home="%JAVA_HOME%" --no-daemon
if errorlevel 1 (
  echo [ERROR] Gradle 빌드 ^(%GRADLE_TASK%^) 실패
  cd /d "%ROOT_DIR%"
  exit /b 1
)

cd /d "%ROOT_DIR%"
if not exist "%APK_SRC%" (
  echo [ERROR] 빌드된 APK 파일을 찾을 수 없습니다: %APK_SRC%
  exit /b 1
)

set "DESKTOP_APK_DIR=C:\Users\user\Desktop\KomaNavi 명령어"
if not exist "%DESKTOP_APK_DIR%" mkdir "%DESKTOP_APK_DIR%"
copy /y "%APK_SRC%" "%DESKTOP_APK_DIR%\%APK_DEST_NAME%" >nul
if errorlevel 1 (
  echo [ERROR] 바탕화면 폴더로 APK 복사 실패: %DESKTOP_APK_DIR%\%APK_DEST_NAME%
  exit /b 1
)
if not exist "%ROOT_DIR%\dist_apk" mkdir "%ROOT_DIR%\dist_apk"
copy /y "%APK_SRC%" "%ROOT_DIR%\dist_apk\%APK_DEST_NAME%" >nul

echo.
echo [4/4] 빌드 완료!
echo ============================================================================
echo   생성된 APK: %DESKTOP_APK_DIR%\%APK_DEST_NAME%
echo   백업 사본 : %ROOT_DIR%\dist_apk\%APK_DEST_NAME%
echo ============================================================================

:: 6. Optional ADB install if device connected
set "ADB_BIN="
if defined ANDROID_HOME if exist "%ANDROID_HOME%\platform-tools\adb.exe" set "ADB_BIN=%ANDROID_HOME%\platform-tools\adb.exe"
if not defined ADB_BIN where adb >nul 2>&1 && set "ADB_BIN=adb"

if defined ADB_BIN (
  set "HAS_DEVICE="
  for /f "skip=1 tokens=1,2" %%A in ('"%ADB_BIN%" devices 2^>nul') do (
    if "%%B"=="device" set "HAS_DEVICE=1"
  )
  if defined HAS_DEVICE (
    echo.
    set "DO_INST=Y"
    set /p "DO_INST=연결된 Android 기기에 바로 설치할까요? [Y/n] (기본 Y): "
    if /i "!DO_INST!"=="Y" (
      echo 기기에 설치 중...
      "%ADB_BIN%" install -r "%DESKTOP_APK_DIR%\%APK_DEST_NAME%"
      if errorlevel 1 (
        echo [WARN] adb install 실패 ^(서명 충돌 시 기존 같은 패키지 앱 삭제 후 재설치 필요^)
      ) else (
        echo [OK] 기기 설치 완료!
      )
    )
  )
)

exit /b 0
