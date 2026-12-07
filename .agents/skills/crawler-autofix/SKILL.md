---
name: crawler-autofix
description: >-
  Use this skill whenever the user pastes an ANTIGRAVITY AUTO-FIX PAYLOAD, references
  data/diagnostics/autofix_payload_*.json or data/failed_dom/*.html, or asks to diagnose
  and fix failing Japanese university syllabus crawlers in scripts/crawlers/ or scripts/lib/.
---

# KomaNavi Crawler Auto-Diagnose & Root-Cause Fix Runbook

Follow this strict 5-step SRE procedure whenever a crawler failure payload or diagnostic request arrives.

## Hard Constraints
- **NEVER run `git commit` or `git push`.**
- **NEVER touch `src/` or `workers/`.**
- **NEVER band-aid failures** by bumping retry counts, adding blind `sleep`, or swallowing exceptions with `try/except: pass`.
- **NEVER break working crawlers** during external outages or overnight maintenance.
- Mask all API keys, tokens, cookies, and PII in logs and outputs.

---

## Step 0: Zero-Copy-Paste Auto-Collection (페이로드 자동 수집)

When the user does **not** paste an `ANTIGRAVITY AUTO-FIX PAYLOAD` and asks to fix recent failures (e.g., `"최근 실패 고쳐줘"`, `"액션 실패 자동 수리해 줘"`):

1. Locate the latest workflow run ID via `gh`:
   ```bash
   gh run list --workflow komanavi_v2_55univ_factory.yml --limit 1 --json databaseId,status,conclusion
   ```
2. Download the merged payload and DOM diagnostics into a temporary working folder (do not clutter tracked folders):
   ```bash
   gh run download <run_id> -n merged-autofix-payload -n diagnostics-combined -D data/diagnostics/tmp_run_<run_id>
   ```
   (Fallback if named artifacts differ: `gh run download <run_id> -D data/diagnostics/tmp_run_<run_id>`.)
3. Query open second-stage escalation issues and read the matching issue if present:
   ```bash
   gh issue list --label autofix-needed --state open --json number,title,updatedAt,url
   gh issue view <number> --json body
   ```
4. Load `autofix_payload_merged.json` (or `autofix_payload_*.json`) and `failed_dom/*`. Use issue payloads and artifact snapshots together. Keep downloaded data in a temporary directory and mask tokens, cookies and PII before displaying evidence.

---

## Step 1: Pre-Filter Triage (Mandatory Before Any Edit)

Inspect every entry in `targets[]` of the payload and classify strictly into **Hold (`auto_fix_eligible: false`)** vs **Fix (`auto_fix_eligible: true`)**:

1. **`auto_fix_eligible: false`** (`NIGHT_MAINTENANCE`, `GEO_OR_WAF_BLOCKED`, `UPSTREAM_5XX_TRANSIENT`, `RATE_LIMIT_429`):
   - **DO NOT edit code** unless `crawler_file` contains concrete evidence of missing request delay, broken headers, or missing session reuse causing WAF/429.
   - Confirm external cause (`NIGHT_MAINTENANCE` during JST 00:00-06:00 or up to 07:00 JST, or Japanese maintenance text; `GEO_OR_WAF_BLOCKED` for JP-IP-only / WAF challenge) and classify as **코드 수정 보류 (HOLD)** with operational action (e.g., rerun/schedule after `09:00~09:30 JST`, move to Track B `JP_PROXY_URL`, or increase `--delay`).
2. **`auto_fix_eligible: true`** (`SESSION_OR_AUTH_EXPIRED`, `URL_OR_PARAM_ERROR`, `DOM_OR_PARSER_ZERO`, `RUNTIME_CODE_ERROR`, `UNDER_CRAWL_THRESHOLD`, `PARTIAL_TIME_BUDGET`, `DETAIL_INCOMPLETE_RATIO`, `SLOW_CRAWL_BOTTLENECK`):
   - Proceed immediately to Steps 2-4.

Declare the triage split briefly before editing files.

---

## Step 2: Root-Cause Analysis & Minimal Surgical Fix

For each `auto_fix_eligible: true` target:
1. Read `crawler_file`, `samples[]` (status codes, URLs, `exception_type`, `exception_msg`, `body_excerpt_200`), and `failed_dom_path` (`data/failed_dom/<target>_<step>.html`, if present).
2. Fix the exact root cause:
   - **Session / Cookie / Redirect (`SESSION_OR_AUTH_EXPIRED`):** Preserve session cookies from list to detail requests, set `Referer`/`Origin` headers, and add a single clean session re-bootstrap when session expiration is detected.
   - **URL / Param / ViewState (`URL_OR_PARAM_ERROR`):** Fix relative-to-absolute `urljoin` resolution, refresh `__VIEWSTATE` / `__EVENTVALIDATION` / `_flowExecutionKey` tokens per response, or fix JP charset decoding (`cp932` / `euc_jp` / `utf-8`).
   - **DOM / Parser / Async Wait (`DOM_OR_PARSER_ZERO`, `RUNTIME_CODE_ERROR`):** Update changed selectors/JSON keys/regexes or replace brittle sleeps with explicit Playwright selector/network waits and defensive null guards.
3. **Shared Engine Rule:** If 2 or more targets fail with the exact same engine/pattern bug, fix it **once** in `scripts/lib/crawler_engines.py`, `scripts/crawlers/_base_sync.py`, or `scripts/crawlers/_pw_helper.py` rather than duplicating patches across individual crawler files.
4. **Supreme Completeness & Slow = Error Rule:** Treat `UNDER_CRAWL_THRESHOLD`, `PARTIAL_TIME_BUDGET`, `DETAIL_INCOMPLETE_RATIO`, and `SLOW_CRAWL_BOTTLENECK` (detail avg `> 1.5s/course` at `>= 20` details, or estimated full runtime `> 60 min`) as failed crawls even when HTTP 200. Exhaust search conditions/pagination, preserve `[R2-NO-CLOBBER]` on public snapshots, capture `data/failed_dom/<uid>_LIST.html` (`<=12KB`) + sanitized list params, and honor JST maintenance windows (`00:00~06:00/07:00 JST` -> rerun `>= 09:00~09:30 JST`).
5. **5-Stage Speedup Ladder (`<=60 min`, `<=1.5s/course`):**
   - **1수단:** Direct JSON/REST/Bulk CSV/OData/Aura API (`workers=4~6`).
   - **2수단:** 1-time browser cookie bootstrap -> parallel HTTP detail fetching (`workers=4`, or server-safe cap `2`).
   - **3수단:** Same-origin in-page 4-way `Promise.all(fetch(...))` inside the authenticated page context.
   - **4수단:** Resource-blocked (`image/stylesheet/font` aborted) 4-tab Playwright with `domcontentloaded` and 2-phase catalog-first fetch (no `networkidle`, no blind sleeps).
   - **5수단:** Search partitioning (faculty/weekday/keyword), 100-course R2 chunk flushing (`_index.json.gz`), `--skip-existing` resume, and `Auto-Relay`.
   - Measure `--dry-run --max-pages 1` / `--max-pages 2` and verify `per_detail_sec <= 1.5s` and `estimated_full_min <= 60 min`.

---

## Step 3: Repro & Verification (All Required)

1. Run `python -m py_compile` on every modified Python file.
2. For each modified target, execute its `repro_cmd` (e.g. `python scripts/komanavi_launcher.py --univ <id> --dry-run --max-pages 1` or direct `--dry-run --max-pages 1 --max-details 5` smoke) and verify:
   - `crawled > 0`, healthy `DETAIL` rate, `avg_detail_chars > 0`.
   - *Exception:* If the current JST time is during the target's overnight maintenance window and the live endpoint itself serves a maintenance page, verify the parser fix against a local offline HTML fixture test instead and state this explicitly.
3. Run regression suites:
   - `python scripts/tests/test_failure_guard.py`
   - `python desktop_crawler/tests/test_cloud_2track_v10.py`
   - Relevant `--self-test` scripts (`scripts/lib/crawler_engines.py`, `scripts/crawlers/_base_sync.py`, `scripts/lib/r2_direct_store.py`, `scripts/komanavi_launcher.py`).

---

## Step 4: Final Report Table (Exact Format)

Always conclude with this 5-column Markdown table:

| 대상 ID | 원인 분류 | 조치 구분 | 수정 파일 및 핵심 변경 | 검증 결과 (`repro_cmd` / 테스트) |
| :--- | :--- | :--- | :--- | :--- |
