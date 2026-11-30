# KomaNavi v11.0 Production Security & 50-University Audit Report

- **Audit Timestamp**: 2026-12-01 03:28 JST (`2026-11-30T18:28:20.136056+00:00`)
- **Build & Static Checks**:
  - `pnpm exec tsc --noEmit`: **PASS** (0 errors)
  - `pnpm build`: **PASS** (Next.js 15.5.29 production build compiled, `Exporting (2/2)` succeeded)
  - Core + 50-University `--self-test` suite: **PASS (58/58 passed, 0 failed)** — covers 50 `scripts/crawlers/*_sync.py` scripts + 8 core modules (`_base_sync.py`, `crawler_engines.py`, `db_skip_helper.py`, `komanavi_launcher.py`, `komanavi_hybrid_sync.py`, `komanavi_rakutan_tagger.py`, `komanavi_v8_cleaner.py`, `komanavi_tsukuba_csv_import.py`)
- **50-University Live Dry-Run Summary (`--max-faculties 1 --max-pages 1 --delay 0.8 --dry-run`)**:
  - Total Universities Audited: **50 / 50**
  - Live Dry-Run Passed: **40 / 50** (all non-exempt passed schools achieved `crawled >= 5`, `avg_detail_chars >= 500`, and extracted integer `rakutan_score` tags)
  - Live Dry-Run Blocked (3 consecutive failures, recorded in `data/blocked_univs.json`): **10 / 50**
  - Note on Special Catalog/CSV Schools: `tsukuba` (`kdb_excel_csv`, `avg_detail_chars=538`, `crawled=12`), `keio` (`students.keio.ac.jp` PDF catalog extraction, `crawled=9`, exempt from 500-char detail rule), `tokai` (`www.u-tokai.ac.jp/*/curriculum/` HTML tables, `crawled=12`, exempt from 500-char detail rule), and BYOD fallback banner (`keio`/`tokai`/`omu`) integrated in `CourseSearchSheet.tsx` + `TimetableOcrUploader.tsx`.

## 1. Live Security & Access Control Smoke Test Results

Executed directly against live Supabase project (`Edge Functions` & `PostgREST RPC`).

| Target | Check Scenario | Observed Result | Status |
| :--- | :--- | :--- | :--- |
| `send-push-notification` | Unauthenticated / Wrong `X-Internal-Secret` / `anon` key | `no_auth=401`, `wrong_secret=401`, `anon=401` | PASS |
| `sync-cancel-notices` | Unauthenticated / Wrong `X-Internal-Secret` / `anon` key | `no_auth=401`, `wrong_secret=401`, `anon=401` | PASS |
| `crawl-syllabus-tips` | Unauthenticated / Wrong `X-Internal-Secret` / `anon` key | `no_auth=401`, `wrong_secret=401`, `anon=401` | PASS |
| `send-push-notification` | Valid `X-Internal-Secret` (empty body validation check) | `HTTP 400` (auth accepted) | PASS |
| `course-ai-tips` | Unauthenticated / `anon` key / Forged JWT | `no_auth=401`, `anon=401`, `forged_jwt=401` | PASS |
| `timetable-ocr-import` | Unauthenticated / `anon` key / Forged JWT | `no_auth=401`, `anon=401`, `forged_jwt=401` | PASS |
| `send-university-otp` | Live Rate Limit Guard (`3/min` & `10/day`) | `HTTP 429 RATE_LIMIT_EXCEEDED` (`Retry-After=8s`) | PASS |
| `get_db_size_mb_v10` | `anon` RPC call (REVOKE check) | `HTTP 401` | PASS |
| `check_rate_limit_v10` | `anon` RPC call (REVOKE check) | `HTTP 401` | PASS |
| `acquire_crawl_lock_v10` | `anon` RPC call (REVOKE check) | `HTTP 401` | PASS |
| `get_db_size_mb_v10` | `service_role` live DB capacity query | `HTTP 200` (`423.52 MB`) | PASS |
| `crawl_locks` v10 RPCs | `acquire` -> `conflict` -> `renew` -> `release` roundtrip (`service_role`) | `acquired=true`, `conflict=false`, `renewed=true`, `released=true` | PASS |
| `check_rate_limit_v10` | Fresh key atomic `3/60s` enforcement (`service_role`) | `[True, True, True, False]` | PASS |
| `search_courses_v9` | SQL LIKE wildcard escape (`p_keyword='%_%'`) & cap (`p_limit=999`) | `HTTP 200`, `rows=0` (wildcard escaped, capped <= 100) | PASS |

