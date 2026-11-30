# KomaNavi v6 Pro Starter (일본어 전용 · 50개 대학 전수 DB + 1~16번 고도화 완비)

Google Antigravity에 압축을 풀면 바로 실행·배포할 수 있도록 **50개 대학 마스터 JSON + 전수 크롤러 + 1~16번 고도화 모듈 전체**를 하나의 패키지로 구성했습니다.

## 1~16번 구현 매핑표
| 번호 | 기능 | 구현 파일 |
| :---: | :--- | :--- |
| **#1** | 시라버스 HTML 변경 감지 & Gemini 4 Neon 자가 복구 셀렉터 제안 | `scripts/komanavi_v6_ops.py` (`check_crawl_health_and_suggest_fix`) |
| **#2** | 일본어 특화 하이브리드 검색 (`PGroonga` + `pgvector`) | `supabase/migrations/20261129010000_komanavi_v6_upgrade.sql` |
| **#3** | 교수명 표기 흔들림(表記ゆれ) 정규화 마스터 | `scripts/komanavi_v6_ops.py` + `professor_aliases` SQL |
| **#4** | 167개 캠퍼스 좌표 기반 연강 이동 충돌 경고 엔진 | `src/lib/komanavi_v6_engines.ts` (`checkCampusTransferConflicts`) |
| **#5** | 비공개 포털(게이오·UTAS·KULASIS 등)용 BYOD 크롬 확장 | `chrome-extension-byod/manifest.json`, `content.js` |
| **#6** | 수강신청 피크 타임 동시 호출 방지 (PostgreSQL Advisory Lock) | `supabase/functions/course-ai-tips/index.ts` + SQL RPC |
| **#7** | Gemini Batch API (50% 할인) 신학기 상위 5% 사전 워밍업 빌더 | `scripts/komanavi_v6_ops.py` (`build_gemini_batch_warmup_jsonl`) |
| **#8** | 실유저 리뷰 5건 이상 시 RAG 자동 재합성 업그레이드 | `supabase/functions/course-ai-tips/index.ts` |
| **#9** | 시험 직전 D-3 맞춤 생존 플래너 API (`mode: "exam_planner"`) | `supabase/functions/course-ai-tips/index.ts` |
| **#10** | 시라버스 본문 기반 선수과목·연계강의 그래프(`course_edges`) | `scripts/komanavi_v6_ops.py` + `course_edges` SQL |
| **#11** | 509개 학부별 졸업요건·CAP 상한 시뮬레이터 | `src/lib/komanavi_v6_engines.ts` (`simulateGraduationProgress`) |
| **#12** | 대학별 학칙 100% 반영 GPA 계산기 (4.0/4.3/5.0/니가타 연속식/취소) | `src/lib/komanavi_v6_engines.ts` (`calculateUniversityGpa`) |
| **#13** | 추첨 배율·실제 낙단율(F 비율) 크라우드소싱 테이블 | `supabase/migrations/20261129010000_komanavi_v6_upgrade.sql` |
| **#14** | 캠퍼스 시설·학식 혼잡도 & 빈 강의실 검색 RPC (`find_empty_rooms`) | `supabase/migrations/20261129010000_komanavi_v6_upgrade.sql` |
| **#15** | 시간표·시험 일정 RFC 5545 `.ics` 캘린더 내보내기 | `src/lib/komanavi_v6_engines.ts` (`exportTimetableToIcs`) |
| **#16** | 50개교 재학생 메일(`@*.ac.jp`) 자동 검증 트리거 + 4월 재인증 + RLS | `supabase/migrations/20261129010000_komanavi_v6_upgrade.sql` |

## 빠른 시작 (Antigravity 터미널)
```bash
cp .env.example .env  # SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY 입력
pip install -r requirements.txt

# 1) Supabase 마이그레이션 적용 (v5 기본 스키마 -> v6 업그레이드 순)
supabase db push

# 2) 50개 대학 · 509개 전 학부 · 167개 캠퍼스 마스터 적재
python3 scripts/komanavi_jp_pipeline_all50.py load-master --master data/komanavi_all50_master_jp.json

# 3) 전수 강의 수집(예: 도쿄대) -> Supabase Upsert
python3 scripts/komanavi_jp_pipeline_all50.py crawl --univ utokyo --year 2026 --max-pages 1
python3 scripts/komanavi_jp_pipeline_all50.py upsert --jsonl utokyo_2026_courses_jp.jsonl

# 4) 온디맨드 AI + D-3 플래너 + RAG 재합성 Edge Function 배포
supabase secrets set GEMINI_API_KEY="$GEMINI_API_KEY"
supabase functions deploy course-ai-tips
```
