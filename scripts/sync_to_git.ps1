# KomaNavi v10.0 — 1-Click GitHub Sync (No More ZIP Downloads!)
# Run once from your repo folder to push v10 scripts to GitHub,
# then on ANY other PC just run `git pull`!

$ErrorActionPreference = "Stop"
git add scripts/ .github/
git commit -m "feat: KomaNavi v10.0 Ultimate Suite (5-tab async, Rakutan tagger, live 50-univ dashboard)"
git push origin main
Write-Host "[OK] GitHub 동기화 완료! 이제 다른 PC에서는 'git pull' 1줄만 치면 됩니다." -ForegroundColor Green
