# KomaNavi Crawler & Pipeline Rules (`scripts/`)

- When diagnosing or fixing crawler failures, `ANTIGRAVITY AUTO-FIX PAYLOAD`, `data/diagnostics/autofix_payload_*.json`, or `data/failed_dom/*.html`, activate and follow `.agents/skills/crawler-autofix/SKILL.md`.
- Always separate `auto_fix_eligible: false` (`NIGHT_MAINTENANCE`, `GEO_OR_WAF_BLOCKED`, `RATE_LIMIT_429`, `UPSTREAM_5XX_TRANSIENT`) from `auto_fix_eligible: true` before editing any crawler file.
- Preserve existing R2 snapshots via `publish_r2_university_catalog(..., aborted_by_breaker=..., failure_category=..., enriched_count=...)` whenever a crawl fails or trips `CircuitBreakerTripped`.
- Never run `git commit` or `git push` automatically, never swallow errors with `try/except: pass`, and always mask tokens/cookies/PII.
