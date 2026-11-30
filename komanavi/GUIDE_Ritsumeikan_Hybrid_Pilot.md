# KomaNavi v6.1 — 3단 하이브리드 + 리츠메이칸 1개교 실험 가이드

이 가이드는 **DB 용량 70% 절감 + 실라버스 원문 100% 보존 + GitHub Actions 무료 한도 평생 유지** 구조를 리츠메이칸 대학 1개교로 먼저 검증하기 위한 10분 실행 매뉴얼입니다.

## 포함된 파일 (`komanavi_v61_hybrid_pilot.zip`)

| 파일 경로 | 역할 |
| :--- | :--- |
| `supabase/migrations/20261129020000_komanavi_v61_hybrid_storage.sql` | `courses` 테이블에 Storage 경로·해시·필터 태그 컬럼 추가 + `syllabus-raw` 버킷 생성 |
| `scripts/komanavi_hybrid_sync.py` | PC 전수 수집(`--mode full`) + 주간 증분 수집(`--mode incremental`) 실행기 |
| `supabase/functions/course-ai-tips/index.ts` | Storage의 gzip 원문 100%를 읽어 Gemini 4 Neon AI 팁 생성(실시간 URL 폴백 포함) |
| `.github/workflows/weekly_syllabus_sync.yml` | 매주 변경분만 수집하는 GitHub Actions 증분 워크플로 (기본값: `ritsumeikan`) |

## 1단계: 압축 해제 및 DB·Edge Function 반영 (3분)

1. `komanavi_v61_hybrid_pilot.zip` 압축을 풀어 아래 폴더에 덮어씁니다.
   * 대상 경로: `c:\Users\user\.gemini\antigravity\scratch\komanavi\komanavi-v6-pro`
2. Windows PowerShell에서 프로젝트 폴더로 이동한 뒤 마이그레이션과 Edge Function을 배포합니다.

```powershell
cd c:\Users\user\.gemini\antigravity\scratch\komanavi\komanavi-v6-pro

# 1) DB 컬럼 + syllabus-raw Storage 버킷 생성
npx supabase db push

# 2) Storage 원문 조회 Edge Function 재배포
npx supabase functions deploy course-ai-tips --no-verify-jwt
```

> **참고**: `npx supabase db push` 대신 [Supabase SQL Editor](https://supabase.com/dashboard/project/wijigceqrzsejltcdifg/sql/new)에 `20261129020000_komanavi_v61_hybrid_storage.sql` 내용을 그대로 붙여넣고 **Run**을 눌러도 동일하게 적용됩니다.

## 2단계: PC에서 리츠메이칸 1개교 전수 실험 실행 (5분)

PowerShell에 환경변수를 설정하고 자체 테스트 후 리츠메이칸 1개교 전수 수집을 실행합니다.

```powershell
# 1) 환경변수 입력 (본인의 Supabase Service Role Key 입력)
$env:SUPABASE_URL = "https://wijigceqrzsejltcdifg.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "여기에_SERVICE_ROLE_KEY_붙여넣기"

# 2) 로컬 로직 자체 테스트 (압축률·태그 추출·증분 해시 검증)
python scripts\komanavi_hybrid_sync.py --self-test

# 3) 리츠메이칸 1개교 전수 수집 실행 (DB 경량 저장 + Storage 원문 100% gzip 업로드)
python scripts\komanavi_hybrid_sync.py --mode full --univs ritsumeikan --year 2026 --max-pages 150 --delay 1.2
```

## 3단계: 실험 결과 3가지 검수 체크포인트

| 체크 항목 | 확인 위치 | 통과 기준 |
| :--- | :--- | :--- |
| **1. DB 경량 저장** | [Supabase Table Editor](https://supabase.com/dashboard/project/wijigceqrzsejltcdifg/editor) → `courses` | `raw_syllabus_text`가 `NULL`이고, `syllabus_storage_path`와 `structured_tags`가 채워져 있음 |
| **2. Storage 원문 보관** | Supabase Dashboard → **Storage** → `syllabus-raw` | `2026/ritsumeikan/bundle_001.json.gz` 파일이 생성되고 용량이 수백 KB~수 MB 수준 |
| **3. AI 팁 퀄리티** | 앱에서 리츠메이칸 강의 1개 클릭 | 응답에 `"syllabusSource": "storage_gzip"`이 뜨고 일본어 8항목 AI 팁이 고퀄리티로 생성됨 |

## 4단계: GitHub Actions 주간 증분 수집 테스트 (2분)

1. 수정된 파일들을 GitHub에 푸시합니다.

```powershell
git add .
git commit -m "feat: v6.1 3-tier hybrid storage & incremental sync"
git push origin main
```

2. [GitHub Actions 탭](https://github.com/dpdms2241ehdwns0815-blip/komanavi/actions)에서 **KomaNavi Weekly Incremental Syllabus Sync (v6.1 Hybrid)** → **Run workflow** (`univs: ritsumeikan`)를 실행합니다.
3. 로그에 `0 changes detected (... unchanged skipped)`가 뜨고 짧은 시간 안에 끝나면 증분 수집 검증 완료입니다.

## 5단계: 잘 되면 15개교 → 전체 확장 명령어

리츠메이칸 실험이 통과하면, 학기 초(연 2회)에 PC에서 아래 명령어로 15개교 또는 전체 대학을 전수 수집하시면 됩니다.

```powershell
# 주요 15개교 PC 전수 수집
python scripts\komanavi_hybrid_sync.py --mode full --univs ritsumeikan,doshisha,kansai,kwansei,kindai,osaka,kyoto,utokyo,waseda,meiji,hosei,toyo,chuo,aoyama,rikkyo --year 2026 --max-pages 150 --delay 1.2
```
