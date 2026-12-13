# Batch 1 로컬 수정·검증 기록

검증일: 2026-12-12~13 (Asia/Seoul). 커밋·푸시·원격 DB 반영·Edge/Worker 배포는 실행하지 않았다.

## 변경 내용

- 6개 campus RPC 관리자 판정을 JWT `app_metadata.role = admin`으로 통일하고 `search_path = public`을 명시했다.
- 채팅방 생성과 최초 owner 등록을 원자적 RPC로 처리한다. owner/admin만 동일 대학 사용자를 초대할 수 있으며, 초대받은 본인의 수락 후 member로 가입한다. 일반 클라이언트는 읽음 시각 갱신과 본인 퇴장만 직접 수행한다. 알림함에서 초대 수락·거절이 가능하다.
- 강의평가 원본 조회는 본인 행으로 제한한다. 공개 조회 RPC는 같은 대학의 평가만 반환하며, 작성자 ID 대신 `is_mine`만 제공한다. 전체 강의 로딩 경로가 이 RPC를 사용한다.
- 신고 처리 시 게시글 행을 먼저 잠그고, 최초 숨김 전환에서만 strike를 증가시킨다. 신고자 위조도 거부한다.
- 게시판 Standard 204,800 B/1200 px, HD 512,000 B/1920 px, Thumbnail 40,960 B/320 px 계약을 맞췄다. 압축 종료 후 초과 결과를 거부한다.
- 업로드 확정 전 소유권·채팅 참여 여부·R2 실제 크기·Content-Type·매직바이트를 검사한다. main/thumbnail 중 하나라도 불일치하면 두 객체를 삭제하고 attached 전환을 거부한다. WebP/JPEG/PNG/HEIC를 식별한다.
- SNS TopicArn을 필수로 요구하고, 고정 HTTPS SNS 인증서 URL·RSA SHA-1/SHA-256 서명을 검증한 후 처리한다. 리다이렉트를 허용하지 않는다. 진단 원문 대신 제한된 상태 코드·분류만 저장한다.
- S3 DeleteObjects의 명시적 Deleted/Error를 구분한다. 객체 쌍이 모두 삭제된 행만 완료 처리하고 부분 실패는 재시도 대상으로 남긴다.
- Worker Turnstile의 누락 action, hostname, 오류 코드, 명시적 개발 우회 기준을 Edge와 맞췄다.
- 비밀번호 재설정은 미가입·수신차단·계정별 전달 실패에 동일한 공개 성공 응답을 반환한다.
- OCR URL은 명시적 HTTPS 호스트 allowlist와 공개 DNS 주소 검사로 제한한다. OCR/강의계획서 응답은 스트리밍으로 제한하며, Storage gzip도 압축 전·후 각각 제한한다.
- AI IP HMAC은 `AI_GUEST_IP_PEPPER`를 우선 사용하고 기존 전용 `AI_GUEST_IP_HMAC_SECRET`만 호환한다. OTP 시크릿을 재사용하지 않는다. 교통 동기화 오류는 제한된 구조화 코드로 기록한다.
- IndexedDB 및 OCR 세션 메모리를 대학+학년도 키로 분리한다. 다른 연도 데이터와 무연도 DB 재조회 fallback이 최신 학년도 캐시에 섞이지 않게 했다.
- 연 4회 JST 09:30 일정만 유지한다. 입력이 비어 있으면 JST 3월 경계로 학년도를 자동 계산한다. 47+7+1 manifest 정책을 검사하며 R2 publish 진입 전에 denylist를 적용한다.

## 검증

| 명령 | 결과 |
| --- | --- |
| `pnpm typecheck` | 0 errors |
| `pnpm lint` | 0 errors |
| `pnpm --dir workers/media-api test` | 21/21 통과 |
| `pnpm --dir workers/media-api typecheck` | 0 errors |
| `node --test "src/lib/__tests__/*.test.mjs" "src/lib/media/__tests__/*.test.mjs" "src/lib/catalog/__tests__/*.test.mjs"` | 288/288 통과 |
| `python scripts/tests/test_failure_guard.py` | 25/25 통과 |
| `python desktop_crawler/tests/test_cloud_2track_v10.py` | 7/7 통과 |
| `python scripts/lib/anti_cheat_auditor.py --audit-all` | 11/11 모듈 통과 |
| `python scripts/tests/test_batch1_operating_contracts.py` | 2/2 통과 |
| `python scripts/lib/r2_direct_store.py --self-test` | 통과 |
| 수정 Python 파일 `py_compile` / 수정 Edge 파일 6개 TypeScript 구문 검사 | 통과 |
| `git diff --check` | 통과 |

로컬 PostgreSQL/Supabase 런타임과 Deno가 설치되어 있지 않아 실제 DB RLS 실행 및 Deno 타입 검사는 수행하지 않았다. Edge 구문 검사는 Deno 타입 검사나 원격 통합 검사를 대체하지 않는다.

