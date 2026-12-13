# KomaNavi Design System (`v1.2`)

> 앱 로고의 파랑을 버튼과 선택 표시의 기준으로 삼는다. 홈 하단과 코마토모 피드의 아이콘은 campus-controls.png를 사용하며, 선택 상태에 따라 색을 바꾼다.
> 목표는 화려한 장식을 덧붙이는 리디자인이 아니라, **불필요한 이중 테두리·설명충 문구·파편화된 수치를 덜어내고 여백·타이포 위계·표면과 글자 대비·360px 정렬 정밀도를 극한까지 끌어올리는 것**이다.

---

## 1. 디자인 철학 & Identity Lock (절대 보존 원칙)

### 1.1 핵심 미학 (3대 축)
1. **Crisp Matte Paper (순백 매트 종이 캔버스)**
   - 기본 앱 캔버스는 쿨 라이트 그레이(`#F2F4F6`), 주요 섹션은 무테두리 순백(`#FFFFFF`) 면 대비로 구획한다.
   - 미세한 종이 촉감은 필요한 히어로 영역에만 초저대비 광택 그라데이션(`--kn-paper-sheen`)으로 제한한다.
2. **상태를 읽을 수 있는 색**
   - 시간표 셀과 상태 배지는 옅은 단색 바탕과 짙은 글씨를 조합하고, 다크 모드에서는 명도 관계를 뒤집는다. 채팅에서는 내가 보낸 말풍선에만 파란 색조를 준다.
   - 앱의 뼈대(헤더·탭·리스트·카드)는 무채색 면 위계로 정돈하고, 핵심 CTA는 블루(`#0055FE`)로 강조한다. 성공·위치 공유 상태, 토글, 외부 LINE 버튼의 초록은 상태/외부 브랜드 역할로 유지한다.
3. **Editorial Precision on 360px Mobile (360px 네이티브 정밀도)**
   - Galaxy S23(360px) 기준 가로 오버플로우·텍스트 잘림·버튼 찌그러짐 **0건**을 절대 기준으로 삼는다.
   - 기존 Safe Area(`--sat`/`--sab`), 120fps 컴포지터 모션(`motion.css`), 챕터 스와이프, 당겨서 새로고침, 시간표 드래그/롱프레스, `data-tutorial-target` 앵커 ID, Android 기기 폰트 상속(`KomaDeviceFont`)은 절대 깨뜨리지 않는다.

### 1.2 절대 금지 (Identity Break)
- ❌ **고주파 점박이 노이즈** (`feTurbulence` 기반 SVG 도트 패턴 등 환공포증 유발 질감)
- ❌ **촘촘한 교차 격자 배경** (모눈종이·체크 패턴 남발)
- ❌ **누런 크림 톤 드리프트** (`#FAF9F6` 계열 하드코딩 신규 사용 금지 — Stage 2에서 `--kn-bg` / `--kn-surface-subtle`로 일괄 치환)
- ❌ **촌스러운 원색 그라데이션**, **과도한 유리 질감(Glassmorphism)**, **무거운 드롭섀도우 남발**

---

## 2. 컬러 & 표면 시스템 (Color & Surface Tokens)

모든 UI는 하드코딩 HEX 대신 `src/app/globals.css`에 정의된 `--kn-*` 시맨틱 토큰(또는 동등한 Tailwind 시맨틱 매핑)을 사용한다.

### 2.1 Surface (배경 & 레이어 — 토스 스타일 면 대비)
| Token | Light | Dark (`data-theme="dark"`) | 용도 |
| :--- | :--- | :--- | :--- |
| `--kn-bg` | `#F2F4F6` | `#141720` | 페이지 최하위 쿨 라이트 그레이 캔버스 / 패턴 B 구분 띠 |
| `--kn-surface` | `#FFFFFF` | `#1C202B` | 테두리 없는 순백 섹션 카드·시트·모달·헤더 표면 |
| `--kn-surface-subtle` | `#F2F4F6` | `#252B3B` | 순백 카드 내부 보조 버튼·칩·입력창 인셋 표면 (무테두리) |
| `--kn-surface-hover` | `#E5E8EB` | `#2E3548` | 보조 버튼·리스트 행 Hover/Active 피드백 |
| `--kn-surface-elevated` | `#FFFFFF` | `#232836` | 플로팅 시트·팝오버·드롭다운 표면 |

