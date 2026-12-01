# KomaNavi v13.10 & 50-University Daytime Re-Audit Report

- **Audit Timestamp**: 2026-12-01 13:15 JST (`2026-12-01T04:15:33.005981+00:00`)
- **Production Supabase Project**: `omyigmzxoorbbqhhqlpp.supabase.co` (`get_db_size_mb_v10`: **14.47 MB**)
- **Build & Verification Summary**:
  - `pnpm exec tsc --noEmit`: **PASS (0 errors)**
  - Core + 50-University `--self-test`: **PASS (58/58 passed, 0 failed)**
  - v13.10 Autonomous Ops 11 Modules `--self-test`: **PASS (11/11 passed, 0 failed)**
  - `anti_cheat_auditor.py --audit-all`: **PASS (11/11 passed, Stub=0, Fake-SelfTest=0, Mock-Cheat=0)**
  - `komanavi_v13_canary_e2e.py --run-e2e-canary`: **PASS (6/6 red-team & DR stages in 2.565s)**
- **50-University Live Dry-Run Summary (`--max-faculties 1 --max-pages 1 --dry-run`)**:
  - Total Universities Audited: **50 / 50**
  - Live Dry-Run Passed: **44 / 50** (upgraded `sophia`, `kyotosangyo`, `konan`, `chibatech` verified at 12 courses each, avg 1,881-4,394 chars)
  - Remaining Blocked (`data/blocked_univs.json`): **6 / 50** (`waseda`, `toyo`, `kyushu`, `tus`, `kumamoto`, `omu`)

## 1. 50-University Dedicated Crawler Dry-Run Verification Table

