"""Evaluate crawl coverage using the site's count or an observed historical floor."""

from __future__ import annotations

import argparse
from html.parser import HTMLParser
import json
import re
import sys
import unicodedata
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Mapping

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from lib.university_registry import registered_universities

EXPECTED_COUNTS_PATH = Path(__file__).resolve().parents[2] / "data" / "univ_expected_counts.json"
GRADE_MINIMUMS = {"A": 2500, "B": 1000}
UNDER_CRAWL_THRESHOLD = "UNDER_CRAWL_THRESHOLD"
PARTIAL_TIME_BUDGET = "PARTIAL_TIME_BUDGET"
DETAIL_INCOMPLETE_RATIO = "DETAIL_INCOMPLETE_RATIO"
SLOW_CRAWL_BOTTLENECK = "SLOW_CRAWL_BOTTLENECK"
COMPLETENESS_FAILURES = frozenset({
    UNDER_CRAWL_THRESHOLD,
    PARTIAL_TIME_BUDGET,
    DETAIL_INCOMPLETE_RATIO,
    SLOW_CRAWL_BOTTLENECK,
})
SLOW_DETAIL_AVG_SEC = 1.5
SLOW_DETAIL_MIN_SAMPLES = 20
SLOW_FULL_RUN_MAX_MIN = 60.0

_NUMBER = r"([0-9][0-9,]*)"
_CONTENTS = re.compile(
    rf"(?:総件数|検索結果|該当件数)\s*(?:は|[:：])?\s*(?:全\s*)?{_NUMBER}\s*(?:件|$)"
    rf"|全(?:部で)?\s*{_NUMBER}\s*件"
    rf"|{_NUMBER}\s*件中"
    rf"|{_NUMBER}\s*件\s*\(\s*\d+\s*/\s*\d+\s*\)"
    rf"|total\s*(?:items?|results?)?\s*:?\s*{_NUMBER}(?:\s*(?:items?|results?))?"
    rf"|\b(?:showing\s+)?[0-9,]+(?:\s*[-–]\s*[0-9,]+)?\s+of\s+{_NUMBER}\b(?![0-9,]|\s*pages?\b)",
    re.IGNORECASE,
)


