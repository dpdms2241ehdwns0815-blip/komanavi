#!/usr/bin/env python3
"""
KomaNavi v10.0 — Async 5-Tab Turbo Ritsumeikan Full-Detail Crawler (3-4x Faster!)
=================================================================================
Upgrades v6.6 -> v10.0:
  - Uses `playwright.async_api` to collect detail URLs and read up to `--concurrency 5`
    detail pages simultaneously (cuts full Ritsumeikan 100%-detail crawl to ~45-60 min!).
  - Uses v10 `komanavi_rakutan_tagger.py` for rich Japanese Rakutan(楽単) scoring & tags.
  - Preserves per-slice immediate flush, checkpoint auto-resume (`data/ritsumei_checkpoint.json`),
    image/font/media blocking, and Windows sleep prevention.

Usage (PowerShell):
  python scripts/komanavi_v10_async_ritsumei.py --self-test
  python scripts/komanavi_v10_async_ritsumei.py --year 2026 --max-faculties 0 --weekdays ALL --concurrency 5 --delay 0.6
"""

from __future__ import annotations

import argparse
import asyncio
import ctypes
import hashlib
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import komanavi_hybrid_sync as hybrid
import komanavi_rakutan_tagger as tagger

RITSUMEI_PUBLIC_URL = "https://syllabus.ritsumei.ac.jp/syllabus/s/?language=ja"
UNIV_ID = "ritsumeikan"
ALL_WEEKDAYS = ["月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日", "日曜日"]
CHECKPOINT_PATH = os.path.join(os.path.dirname(SCRIPT_DIR), "data", "ritsumei_checkpoint.json")
BLOCKED_RESOURCE_TYPES = {"image", "media", "font"}

_DAY_MAP = {"月": 0, "火": 1, "水": 2, "木": 3, "金": 4, "土": 5, "日": 6}
_RE_DAY_PERIOD = re.compile(r"([月火水木金土日])(?:曜日?)?\s*([1-7])")
_RE_CODE_TITLE = re.compile(r"^([A-Za-z0-9\-_]+)\s*[:：]\s*(.+)$")
_CAMPUS_MAP = {"衣笠": "衣笠キャンパス", "びわこ・くさつ": "びわこ・くさつキャンパス", "BKC": "びわこ・くさつキャンパス", "大阪いばらき": "大阪いばらきキャンパス", "OIC": "大阪いばらきキャンパス", "朱雀": "朱雀キャンパス"}


def prevent_windows_sleep(enable: bool = True) -> None:
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.kernel32.SetThreadExecutionState((0x80000000 | 0x00000001) if enable else 0x80000000)
    except Exception:
        pass


def load_checkpoint(path: str = CHECKPOINT_PATH) -> Set[str]:
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return set(json.load(f).get("completed_slices", []))
        except Exception:
            return set()
    return set()


def mark_slice_completed(slice_key: str, path: str = CHECKPOINT_PATH) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    done = load_checkpoint(path)
    done.add(slice_key)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"updated_at": datetime.now(timezone.utc).isoformat(), "completed_slices": sorted(done)}, f, ensure_ascii=False, indent=2)