### 2.2 Typography Ink (정확히 3단계 위계)
제목, 설명, 보조 정보 순으로 읽히게 한다.

| Token | Light | Dark | 용도 |
| :--- | :--- | :--- | :--- |
| `--kn-text-primary` | `#191F28` | `#F2F4F6` | 제목, 본문, 핵심 수치, 활성 탭/아이콘 |
| `--kn-text-secondary` | `#4E5968` | `#B0B8C1` | 부제, 메타 정보, 비활성 탭, 보조 설명 |
| `--kn-text-muted` | `#6B7684` | `#B0B8C1` | 플레이스홀더, 타임스탬프, 비활성 힌트 |

### 2.3 Border & Hairline (단일 레이어 경계)
| Token | Light | Dark | 용도 |
| :--- | :--- | :--- | :--- |
| `--kn-border-subtle` | `rgba(25, 31, 40, 0.08)` | `rgba(255, 255, 255, 0.12)` | 카드 외곽선, 섹션 구분선, 헤더 하단선 |
| `--kn-border-strong` | `rgba(25, 31, 40, 0.16)` | `rgba(255, 255, 255, 0.22)` | 포커스 전 입력창, 강조 경계선 |
| `--kn-border-focus` | `#0055FE` | `#0055FE` | 입력 포커스, 선택된 옵션 카드 |

### 2.4 Brand & Semantic Status
| Token | Light | Dark | 용도 |
| :--- | :--- | :--- | :--- |
| `--kn-brand` | `#0055FE` | `#0055FE` | Primary CTA 배경 (코마나비 로고) |
| `--kn-brand-hover` | `#0048D8` | `#0048D8` | Primary CTA Hover |
| `--kn-brand-ink` | `#FFFFFF` | `#FFFFFF` | Primary CTA 위 텍스트 |
| `--kn-status-success` | `#027648` | `#76E4B8` | 정상·출석·승인 완료 |
| `--kn-status-warning` | `#E45600` | `#FFEFBF` | 주의·심사 중·지각 |
| `--kn-status-danger` | `#D22030` | `#FEAFB4` | 삭제·차단·CAP 초과·미읽음 닷 |

**CTA 원칙:** 화면의 핵심 실행 버튼(`.kn-btn-primary`, 저장, 작성, 등록, 검색)은 블루(`#0055FE`)로 통일한다. 성공 신호·위치 공유 ON·활성 토글·외부 LINE 버튼은 초록 상태/외부 브랜드 역할을 유지한다. 섹션은 `#F2F4F6` 캔버스 위 무테두리 `#FFFFFF` 면으로 구획하며, 텍스트 링크와 활성 탭에는 `--kn-link`를 적용한다.

### 2.5 배지와 시간표 색상

색상은 `.crayon-*-badge`에, 모양은 `.kn-tag`에 정의한다. 단순 분류에는 중립색을 우선하고 상태 문구를 함께 쓴다. 라이트 및 다크 모드에서 글자와 배경의 명암비는 4.5:1 이상으로 유지한다.

| 색상 | 라이트 배경 / 글자 | 다크 배경 / 글자 |
| --- | --- | --- |
| blue | #EBF1FF / #0055FE | #142A55 / #CFDFFF |
| yellow | #FFF9E7 / #333D4B | #47402D / #FFE69B |
| green | #F0FAF6 / #027648 | #153C36 / #AEEFD5 |
| pink | #FFEEEE / #D22030 | #442630 / #FFD4D6 |
| purple | #F9F0FC / #8222A2 | #342348 / #EDCCF8 |
| amber | #FFF3E0 / #333D4B | #473720 / #FFE0B0 |
| neutral | #F2F4F6 / #4E5968 | #303740 / #E5E8EB |
| deepblue | #CFDFFF / #003AAD | #11306A / #96B9FF |

시간표의 강의 색상은 사용자가 선택한다. 같은 강의는 시간표 셀, 드래그 미리보기, 상세 화면에서 동일한 색상 조합을 쓴다. 출결과 마감 상태는 별도 문구로 구분한다.

---

## 3. 타이포그래피 스케일 (Typography Scale)