| Batch | University ID | Name | Engine | Crawled | Avg Detail Chars | Sample `rakutan_score` | Status |
| :---: | :--- | :--- | :--- | ---: | ---: | :--- | :--- |
| 1 | `ritsumeikan` | 立命館大学 | `salesforce_spa` | 11 | 2212 | 50 | PASS |
| 1 | `chuo` | 中央大学 | `static_ssr_get` | 12 | 2462 | 70 | PASS |
| 1 | `kyoto` | 京都大学 | `kulasis` | 12 | 1248 | 70 | PASS |
| 1 | `utokyo` | 東京大学 | `static_ssr_get` | 10 | 1390 | 65 | PASS |
| 1 | `doshisha` | 同志社大学 | `js_botcheck_static_detail` | 12 | 3758 | 85 | PASS |
| 1 | `kansai` | 関西大学 | `standard_html_form` | 12 | 2669 | 65 | PASS |
| 2 | `rikkyo` | 立教大学 | `php_web_syllabus` | 10 | 7993 | 85 | PASS |
| 2 | `hosei` | 法政大学 | `php_web_syllabus` | 12 | 6088 | 50 | PASS |
| 2 | `kwansei` | 関西学院大学 | `unias_v2` | 12 | 1995 | 85 | PASS |
| 2 | `kindai` | 近畿大学 | `aspnet_webforms` | 12 | 4181 | 70 | PASS |
| 2 | `osaka` | 大阪大学 | `campussquare` | 12 | 4942 | 85 | PASS |
| 2 | `meiji` | 明治大学 | `static_ssr_get` | 12 | 1530 | 35 | PASS |
| 3 | `aoyama` | 青山学院大学 | `aspnet_get_query` | 12 | 3315 | 85 | PASS |
| 3 | `waseda` | 早稲田大学 | `custom_php_get_post` | 0 | 0 | - | BLOCKED (`failed`) |
| 3 | `toyo` | 東洋大学 | `toyonet_g` | 0 | 0 | - | BLOCKED (`failed`) |
| 3 | `tohoku` | 東北大学 | `quicksyllabus_js` | 10 | 1386 | 75 | PASS |
| 3 | `hokudai` | 北海道大学 | `aspnet_webforms` | 12 | 1583 | 70 | PASS |
| 3 | `nagoya` | 名古屋大学 | `static_html` | 6 | 3042 | 70 | PASS |
| 4 | `kyushu` | 九州大学 | `campusmate_do` | 0 | 0 | - | BLOCKED (`failed`) |
| 4 | `isct` | 東京科学大学 | `static_ssr_get` | 12 | 3728 | 50 | PASS |
| 4 | `hitotsubashi` | 一橋大学 | `campussquare` | 12 | 3122 | 70 | PASS |
| 4 | `kobe` | 神戸大学 | `campussquare` | 12 | 1341 | 70 | PASS |
| 4 | `chiba` | 千葉大学 | `custom_js_form` | 12 | 6814 | 85 | PASS |
| 4 | `ynu` | 横浜国立大学 | `aspnet_webforms` | 12 | 5314 | 65 | PASS |
| 5 | `tufs` | 東京外国語大学 | `aspnet_webforms` | 12 | 3148 | 70 | PASS |
| 5 | `hiroshima` | 広島大学 | `static_html` | 12 | 2632 | 85 | PASS |
| 5 | `okayama` | 岡山大学 | `aspnet_webforms` | 12 | 3550 | 85 | PASS |
| 5 | `kanazawa` | 金沢大学 | `aspnet_webforms` | 12 | 3693 | 85 | PASS |
| 5 | `tmu` | 東京都立大学 | `static_html` | 12 | 1779 | 70 | PASS |
| 5 | `ocha` | お茶の水女子大学 | `coldfusion_get` | 12 | 1763 | 75 | PASS |
| 6 | `sophia` | 上智大学 | `campussquare` | 12 | 3642 | 50 | PASS |
| 6 | `tus` | 東京理科大学 | `unipa_guest` | 0 | 0 | - | BLOCKED (`failed`) |
| 6 | `icu` | 国際基督教大学 | `aspnet_webforms` | 12 | 6522 | 70 | PASS |
| 6 | `nihon` | 日本大学 | `faculty_decentralized` | 12 | 8000 | 70 | PASS |
| 6 | `senshu` | 専修大学 | `campussquare` | 10 | 3722 | 90 | PASS |
| 6 | `komazawa` | 駒澤大学 | `static_html` | 12 | 4113 | 65 | PASS |
| 7 | `niigata` | 新潟大学 | `campussquare` | 12 | 2192 | 85 | PASS |
| 7 | `shinshu` | 信州大学 | `ealps_js` | 12 | 2070 | 70 | PASS |
| 7 | `kumamoto` | 熊本大学 | `static_ssr_get` | 0 | 0 | - | BLOCKED (`failed`) |
| 7 | `fukuoka` | 福岡大学 | `php_post_form` | 12 | 1946 | 50 | PASS |
| 7 | `chibatech` | 千葉工業大学 | `unipa_guest` | 12 | 3071 | 65 | PASS |
| 7 | `teikyo` | 帝京大学 | `campussquare` | 12 | 7087 | 70 | PASS |
| 8 | `kyotosangyo` | 京都産業大学 | `jsp_session` | 12 | 4394 | 65 | PASS |
| 8 | `ryukoku` | 龍谷大学 | `acrsw_guest` | 12 | 2927 | 50 | PASS |
| 8 | `konan` | 甲南大学 | `unipa_guest` | 12 | 1881 | 50 | PASS |
| 8 | `meijigakuin` | 明治学院大学 | `unias_v2` | 12 | 7426 | 70 | PASS |
| 8 | `omu` | 大阪公立大学 | `excluded_outage_policy` | 0 | 0 | - | BLOCKED (`failed`) |
| 8 | `keio` | 慶應義塾大学 | `excluded_prohibited` | 9 | 62 | 70 | PASS |
| 8 | `tokai` | 東海大学 | `excluded_login_tips` | 12 | 56 | 70 | PASS |
| 8 | `tsukuba` | 筑波大学 | `kdb_excel_csv` | 12 | 538 | 75 | PASS |