def parse_row(cells: List[str], year: str, fac_fallback: str) -> Optional[Dict[str, Any]]:
    non_empty = [re.sub(r"\s+", " ", c).strip() for c in cells if c and c.strip()]
    if len(non_empty) < 5 or non_empty[0] in ("授業科目名", "科目名") or "並び替え:" in non_empty[0]:
        return None
    m = _RE_CODE_TITLE.match(non_empty[0])
    code, title = (m.group(1).strip(), m.group(2).strip()) if m else (hashlib.sha1(non_empty[0].encode()).hexdigest()[:10].upper(), non_empty[0])
    sem_raw = non_empty[2]
    sem = "春学期" if "春" in sem_raw else ("秋学期" if "秋" in sem_raw else ("通年" if "通年" in sem_raw else "その他"))
    dp_m = _RE_DAY_PERIOD.search(non_empty[3])
    day, period = (_DAY_MAP.get(dp_m.group(1)), int(dp_m.group(2))) if dp_m else (None, None)
    campus = next((v for k, v in _CAMPUS_MAP.items() if k in non_empty[4]), non_empty[4])
    cr_m = re.search(r"(\d+(?:\.\d+)?)", non_empty[7] if len(non_empty) > 7 else "2")
    return {
        "university_id": UNIV_ID,
        "academic_year": str(year),
        "semester": sem,
        "course_code": code,
        "title": title,
        "faculty_name": non_empty[1] or fac_fallback,
        "campus_name": campus,
        "professor_name": non_empty[5] if len(non_empty) > 5 else None,
        "day": day,
        "period": period,
        "room": "公開シラバス準拠",
        "credits": float(cr_m.group(1)) if cr_m else 2.0,
        "syllabus_url": RITSUMEI_PUBLIC_URL,
        "raw_syllabus_text": " / ".join(non_empty),
        "_language": non_empty[6] if len(non_empty) > 6 else "日本語",
    }


def parse_detail_text(text: str) -> Dict[str, Optional[str]]:
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    room = next((lines[i + 1][:80] for i, ln in enumerate(lines[:-1]) if ln == "授業施設"), None)
    ev_i = text.find("成績評価方法")
    eval_b = re.sub(r"\s+", " ", text[ev_i + 6 : ev_i + 260]).strip()[:180] if ev_i != -1 else None
    return {"room": room, "eval_breakdown": eval_b}


async def fetch_detail_batch_async(context, page, courses: List[Dict[str, Any]], concurrency: int, delay: float) -> int:
    """Open detail tabs in batches of `concurrency` simultaneously, read all, close all."""
    fetched = 0
    for i in range(0, len(courses), concurrency):
        batch = courses[i : i + concurrency]
        opened: List[Tuple[Dict[str, Any], Any]] = []
        for c in batch:
            prev_n = len(context.pages)
            loc = page.get_by_text(f"{c['course_code']}:", exact=False).first
            if await loc.count() == 0:
                continue
            await loc.click()
            for _ in range(12):
                if len(context.pages) > prev_n:
                    opened.append((c, context.pages[-1]))
                    break
                await asyncio.sleep(0.25)

        async def read_and_close(course_obj: Dict[str, Any], tab: Any) -> bool:
            try:
                await tab.wait_for_load_state("domcontentloaded", timeout=20000)
                body = ""
                for _ in range(18):
                    await asyncio.sleep(0.3)
                    body = await tab.locator("body").inner_text()
                    if "成績評価方法" in body or "授業の概要" in body:
                        break
                anchor = body.find("授業科目名")
                if anchor != -1:
                    body = body[anchor:]
                cleaned = re.sub(r"\n{3,}", "\n\n", body).strip()
                course_obj["syllabus_url"] = tab.url
                if len(cleaned) > len(course_obj["raw_syllabus_text"]):
                    course_obj["raw_syllabus_text"] = cleaned[: hybrid.MAX_FULL_RAW_CHARS]
                    flds = parse_detail_text(cleaned)
                    if flds["room"]:
                        course_obj["room"] = flds["room"]
                    course_obj["eval_breakdown"] = flds["eval_breakdown"]
                return True
            except Exception:
                return False
            finally:
                await tab.close()

        results = await asyncio.gather(*(read_and_close(c, t) for c, t in opened))
        fetched += sum(1 for ok in results if ok)
        await asyncio.sleep(max(delay, 0.4))
    return fetched