### 3.1 폰트 패밀리 규칙
- **기본 UI 본문 (`--font-sans`):** Android 기기 폰트 상속(`"KomaDeviceFontLatin"`, `"KomaDeviceFont"`) 최우선 + 일본어 고딕 폴백(`"Hiragino Sans"`, `"Hiragino Kaku Gothic ProN"`, `"Noto Sans JP"`, `"Yu Gothic UI"`).
- **브랜드 워드마크 (`--font-serif-brand` / `.font-brand-serif`):** `Noto Serif JP`는 **`コマナビ` 브랜드 워드마크 및 스플래시/온보딩 히어로**에만 한정 사용한다.
- **수치 (`font-num`):** 시간표 교시·시각, GPA, CAP, 좋아요/댓글 수, 카운트다운, 거리 등 모든 숫자는 반드시 `font-variant-numeric: tabular-nums`를 적용한다.

### 3.2 7단계 고정 스케일 (임의 `.5px` 및 `10px 미만` 금지)
기존 파일당 최대 17종으로 파편화된 임의 픽셀(`8px`, `8.5px`, `9.5px`, `10.5px`, `11.5px`, `12.5px`, `13.5px`, `14.5px`, `15.5px`, `16.5px`)을 아래 **7단계**로 수렴한다.

| Role | Utility | Size | Line Height | Weight | Letter Spacing | 용도 |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **H1 (Screen Title)** | `.kn-h1` | `20px` | `1.32` | `700` | `-0.02em` | 온보딩·모달 히어로 타이틀 |
| **H2 (Header Title)** | `.kn-chapter-title` | `19px` | `1.3` | `700` | `-0.02em` | 챕터 스티키 헤더 타이틀 (`AppHeader`) |
| **Title (Section / Card)** | `.kn-title` | `15px` | `1.42` | `700` | `-0.01em` | 섹션 헤더, 게시글·그룹·모달 제목 |
| **Body (Primary Copy)** | `.kn-body` | `14px` | `1.58` | `400` / `500` | `0.005em` | 게시글 본문, 채팅 메시지, 폼 입력 텍스트 |
| **Sub (Secondary Body)** | `.kn-sub` | `13px` | `1.50` | `500` / `600` | `0.005em` | 리스트 보조 설명, 버튼 레이블, 탭 텍스트 |
| **Meta (Helper / Chip)** | `.kn-meta` | `12px` | `1.42` | `500` / `600` | `0.01em` | 작성자·시간 메타, 칩, 세그먼트 컨트롤 |
| **Caption (Micro Label)** | `.kn-caption` | `11px` | `1.35` | `600` | `0.01em` | 배지, 교시 시각, 하단 탭 라벨, 최소 가독 하한선 |

> **최소 폰트 크기 원칙:** 일본어 한자·가나 가독성 보장을 위해 일반 UI 텍스트는 **`11px` 미만 사용을 금지**한다.  
> *(유일한 예외: 시간표 5열 그리드 내부 좁은 보조 시각 표기와 Leaflet 지도 저작권 표기만 `10px` 허용 — `8px`/`8.5px`/`9px` 전면 폐지.)*

---

## 4. 스페이싱 그리드 & 360px 모바일 레이아웃 규칙

### 4.1 4px / 8px 스페이싱 시스템
| Token | Value | 용도 |
| :--- | :---: | :--- |
| `--kn-space-1` | `4px` | 아이콘-텍스트 최소 간격, 인라인 배지 간격 |
| `--kn-space-2` | `8px` | 관련 컨트롤 간 간격, 버튼 그룹 `gap-2` |
| `--kn-space-3` | `12px` | 리스트 아이템 간 간격, 카드 내부 요소 간격 |
| `--kn-space-4` | `16px` | **표준 페이지 좌우 패딩(`px-4`)**, 카드 내부 패딩(`p-4`) |
| `--kn-space-5` | `20px` | 섹션 간 간격, 바텀시트 수평 패딩 |
| `--kn-space-6` | `24px` | 챕터 주요 블록 구분 여백 |