class _PlainTextExtractor(HTMLParser):
    """Stdlib HTML text extractor used when `bs4` is not installed (e.g., CI prepare step)."""

    def __init__(self) -> None:
        super().__init__()
        self.parts: list[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in ("script", "style"):
            self._skip_depth += 1

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in ("script", "style") and self._skip_depth > 0:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0 and data:
            self.parts.append(data)


def _html_to_text(html: str) -> str:
    try:
        from bs4 import BeautifulSoup
    except ImportError:
        extractor = _PlainTextExtractor()
        extractor.feed(html or "")
        extractor.close()
        return " ".join(" ".join(extractor.parts).split())
    return BeautifulSoup(html, "html.parser").get_text(" ", strip=True)


def parse_site_reported_total(html: str) -> int | None:
    text = unicodedata.normalize("NFKC", _html_to_text(html))
    match = _CONTENTS.search(text)
    if match:
        return int(next(value for value in match.groups() if value is not None).replace(",", ""))
    return None


@dataclass(frozen=True)
class Coverage:
    discovered: int
    crawled: int
    detail_completed: int
    site_reported_total: int | None
    min_expected_courses: int
    threshold_source: str
    detail_completion_ratio: float
    failure_categories: tuple[str, ...]
    per_detail_sec: float | None = None
    estimated_full_min: float | None = None

    def to_summary(self) -> dict:
        return asdict(self)


class CompletenessOracle:
    def __init__(self, expected: Mapping | None = None):
        if expected is None:
            with EXPECTED_COUNTS_PATH.open(encoding="utf-8") as source:
                expected = json.load(source).get("universities", {})
        self.expected = expected

    def evaluate(
        self, university: str, year: str, grade: str, *,
        discovered: int, crawled: int, detail_completed: int,
        site_reported_total: int | None = None, existing_r2_count: int = 0,
        timed_out: bool = False, bounded_sample: bool = False,
        fetched_details: int | None = None, detail_elapsed_sec: float = 0.0,
        incremental_backfill: bool = False,
    ) -> Coverage:
        config = self.expected.get(university, {})
        history = config.get("years", {}).get(str(year), {})
        high_water = max(existing_r2_count, int(history.get("high_water_count") or 0))
        override_min = int(config["override_min_courses"]) if config.get("override_min_courses") is not None else None
        if site_reported_total is not None and site_reported_total > 0:
            minimum, source = site_reported_total * 90 // 100, "site_reported_total"
        elif high_water >= 500:
            hw_min = high_water * 85 // 100
            if override_min is not None and override_min > hw_min:
                minimum, source = override_min, "override_min_courses"
            else:
                minimum, source = hw_min, "r2_high_water"
        elif override_min is not None:
            minimum, source = override_min, "override_min_courses"
        else:
            minimum, source = GRADE_MINIMUMS.get(grade.upper(), 0), "grade"

        ratio = min(discovered, detail_completed) / discovered if discovered else 0.0
        failures = []
        if timed_out:
            failures.append(PARTIAL_TIME_BUDGET)
        if not bounded_sample:
            if min(discovered, crawled) < minimum:
                failures.append(UNDER_CRAWL_THRESHOLD)
            if grade.upper() in GRADE_MINIMUMS and discovered and detail_completed * 100 < discovered * 95:
                if PARTIAL_TIME_BUDGET not in failures:
                    failures.append(PARTIAL_TIME_BUDGET)
                failures.append(DETAIL_INCOMPLETE_RATIO)
        speed_count = detail_completed if fetched_details is None else fetched_details
        per_detail_sec: float | None = None
        estimated_full_min: float | None = None
        if speed_count > 0 and detail_elapsed_sec > 0.0:
            seconds_per_course = detail_elapsed_sec / speed_count
            basis_count = max(discovered, site_reported_total or 0, high_water, minimum, crawled, detail_completed)
            effective_basis = speed_count if incremental_backfill else basis_count
            estimated_minutes = seconds_per_course * effective_basis / 60.0
            per_detail_sec = round(seconds_per_course, 3)
            estimated_full_min = round(estimated_minutes, 1)
            if (
                (speed_count >= SLOW_DETAIL_MIN_SAMPLES and not incremental_backfill and seconds_per_course > SLOW_DETAIL_AVG_SEC)
                or (speed_count >= SLOW_DETAIL_MIN_SAMPLES and estimated_minutes > SLOW_FULL_RUN_MAX_MIN)
            ):
                failures.append(SLOW_CRAWL_BOTTLENECK)
        return Coverage(
            discovered, crawled, detail_completed, site_reported_total, minimum, source,
            ratio, tuple(failures), per_detail_sec, estimated_full_min,
        )


def refresh_expected_counts(year: str) -> None:
    """Reconcile remote catalogue counts with the local roster using read-only R2 calls."""
    from lib.db_skip_helper import load_env
    from lib.r2_direct_store import fetch_published_count_metadata

    load_env()
    previous = CompletenessOracle().expected if EXPECTED_COUNTS_PATH.is_file() else {}
    catalogue = fetch_published_count_metadata(year)
    universities = {}
    for university in registered_universities():
        uid = university["id"]
        config = dict(previous.get(uid, {}))
        years = dict(config.get("years", {}))
        meta = catalogue.get(university["db_id"], {})
        count = meta.get("count")
        prior = years.get(year, {})
        if count is not None:
            high_water = max(int(count), int(meta.get("high_water_count") or 0), int(prior.get("high_water_count") or 0))
            years[year] = {**prior, "existing_r2_count": int(count), "high_water_count": high_water}
        elif year not in years:
            years[year] = {"existing_r2_count": None, "high_water_count": None}
        universities[uid] = {"db_id": university["db_id"], "grade": university["grade"], **config, "years": years}
    payload = {"schema_version": 1, "universities": universities}
    temporary = EXPECTED_COUNTS_PATH.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(EXPECTED_COUNTS_PATH)
    print(f"R2 catalogue counts refreshed for {len(catalogue)} IDs in {year}")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description="Refresh the local expected counts from R2")
    cli.add_argument("--refresh-r2", metavar="ACADEMIC_YEAR", required=True)
    refresh_expected_counts(cli.parse_args().refresh_r2)
