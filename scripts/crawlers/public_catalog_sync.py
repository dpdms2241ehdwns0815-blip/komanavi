"""Run supported public catalogue adapters through the dedicated crawler pipeline."""

from __future__ import annotations

import json
import os
from functools import partial

from _base_sync import build_common_arg_parser, run_crawler_pipeline
from lib.failure_guard import in_maintenance_window
from lib.public_catalogs import PUBLIC_CATALOG_ENGINES, crawl_public_catalog, run_self_test
from lib.university_registry import registered_universities


def main() -> int:
    parser = build_common_arg_parser("public catalogue")
    parser.add_argument("--univ", choices=sorted(PUBLIC_CATALOG_ENGINES))
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return 0
    if args.univ is None:
        parser.error("--univ is required for crawling")
    school = next(row for row in registered_universities() if row["id"] == args.univ)
    if in_maintenance_window(school.get("maintenance_window_jst")):
        print("[SUMMARY_JSON] " + json.dumps({
            "univ_id": args.univ, "status": "maintenance_deferred", "crawled": 0,
        }))
        return 0
    # In production, stage full syllabus text in private R2.
    os.environ.setdefault("KOMANAVI_R2_DIRECT", "1")
    result = run_crawler_pipeline(
        univ_id=args.univ, engine_name=PUBLIC_CATALOG_ENGINES[args.univ], grade=school["grade"],
        year=args.year, mode=args.mode, skip_existing=args.skip_existing,
        max_faculties=args.max_faculties, max_pages=args.max_pages,
        max_details=args.max_details or (12 if args.dry_run else 0), delay=args.delay,
        dry_run=args.dry_run, min_avg_detail_chars=300,
        crawl_fn=partial(crawl_public_catalog, school),
    )
    return int(result["status"] != "ok")


if __name__ == "__main__":
    raise SystemExit(main())