### 4.2 360px 네이티브 완성도 체크리스트
1. **페이지 좌우 거터 통일:** `px-3.5`와 `px-4` 혼용을 없애고 **`px-4` (`16px`)**로 통일한다 (시간표 5열 그리드 컨테이너만 예외적으로 `px-3` 허용).
2. **가로 오버플로우 원천 차단:** 모든 Flex/Grid 자식 텍스트 컨테이너에 `min-w-0` + `truncate` 또는 `break-words`를 부여하고, 버튼 텍스트에는 `whitespace-nowrap shrink-0`을 적용한다.
3. **최소 터치 타깃:** 핵심 인터랙티브 버튼은 최소 **`36px` 높이(권장 `40~44px`)**, 아이콘 버튼은 **`36×36px` 이상**을 확보한다.
4. **스티키 크롬 절제:** 상단 고정 영역(헤더 + 검색/필터 바)은 합산 높이가 뷰포트의 **22% 이하**가 되도록 2단 이내로 압축한다 (지도 5단 스택 해소 등).

---

## 5. 라운드 · 보더 · 엘리베이션 (Radius, Border & Shadow)

### 5.1 모서리 반경

| 용도 | 스타일 | 반경 |
| --- | --- | --- |
| 상태와 분류 | `.kn-tag` | 캡슐 |
| 작은 동작 버튼, 필터 | `.kn-control` | 캡슐 |
| 시간표 셀 | `--kn-radius-xs` | 12px |
| 입력창 | `--kn-radius-sm` | 16px |
| 주요 버튼, 인셋 박스 | `--kn-radius-md` | 18px |
| 섹션 카드 | `--kn-radius-card` | 24px |
| 시트와 모달 | `--kn-radius-sheet` | 28px |
| 아바타, 상태 점, 토글, 드래그 핸들 | `rounded-full` | 원형 또는 캡슐 |

메시지 목록에서는 `すべて`와 `未読` 두 필터를 제공한다. 미독 숫자는 읽지 않은 대화방 수이며, 미독이 없으면 숫자를 숨긴다. 상태메시지 영역은 두지 않는다.

### 5.2 단일 레이어 & 무테두리 면 대비 원칙 (Toss-Style Section Architecture)
1. **패턴 A — 회색 캔버스 + 무테두리 순백 섹션 카드 (`.kn-section-card`):**
   - 홈/게시판, 마이페이지/설정, 코마友 그룹·모집은 `--kn-bg` (`#F2F4F6`) 캔버스 위에 **`border: 0`, `box-shadow: none`** 순백색(`--kn-surface`) 둥근 섹션 카드(`--kn-radius-card`, 섹션 간 `12~14px`, 좌우 `12~16px`)를 배치해 면 대비만으로 구획한다.
   - 카드 내부 요소는 여백, `--kn-surface-subtle` (`#F2F4F6`) 무테두리 인셋, 또는 얇은 헤어라인(`border-b` / `divide-y`)만으로 구분한다.
2. **패턴 B — 순백 풀폭 + 두꺼운 회색 구분 띠 (`.kn-section-band`):**
   - 코마友 피드는 글과 사진 모두 작성자, 본문, 댓글 순으로 읽힌다. 좌우 여백은 16px, 사진 모서리는 12px로 맞추고 게시물은 가는 선으로 나눈다.
3. **풀폭 유지 대상:** 시간표 5열 그리드, 지도 뷰포트, 메시지 목록은 360px 가독성을 위해 기존 풀폭 캔버스를 유지하며, 흰색 모달 내부 카드만 예외적으로 `1px solid var(--kn-border-subtle)`(`.kn-card`)을 허용한다.

### 5.3 절제된 3단계 섀도우 (Elevation)
| Token | Value (Light) | 용도 |
| :--- | :--- | :--- |
| `--kn-shadow-xs` | `0 1px 2px rgba(25, 31, 40, 0.04)` | 세그먼트 활성 탭, 미세 리프트 카드 |
| `--kn-shadow-sm` | `0 4px 12px rgba(25, 31, 40, 0.06)` | 플로팅 액션 버튼, 지도 오버레이 칩 |
| `--kn-shadow-sheet` | `0 -8px 28px rgba(25, 31, 40, 0.09)` | 바텀시트, 모달 다이얼로그 |

---

## 6. 공용 컴포넌트 표준 스펙 (Shared Components)

Stage 2부터 모든 챕터는 아래 표준 스펙과 공용 프리미티브(`src/components/ui/`) 및 `.kn-*` 유틸리티를 따른다.