## 2. 50-University Dedicated Crawler Dry-Run Verification Table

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
| 3 | `waseda` | 早稲田大学 | `custom_php_get_post` | 0 | 0 | - | BLOCKED (`blocked_3x`) |
| 3 | `toyo` | 東洋大学 | `toyonet_g` | 0 | 0 | - | BLOCKED (`blocked_3x`) |
| 3 | `tohoku` | 東北大学 | `quicksyllabus_js` | 10 | 1386 | 75 | PASS |
| 3 | `hokudai` | 北海道大学 | `aspnet_webforms` | 12 | 1583 | 70 | PASS |
| 3 | `nagoya` | 名古屋大学 | `static_html` | 6 | 3042 | 70 | PASS |
| 4 | `kyushu` | 九州大学 | `campusmate_do` | 0 | 0 | - | BLOCKED (`blocked_3x`) |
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
| 6 | `sophia` | 上智大学 | `campussquare` | 0 | 0 | - | BLOCKED (`blocked_3x`) |
| 6 | `tus` | 東京理科大学 | `unipa_guest` | 0 | 0 | - | BLOCKED (`blocked_3x`) |
| 6 | `icu` | 国際基督教大学 | `aspnet_webforms` | 12 | 6522 | 70 | PASS |
| 6 | `nihon` | 日本大学 | `faculty_decentralized` | 12 | 8000 | 70 | PASS |
| 6 | `senshu` | 専修大学 | `campussquare` | 10 | 3722 | 90 | PASS |
| 6 | `komazawa` | 駒澤大学 | `static_html` | 12 | 4113 | 65 | PASS |
| 7 | `niigata` | 新潟大学 | `campussquare` | 12 | 2192 | 85 | PASS |
| 7 | `shinshu` | 信州大学 | `ealps_js` | 12 | 2070 | 70 | PASS |
| 7 | `kumamoto` | 熊本大学 | `static_ssr_get` | 0 | 0 | - | BLOCKED (`blocked_3x`) |
| 7 | `fukuoka` | 福岡大学 | `php_post_form` | 12 | 1946 | 50 | PASS |
| 7 | `chibatech` | 千葉工業大学 | `unipa_guest` | 0 | 0 | - | BLOCKED (`blocked_3x`) |
| 7 | `teikyo` | 帝京大学 | `campussquare` | 12 | 7087 | 70 | PASS |
| 8 | `kyotosangyo` | 京都産業大学 | `jsp_session` | 0 | 0 | - | BLOCKED (`blocked_3x`) |
| 8 | `ryukoku` | 龍谷大学 | `acrsw_guest` | 12 | 2927 | 50 | PASS |
| 8 | `konan` | 甲南大学 | `unipa_guest` | 0 | 0 | - | BLOCKED (`blocked_3x`) |
| 8 | `meijigakuin` | 明治学院大学 | `unias_v2` | 12 | 7426 | 70 | PASS |
| 8 | `omu` | 大阪公立大学 | `excluded_outage_policy` | 0 | 0 | - | BLOCKED (`blocked_3x`) |
| 8 | `keio` | 慶應義塾大学 | `excluded_prohibited` | 9 | 62 | 70 | PASS |
| 8 | `tokai` | 東海大学 | `excluded_login_tips` | 12 | 56 | 70 | PASS |
| 8 | `tsukuba` | 筑波大学 | `kdb_excel_csv` | 12 | 538 | 75 | PASS |

## 3. Blocked Universities Log (`data/blocked_univs.json`)

Universities below failed 3 consecutive live dry-run attempts at audit time (~02:30-03:25 JST) due to external network timeouts, university overnight maintenance windows, SAML SSO login requirements, or connection refusal.

| University ID | Engine | HTTP Status | Final URL | Root Cause Summary |
| :--- | :--- | :---: | :--- | :--- |
| `waseda` | `custom_php_get_post` | None | `-` | HTTPSConnectionPool(host='www.wsl.waseda.jp', port=443): Max retries exceeded with url: /syllabus/JAA101.php (Caused by ConnectTimeoutErr... |
| `toyo` | `toyonet_g` | None | `-` | Page.goto: net::ERR_CONNECTION_RESET at https://g-sys.toyo.ac.jp/syllabus/ Call log:   - navigating to "https://g-sys.toyo.ac.jp/syllabus... |
| `kyushu` | `campusmate_do` | None | `-` | HTTPSConnectionPool(host='ku-portal.kyushu-u.ac.jp', port=443): Max retries exceeded with url: /campusweb/slbsskgr.do (Caused by ConnectT... |
| `sophia` | `campussquare` | 200 | `https://sso.sophia.ac.jp/auth/realms/sophia/protocol/saml?SAMLReque...` | empty_course_list |
| `tus` | `unipa_guest` | None | `-` | Page.goto: Timeout 20000ms exceeded. Call log:   - navigating to "https://class.admin.tus.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlog... |
| `kyotosangyo` | `jsp_session` | None | `-` | HTTPSConnectionPool(host='syllabus.kyoto-su.ac.jp', port=443): Max retries exceeded with url: /syllabus_search/ (Caused by NewConnectionE... |
| `konan` | `unipa_guest` | 200 | `https://spoon.adm.konan-u.ac.jp/maintenance.html` | empty_course_list (Overnight university maintenance window ~02:00-05:30 JST) |
| `omu` | `excluded_outage_policy` | None | `-` | HTTPSConnectionPool(host='catalog.sp.omu.ac.jp', port=443): Max retries exceeded with url: /robots.txt (Caused by ConnectTimeoutError(<HT... |
| `kumamoto` | `static_ssr_get` | None | `-` | HTTPSConnectionPool(host='syllabus.kumamoto-u.ac.jp', port=443): Max retries exceeded with url: / (Caused by ConnectTimeoutError(<HTTPSCo... |
| `chibatech` | `unipa_guest` | 503 | `https://portal.chibatech.ac.jp/uprx/up/pk/pky501/Pky50101.xhtml` | empty_course_list (Overnight university maintenance window ~02:00-05:30 JST) |

### Operational Recommendations
1. **Overnight Maintenance Schools (`konan`, `chibatech`)**: Re-run outside 02:00-05:30 JST via `KomaNavi_1Click.bat`.
2. **Network/Geo-Restricted/Down Endpoints (`waseda`, `toyo`, `kyushu`, `tus`, `kyotosangyo`, `omu`, `kumamoto`)**: Verify reachability from Japan residential/academic network and execute via `KomaNavi_1Click.bat` (`retry_queue` automatic recovery supported). Note `omu` enforces `--delay >= 2.0` and `robots.txt` check.
3. **SAML SSO Redirect (`sophia`)**: Requires authenticated Loyola portal session or student timetable OCR / manual entry fallback.
4. **Supabase DB Free-Tier Guard**: Current live DB size is **423.52 MB** (threshold in `komanavi_launcher.py` is **420 MB**; use `--ignore-size-guard` only after pruning/vacuuming or upgrading plan).