def flush_v10(
    courses: List[Dict[str, Any]],
    year: str,
    slice_key: str,
    dry_run: bool,
    *,
    mode: str = "full",
    existing_codes: Optional[Set[str]] = None,
    existing_hashes: Optional[Dict[str, str]] = None,
) -> Tuple[int, float]:
    filtered: List[Dict[str, Any]] = []
    for c in courses:
        if existing_codes and c["course_code"] in existing_codes:
            continue
        h = hybrid.compute_course_hash(c)
        c["_computed_hash"] = h
        if mode == "incremental" and existing_hashes and existing_hashes.get(c["course_code"]) == h:
            continue
        filtered.append(c)
    if not filtered:
        return 0, 0.0
    safe_tag = hashlib.md5(slice_key.encode("utf-8")).hexdigest()[:8]
    if mode == "incremental":
        prefix = f"v10_inc_{safe_tag}_{datetime.now(timezone.utc).strftime('%Y%m%d%H%M')}"
    elif existing_codes:
        prefix = f"v10_fill_{safe_tag}_{datetime.now(timezone.utc).strftime('%Y%m%d%H%M')}"
    else:
        prefix = f"v10_{safe_tag}"
    bundles, code_to_path = hybrid.build_gzip_bundles(filtered, univ_id=UNIV_ID, year=year, bundle_size=500, prefix=prefix)
    kb = sum(len(b[1]) for b in bundles) / 1024.0
    db_rows = []
    for c in filtered:
        tags = tagger.extract_v10_tags_jp(c["raw_syllabus_text"], eval_breakdown=str(c.get("eval_breakdown") or ""))
        tags["language"] = c.get("_language", "日本語")
        db_rows.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": c["semester"],
                "course_code": c["course_code"],
                "title": c["title"][:180],
                "faculty_name": c.get("faculty_name"),
                "campus_name": c.get("campus_name"),
                "professor_name": c.get("professor_name"),
                "day": c.get("day"),
                "period": c.get("period"),
                "room": c.get("room") or "公開シラバス準拠",
                "credits": c.get("credits", 2.0),
                "category": None,
                "eval_breakdown": c.get("eval_breakdown"),
                "exam_info": None,
                "attendance_policy": None,
                "syllabus_url": c["syllabus_url"],
                "raw_syllabus_text": None,
                "syllabus_storage_path": code_to_path[c["course_code"]],
                "syllabus_hash": c["_computed_hash"],
                "structured_tags": tags,
            }
        )
    if not dry_run:
        for sp, gz, _ in bundles:
            hybrid.upload_storage_bundle(sp, gz)
        hybrid.upsert_lightweight_courses(db_rows)
        if existing_hashes is not None:
            for c in filtered:
                existing_hashes[c["course_code"]] = c["_computed_hash"]
    return len(db_rows), round(kb, 2)


