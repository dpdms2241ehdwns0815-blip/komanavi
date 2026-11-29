# コマナビ (KomaNavi)

일본 대학생(立命館大学 1거점 → 전국 확장) 전용 캠퍼스 슈퍼앱 프로젝트입니다.

## 프로젝트 구조 (Track 2 진입 완료)

- `src/app/` — Next.js App Router (`page.tsx`, `layout.tsx`, `globals.css`)
- `src/components/` — 5개 챕터(`HomeBoardChapter`, `TimetableChapter`, `MessagesChapter`, `MapChapter`, `KomaTomoChapter`), `OnboardingView`, `MyPageOverlay`, `UserAvatar`, `UniversityLogo`, `EditorialPhoto`
- `src/data/` — 15단계 랭크, 35종 낙서, 10개 확정 공식 게시판, 시간표 Muted 8색, 초기 시드 데이터
- `src/lib/` — Supabase 클라이언트(`supabase.ts`), Auth/DB/Realtime 서비스(`komanaviService.ts`), Capacitor 네이티브 햅틱 브릿지(`native.ts`)
- `capacitor.config.ts` — iOS / Android 하이브리드 앱 설정 (`jp.komanavi.app`, `webDir: "out"`)
- `assets/` — 앱 아이콘(`icon-only.png`, `1024×1024`) 및 스플래시(`splash.png`, `2732×2732`)
- `public/assets/doodles/` — 35종 손그림 파스텔 낙서 아바타(`doodle_01.png` ~ `doodle_35.png`)
- `public/assets/universities/` — 4개 대학 공식 심볼 SVG(`ritsumei.svg`, `doshisha.svg`, `kwangaku.svg`, `kansai.svg`)
- `supabase/schema.sql` — `university_id` 멀티테넌시, RLS, 30건 신고 블라인드·EXP 트리거, `upsert_my_profile` RPC, Realtime 설정
- `supabase/seed.sql` — 리츠메이칸 2027 봄학기 시라버스 강의 8종 & 초기 공지 3종 시드
- `prototype/index.html` — 단일 HTML 레퍼런스 프로토타입

## Supabase 실서비스 연동 (Ver.4)

1. Supabase 프로젝트 생성 후 SQL Editor에서 `supabase/schema.sql` → `supabase/universities_seed.sql` → `supabase/seed.sql` 순서로 실행
2. Authentication → Providers → Email에서 Email OTP(매직링크/코드) 활성화
3. `.env.example`을 복사해 `.env.local` 생성 후 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, (선택) `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` 입력 (`.env.local` 미설정 시 자동으로 로컬 저장 모드·OSM 지도로 동작)
4. (선택) AI 시간표 OCR 및 공개 시라バス 요약 크롤러 사용 시 `supabase/functions/` 배포 및 `GOOGLE_SEARCH_API_KEY`, `GOOGLE_SEARCH_CX`, `GEMINI_API_KEY` 시크릿 등록

## 로컬 개발 & 빌드 명령어

```powershell
pnpm dev        # 개발 서버 실행 (http://localhost:3000)
pnpm typecheck  # TypeScript 정적 검사
pnpm build      # 정적 번들 빌드 (out/)
pnpm cap:sync   # Next.js 빌드 후 Capacitor 네이티브 동기화
```

> [!NOTE]
> App Store / Google Play 배포 시 대학 공식 로고/심볼(`public/assets/universities/*.svg`)에 대한 상표권·가이드라인 사용 허가 또는 비공식 앱 고지 여부를 각 대학 홍보처 기준에 맞게 확인해야 합니다.
