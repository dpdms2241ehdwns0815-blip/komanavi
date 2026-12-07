# KomaNavi Crawler & Pipeline Rules (`scripts/`)

- When diagnosing or fixing crawler failures, `ANTIGRAVITY AUTO-FIX PAYLOAD`, `data/diagnostics/autofix_payload_*.json`, or `data/failed_dom/*.html`, activate and follow `.agents/skills/crawler-autofix/SKILL.md`.
- Always separate `auto_fix_eligible: false` (`NIGHT_MAINTENANCE`, `GEO_OR_WAF_BLOCKED`, `RATE_LIMIT_429`, `UPSTREAM_5XX_TRANSIENT`) from `auto_fix_eligible: true` before editing any crawler file. Note: `NIGHT_MAINTENANCE` covers `00:00~06:00 JST` (some universities until `07:00 JST`); hold code edits and rerun/schedule after `09:00~09:30 JST`.
- Collect CI failures in two steps when troubleshooting Actions: (1) `gh run download <run_id>` (`merged-autofix-payload` / `autofix_payload_*.json`), (2) `gh issue list --label autofix-needed`.
- Preserve existing R2 snapshots via `publish_r2_university_catalog(..., aborted_by_breaker=..., failure_category=..., enriched_count=...)` whenever a crawl fails or trips `CircuitBreakerTripped`.
- Never run `git commit` or `git push` automatically, never swallow errors with `try/except: pass`, and always mask tokens/cookies/PII.

## Supreme Completeness & Slow = Error Rule

- Treat `UNDER_CRAWL_THRESHOLD`, `PARTIAL_TIME_BUDGET`, `DETAIL_INCOMPLETE_RATIO`, and `SLOW_CRAWL_BOTTLENECK` (`auto_fix_eligible: true`) as hard failures even when every HTTP response is 200.
- `SLOW_CRAWL_BOTTLENECK` triggers when measured detail speed exceeds `1.5s/detail` (at `>= 20` details) or estimated full runtime exceeds `60 min`. Preserve R2 snapshots via `[R2-NO-CLOBBER]` and capture `data/failed_dom/<univ_id>_LIST.html` (<=12KB) + sanitized list params in `autofix_payload`.
- Respect each university's JST maintenance window (`00:00~06:00 JST`, some `07:00 JST`) and schedule/relay deferred runs for `>= 09:00~09:30 JST`.

## 5-Stage Speedup Ladder (`<=60 min`, `<=1.5s/course`)

- Always apply optimization stages in strict priority order:
  1. **1수단 (Direct API/CSV):** Direct JSON/REST/CSV/OData/Aura API (`workers=4~6`, zero browser).
  2. **2수단 (Cookie Bootstrap -> HTTP Parallel):** Bootstrap session cookies once via Playwright/entry GET, then fetch details over parallel HTTP (`workers=4`, per-univ cap e.g. `2` for sensitive servers).
  3. **3수단 (In-Page Parallel `fetch`):** For SPAs or session/Referer-locked endpoints, run bounded 4-way `Promise.all(fetch(...))` inside the authenticated page context.
  4. **4수단 (Lightweight 4-Tab Playwright + 2-Phase):** Abort images/CSS/fonts, use `wait_until="domcontentloaded"` (never `networkidle` or blind long `sleep`), collect catalog rows first, and fetch missing details across 4 concurrent tabs.
  5. **5수단 (Partitioning + Incremental R2 Checkpoint):** Split search by faculty/weekday/keyword, flush every 100 courses to R2 (`_index.json.gz`), and resume seamlessly via `--skip-existing` and `Auto-Relay`.
- Benchmark with `--dry-run --max-pages 1` / `--max-pages 2`. Record `discovered`, `detail_completed`, `per_detail_sec`, reference total, and `estimated_full_min` (target `<= 60 min`).
