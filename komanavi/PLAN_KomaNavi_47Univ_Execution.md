# KomaNavi 50개 대학(자동 47개교) 3단 하이브리드 실행 순서 계획서

이 문서는 방금 리츠메이칸 1개교에서 검증 완료된 **3단 하이브리드(DB 경량 + Storage 100% 원문 gzip + 온디맨드 AI 캐시)** 구조를 **리츠메이칸 전수 → 주요 15개교 → 전체 47개교**까지 무료 계정 1개로 완주하기 위한 단계별 실행 매뉴얼입니다.

## 전체 아키텍처 및 목표 요약

| 구분 | 구성 | 무료 한도 대비 예상치 |
| :--- | :--- | :--- |
| **대상 대학** | 전체 50개교 중 **47개교(94%) 자동 수집** + 3개교(게이오·오사카공립·도카이) BYOD | 자동 47개교 = A(17) + B(29) + C(쓰쿠바 1) |
| **Layer 1 (Supabase DB)** | 과목명·교수·요일/교시·강의실·구조화 태그 (`raw_syllabus_text = NULL`) | 약 200~360 MB / **500 MB 무료** |
| **Layer 2 (Supabase Storage)** | 100% 원문 전체(2,200~5,000자)를 500개 단위 `.json.gz` 압축 (실측 91.5% 압축) | 약 150~300 MB / **1 GB 무료** |
| **Layer 3 (AI 팁 캐시)** | 학생이 클릭한 강의만 Edge Function이 Storage 원문을 읽어 Gemini 4 Neon 생성 | 클릭된 강의만 1회 과금 후 영구 무료 |
| **실행 주기** | 학기 초(3월·9월) PC 전수 수집 + 매주 GitHub Actions 증분(`--mode incremental`) | GitHub Private **월 2,000분** 내 평생 무료 |

## 0단계: 통합 실행 키트 적용 (1분)

Google Drive에서 **`komanavi_v65_all47_execution_kit.zip`**을 다운로드한 뒤 PowerShell에 아래를 실행해 프로젝트 폴더에 압축을 풉니다.

```powershell
cd c:\Users\user\.gemini\antigravity\scratch\komanavi\komanavi-v6-pro
Expand-Archive -Path "$env:USERPROFILE\Downloads\komanavi_v65_all47_execution_kit.zip" -DestinationPath "." -Force

# 환경변수 설정 (이 창에서 유지)
$env:SUPABASE_URL = "https://wijigceqrzsejltcdifg.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndpamlnY2VxcnpzZWpsdGNkaWZnIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5NTg5MzcxNywiZXhwIjoyMTExNDY5NzE3fQ.WyUS1nXZ4J5C2NF6l2zeD0Or-H1Ea3g2Y6Jzvgq7yFI"
```

## 1단계: 리츠메이칸 41개 전 학부 전수 수집 (가장 먼저 실행)

직접 사용하실 리츠메이칸부터 완전히 채웁니다. PC를 켜두고 주무실 때는 **옵션 B(원문 100% 완전 전수)**, 빠르게 목록부터 확인하려면 **옵션 A(5~10분)**를 실행하세요.

```powershell
# [옵션 A] 41개 전 학부 목록부터 빠르게 전수 확보 (약 5~10분)
python scripts\ritsumeikan_playwright_sync.py --mode full --year 2026 --max-faculties 0 --weekdays ALL --max-pages 50 --no-details --delay 1.0

# [옵션 B] 41개 전 학부 + 강의별 100% 원문·강의실까지 완전 전수 (밤새 실행 권장)
python scripts\ritsumeikan_playwright_sync.py --mode full --year 2026 --max-faculties 0 --weekdays ALL --max-pages 50 --max-details 20000 --delay 1.0
```

