# KomaNavi v6.2 — Ritsumeikan 1-Click Pilot Runner (Windows PowerShell)
# Usage: .\scripts\run_ritsumeikan_pilot.ps1

$ErrorActionPreference = "Stop"

if (-not $env:SUPABASE_URL) {
    $env:SUPABASE_URL = "https://wijigceqrzsejltcdifg.supabase.co"
}
if (-not $env:SUPABASE_SERVICE_ROLE_KEY) {
    Write-Host "[ERROR] SUPABASE_SERVICE_ROLE_KEY 환경변수가 없습니다. 먼저 설정해 주세요." -ForegroundColor Red
    exit 1
}

Write-Host "[1/3] Playwright 설치 확인..." -ForegroundColor Cyan
python -c "import playwright" 2>$null
if ($LASTEXITCODE -ne 0) {
    pip install playwright
    python -m playwright install chromium
}

Write-Host "[2/3] 파서 자체 테스트 실행..." -ForegroundColor Cyan
python scripts\ritsumeikan_playwright_sync.py --self-test

Write-Host "[3/3] 리츠메이칸 3페이지 파일럿 수집 실행 (DB 경량 + Storage 원문 100% gzip)..." -ForegroundColor Cyan
python scripts\ritsumeikan_playwright_sync.py --mode full --year 2026 --max-pages 3 --max-details 15 --delay 1.2
