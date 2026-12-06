# KomaNavi Crawler & Pipeline Rules (`scripts/`)

- When diagnosing or fixing crawler failures, `ANTIGRAVITY AUTO-FIX PAYLOAD`, `data/diagnostics/autofix_payload_*.json`, or `data/failed_dom/*.html`, activate and follow `.agents/skills/crawler-autofix/SKILL.md`.
- Always separate `auto_fix_eligible: false` (`NIGHT_MAINTENANCE`, `GEO_OR_WAF_BLOCKED`, `RATE_LIMIT_429`, `UPSTREAM_5XX_TRANSIENT`) from `auto_fix_eligible: true` before editing any crawler file.
- Preserve existing R2 snapshots via `publish_r2_university_catalog(..., aborted_by_breaker=..., failure_category=..., enriched_count=...)` whenever a crawl fails or trips `CircuitBreakerTripped`.
- Never run `git commit` or `git push` automatically, never swallow errors with `try/except: pass`, and always mask tokens/cookies/PII.

## Supreme Completeness Rule

- Treat `UNDER_CRAWL_THRESHOLD` and `PARTIAL_TIME_BUDGET` as failures even when every HTTP response is 200. Repair incomplete listing coverage through exhaustive search parameters and pagination. Repair incomplete detail coverage through bounded parallelism or a checkpointed rerun.
- A failed run may retain its private checkpoints. The last healthy public catalogue and manifest remain the publication baseline. Respect each university's JST maintenance window and exclude maintenance, rate limits and access blocks from automatic repairs.

## 4-Tier Waterfall Benchmark Rule

- Probe in order. Tier 1 uses pure asynchronous HTTP with 4–6 workers. Tier 2 bootstraps the session/list once and fetches details over parallel HTTP. Tier 3 uses lightweight Playwright tabs with `domcontentloaded` and aborts image, CSS and font requests. Tier 4 parses PDFs across six threads.
- Benchmark with `--dry-run --max-pages 2`. Record discovered and completed rows, measured seconds per completed detail, observed total or published reference count, the basis for the estimate and the estimated full duration. Target 60 minutes while respecting server limits and access policy.