## 신규 마이그레이션

1. `supabase/migrations/20261212010000_batch1_rpc_and_report_security.sql`
2. `supabase/migrations/20261212020000_batch1_chat_and_review_boundaries.sql`

## 이번 작업에서 수정·추가한 파일

```text
.github/workflows/komanavi_v2_55univ_factory.yml
desktop_crawler/tests/test_cloud_2track_v10.py
scripts/komanavi_v2_factory.py
scripts/lib/r2_direct_store.py
scripts/tests/test_batch1_operating_contracts.py
src/components/ChatInvitationInbox.tsx
src/components/NotificationInboxModal.tsx
src/lib/komanaviService.ts
src/lib/timetableMatcher.ts
src/lib/catalog/catalogCache.ts
src/lib/catalog/__tests__/catalogSearchAndCache.test.mjs
src/lib/media/imageProcessor.ts
src/lib/media/mediaUploadClient.ts
src/lib/media/__tests__/imageProcessor.test.mjs
src/lib/__tests__/boundedFetch.test.mjs
src/lib/__tests__/catalogYearMemory.test.mjs
src/lib/__tests__/phaseA3Compliance.test.mjs
src/lib/__tests__/phaseA5ViralAndFeed.test.mjs
src/lib/__tests__/privacyBoundaries.test.mjs
src/lib/__tests__/universityRoster.test.mjs
supabase/functions/_shared/aiQuota.ts
supabase/functions/_shared/boundedFetch.ts
supabase/functions/course-ai-tips/index.ts
supabase/functions/send-university-otp/index.ts
supabase/functions/sync-transit-notices/index.ts
supabase/functions/timetable-ocr-import/index.ts
supabase/migrations/20261212010000_batch1_rpc_and_report_security.sql
supabase/migrations/20261212020000_batch1_chat_and_review_boundaries.sql
workers/media-api/package.json
workers/media-api/tsconfig.json
workers/media-api/wrangler.toml
workers/media-api/src/cleanup.ts
workers/media-api/src/index.ts
workers/media-api/src/r2Presign.ts
workers/media-api/src/sesWebhook.ts
workers/media-api/src/turnstile.ts
workers/media-api/src/types.ts
workers/media-api/src/uploadValidation.ts
workers/media-api/tests/mediaApi.test.mjs
workers/media-api/tests/securityContracts.test.mjs
workers/media-api/tests/snsTestHelper.mjs
workers/media-api/tests/fixtures/sns-test-cert.fixture
workers/media-api/tests/fixtures/sns-test-key.fixture
docs/BATCH1_SECURITY_VALIDATION.md
```

테스트 fixture 인증서·키는 로컬 테스트 전용이다. 기존/동시 작업의 다른 UI 변경은 위 목록에 포함하지 않았다. 이 작업에서는 `page.tsx`, `TimetableChapter.tsx`, 디자인 CSS를 수정하지 않았다.

## 사용자 수동 반영 순서와 명령

1. 검토 후 위 두 마이그레이션을 순서대로 적용한다.
2. Edge의 `AI_GUEST_IP_PEPPER`에 OTP와 다른 환경별 전용 값을 설정한다. OCR은 `OCR_ALLOWED_IMAGE_HOSTNAMES`에 신뢰할 이미지 호스트를 쉼표로 지정하거나 서버의 `R2_PUBLIC_MEDIA_URL`을 설정한다. 기본 Supabase 호스트도 허용된다.
3. Worker `SES_SNS_TOPIC_ARN`에 정확한 허용 topic을 설정한다. 누락되면 SNS 요청을 거부한다.
4. 아래 명령은 사용자가 직접 실행한다. 이번 작업에서는 실행하지 않았다.

```powershell
npx supabase functions deploy send-university-otp --no-verify-jwt
npx supabase functions deploy timetable-ocr-import --no-verify-jwt
npx supabase functions deploy course-ai-tips --no-verify-jwt
npx supabase functions deploy parse-timetable --no-verify-jwt
npx supabase functions deploy sync-transit-notices --no-verify-jwt
pnpm --dir workers/media-api exec wrangler deploy
```

`parse-timetable`도 공유 `aiQuota.ts` 변경 반영을 위해 재배포 목록에 포함했다. 프론트는 마이그레이션과 함께 배포해야 새 채팅/평가 RPC 계약을 사용한다. 기존 pending 업로드 중 선언된 MIME/thumbnail 크기 정보가 없는 객체는 새 확정 검사를 통과하지 못하므로 다시 업로드해야 한다.

SNS canonical 문자열 및 서명 버전은 [AWS 서명 검증 문서](https://docs.aws.amazon.com/sns/latest/dg/sns-verify-signature-of-message-verify-message-signature.html)를 기준으로 구현했다. X509/RSA 검증의 Worker 지원은 [Cloudflare Node crypto 문서](https://developers.cloudflare.com/changelog/post/2025-04-08-nodejs-crypto-and-tls/)를 확인했다.