### 6.1 버튼 위계 (Button Hierarchy — 화면당 Primary CTA는 최대 1개)
| Variant | Utility / Style | 용도 |
| :--- | :--- | :--- |
| **Primary** | `.kn-btn-primary` (`bg: --kn-brand`, `color: --kn-brand-ink`, `h-11` or `h-9`, `--kn-radius-md`) | 화면의 단일 핵심 행동 (저장, 작성 완료, 참가 신청) |
| **Secondary** | `.kn-btn-secondary` (`bg: --kn-surface-subtle`, `color: --kn-text-primary`, 보더 없음) | 보조 행동 (필터, 편집, 공유, 취소) |
| **Ghost** | `.kn-btn-ghost` (투명 배경, hover 시 `--kn-surface-subtle`, 아이콘/텍스트) | 헤더 우측 액션, 닫기(`×`), 인라인 링크 |
| **Danger** | `bg: #FFEEEE`, `color: #D22030` (다크 모드 시 저채도 레드 틴트) | 삭제, 신고, 탈퇴, 초기화 |

### 6.2 카드 (Editorial Card)
- **패턴 A 섹션 카드 (`.kn-section-card`):** `background: var(--kn-surface)`, **`border: 0`**, **`box-shadow: none`**, `border-radius: var(--kn-radius-card)`. (`#F2F4F6` 캔버스 위 표준)
- **흰색 바탕 위 경계 카드 (`.kn-card`):** `background: var(--kn-surface)`, `border: 1px solid var(--kn-border-subtle)`, `border-radius: var(--kn-radius-card)`, `padding: 16px` (흰색 모달 내부 전용).
- **인셋/보조 카드 (`.kn-card-subtle`):** `background: var(--kn-surface-subtle)` (`#F2F4F6`), **보더 없음**, `border-radius: var(--kn-radius-md)`, `padding: 12px 14px`.
- **패턴 B 섹션 구분 띠 (`.kn-section-band`):** `height: 10px`, `width: 100%`, `background: var(--kn-bg)` (`#F2F4F6`).

### 6.3 스티키 헤더 (`AppHeader` 표준화)
- 모든 챕터 최상단은 `src/components/ui/AppHeader.tsx`를 사용한다 (수동 `<header className="glass-bar ...">` 금지).
- 높이: `min-h-[52px]`, 패딩: `px-4 py-2.5`, 배경: `var(--kn-surface)`(96% 불투명), 하단선: `1px solid var(--kn-border-subtle)`.
- 좌측: `.kn-chapter-title` (`19px`, `700`, `-0.02em`, line-height `1.3`) 단일 라인. 우측: 최대 **2~3개**의 컴팩트 액션(`gap-1.5`), 360px에서 타이틀과 충돌하지 않도록 `shrink-0` 관리.

### 6.4 바텀시트 (`BottomSheet` 표준화)
- 상단 드래그 핸들(`w-9 h-1 rounded-full bg-black/15`), 라운드 `var(--kn-radius-sheet)` (`28px`), 배경 `var(--kn-surface)`, 그림자 `var(--kn-shadow-sheet)`, 하단 `safe-sheet-pb` 필수.
- 닫기 버튼 크기 `w-8 h-8 rounded-full`로 전 모달 통일 (`w-7 h-7` 혼용 제거).

### 6.5 입력창 & 검색바 (`.kn-input`)
- 높이 `40px` (`h-10`), 라운드 `var(--kn-radius-sm)` (`16px`), 배경 `var(--kn-surface-subtle)`, 기본 보더 투명(`1px solid transparent`), 포커스 시 `background: var(--kn-surface)` + `border-color: var(--kn-border-focus)`.
- 폰트 크기는 모바일 iOS/Android 자동 줌 방지 및 가독성을 위해 최소 `14px` (검색 필드는 `13px` 허용).

### 6.6 배지 & 칩 (Badge / Pill)
- **상태·카테고리 강조:** `.crayon-*-badge` (`px-2 py-0.5`, `.kn-tag`). 그라데이션, 입체 테두리, 안쪽 그림자를 생략한다. 게시판 탐색에서는 선택된 필터에 색을 채운다.
- **중립 태그/필터 칩:** 선택 시 `--kn-text-primary` + `--kn-surface`, 비선택 시 `--kn-surface-subtle` + `--kn-text-secondary` (보더 제거).

