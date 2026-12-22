# KomaNavi (コマナビ) iOS · Android 스토어 출시 가이드

이 문서는 `komanavi` 프로젝트를 실제 **iOS (App Store)** 및 **Android (Google Play)** 네이티브 앱으로 동기화·검증·빌드하고 심사 제출하기 위한 최신 체크리스트입니다. (최소 수집 정책 기준: **AdMob 미사용 / ATT 미사용 / 상시 백그라운드 위치 미사용**)

## 1. 사전 검증 및 네이티브 번들 동기화
PowerShell에서 프로젝트 폴더로 이동한 뒤 실행합니다.
```powershell
cd C:\Users\user\.gemini\antigravity\scratch\komanavi
pnpm typecheck
pnpm lint
pnpm test
pnpm mobile:check
pnpm cap:sync          # production 빌드 + admin 청크 제거/검증 + Capacitor sync
# 또는 iOS/Android 전체 릴리스 준비:
pnpm mobile:prepare:release
```
*(참고: `android/` 및 `ios/` 프로젝트는 이미 생성되어 있습니다. `ios` 실제 빌드/서명은 macOS + Xcode가 필요하며, `android` 빌드는 Windows에서 Android Studio 또는 Gradle로 진행합니다.)*

## 2. iOS `ios/App/App/Info.plist` 설정 기준
- 최신 키 목록의 원본 기준은 [IOS_INFO_PLIST_TEMPLATE.xml](IOS_INFO_PLIST_TEMPLATE.xml)입니다.
- **최소 수집 정책**: `NSUserTrackingUsageDescription`(ATT), `NSLocationAlways*`(상시 위치), `GADApplicationIdentifier`(AdMob) 및 `SKAdNetworkItems` 키를 **넣지 않습니다**.
- 포함되는 권한 키:
  - `NSLocationWhenInUseUsageDescription`
  - `NSMicrophoneUsageDescription`
  - `NSCameraUsageDescription`
  - `NSPhotoLibraryUsageDescription`
  - `NSPhotoLibraryAddUsageDescription`
  - `NSCalendarsUsageDescription`
  - `NSCalendarsFullAccessUsageDescription`
- 지도 SDK 키 `GMSApiKey`는 현재 `$(KOMANAVI_GOOGLE_MAPS_IOS_API_KEY)` Xcode 빌드 변수를 참조합니다. macOS Xcode 빌드 설정(`.xcconfig` 또는 Build Settings)에서 실제 iOS Google Maps API 키를 주입해야 합니다.

## 3. Android `android/app/src/main/AndroidManifest.xml` 설정 기준
- 앱 ID: `jp.komanavi.app` (QA 플레이버: `jp.komanavi.app.qa`)
- `android:allowBackup="false"`, `android:usesCleartextTraffic="false"`
- 주요 권한: `INTERNET`, `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `POST_NOTIFICATIONS`, `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `READ_MEDIA_IMAGES`, `READ_MEDIA_VISUAL_USER_SELECTED`, `READ_EXTERNAL_STORAGE`(`maxSdkVersion="32"`), `READ_CALENDAR`, `WRITE_CALENDAR`
- **상시 백그라운드 위치(`ACCESS_BACKGROUND_LOCATION`)는 사용하지 않습니다.** 사용자가 직접 시작한 시간제한 포그라운드 서비스(`TimedLocationShareService`, `foregroundServiceType="location"`)와 상태바 중지 알림으로 동작합니다.
- **AdMob 메타데이터(`com.google.android.gms.ads.APPLICATION_ID`)는 넣지 않습니다.**
- **App Links (`https://komanavi.app`, `https://www.komanavi.app`)**: 현재 `android:autoVerify="false"`입니다. 도메인 자동 검증을 켜려면 호스트에 `/.well-known/assetlinks.json`을 배포한 뒤 `true`로 전환합니다.
- **Firebase / 푸시**: `android/app/google-services.json` 배치 여부 및 QA(`komanavi-jp`)·Prod(`komanavi-b2674`) 프로젝트 분리 시 Supabase 시크릿 `FCM_QA_SERVICE_ACCOUNT_JSON` 설정 여부를 `pnpm mobile:check`로 확인합니다.

## 4. Apple App Store / Google Play 심사 체크리스트
- [x] **UGC(게시판·코마토모) 안전장치**: 신고·자동 블라인드, 작성자 차단, 권리침해/삭제 신고 폼 및 이미지 1차 모더레이션(`moderate-image`) 탑재
- [x] **Android Foreground Service (`location`) 심사 대응**: 인앱 사전 고지 + 시간제한 선택 + 상단 알림 중지 버튼 + 개인정보처리방침 명시 (Play Console에서 `location` 사유 및 시연 영상 제출)
- [x] **계정 삭제 요건**: 마이페이지 내 계정 삭제 및 미디어 정리 큐(`media_purge_queue`) 연동
- [x] **비영리 무광고·최소수집 정책**: `src/lib/admobService.ts` 및 `AdMobBannerPreview`는 no-op 플레이스홀더이며 광고/ATT 추적 SDK 비활성
- [x] **AI 과금 방어**: 서버 시크릿(`GEMINI_API_KEY`) 보호 및 쿼터 제한(`_shared/aiQuota.ts`) 적용
- [x] **모바일 번들 보안**: `cap:sync` / `mobile:prepare:release`에서 `admin` 라우트·청크 자동 제거 및 검증
- [ ] **출시 전 최종 수동 확인**:
  - Android 서명 키스토어(`KOMANAVI_KEYSTORE_FILE`) 설정 및 Signed `.aab` / `.apk` 빌드
  - macOS Xcode에서 `KOMANAVI_GOOGLE_MAPS_IOS_API_KEY` 주입 후 Archive 및 TestFlight 검증
  - App Links 사용 시 `https://komanavi.app/.well-known/assetlinks.json` 배포 후 `autoVerify="true"` 전환
  - 원격 Supabase 마이그레이션·시크릿·Edge Function 및 Cloudflare Worker 배포 상태 최종 대조

## 5. 빌드 열기 명령어
```powershell
npx cap open android   # Windows Android Studio 열기 → Build → Generate Signed App Bundle (.aab)
npx cap open ios       # Mac Xcode 열기 → Product → Archive → Distribute App
```
