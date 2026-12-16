"""Validate factory inputs, consolidate crawl evidence and prepare repair handoffs."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import argparse
import html
import json
import os
from pathlib import Path
import re
import subprocess
import sys

from lib.university_registry import PUBLIC_CATALOG_ENGINES, registered_universities
from lib.crawl_denylist import blocked_university_ids

EXPECTED_COUNTS = Path("data/univ_expected_counts.json")
MERGED = Path("data/diagnostics/autofix_payload_merged.json")
UNRESOLVED = Path("data/diagnostics/unresolved_autofix_payload.json")
DOM_ROOT = Path("data/failed_dom")
SUPPORTED_YEARS = ("2026", "2027")
_CRAWLERS_ROOT = Path(__file__).resolve().parent / "crawlers"
_PW_CODE_RE = re.compile(
    r"^\s*(?:from\s+playwright|import\s+playwright|import\s+_pw_helper)\b|unipa_fetch_details_via_jsf",
    re.MULTILINE,
)


def university_needs_playwright(school: dict) -> bool:
    """Return True if crawling `school` requires Playwright/Chromium instead of pure HTTP."""
    uid = str(school.get("id") or "")
    if uid in PUBLIC_CATALOG_ENGINES:
        return PUBLIC_CATALOG_ENGINES[uid] == "unipa_guest_public"
    crawler_path = _CRAWLERS_ROOT / f"{uid}_sync.py"
    if crawler_path.is_file():
        return bool(_PW_CODE_RE.search(crawler_path.read_text(encoding="utf-8", errors="replace")))
    return str(school.get("grade") or "").upper() != "A"


def read_json(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"{path.name} must contain a JSON object")
    return data


def write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def read_artifact_report(path: Path) -> dict:
    try:
        return read_json(path)
    except (OSError, ValueError) as exc:
        print(f"::warning::Skipping unreadable crawl artifact ({type(exc).__name__})")
        return {}


def output(name: str, value: str | int | bool) -> None:
    value = str(value).lower() if isinstance(value, bool) else str(value)
    if "\n" in value or "\r" in value:
        raise ValueError(f"Invalid output value for {name}")
    print(f"{name}={value}")
    if target := os.environ.get("GITHUB_OUTPUT"):
        with Path(target).open("a", encoding="utf-8") as file:
            print(f"{name}={value}", file=file)


def summary(markdown: str) -> None:
    if target := os.environ.get("GITHUB_STEP_SUMMARY"):
        with Path(target).open("a", encoding="utf-8") as file:
            print(markdown, file=file)
    else:
        print(markdown)


def factory_academic_year(now: datetime | None = None) -> str:
    jst = timezone(timedelta(hours=9))
    jst_now = (now or datetime.now(jst)).astimezone(jst)
    return str(jst_now.year - (jst_now.month < 3))


def prepare(env: dict[str, str]) -> dict:
    year = (env.get("FACTORY_YEAR") or "").strip() or factory_academic_year()
    mode = env.get("FACTORY_CRAWL_MODE", "incremental")
    track_b = env.get("FACTORY_TRACK_B_MODE", "auto")
    heal = env.get("FACTORY_AUTO_HEAL_MODE", "pr_and_issue")
    seconds = env.get("FACTORY_MAX_SECONDS", "5400")
    relay_raw = (env.get("FACTORY_RELAY_DEPTH", "0") or "0").strip()
    if not re.fullmatch(r"20[0-9]{2}", year):
        raise ValueError("academic_year must be a four-digit year from 2000 to 2099")
    if mode not in {"incremental", "full", "smoke_dry_run"}:
        raise ValueError("crawl_mode must be incremental, full or smoke_dry_run")
    if track_b not in {"auto", "skip"} or heal not in {"pr_and_issue", "report_only"}:
        raise ValueError("Invalid Track B or auto-heal mode")
    if not re.fullmatch(r"[0-9]{1,6}", seconds):
        raise ValueError("max_univ_seconds must be an integer number of seconds")
    if not re.fullmatch(r"[0-9]{1,2}", relay_raw) or int(relay_raw) > 10:
        raise ValueError("relay_depth must be an integer between 0 and 10")

    aliases = {}
    for row in registered_universities():
        if row["track"] == "track_a_overseas":
            aliases[row["id"]] = aliases[row["db_id"]] = row["id"]
    targets = set()
    for raw in env.get("FACTORY_TARGETS", "").split(","):
        target = raw.strip().lower()
        if target:
            if target in blocked_university_ids():
                raise ValueError("FACTORY_TARGETS contains a blocked university")
            if target not in aliases:
                raise ValueError("target_univs accepts only registered Track A university IDs")
            targets.add(aliases[target])
    if mode != "smoke_dry_run" and env.get("FACTORY_HAS_R2") != "true":
        raise ValueError("R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are required")

    import komanavi_launcher as kl

    denied = blocked_university_ids()
    overseas = [
        row for row in registered_universities()
        if row["track"] == "track_a_overseas"
        and row["id"].lower() not in denied
        and row["db_id"].lower() not in denied
    ]
    if targets:
        overseas = [row for row in overseas if row["id"] in targets or row["db_id"] in targets]
    active_shards = [
        idx for idx in range(10)
        if kl.partition_universities_lpt(overseas, shard_index=idx, shard_total=10)
    ]
    return {
        "academic_year": year, "crawl_mode": mode, "target_univs": ",".join(sorted(targets)),
        "max_univ_seconds": int(seconds), "auto_heal_mode": heal,
        "relay_depth": int(relay_raw),
        "active_shards": json.dumps(active_shards, separators=(",", ":")),
        "has_active_shards": bool(active_shards),
        "run_track_b_proxy": (
            env.get("GITHUB_EVENT_NAME") == "workflow_dispatch" and track_b == "auto"
            and env.get("FACTORY_HAS_PROXY") == "true"
        ),
    }


def tsukuba_snapshot_count(year: str, *, client=None) -> int:
    from lib.completeness_oracle import CompletenessOracle
    from lib.r2_direct_store import catalog_matches_raw_index, fetch_published_count_metadata
    from lib.r2_raw_archive import R2Config, R2SigV4Client

    r2 = client or R2SigV4Client(R2Config.from_env())
    meta = fetch_published_count_metadata(year, r2_client=r2, university_id="tsukuba").get("tsukuba", {})
    count = int(meta.get("count") or 0)
    reference = max(count, int(meta.get("high_water_count") or 0))
    coverage = CompletenessOracle().evaluate(
        "tsukuba", year, "C", discovered=count, crawled=count, detail_completed=count,
        existing_r2_count=reference,
    )
    file = str(meta.get("file") or "")
    if count < max(500, coverage.min_expected_courses) or not file.startswith(f"catalog/{year}/tsukuba."):
        return 0
    return count if catalog_matches_raw_index("tsukuba", year, meta, r2_client=r2) else 0


def check_tsukuba(year: str, mode: str) -> None:
    if mode == "smoke_dry_run":
        output("import_required", True)
        return
    count = tsukuba_snapshot_count(year) if mode == "incremental" else 0
    if count:
        write_json(Path("data/v2_shard_tier0.json"), {
            "year": year, "completed": [], "unchanged_skipped": ["tsukuba"], "failed": [],
            "universities": {"tsukuba": {
                "status": "SKIPPED_UNCHANGED", "crawled": 0, "published_count": count,
            }},
        })
        summary(f"Tsukuba incremental import skipped. All {count:,} published KdB courses match the raw syllabus index.")
    output("import_required", not count)


AUTO_RELAY_MAX_DEPTH = 4


def collect_artifacts(
    folder: Path,
    year: str,
    school_ids: set[str],
    *,
    relay_depth: int = 0,
) -> tuple[dict, dict]:
    from lib.failure_guard import (
        AUTO_FIX_ELIGIBLE_MAP, FAIL_NIGHT_MAINTENANCE, PARTIAL_TIME_BUDGET, SLOW_CRAWL_BOTTLENECK,
        build_autofix_payload, in_maintenance_window, resolve_crawler_file, strip_html_for_failed_dom,
        university_maintenance_window,
    )

    results, entries = {}, {}
    priorities = {
        "UNDER_CRAWL_THRESHOLD": 3,
        "SLOW_CRAWL_BOTTLENECK": 2,
        "PARTIAL_TIME_BUDGET": 2,
        "DETAIL_INCOMPLETE_RATIO": 1,
    }
    for artifact in sorted(folder.glob("v2-crawl-*")):
        for report in sorted(artifact.rglob("v2_shard_*.json")):
            shard = read_artifact_report(report)
            if str(shard.get("year")) == year:
                results.update({uid: result for uid, result in shard.get("universities", {}).items()
                                if uid in school_ids and isinstance(result, dict)})
        for report in sorted(artifact.rglob("autofix_payload_*.json")):
            for target in read_artifact_report(report).get("targets", []):
                if not isinstance(target, dict):
                    continue
                uid, category = target.get("target_id"), target.get("category")
                if uid not in school_ids or category not in AUTO_FIX_ELIGIBLE_MAP:
                    continue
                eligible = target.get("auto_fix_eligible") is True and AUTO_FIX_ELIGIBLE_MAP[category]
                # Delay PR/issue escalation for PARTIAL_TIME_BUDGET while Auto-Relay still has rounds left
                if category == PARTIAL_TIME_BUDGET and int(relay_depth) < AUTO_RELAY_MAX_DEPTH:
                    eligible = False
                rank = (eligible, priorities.get(category, 0))
                if uid in entries and entries[uid][0] >= rank:
                    continue
                name = Path(str(target.get("failed_dom_path") or "").replace("\\", "/")).name
                evidence = None
                if re.fullmatch(rf"{re.escape(uid)}(?:_[A-Za-z0-9_]+)?\.html", name):
                    candidate = next((file for file in artifact.rglob(name)
                                      if file.parent.name == "failed_dom" and not file.is_symlink()), None)
                    if candidate is not None:
                        evidence = DOM_ROOT / name
                        evidence.parent.mkdir(parents=True, exist_ok=True)
                        evidence.write_text(strip_html_for_failed_dom(candidate.read_text(encoding="utf-8", errors="replace")),
                                            encoding="utf-8")
                entries[uid] = (rank, {
                    **target, "target_id": uid, "step": str(target.get("step", "DETAIL"))[:16],
                    "auto_fix_eligible": eligible, "crawler_file": resolve_crawler_file(uid),
                    "failed_dom_path": evidence.as_posix() if evidence else None,
                    "repro_cmd": f"python scripts/komanavi_launcher.py --univ {uid} --year {year} --dry-run --max-pages 1",
                })

    payload = build_autofix_payload([item for _, item in entries.values()], shard_or_run=f"v2-{year}")
    eligible_count = payload["auto_fix_eligible_count"]
    payload.update(academic_year=year, eligible_count=eligible_count, has_eligible_fixes=bool(eligible_count))
    return results, payload


def render_r2_catalog_summary_table(
    year: str,
    results: dict,
    manifest: dict,
    targets: set[str],
    track_b_result: str,
) -> str:
    """Render R2 catalog summary table (`대학 ID | 카탈로그 건수 | 학부율(%) | 상태 | 비고`) + totals across published & automated schools."""
    schools = registered_universities()
    univs_meta = manifest.get("universities") if isinstance(manifest.get("universities"), dict) else {}
    listed_schools = [
        s for s in schools
        if s["track"] in ("track_a_overseas", "tier0_csv")
        or int((univs_meta.get(s["db_id"]) or {}).get("count") or 0) > 0
    ]
    unpub_jp_schools = [
        s for s in schools
        if s["track"] == "track_b_jp_ip"
        and int((univs_meta.get(s["db_id"]) or {}).get("count") or 0) <= 0
    ]

    lines = [
        f"## KomaNavi {year} R2 Public Catalog Summary ({len(listed_schools)}개교)",
        "",
        "| 대학 ID | 카탈로그 건수 | 학부율(%) | 상태 | 비고 |",
        "|---|---:|---:|---|---|",
    ]

    published_univs = 0
    total_courses = 0
    fac_ratios: list[float] = []
    regression_warnings: list[str] = []

    for school in listed_schools:
        uid = str(school["id"])
        db_uid = str(school["db_id"])
        meta = univs_meta.get(db_uid) if isinstance(univs_meta.get(db_uid), dict) else {}
        cnt = int(meta.get("count") or 0)
        raw_ratio = meta.get("faculty_fill_ratio")
        ratio = float(raw_ratio) if isinstance(raw_ratio, (int, float)) else None
        if cnt > 0:
            published_univs += 1
            total_courses += cnt
            if ratio is not None:
                fac_ratios.append(ratio)

        cur = results.get(uid, {}) if isinstance(results.get(uid), dict) else {}
        status = str(cur.get("status") or "")
        if not status:
            if school["track"] == "track_a_overseas" and targets and uid not in targets:
                status = "NOT_SELECTED"
            elif school["track"] == "track_b_jp_ip" and track_b_result == "skipped":
                status = "R2_CACHED_TRACK_B"
            else:
                status = "PUBLISHED" if cnt > 0 else "NO_SHARD_REPORT"

        notes: list[str] = []
        if db_uid != uid:
            notes.append(f"db_id=`{db_uid}`")
        if school["track"] == "tier0_csv":
            notes.append("Tier 0 KdB CSV")
        elif school["track"] == "track_b_jp_ip":
            notes.append("Track B (JP IP)")
        if cur.get("reason"):
            notes.append(str(cur["reason"])[:60])
        if ratio is not None and cnt > 0 and ratio < 0.80:
            notes.append("⚠️ 학부율 회귀 경고(<80%)")
            regression_warnings.append(f"`{uid}` ({ratio:.1%})")
        elif cnt == 0:
            notes.append("⚠️ R2 미발행")

        cnt_str = f"{cnt:,}" if cnt > 0 else "0"
        fac_str = f"{ratio:.1%}" if ratio is not None else "—"
        lines.append(f"| `{uid}` ({school['name']}) | {cnt_str} | {fac_str} | `{status}` | {' · '.join(notes) or '정상'} |")

    avg_fac_str = f"{(sum(fac_ratios) / len(fac_ratios)):.1%}" if fac_ratios else "—"
    lines.append(
        f"| **합계 ({published_univs}/{len(listed_schools)}개교 발행)** | **{total_courses:,}** | **{avg_fac_str}** | **R2-First** | 미발행 Track B {len(unpub_jp_schools)}개교: `{', '.join(s['id'] for s in unpub_jp_schools)}` (`{track_b_result}`) |"
    )

    if regression_warnings:
        lines.extend([
            "",
            f"> ⚠️ **Faculty Quality Gate 경고:** 학부 채움률 80% 미만 감지 — {', '.join(regression_warnings)}",
        ])
    return "\n".join(lines)


def coverage_report(year: str, results: dict, public: dict, targets: set[str], track_b_result: str) -> str:
    baseline = read_json(EXPECTED_COUNTS)["universities"]
    schools = registered_universities()
    covered = sum(bool(public.get(row["db_id"], (0, ""))[0]) for row in schools)
    lines = [
        f"## KomaNavi {year} programme coverage",
        f"Published catalogues: **{covered}/{len(schools)} universities**",
        "",
        "| University | Track | Run status | Crawled | Published | Reference | Coverage |",
        "|---|---|---|---:|---:|---:|---:|",
    ]
    labels = {"track_a_overseas": "A", "tier0_csv": "0", "track_b_jp_ip": "B"}
    for school in schools:
        uid, track = school["id"], school["track"]
        current = results.get(uid, {})
        status = current.get("status")
        if not status and track == "track_a_overseas" and targets and uid not in targets:
            status = "NOT_SELECTED"
        if not status and track == "track_b_jp_ip" and track_b_result == "skipped":
            status = "PROXY_NOT_RUN"
        published = public.get(school["db_id"], (None, ""))[0]
        previous = baseline.get(uid, {}).get("years", {}).get(year, {})
        site = current.get("site_reported_total") or (previous.get("phase3_probe") or {}).get("site_reported_total")
        reference = site or previous.get("high_water_count") or previous.get("existing_r2_count")
        basis = f"{reference:,} ({'site' if site else 'R2 baseline'})" if reference else "—"
        coverage = f"{published / reference:.1%}" if reference and published is not None else "—"
        display = f"{published:,}" if published is not None else "—"
        lines.append(f"| {school['name']} ({uid}) | {labels[track]} | {status or 'NO_SHARD_REPORT'} | "
                     f"{current.get('crawled', '—')} | {display} | {basis} | {coverage} |")
    return "\n".join(lines)


def extract_maintenance_deferred_univs(results: dict, track_a_ids: set[str]) -> list[str]:
    """Return sorted Track A IDs deferred by `NIGHT_MAINTENANCE` / `MAINTENANCE_DEFERRED`."""
    found: list[str] = []
    for uid in sorted(track_a_ids):
        res = results.get(uid, {}) if isinstance(results.get(uid), dict) else {}
        status = str(res.get("status") or "").upper()
        cat = str(res.get("category") or "").upper()
        if status in ("NIGHT_MAINTENANCE", "MAINTENANCE_DEFERRED") or cat == "NIGHT_MAINTENANCE":
            found.append(uid)
    return found


def extract_partial_univs(
    results: dict,
    payload: dict,
    track_a_ids: set[str],
    *,
    now_utc=None,
    selected_targets: set[str] | None = None,
) -> list[str]:
    """Return sorted Track A IDs needing Auto-Relay (`PARTIAL_TIME_BUDGET`, lost shard, or now-open `NIGHT_MAINTENANCE`)."""
    from datetime import datetime, timedelta, timezone
    from lib.failure_guard import PARTIAL_TIME_BUDGET, in_maintenance_window, university_maintenance_window

    now_ref = now_utc or datetime.now(timezone.utc)
    now_jst = now_ref.astimezone(timezone(timedelta(hours=9)))
    payload_partial = {
        str(t.get("target_id"))
        for t in payload.get("targets", [])
        if isinstance(t, dict) and t.get("category") == PARTIAL_TIME_BUDGET
    }
    expected_ids = (track_a_ids & selected_targets) if selected_targets else track_a_ids
    found: list[str] = []
    for uid in sorted(expected_ids):
        res = results.get(uid) if isinstance(results.get(uid), dict) else None
        if res is None:
            # Missing shard report (e.g., runner lost communication or hard timeout before artifact upload)
            found.append(uid)
            continue
        status = str(res.get("status") or "").upper()
        if status == "HEALTHY":
            continue
        reason = str(res.get("reason") or "")
        if res.get("category") == PARTIAL_TIME_BUDGET or reason.startswith(PARTIAL_TIME_BUDGET) or uid in payload_partial:
            found.append(uid)
            continue
        if status in ("NIGHT_MAINTENANCE", "MAINTENANCE_DEFERRED") or res.get("category") == "NIGHT_MAINTENANCE":
            win = university_maintenance_window(uid)
            still_maint = in_maintenance_window(win, now_utc=now_ref) if win else (0 <= now_jst.hour < 6)
            if not still_maint:
                found.append(uid)
    return found


def collect_shard_telemetry(folder: Path, year: str) -> dict[int, dict]:
    """Read per-shard `runtime_sec` and university lists from uploaded `v2_shard_a_*.json` files."""
    telemetry: dict[int, dict] = {}
    for report in sorted(folder.rglob("v2_shard_a_*.json")):
        shard = read_artifact_report(report)
        if str(shard.get("year") or "") != year:
            continue
        idx = shard.get("shard_index")
        if idx is None:
            m = re.search(r"v2_shard_a_([0-9]+)\.json$", report.name)
            idx = int(m.group(1)) if m else None
        if idx is None:
            continue
        telemetry[int(idx)] = {
            "runtime_sec": float(shard.get("runtime_sec") or 0.0),
            "universities": shard.get("universities") if isinstance(shard.get("universities"), dict) else {},
        }
    return telemetry


def dashboard_summary(
    year: str,
    results: dict,
    public: dict,
    payload: dict,
    partial_univs: list[str],
    targets: set[str],
    track_b_result: str,
    *,
    relay_depth: int = 0,
    shard_telemetry: dict[int, dict] | None = None,
    crawl_mode: str = "incremental",
) -> str:
    """Render 55-university KPI banner, 10-shard balance table, and Auto-Relay / `meijo` follow-up notice."""
    import komanavi_launcher as kl

    schools = registered_universities()
    partial_set = set(partial_univs)
    eligible_set = {
        str(t.get("target_id"))
        for t in (payload.get("targets") or [])
        if isinstance(t, dict) and t.get("auto_fix_eligible") is True
    }
    healthy = skipped = partial = broken = hold_or_jp = 0
    for school in schools:
        uid, track = school["id"], school["track"]
        res = results.get(uid, {}) if isinstance(results.get(uid), dict) else {}
        status = str(res.get("status") or "").upper()
        if status == "HEALTHY":
            healthy += 1
        elif status in ("UNCHANGED_SKIP", "SKIPPED_UNCHANGED", "YEAR_NOT_OPENED_YET"):
            skipped += 1
        elif uid in partial_set:
            partial += 1
        elif uid in eligible_set or status in ("BROKEN", "AUTH_WALL_DETECTED"):
            broken += 1
        elif track == "track_b_jp_ip" or status in (
            "GEO_LOCAL_ONLY", "NIGHT_MAINTENANCE", "MAINTENANCE_DEFERRED", "NOT_SELECTED", "PROXY_NOT_RUN", ""
        ):
            hold_or_jp += 1
        else:
            hold_or_jp += 1

    total_r2_courses = sum(int(cnt or 0) for cnt, _ in public.values())
    covered_schools = sum(1 for row in schools if (public.get(row["db_id"], (0, ""))[0] or 0) > 0)

    lines = [
        f"## KomaNavi {year} 55-University Factory Dashboard (`mode={crawl_mode}`, `relay_depth={relay_depth}`)",
        "",
        "### KPI Banner",
        "| HEALTHY | SKIPPED (Pre-Flight) | PARTIAL (Auto-Relay) | BROKEN (Auto-Heal) | HOLD / JP_ONLY | R2 Published | Total R2 Courses |",
        "|---:|---:|---:|---:|---:|---:|---:|",
        f"| **{healthy}** | **{skipped}** | **{partial}** | **{broken}** | **{hold_or_jp}** | **{covered_schools}/{len(schools)}** | **{total_r2_courses:,}** |",
        "",
        "### 10-Shard Balance (Track A Overseas)",
        "| Shard | Assigned Univs | Actual Runtime | LPT Est. | Playwright | Assigned Targets |",
        "|---|---:|---:|---:|:---:|---|",
    ]

    overseas = [s for s in schools if s["track"] == "track_a_overseas"]
    if targets:
        overseas = [s for s in overseas if s["id"] in targets or s["db_id"] in targets]
    telemetry = shard_telemetry or {}
    for shard_idx in range(10):
        assigned = kl.partition_universities_lpt(overseas, shard_index=shard_idx, shard_total=10)
        ids = [str(s["id"]) for s in assigned]
        est_min = round(sum(kl.estimate_university_weight(s) for s in assigned) / 60.0, 1)
        needs_pw = any(university_needs_playwright(s) for s in assigned)
        t_info = telemetry.get(shard_idx)
        actual_str = f"{t_info['runtime_sec'] / 60.0:.1f}m" if t_info and t_info.get("runtime_sec") is not None else "—"
        pw_str = "`true`" if needs_pw else "`false`"
        lines.append(
            f"| Shard {shard_idx} | {len(assigned)} | {actual_str} | {est_min:.1f}m | {pw_str} | `{', '.join(ids) or '—'}` |"
        )

    meijo_res = results.get("meijo", {}) if isinstance(results.get("meijo"), dict) else {}
    meijo_r2_cnt = int((public.get("meijo") or (0, ""))[0] or 0)
    meijo_crawled = int(meijo_res.get("crawled") or 0)
    geo_blocked_track_a = sorted(
        s["id"]
        for s in schools
        if s["track"] == "track_a_overseas"
        and str((results.get(s["id"]) or {}).get("status") or "").upper() == "GEO_LOCAL_ONLY"
    )
    if partial_univs or geo_blocked_track_a or "meijo" in results or meijo_r2_cnt:
        lines.extend(["", "### Follow-up Actions"])
        if partial_univs:
            lines.append(
                f"- **Auto-Relay Queue (`relay_depth` {relay_depth} → {relay_depth + 1}/{AUTO_RELAY_MAX_DEPTH}):** "
                f"`{','.join(partial_univs)}`"
            )
        if geo_blocked_track_a:
            geo_csv = ",".join(geo_blocked_track_a)
            lines.append(
                f"- **Cloud IP Blocked (`GEO_LOCAL_ONLY`):** `{geo_csv}` — 기존 R2 스냅샷 보존됨(`R2-NO-CLOBBER`); "
                f"일본 프록시/로컬 실행 권장 (`python scripts/komanavi_launcher.py --univ {geo_csv} --year {year} --r2-direct`)"
            )
        if "meijo" in partial_univs or "meijo" in results or meijo_r2_cnt:
            accum = max(meijo_r2_cnt, meijo_crawled)
            lines.append(
                f"- **Hold University (`meijo`):** R2 누적 저장/수집 확인 건수 = **{accum:,}건** "
                f"(status=`{meijo_res.get('status') or 'N/A'}`, R2=`{meijo_r2_cnt:,}`, shard_crawled=`{meijo_crawled:,}`)"
            )
    if crawl_mode == "smoke_dry_run":
        lines.append("")
        lines.append("> `smoke_dry_run` mode executed with zero R2/Supabase writes.")
    return "\n".join(lines)


def consolidate(
    year: str,
    folder: Path,
    targets: set[str],
    track_b_result: str,
    *,
    relay_depth: int = 0,
    mode: str = "incremental",
) -> None:
    from lib.failure_guard import render_github_step_summary
    from lib.r2_direct_store import fetch_r2_manifest_counts, rebuild_r2_manifest_from_entries

    schools = registered_universities()
    results, payload = collect_artifacts(folder, year, {school["id"] for school in schools}, relay_depth=relay_depth)
    shard_telemetry = collect_shard_telemetry(folder, year)
    track_a_ids = {s["id"] for s in schools if s["track"] == "track_a_overseas"}
    is_smoke = mode == "smoke_dry_run"
    partial_univs = [] if is_smoke else extract_partial_univs(results, payload, track_a_ids, selected_targets=targets or None)
    maint_univs = [] if is_smoke else extract_maintenance_deferred_univs(results, track_a_ids)
    still_waiting_maint = [u for u in maint_univs if u not in set(partial_univs)]
    geo_blocked_univs = sorted(
        uid for uid in track_a_ids if str((results.get(uid) or {}).get("status") or "").upper() == "GEO_LOCAL_ONLY"
    )
    if is_smoke:
        payload = {**payload, "eligible_count": 0, "has_eligible_fixes": False}
    write_json(MERGED, payload)
    output("eligible_count", payload["eligible_count"])
    output("has_eligible_fixes", payload["has_eligible_fixes"])
    output("partial_univs", ",".join(partial_univs))
    output("maintenance_univs", ",".join(still_waiting_maint))
    output("geo_blocked_univs", ",".join(geo_blocked_univs))
    public: dict = {}
    manifest: dict = {}
    if not is_smoke:
        try:
            rebuild_r2_manifest_from_entries(year, allowed_db_ids={school["db_id"] for school in schools})
            public, manifest = fetch_r2_manifest_counts(year)
            if str(manifest.get("academic_year")) != year:
                raise ValueError("The rebuilt R2 manifest could not be verified")
        except (OSError, RuntimeError, ValueError) as exc:
            summary(dashboard_summary(
                year, results, {}, payload, partial_univs, targets, track_b_result,
                relay_depth=relay_depth, shard_telemetry=shard_telemetry, crawl_mode=mode,
            ))
            summary(render_r2_catalog_summary_table(year, results, {}, targets, track_b_result))
            summary(coverage_report(year, results, {}, targets, track_b_result))
            summary(render_github_step_summary(payload))
            raise RuntimeError(f"R2 manifest consolidation failed ({type(exc).__name__})") from None
    summary(dashboard_summary(
        year, results, public, payload, partial_univs, targets, track_b_result,
        relay_depth=relay_depth, shard_telemetry=shard_telemetry, crawl_mode=mode,
    ))
    summary(render_r2_catalog_summary_table(year, results, manifest, targets, track_b_result))
    summary(coverage_report(year, results, public, targets, track_b_result))
    if still_waiting_maint:
        maint_csv = ",".join(still_waiting_maint)
        summary(
            "\n### Post-Maintenance Rerun Notice (09:00~09:30 JST 이후 실행)\n"
            f"- 심야 점검(`00:00~06:00 JST`, 일부 `07:00 JST`)으로 보류된 대학: `{maint_csv}`\n"
            f"- 권장 재실행 (`workflow_dispatch` `target_univs={maint_csv}` 또는 로컬 `>= 09:00 JST`): "
            f"`python scripts/komanavi_launcher.py --univ {maint_csv} --year {year} --r2-direct --preflight-skip`\n"
        )
    summary(render_github_step_summary(payload))


def stage_verified(results_path: Path) -> None:
    from komanavi_v12_self_healer import is_allowed_patch_path

    files = sorted(set(read_json(results_path).get("verified_files", [])))
    if not files:
        return
    if not all(is_allowed_patch_path(path) and Path(path).is_file() and not Path(path).is_symlink() for path in files):
        raise ValueError("Repair results contain a file outside the crawler whitelist")
    subprocess.run(["git", "add", "--", *files], check=True)
    staged = subprocess.check_output(["git", "diff", "--cached", "--name-only", "-z"], text=True)
    if not set(staged.rstrip("\0").split("\0")) <= set(files):
        raise ValueError("The Git index includes changes outside the verified set")


def unresolved_payload(merged: dict, published_results: dict) -> dict:
    verified = {item["university_id"] for item in published_results.get("results", [])
                if item.get("status") == "VERIFIED_PATCH_APPLIED"}
    targets = [target for target in merged.get("targets", [])
               if target.get("auto_fix_eligible") is True and target["target_id"] not in verified]
    return {**merged, "targets": targets, "total_issues": len(targets), "eligible_count": len(targets),
            "auto_fix_eligible_count": len(targets), "external_env_count": 0,
            "has_eligible_fixes": bool(targets)}


def write_unresolved(results_path: Path) -> None:
    results = read_json(results_path) if os.environ.get("PR_PUBLISHED") == "true" and results_path.is_file() else {}
    data = unresolved_payload(read_json(MERGED), results)
    write_json(UNRESOLVED, data)
    output("has_unresolved", bool(data["targets"]))


def write_issue() -> None:
    from lib.failure_guard import mask_sensitive_text, strip_html_for_failed_dom

    data = read_json(UNRESOLVED) if UNRESOLVED.is_file() else unresolved_payload(read_json(MERGED), {})
    targets = data["targets"]
    output("has_unresolved", bool(targets))
    if not targets:
        return
    uri = os.environ.get("FACTORY_RUN_URL", "")
    lines = [
        "## Unresolved crawler repairs",
        f"Workflow run and complete artifacts: {uri}",
        "",
        "| University | Category | Crawler file | Reproduction |",
        "|---|---|---|---|",
    ]
    compact = []
    excerpts = []
    for target in targets:
        uid = target["target_id"]
        lines.append(f"| `{uid}` | `{target['category']}` | `{target['crawler_file']}` | `{target['repro_cmd']}` |")
        file = DOM_ROOT / Path(target.get("failed_dom_path") or "").name
        source = ""
        if file.is_file() and not file.is_symlink():
            source = strip_html_for_failed_dom(file.read_text(encoding="utf-8", errors="replace"))
            text = re.sub(r"<[^>]+>", " ", source)
            excerpts.append(f"- `{uid}` {html.escape(' '.join(text.split())[:230])}")
        first = next(iter(target.get("samples") or []), {})
        compact.append({
            **{key: target.get(key) for key in (
                "target_id", "category", "step", "crawler_file", "repro_cmd", "failed_dom_path", "auto_fix_eligible",
            )},
            "samples": [{"http_status": first.get("http_status"), "category": first.get("category"),
                         "body_excerpt_200": mask_sensitive_text(str(first.get("body_excerpt_200") or ""))[:140]}],
        })
    document = json.dumps({**data, "targets": compact}, ensure_ascii=False, separators=(",", ":"))
    lines.extend(["", "### Failed DOM excerpts", "", *(excerpts or ["No DOM samples were captured."]),
                  "", "<details>", "<summary>ANTIGRAVITY AUTO-FIX PAYLOAD</summary>", "",
                  "\x60\x60\x60json", document.replace("\x60", "\\u0060").replace("<", "\\u003c"),
                  "\x60\x60\x60", "", "</details>", ""])
    Path("data/v2_escalation.md").write_text("\n".join(lines), encoding="utf-8")


def shard_check(shard: int, shard_total: int, targets: set[str]) -> list[str]:
    """Compute Track A universities assigned to `shard` without third-party dependencies."""
    import komanavi_launcher as kl

    denied = blocked_university_ids()
    overseas = [row for row in registered_universities() if row["track"] == "track_a_overseas" and row["id"].lower() not in denied and row["db_id"].lower() not in denied]
    if targets:
        overseas = [row for row in overseas if row["id"] in targets or row["db_id"] in targets]
    assigned = kl.partition_universities_lpt(overseas, shard_index=shard, shard_total=shard_total)
    ids = [str(row["id"]) for row in assigned]
    needs_pw = any(university_needs_playwright(row) for row in assigned) if assigned else False
    output("has_targets", bool(ids))
    output("has_univs", bool(ids))
    output("needs_playwright", needs_pw)
    output("shard_targets", ",".join(ids))
    return ids


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("prepare")
    sc = commands.add_parser("shard-check")
    sc.add_argument("--shard", type=int, required=True)
    sc.add_argument("--shard-total", type=int, default=10)
    sc.add_argument("--targets", default="")
    csv_check = commands.add_parser("tsukuba-check")
    csv_check.add_argument("--year", choices=SUPPORTED_YEARS, required=True)
    csv_check.add_argument("--mode", choices=("incremental", "full", "smoke_dry_run"), required=True)
    merge = commands.add_parser("consolidate")
    merge.add_argument("--year", choices=SUPPORTED_YEARS, required=True)
    merge.add_argument("--input", type=Path, required=True)
    merge.add_argument("--targets", default="")
    merge.add_argument("--track-b-result", default="skipped")
    merge.add_argument("--relay-depth", type=int, default=int(os.environ.get("RELAY_DEPTH", "0") or 0))
    merge.add_argument("--mode", choices=("incremental", "full", "smoke_dry_run"), default="incremental")
    for name in ("stage-verified", "unresolved"):
        sub = commands.add_parser(name)
        sub.add_argument("--results", type=Path, required=True)
    commands.add_parser("issue")
    args = parser.parse_args()

    if args.action == "prepare":
        for key, value in prepare(os.environ).items():
            output(key, value)
    elif args.action == "shard-check":
        shard_check(args.shard, args.shard_total, set(filter(None, args.targets.split(","))))
    elif args.action == "tsukuba-check":
        check_tsukuba(args.year, args.mode)
    elif args.action == "consolidate":
        consolidate(
            args.year,
            args.input,
            set(filter(None, args.targets.split(","))),
            args.track_b_result,
            relay_depth=args.relay_depth,
            mode=args.mode,
        )
    elif args.action == "stage-verified":
        stage_verified(args.results)
    elif args.action == "unresolved":
        write_unresolved(args.results)
    else:
        write_issue()


if __name__ == "__main__":
    try:
        main()
    except (ValueError, RuntimeError, OSError) as failure:
        sys.exit(str(failure))