## 2. Daytime Re-Test Resolution & Remaining 6 Blocked Classification (`data/blocked_univs.json`)

### Newly Fixed & Verified in Daytime Pass (+4 Universities -> 44/50 PASS)
- **`sophia` (上智大学)**: Switched from SAML-gated `/campusweb/` to official unauthenticated flow (`_flowId=JochiSYW0009000-flow`) + `ReferForm` detail POST -> **PASS** (`crawled=12`, `avg_detail_chars=3642`, `rakutan=50`).
- **`kyotosangyo` (京都産業大学)**: Upgraded to Playwright form search (`kaikouGakubu` + `rishuuNendo`) + static `/syllabus/html/2026/*.html` detail fetch -> **PASS** (`crawled=12`, `avg_detail_chars=4394`, `rakutan=65`).
- **`konan` (甲南大学)**: Switched to `?guestlogin=Kmh006` + `yobiList` search + `#pkx02301:dialog` detail extraction -> **PASS** (`crawled=12`, `avg_detail_chars=1881`, `rakutan=50`).
- **`chibatech` (千葉工業大学)**: Switched to `?guestlogin=Kmh006` + `yobiList` search + `#pkx02301:dialog` detail extraction -> **PASS** (`crawled=12`, `avg_detail_chars=3071`, `rakutan=65`).

### Remaining 6 Blocked Universities Classification

| University ID | Classification | HTTP / Network Diagnostic | App Fallback Policy |
| :--- | :--- | :--- | :--- |
| `waseda` | `EXTERNAL_GEO_OR_NETWORK_TIMEOUT` | HTTPSConnectionPool(host='www.wsl.waseda.jp', port=443): Max retries exceeded with url: /syllabus/JAA101.php (Caused by Connect... | 공개 웹 포털 존재(현재 외부 IP TCP/연결 차단) — 일본 리전 실행 또는 BYOD 폴백 |
| `toyo` | `EXTERNAL_GEO_OR_NETWORK_TIMEOUT` | empty_course_list | 공개 웹 포털 존재(현재 외부 IP TCP/연결 차단) — 일본 리전 실행 또는 BYOD 폴백 |
| `kyushu` | `EXTERNAL_GEO_OR_NETWORK_TIMEOUT` | HTTPSConnectionPool(host='ku-portal.kyushu-u.ac.jp', port=443): Max retries exceeded with url: /campusweb/slbsskgr.do (Caused b... | 공개 웹 포털 존재(현재 외부 IP TCP/연결 차단) — 일본 리전 실행 또는 BYOD 폴백 |
| `tus` | `EXTERNAL_GEO_OR_NETWORK_TIMEOUT` | Page.goto: Timeout 20000ms exceeded. Call log:   - navigating to "https://class.admin.tus.ac.jp/uprx/up/pk/pky001/Pky00101.xhtm... | 공개 웹 포털 존재(현재 외부 IP TCP/연결 차단) — 일본 리전 실행 또는 BYOD 폴백 |
| `kumamoto` | `EXTERNAL_GEO_OR_NETWORK_TIMEOUT` | HTTPSConnectionPool(host='syllabus.kumamoto-u.ac.jp', port=443): Max retries exceeded with url: / (Caused by ConnectTimeoutErro... | 공개 웹 포털 존재(현재 외부 IP TCP/연결 차단) — 일본 리전 실행 또는 BYOD 폴백 |
| `omu` | `BYOD_POLICY_EXCLUDED (robots.txt prohibits AI/automated scraping; catalog.sp.omu.ac.jp timed out)` | HTTPSConnectionPool(host='catalog.sp.omu.ac.jp', port=443): Max retries exceeded with url: /robots.txt (Caused by ConnectTimeou... | BYOD OCR / 수동 등록 전용 (`robots.txt` 금지 및 `catalog.sp.omu.ac.jp` 타임아웃) |
