# KomaNavi (コマナビ) iOS · Android 스토어 출시 완벽 가이드

이 문서는 Phase 1~4까지 완성된 `komanavi` 프로젝트를 실제 **iOS (App Store)** 및 **Android (Google Play)** 네이티브 앱으로 빌드하고 심사 제출하기 위한 초보자용 단계별 안내서입니다.

## 1. 네이티브 프로젝트 생성 및 동기화 (최초 1회)
PowerShell에서 프로젝트 폴더로 이동한 뒤 실행합니다.
```powershell
cd C:\Users\user\.gemini\antigravity\scratch\komanavi
pnpm typecheck
pnpm build
npx cap add android
npx cap add ios
npx cap sync
```
*(주의: `ios` 실제 빌드는 macOS + Xcode가 필요하며, `android` 빌드는 Windows의 Android Studio에서 바로 가능합니다.)*

## 2. iOS `ios/App/App/Info.plist` 필수 권한 문구 추가
Xcode에서 `Info.plist`를 열고 `<dict>` 안에 아래 항목을 그대로 추가합니다. (`GADApplicationIdentifier`는 본인 AdMob iOS 앱 ID로 교체)
```xml
<key>NSUserTrackingUsageDescription</key>
<string>学割や就活など、大学生活に役立つ案内を表示するために使用します。</string>
<key>NSLocationWhenInUseUsageDescription</key>
<string>キャンパスの半径500m〜1.5km圏内にいる友だちを表示するために位置情報を使用します。</string>
<key>NSCameraUsageDescription</key>
<string>時間割の撮影やプロフィール写真の登録に使用します。</string>
<key>NSMicrophoneUsageDescription</key>
<string>コマ友のボイス自己紹介を録音するためにマイクを使用します。</string>
<key>NSPhotoLibraryUsageDescription</key>
<string>時間割スクリーンショットやコマ友プロフィール写真の選択に使用します。</string>
<key>GADApplicationIdentifier</key>
<string>ca-app-pub-3940256099942544~1458002511</string>
```

## 3. Android `android/app/src/main/AndroidManifest.xml` 필수 권한 추가
`<manifest>` 태그 아래 권한 추가 및 `<application>` 안에 AdMob 앱 ID를 넣습니다.
```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_LOCATION" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
<uses-permission android:name="android.permission.CAMERA" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-feature android:name="android.hardware.microphone" android:required="false" />
```
*(참고: 상시 백그라운드 위치 권한인 `ACCESS_BACKGROUND_LOCATION`은 사용하지 않으며, 유저가 명시적으로 시작한 30분/1시간/3시간 시간제한 포그라운드 서비스 + 상태바 `共有を停止` 알림으로 동작합니다.)*
`<application>` 내부:
```xml
<meta-data
  android:name="com.google.android.gms.ads.APPLICATION_ID"
  android:value="ca-app-pub-3940256099942544~3347511713"/>
```

## 4. Apple App Store / Google Play 심사 필수 체크리스트
- [x] **UGC(게시판·코마토모) 안전장치**: 게시글 신고(30건 자동 블라인드), 작성자 차단, 권리침해/삭제 신고 폼 모두 탑재 완료
- [x] **Android Foreground Service (`location`) 심사 대응**: 인앱 사전 고지(Prominent Disclosure) + 시간 선택(30분/1시간/3시간) + 상단 알림바 원터치 `共有を停止` 버튼 + 개인정보처리방침 명시 완료 (Play Console `App content > Foreground service permissions`에서 `location` 선택 후 시연 영상 제출)
- [x] **계정 삭제 요건**: 마이페이지 내 계정 삭제 → 즉시 초기화 + 30일 재가입 방지/복구 탑재 완료
- [x] **iOS ATT 동의 팝업**: 심플 사전 안내(`AttConsentModal`) → Apple 공식 ATT 팝업 연동 완료
- [x] **AI 과금 방어**: 앱 기본 Gemini API는 서버 시크릿(`GEMINI_API_KEY`)으로 보호되며 유저당 **하루 5회** 제한 적용 완료
- [x] **대학별 DB 격리**: 50개 대학 독립 DB 및 주간 자동 동기화 워크플로우 완료

## 5. 빌드 열기 명령어
```powershell
npx cap open android   # Windows Android Studio 열기 → Build → Generate Signed App Bundle (.aab)
npx cap open ios       # Mac Xcode 열기 → Product → Archive → Distribute App
```
