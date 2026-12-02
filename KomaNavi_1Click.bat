@echo off
cd /d "%~dp0"
if not exist "data" mkdir "data"

:MENU
echo ============================================================================
echo   KomaNavi v13.10 - 1-Click 초고속 런처 (8-Shard 병렬)
echo   * 실행 전 일본 VPN ON + 절전 모드 OFF 확인
echo ============================================================================
echo   [1] 49개교 전체 초고속 풀 크롤링 (8개 창 병렬 / 기본값 - Enter)
echo   [2] 해외차단 5개교만 집중 수집 (waseda, toyo, kyushu, tus, kumamoto)
echo   [3] 49개교 빠른 증분 업데이트 (8개 창 / 바뀐 대학만 갱신)
echo   [4] 상세 관리 메뉴 (DB 현황판 / 재시도 큐 / self-test)
echo   [0] 종료
echo ----------------------------------------------------------------------------
set "C=1"
set /p "C=번호 입력 후 Enter (기본 1): "
if "%C%"=="1" goto RUN_FULL
if "%C%"=="2" goto RUN_5
if "%C%"=="3" goto RUN_INCR
if "%C%"=="4" goto RUN_ADV
if "%C%"=="0" goto END
goto MENU

:RUN_FULL
for /L %%i in (0,1,7) do start "KomaNavi Full %%i/8" /D "%~dp0" cmd /k "chcp 65001 >nul && python -u scripts\komanavi_launcher.py --auto-crawl --year 2026 --shard-index %%i --shard-total 8 --exclude omu --max-univ-seconds 0 --force-full --shard-output data\shard_result_%%i.json"
goto END

:RUN_5
chcp 65001 >nul
python -u scripts\komanavi_launcher.py --auto-crawl --year 2026 --univs waseda,toyo,kyushu,tus,kumamoto --max-univ-seconds 0 --force-full
pause
goto END

:RUN_INCR
for /L %%i in (0,1,7) do start "KomaNavi Incr %%i/8" /D "%~dp0" cmd /k "chcp 65001 >nul && python -u scripts\komanavi_launcher.py --auto-crawl --year 2026 --shard-index %%i --shard-total 8 --exclude omu --max-univ-seconds 0 --preflight-skip --shard-output data\shard_result_%%i.json"
goto END

:RUN_ADV
chcp 65001 >nul
python -u scripts\komanavi_launcher.py
pause
goto END

:END