### 6.7 빈 상태 (`EmptyStateCard`)
- 과장된 박스 테두리나 장문 가이드를 피하고, **단일 아이콘(24px) + 1줄 제목(`.kn-sub`) + 선택적 1줄 행동 유도 버튼**으로 정갈하게 표현한다.

---

## 7. Anti-AI-Slop 규칙 (UI 금지 및 교정 기준 — Do / Don't)

| 항목 | ❌ Don't (AI 목업 티) | ✅ Do (코마나비 에디토리얼 기준) |
| :--- | :--- | :--- |
| **테두리 중첩** | `border` 카드 안에 `border` 인풋·`border` 미니카드·`border` 버튼을 2~3중 배치 | 패턴 A(`.kn-section-card`)는 외곽 `border: 0` + 면 대비, 내부는 여백·`--kn-surface-subtle`·헤어라인으로 구분 |
| **설명충 안내 박스** | 기능마다 2~3줄짜리 회색/노란 설명 콜아웃 박스 반복 배치 ("ここでは〜ができます。いつでも変更可能です。") | UI 자체로 직관화하고, 부가 설명이 꼭 필요할 때만 1줄 `.kn-meta`로 축약 |
| **의미 없는 %·점수** | 프로필 완성도 80% 프로그레스 바, 장식용 점수·등급 배지 남발 | 실제 동작에 필수적인 지표(GPA, CAP, 남은 기한)만 `tabular-nums`로 간결 표시 |
| **배지/필 과잉** | 카드 1장에 4~6개 컬러 배지·아이콘 필 나열 | 카드당 핵심 메타 최대 1~2개, 나머지는 `·` 구분 플레인 텍스트(`.kn-meta`) |
| **버튼 위계 혼선** | 한 영역에 까만 `#111111` 버튼이 2~3개 동시에 경쟁 | 화면/시트당 Primary(`--kn-brand`)는 정확히 1개, 나머지는 Secondary/Ghost |
| **컬러 드리프트** | `#FAF9F6`(누런 크림)과 `#F2F4F6`, `#F4F4F5`, `#F6F7F9` 임의 혼용 | `--kn-bg`(`#F2F4F6`), `--kn-surface`(`#FFFFFF`), `--kn-surface-subtle`(`#F2F4F6`) 3단 고정 |
| **마이크로 폰트** | `8px`, `8.5px`, `9px`, `9.5px`, `10.5px` 등 17종 임의 크기 남발 | 7단계 고정 스케일(`20/17/15/14/13/12/11px`) 준수 |
| **섀도우/글래스 남발** | 채팅 말풍선·모든 카드에 `shadow-[0_4px_14px_...]` 또는 무거운 `backdrop-blur` 과용 | 기본 플랫(표면 대비, 섹션 카드 `box-shadow: none`), 시트·플로팅 UI에만 `--kn-shadow-xs/sm/sheet` 제한 사용 |

---

## 8. 실측 감사 요약 (2026-12 기준 Baseline)

13개 핵심 UI 파일 전수 계측 결과 확인된 주요 파편화 지표:
- **임의 `text-[*px]` 크기:** 파일당 `10~17종` (최소 `8px` ~ 최대 `23px`, `.5px` 단위 광범위 혼용)
- **누런 톤 `#FAF9F6` 잔존:** 총 `76건` (`CampusGroupsAndOpenChat` 19, `CampusInstagramFeed` 18, `KomaOnboardingWizard` 14, `RichChatThreadView` 13, `TimetableChapter` 9, `MessagesChapter` 5, `OnboardingView` 5, `HomeBoardChapter` 2) — 다크 모드 오버라이드 누락 포함
- **과밀 보더(`border`) 선언:** `HomeBoardChapter` 174건, `TimetableChapter` 161건, `MyPageOverlay` 140건, `CourseSearchSheet` 117건, `KomaTomoChapter` 99건
- **시맨틱 토큰 미사용:** 감사 대상 13개 중 **8개 파일이 시맨틱 토큰 사용량 `0건`**
- **섀도우 편차:** `RichChatThreadView`(43건)·`CampusGroupsAndOpenChat`(35건) 과다 vs `CourseSearchSheet`(0건)