**완료 체크**: [Supabase Table Editor](https://supabase.com/dashboard/project/wijigceqrzsejltcdifg/editor)에서 `university_id = 'ritsumeikan'` 강의 수 확인 + Storage `syllabus-raw/2026/ritsumeikan/` 번들 파일 확인.

## 2단계: GitHub Actions 주간 증분 수집 연결 (2분)

리츠메이칸 전수 수집이 끝나면 변경 사항을 GitHub에 푸시하고, 증분 모드가 기존 강의를 건너뛰는지 1회 검증합니다.

```powershell
git add .
git commit -m "feat: v6.5 3-tier hybrid + 47-univ execution kit"
git push origin main
```

1. [GitHub Actions 탭](https://github.com/dpdms2241ehdwns0815-blip/komanavi/actions) → **KomaNavi Weekly Incremental Syllabus Sync** → **Run workflow** (`univs: ritsumeikan`).
2. 로그에서 기존 강의가 스킵되고 짧게 끝나면 주간 자동화 검증 완료입니다.

## 3단계: A등급 17개교 고속 PC 전수 수집 (브라우저 불필요 · 가장 빠름)

정적 HTML·GET 기반 17개교(도쿄·와세다·메이지·아오야마·릿쿄·주오·호세이·간사이·나고야·규슈·도쿄과학·히로시마·도쿄도립·오차노미즈·고마자와·구마모토·후쿠오카)를 한 번에 수집합니다.

```powershell
# 먼저 확정 15개교에 포함된 A등급 8개교부터 실행
python scripts\komanavi_grade_a_sync.py --mode full --univs utokyo,waseda,meiji,aoyama,rikkyo,chuo,hosei,kansai --year 2026 --max-pages 50 --max-details 500 --delay 1.2

# 이상 없으면 나머지 A등급 9개교까지 전체 실행
python scripts\komanavi_grade_a_sync.py --mode full --univs ALL_A --year 2026 --max-pages 80 --max-details 1000 --delay 1.2
```

## 4단계: B등급 28개교 공통 Playwright 템플릿 순차 수집

동일 교무 패키지를 쓰는 대학끼리 묶어 실행합니다.

```powershell
# 4-1) ASP.NET WebForms 공통 7개교 (홋카이도·요코하마국립·도쿄외대·오카야마·가나자와·ICU·긴키)
python scripts\komanavi_shared_playwright_sync.py --mode full --engine aspnet_webforms --year 2026 --max-pages 40 --delay 1.2

# 4-2) CampusSquare 공통 7개교 (오사카·히토쓰바시·고베·조치·센슈·니가타·데이쿄)
python scripts\komanavi_shared_playwright_sync.py --mode full --engine campussquare --year 2026 --max-pages 40 --delay 1.2

# 4-3) UNIPA 게스트 공통 3개교 (도쿄이과·치바공대·고난)
python scripts\komanavi_shared_playwright_sync.py --mode full --engine unipa_guest --year 2026 --max-pages 40 --delay 1.2

# 4-4) 기타 공개 B등급 11개교 (교토·도호쿠·치바·도시샤·간세이가쿠인·도요·신슈·교토산업·류코쿠·메이지가쿠인·니혼)
python scripts\komanavi_shared_playwright_sync.py --mode full --univs kyoto,tohoku,chiba,doshisha,kwansei,toyo,shinshu,kyotosangyo,ryukoku,meijigakuin --year 2026 --max-pages 40 --delay 1.2
```

> **참고**: 대학별 페이지 구조 차이로 특정 학교가 0건으로 나오면, 리츠메이칸처럼 그 학교 로그만 캡처해 주시면 해당 어댑터 셀렉터만 핀포인트로 맞춰드리면 됩니다.

## 5단계: 쓰쿠바(C등급) 공식 CSV 임포트 + D등급 3개교 BYOD 대응

* **쓰쿠바대학(C등급)**: [KdB](https://kdb.tsukuba.ac.jp/)에서 `科目一覧ダウンロード`로 CSV를 내려받은 뒤 아래 1줄로 임포트합니다.

```powershell
python scripts\komanavi_tsukuba_csv_import.py --csv "$env:USERPROFILE\Downloads\kdb_2026.csv" --year 2026
```

* **자동 수집 제외 3개교(D등급)**: **게이오(약관상 자동 수집 금지 명시)·오사카공립(장애·차단)·도카이(TIPS 로그인 필수)**는 자동 크롤링에서 영구 제외하고, 기존에 준비된 BYOD 크롬 확장팩으로 재학생이 열람할 때 안전하게 반영합니다.

## 6단계: 정식 운영 루틴 (연 2회 + 매주 자동)

* **매년 3월·9월(학기 초)**: PC에서 위 1·3·4단계 전수 수집 1회 실행.
* **평상시 매주 일요일**: GitHub Actions가 `--mode incremental`로 변경분만 자동 업데이트.
* **유료 전환 시점**: 무료 DB(500 MB)가 400 MB를 넘거나 앱스토어 정식 출시 직전에 Supabase Pro(월 $25, 8 GB DB + 일일 백업 + 자동 정지 해제)로 1클릭 업그레이드.