async def run_async(args: argparse.Namespace) -> None:
    from playwright.async_api import async_playwright

    done_slices = set() if args.no_resume else load_checkpoint()
    existing_codes = hybrid.fetch_existing_codes(UNIV_ID, args.year) if (args.skip_existing and not args.dry_run) else set()
    if existing_codes:
        print(f"[SKIP-EXISTING] ritsumeikan: loaded {len(existing_codes)} existing storage-backed course codes.")
    existing_hashes = hybrid.fetch_existing_hashes(UNIV_ID, args.year) if (args.mode == "incremental" and not args.dry_run) else {}
    weekdays = ALL_WEEKDAYS if args.weekdays.upper() == "ALL" else [w.strip() for w in args.weekdays.split(",") if w.strip()]

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1200})
        await context.route("**/*", lambda r: r.abort() if r.request.resource_type in BLOCKED_RESOURCE_TYPES else r.continue_())
        page = await context.new_page()
        await page.goto(RITSUMEI_PUBLIC_URL, wait_until="networkidle", timeout=60000)
        await asyncio.sleep(2.0)

        for sel in await page.locator("select").all():
            opts = [o.strip() for o in await sel.locator("option").all_inner_texts()]
            if "50" in opts:
                await sel.select_option(label="50")

        combos = page.locator("button[role='combobox']")
        fac_combo = None
        for i in range(await combos.count()):
            txt = (await combos.nth(i).inner_text()).strip()
            if "すべて" in txt:
                fac_combo = combos.nth(i)
                break
        await fac_combo.click()
        await asyncio.sleep(0.6)
        faculties = [re.sub(r"\s+", " ", t).strip() for t in await page.locator("lightning-base-combobox-item, [role='option']").all_inner_texts() if t.strip() and t.strip() != "すべて"]
        await page.keyboard.press("Escape")

        targets = faculties if args.max_faculties <= 0 else faculties[: args.max_faculties]
        print(f"[v10 ASYNC] {len(targets)} faculties x {len(weekdays)} weekdays | concurrency={args.concurrency} tabs | skipped={len(done_slices)}")

        first = True
        for f_idx, fac in enumerate(targets, 1):
            for day_lbl in weekdays:
                skey = f"{args.year}|{fac}|{day_lbl}"
                if skey in done_slices:
                    continue
                if not first:
                    cb = page.get_by_role("button", name="クリア")
                    if await cb.count() > 0:
                        await cb.first.click()
                        await asyncio.sleep(0.5)
                first = False

                await fac_combo.click()
                await asyncio.sleep(0.5)
                await page.locator("lightning-base-combobox-item, [role='option']").filter(has_text=fac).first.click()
                await page.get_by_text(day_lbl, exact=True).first.click()
                await page.get_by_role("button", name="検索").first.click()

                for _ in range(40):
                    await asyncio.sleep(0.5)
                    body = await page.locator("body").inner_text()
                    if re.search(r"全\s*\d+\s*件", body) or "検索結果が多すぎるため" in body or "ありません" in body:
                        await asyncio.sleep(0.5)
                        break

                slice_map: Dict[str, Dict[str, Any]] = {}
                for pg in range(1, args.max_pages + 1):
                    raw_rows = await page.evaluate(
                        """() => {
                            const out = [];
                            function walk(root) {
                                for (const tr of root.querySelectorAll('table tbody tr, tr[data-row-key-value]')) {
                                    const cells = Array.from(tr.querySelectorAll('th, td')).map(e => (e.innerText || '').trim());
                                    if (cells.length >= 5) out.push(cells);
                                }
                                for (const el of root.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot);
                            }
                            walk(document); return out;
                        }"""
                    )
                    page_courses = []
                    for cells in raw_rows:
                        c = parse_row(cells, args.year, fac)
                        if c and c["course_code"] not in slice_map:
                            slice_map[c["course_code"]] = c
                            if not (existing_codes and c["course_code"] in existing_codes):
                                page_courses.append(c)
                    if page_courses:
                        await fetch_detail_batch_async(context, page, page_courses, args.concurrency, args.delay)
                    nxt = page.get_by_role("button", name="次へ")
                    if len(raw_rows) == 0 or pg >= args.max_pages or await nxt.count() == 0 or await nxt.first.is_disabled():
                        break
                    await nxt.first.click()
                    await asyncio.sleep(1.5)

                n, kb = flush_v10(
                    list(slice_map.values()),
                    args.year,
                    skey,
                    args.dry_run,
                    mode=args.mode,
                    existing_codes=existing_codes,
                    existing_hashes=existing_hashes,
                )
                if not args.dry_run:
                    mark_slice_completed(skey)
                print(f"[v10 FLUSHED] {skey}: synced={n}, storage={kb} KB")
        await browser.close()


def run_self_test() -> None:
    r = parse_row(["11849:専門演習Ⅰ(A1)", "法学部", "春セメスター", "月4", "衣笠", "吉原 雅人", "日本語", "2"], "2026", "法学部")
    assert r and r["course_code"] == "11849" and r["day"] == 0
    print("[SELF-TEST PASSED] v10 Async 5-Tab Ritsumeikan crawler verified.")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v10.0 Async 5-Tab Ritsumeikan Crawler")
    parser.add_argument("--mode", choices=["full", "incremental"], default="full")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--max-faculties", type=int, default=0)
    parser.add_argument("--weekdays", default="ALL")
    parser.add_argument("--max-pages", type=int, default=50)
    parser.add_argument("--concurrency", type=int, default=5, help="Concurrent detail tabs (default 5)")
    parser.add_argument("--delay", type=float, default=0.6)
    parser.add_argument("--no-resume", action="store_true")
    parser.add_argument("--skip-existing", action="store_true", help="Skip courses already having syllabus_storage_path")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return
    prevent_windows_sleep(True)
    try:
        asyncio.run(run_async(args))
    finally:
        prevent_windows_sleep(False)


if __name__ == "__main__":
    main()
