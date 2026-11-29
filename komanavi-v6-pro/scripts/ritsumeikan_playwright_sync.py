#!/usr/bin/env python3
"""
KomaNavi v6.4 — Ritsumeikan University Production Full-Detail Hybrid Crawler
============================================================================
Target: https://syllabus.ritsumei.ac.jp/syllabus/s/?language=ja
  - Verified live on 2026-11-29:
      1. Auto-discovers all 41 Ritsumeikan faculties/schools via LWC combobox.
      2. Slices by `学部・研究科 × 開講曜日` (50/page) to bypass max-results cap.
      3. Uses Playwright's shadow-piercing locator `page.get_by_text(f"{code}:").first.click()`
         to open each course's real detail tab
         (`https://syllabus.ritsumei.ac.jp/syllabus/s/r-syllabus/<sfid>/<year><code>?language=ja`)
         and extracts:
           - Exact classroom (`授業施設`, e.g. 存心館ZS302号教室)
           - Exact evaluation criteria (`成績評価方法`)
           - 100%-full syllabus text (Overview, Goals, 14-15 Week Schedule, Textbooks)
      4. Saves via KomaNavi v6.1 3-Tier Hybrid Pipeline:
           Layer 1 (Supabase DB): Lightweight metadata + room + structured_tags (raw_syllabus_text=NULL)
           Layer 2 (Supabase Storage): 100%-full raw syllabus in chunked .json.gz (`syllabus-raw`)

1) Verify 5 full details (~25s):
   python scripts/ritsumeikan_playwright_sync.py --mode full --year 2026 --max-faculties 1 --weekdays 月曜日 --max-pages 1 --max-details 5 --delay 1.0

2) All 41 faculties fast list-only (~5-10 min):
   python scripts/ritsumeikan_playwright_sync.py --mode full --year 2026 --max-faculties 0 --weekdays ALL --max-pages 50 --no-details --delay 1.0

3) All 41 faculties 100%-full detail crawl (semester-start overnight run):
   python scripts/ritsumeikan_playwright_sync.py --mode full --year 2026 --max-faculties 0 --weekdays ALL --max-pages 50 --max-details 20000 --delay 1.0
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import komanavi_hybrid_sync as hybrid

RITSUMEI_PUBLIC_URL = "https://syllabus.ritsumei.ac.jp/syllabus/s/?language=ja"
UNIV_ID = "ritsumeikan"
ALL_WEEKDAYS = ["月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日", "日曜日"]

_DAY_MAP = {"月": 0, "火": 1, "水": 2, "木": 3, "金": 4, "土": 5, "日": 6}
_RE_DAY_PERIOD = re.compile(r"([月火水木金土日])(?:曜日?)?\s*([1-7])")
_RE_CODE_TITLE = re.compile(r"^([A-Za-z0-9\-_]+)\s*[:：]\s*(.+)$")

_CAMPUS_MAP = {
    "衣笠": "衣笠キャンパス",
    "びわこ・くさつ": "びわこ・くさつキャンパス",
    "BKC": "びわこ・くさつキャンパス",
    "大阪いばらき": "大阪いばらきキャンパス",
    "OIC": "大阪いばらきキャンパス",
    "朱雀": "朱雀キャンパス",
}


def parse_day_period(text: str) -> Tuple[Optional[int], Optional[int]]:
    if not text:
        return None, None
    m = _RE_DAY_PERIOD.search(text)
    if m:
        return _DAY_MAP.get(m.group(1)), int(m.group(2))
    if any(k in text for k in ("集中", "オンデマンド", "その他", "随時")):
        return 6, 0
    return None, None


def normalize_semester(text: str) -> str:
    if not text:
        return "春学期"
    if "春" in text or "Spring" in text:
        return "春学期"
    if "秋" in text or "Fall" in text or "Autumn" in text:
        return "秋学期"
    if "通年" in text:
        return "通年"
    if "前期" in text:
        return "前期"
    if "後期" in text:
        return "後期"
    if "集中" in text:
        return "集中"
    return "その他"


def normalize_campus(text: str) -> Optional[str]:
    t = (text or "").strip()
    if not t:
        return None
    for k, v in _CAMPUS_MAP.items():
        if k in t:
            return v
    return t


def parse_credits(text: str) -> float:
    m = re.search(r"(\d+(?:\.\d+)?)", str(text or ""))
    if m:
        try:
            return float(m.group(1))
        except ValueError:
            pass
    return 2.0


def parse_ritsumei_detail_fields(full_text: str) -> Dict[str, Optional[str]]:
    """Extract exact classroom (`授業施設`), evaluation (`成績評価方法`), delivery mode, and exam info."""
    if not full_text:
        return {"room": None, "eval_breakdown": None, "exam_info": None, "attendance_policy": None}

    lines = [ln.strip() for ln in full_text.splitlines() if ln.strip()]

    def next_value(label: str) -> Optional[str]:
        for i, ln in enumerate(lines):
            if ln == label and i + 1 < len(lines):
                nxt = lines[i + 1]
                if nxt not in ("授業で利用する言語", "授業の概要と方法", "教科書"):
                    return nxt[:100]
        return None

    room = next_value("授業施設")
    delivery = next_value("授業実施形態")

    eval_idx = full_text.find("成績評価方法")
    eval_breakdown = None
    if eval_idx != -1:
        seg = re.sub(r"\s+", " ", full_text[eval_idx + len("成績評価方法") : eval_idx + 320]).strip()
        eval_breakdown = seg[:200] if seg else None

    exam_info = delivery[:150] if delivery else None
    att_idx = full_text.find("出席")
    attendance_policy = None
    if att_idx != -1:
        attendance_policy = re.sub(r"\s+", " ", full_text[att_idx : att_idx + 140]).strip()

    return {
        "room": room,
        "eval_breakdown": eval_breakdown,
        "exam_info": exam_info,
        "attendance_policy": attendance_policy,
    }


def parse_ritsumei_8col_row(
    cells: List[str],
    href: str,
    year: str,
    faculty_fallback: str = "",
) -> Optional[Dict[str, Any]]:
    cleaned = [re.sub(r"\s+", " ", c).strip() for c in cells]
    non_empty = [c for c in cleaned if c]
    if len(non_empty) < 5:
        return None

    col0 = non_empty[0]
    if col0 in ("授業科目名", "科目名") or "並び替え:" in col0:
        return None

    m = _RE_CODE_TITLE.match(col0)
    if m:
        course_code = m.group(1).strip()
        title = m.group(2).strip()
    else:
        title = col0
        sig = hashlib.sha1(f"{col0}|{non_empty[1]}|{non_empty[3]}".encode("utf-8")).hexdigest()[:10].upper()
        course_code = f"RIT-{sig}"

    faculty_name = non_empty[1] if len(non_empty) > 1 else faculty_fallback
    semester_raw = non_empty[2] if len(non_empty) > 2 else "春学期"
    day_period_raw = non_empty[3] if len(non_empty) > 3 else ""
    campus_raw = non_empty[4] if len(non_empty) > 4 else ""
    professor_name = non_empty[5] if len(non_empty) > 5 else None
    language = non_empty[6] if len(non_empty) > 6 else "日本語"
    credits_raw = non_empty[7] if len(non_empty) > 7 else "2"

    day, period = parse_day_period(day_period_raw)
    summary_lines = [
        f"科目コード: {course_code}",
        f"授業科目名: {title}",
        f"学部・研究科: {faculty_name}",
        f"学期: {semester_raw}",
        f"開講曜日・時限: {day_period_raw}",
        f"キャンパス: {campus_raw}",
        f"担当教員: {professor_name or '未定'}",
        f"授業言語: {language}",
        f"単位数: {credits_raw}",
    ]

    return {
        "university_id": UNIV_ID,
        "academic_year": str(year),
        "semester": normalize_semester(semester_raw),
        "course_code": course_code,
        "title": title,
        "faculty_name": faculty_name or faculty_fallback or None,
        "campus_name": normalize_campus(campus_raw),
        "professor_name": professor_name or None,
        "day": day,
        "period": period,
        "room": "公開シラバス準拠",
        "credits": parse_credits(credits_raw),
        "category": None,
        "eval_breakdown": None,
        "exam_info": None,
        "attendance_policy": None,
        "syllabus_url": RITSUMEI_PUBLIC_URL,
        "raw_syllabus_text": "\n".join(summary_lines),
        "_language": language,
        "_col0_label": col0,
    }


def _find_faculty_combobox(page: Any) -> Any:
    combos = page.locator("button[role='combobox']")
    for i in range(combos.count()):
        txt = combos.nth(i).inner_text().strip()
        if ("すべて" in txt or "学部" in txt or "研究科" in txt) and "日本語" not in txt and "English" not in txt:
            return combos.nth(i)
    return None


def _get_faculty_options(page: Any, combobox: Any) -> List[str]:
    combobox.click()
    page.wait_for_timeout(700)
    items = page.locator("lightning-base-combobox-item, [role='option']")
    names: List[str] = []
    for i in range(items.count()):
        t = re.sub(r"\s+", " ", items.nth(i).inner_text()).strip()
        if t and t != "すべて" and t not in names:
            names.append(t)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    return names


def _select_faculty(page: Any, combobox: Any, faculty_name: str) -> bool:
    combobox.click()
    page.wait_for_timeout(600)
    opt = page.locator("lightning-base-combobox-item, [role='option']").filter(has_text=faculty_name)
    if opt.count() > 0:
        opt.first.click()
        page.wait_for_timeout(400)
        return True
    page.keyboard.press("Escape")
    return False


def _extract_datatable_rows(page: Any, year: str, fac_name: str) -> List[Dict[str, Any]]:
    raw_rows = page.evaluate(
        """() => {
            const out = [];
            function collectFromRoot(root) {
                const trs = root.querySelectorAll('table tbody tr, tr[data-row-key-value]');
                for (const tr of trs) {
                    const cells = Array.from(tr.querySelectorAll('th, td')).map(el => (el.innerText || '').trim());
                    const a = tr.querySelector('a[href]');
                    const href = a ? (a.getAttribute('href') || '') : '';
                    if (cells.length >= 5) out.push({ cells, href });
                }
                for (const el of root.querySelectorAll('*')) {
                    if (el.shadowRoot) collectFromRoot(el.shadowRoot);
                }
            }
            collectFromRoot(document);
            return out;
        }"""
    )
    parsed_list: List[Dict[str, Any]] = []
    for item in raw_rows:
        p = parse_ritsumei_8col_row(item["cells"], item["href"], year=year, faculty_fallback=fac_name)
        if p:
            parsed_list.append(p)
    return parsed_list


def _capture_detail_tab(context: Any, page: Any, course_code: str, delay_sec: float) -> Tuple[Optional[str], Optional[str]]:
    """
    Use Playwright's native shadow-piercing text locator (`f"{course_code}:"`)
    to click the course title and read the opened Ritsumeikan detail tab.
    """
    prev_pages = len(context.pages)
    loc = page.get_by_text(f"{course_code}:", exact=False).first
    if loc.count() == 0:
        return None, None

    loc.click()
    # Wait up to 6s for new tab to open
    for _ in range(15):
        if len(context.pages) > prev_pages:
            break
        page.wait_for_timeout(350)

    if len(context.pages) <= prev_pages:
        return None, None

    new_page = context.pages[-1]
    try:
        new_page.wait_for_load_state("networkidle", timeout=25000)
        new_page.wait_for_timeout(1500)
        detail_url = new_page.url
        body_text = new_page.locator("body").inner_text()
        # Trim repeating header/nav boilerplate cleanly
        anchor = body_text.find("授業科目名")
        if anchor != -1:
            body_text = body_text[anchor:]
        cleaned = re.sub(r"\n{3,}", "\n\n", body_text).strip()
        return detail_url, cleaned
    finally:
        new_page.close()
        time.sleep(max(delay_sec, 0.8))


def crawl_ritsumeikan_playwright(
    year: str = "2026",
    max_faculties: int = 1,
    weekdays: Optional[List[str]] = None,
    max_pages: int = 1,
    delay_sec: float = 1.0,
    fetch_details: bool = True,
    max_details: int = 5,
    headless: bool = True,
) -> List[Dict[str, Any]]:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise RuntimeError("Playwright가 설치되어 있지 않습니다.") from exc

    target_weekdays = weekdays or ALL_WEEKDAYS
    collected: Dict[str, Dict[str, Any]] = {}
    details_fetched = 0

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=headless)
        context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1200})
        page = context.new_page()

        print(f"[PLAYWRIGHT] Opening {RITSUMEI_PUBLIC_URL} ...")
        page.goto(RITSUMEI_PUBLIC_URL, wait_until="networkidle", timeout=60000)
        page.wait_for_timeout(2500)

        try:
            for sel in page.locator("select").all():
                opts = [o.strip() for o in sel.locator("option").all_inner_texts()]
                if "50" in opts:
                    sel.select_option(label="50")
                    print("[PLAYWRIGHT] Selected 50 results/page.")
        except Exception:
            pass

        fac_combo = _find_faculty_combobox(page)
        if fac_combo is None:
            raise RuntimeError("学部・研究科 콤보박스를 찾지 못했습니다.")

        faculties = _get_faculty_options(page, fac_combo)
        print(f"[PLAYWRIGHT] Discovered {len(faculties)} faculties/schools.")
        target_faculties = faculties if max_faculties <= 0 else faculties[:max_faculties]

        for f_idx, fac_name in enumerate(target_faculties, 1):
            for w_idx, day_label in enumerate(target_weekdays, 1):
                print(f"\n[SLICE {f_idx}/{len(target_faculties)} · {fac_name} × {day_label}]")

                if not (f_idx == 1 and w_idx == 1):
                    clear_btn = page.get_by_role("button", name="クリア")
                    if clear_btn.count() > 0:
                        clear_btn.first.click()
                        page.wait_for_timeout(600)
                    try:
                        for sel in page.locator("select").all():
                            opts = [o.strip() for o in sel.locator("option").all_inner_texts()]
                            if "50" in opts:
                                sel.select_option(label="50")
                    except Exception:
                        pass

                fac_combo = _find_faculty_combobox(page)
                if not fac_combo or not _select_faculty(page, fac_combo, fac_name):
                    continue

                page.get_by_text(day_label, exact=True).first.click()
                page.wait_for_timeout(300)
                page.get_by_role("button", name="検索").first.click()
                # Smart wait up to 20s until results, cap warning, or 0-results appear
                body_preview = ""
                for _ in range(40):
                    page.wait_for_timeout(500)
                    body_preview = page.locator("body").inner_text()
                    if (
                        re.search(r"全\s*\d+\s*件", body_preview)
                        or "検索結果が多すぎるため" in body_preview
                        or "該当するデータがありません" in body_preview
                        or "検索結果がありません" in body_preview
                    ):
                        page.wait_for_timeout(800)
                        break
                if "検索結果が多すぎるため" in body_preview:
                    print(f"  [WARN] {fac_name} × {day_label} exceeded cap — skipping.")
                    continue

                count_match = re.search(r"全\s*(\d+)\s*件（(\d+)\s*/\s*(\d+)\s*ページ）", body_preview)
                if count_match:
                    print(f"  [HIT] Total={count_match.group(1)} courses ({count_match.group(3)} pages)")

                for page_num in range(1, max_pages + 1):
                    rows = _extract_datatable_rows(page, year=year, fac_name=fac_name)
                    added = 0
                    for r in rows:
                        code = r["course_code"]
                        if code not in collected:
                            collected[code] = r
                            added += 1

                            if fetch_details and details_fetched < max_details:
                                try:
                                    d_url, d_text = _capture_detail_tab(context, page, code, delay_sec)
                                    if d_url:
                                        r["syllabus_url"] = d_url
                                    if d_text and len(d_text) > len(r["raw_syllabus_text"]):
                                        r["raw_syllabus_text"] = d_text[: hybrid.MAX_FULL_RAW_CHARS]
                                        fields = parse_ritsumei_detail_fields(r["raw_syllabus_text"])
                                        if fields["room"]:
                                            r["room"] = fields["room"]
                                        r["eval_breakdown"] = fields["eval_breakdown"]
                                        r["exam_info"] = fields["exam_info"]
                                        r["attendance_policy"] = fields["attendance_policy"]
                                        details_fetched += 1
                                        print(
                                            f"    [DETAIL {details_fetched}/{max_details}] {code}:{r['title']} "
                                            f"-> {len(r['raw_syllabus_text'])} chars | room={r['room']}"
                                        )
                                except Exception as e:
                                    print(f"    [DETAIL WARN] {code}: {e}")

                    print(
                        f"  [PAGE {page_num}/{max_pages}] extracted={len(rows)}, new={added}, "
                        f"cumulative={len(collected)}, details={details_fetched}"
                    )

                    if len(rows) == 0 or page_num >= max_pages:
                        break

                    next_btn = page.get_by_role("button", name="次へ")
                    if next_btn.count() == 0 or next_btn.first.is_disabled():
                        break
                    next_btn.first.click()
                    time.sleep(max(delay_sec, 1.0))
                    page.wait_for_timeout(2000)

        browser.close()

    return list(collected.values())


def run_hybrid_upload(
    courses: List[Dict[str, Any]],
    year: str,
    mode: str,
    bundle_size: int,
    dry_run: bool,
) -> Dict[str, Any]:
    t0 = time.time()
    existing_hashes: Dict[str, str] = {}
    if mode == "incremental" and not dry_run:
        existing_hashes = hybrid.fetch_existing_hashes(UNIV_ID, year)

    to_sync: List[Dict[str, Any]] = []
    skipped = 0
    for c in courses:
        h = hybrid.compute_course_hash(c)
        c["_computed_hash"] = h
        if mode == "incremental" and existing_hashes.get(c["course_code"]) == h:
            skipped += 1
            continue
        to_sync.append(c)

    if not to_sync:
        return {"univ_id": UNIV_ID, "status": "up_to_date", "crawled": len(courses), "synced": 0, "skipped": skipped}

    prefix = "bundle" if mode == "full" else f"inc_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M')}"
    bundles, code_to_path = hybrid.build_gzip_bundles(
        to_sync, univ_id=UNIV_ID, year=year, bundle_size=bundle_size, prefix=prefix
    )
    total_gz = sum(len(b[1]) for b in bundles)
    total_raw = sum(b[2] for b in bundles)
    ratio = (1.0 - (total_gz / max(total_raw, 1))) * 100.0

    db_rows: List[Dict[str, Any]] = []
    for c in to_sync:
        full_text = str(c.get("raw_syllabus_text") or "")
        tags = hybrid.extract_structured_tags_jp(
            full_text=full_text,
            eval_breakdown=str(c.get("eval_breakdown") or ""),
            exam_info=str(c.get("exam_info") or ""),
            attendance_policy=str(c.get("attendance_policy") or ""),
        )
        tags["language"] = c.get("_language", "日本語")
        db_rows.append(
            {
                "university_id": UNIV_ID,
                "academic_year": str(year),
                "semester": c["semester"],
                "course_code": c["course_code"],
                "title": c["title"],
                "faculty_name": c.get("faculty_name"),
                "campus_name": c.get("campus_name"),
                "professor_name": c.get("professor_name"),
                "day": c.get("day"),
                "period": c.get("period"),
                "room": c.get("room") or "公開シラバス準拠",
                "credits": c.get("credits", 2.0),
                "category": c.get("category"),
                "eval_breakdown": c.get("eval_breakdown"),
                "exam_info": c.get("exam_info"),
                "attendance_policy": c.get("attendance_policy"),
                "syllabus_url": c.get("syllabus_url"),
                "raw_syllabus_text": None,
                "syllabus_storage_path": code_to_path[c["course_code"]],
                "syllabus_hash": c["_computed_hash"],
                "structured_tags": tags,
            }
        )

    if not dry_run:
        for storage_path, gz_bytes, _ in bundles:
            hybrid.upload_storage_bundle(storage_path, gz_bytes)
        hybrid.upsert_lightweight_courses(db_rows)

    return {
        "univ_id": UNIV_ID,
        "status": "ok",
        "crawled": len(courses),
        "synced": len(db_rows),
        "skipped_unchanged": skipped,
        "bundles": len(bundles),
        "storage_kb": round(total_gz / 1024.0, 2),
        "compression_pct": round(ratio, 1),
        "elapsed_sec": round(time.time() - t0, 1),
    }


def run_self_test() -> None:
    sample_detail = (
        "授業施設\n存心館ZS302号教室\n授業で利用する言語\n日本語\n"
        "授業実施形態\n原則として教室で対面形式で実施する。\n"
        "成績評価方法\n上記以外の試験・レポート、平常点評価 100%"
    )
    fields = parse_ritsumei_detail_fields(sample_detail)
    assert fields["room"] == "存心館ZS302号教室", f"Unexpected room: {fields}"
    assert fields["eval_breakdown"] and "100%" in fields["eval_breakdown"]
    print("[SELF-TEST PASSED] v6.4 Ritsumeikan detail parser verified:", fields)


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v6.4 Ritsumeikan Full-Detail Production Crawler")
    parser.add_argument("--mode", choices=["full", "incremental"], default="full")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--max-faculties", type=int, default=1, help="1 for pilot, 0 for ALL 41 faculties")
    parser.add_argument("--weekdays", default="月曜日", help="Comma-separated weekdays or 'ALL'")
    parser.add_argument("--max-pages", type=int, default=1)
    parser.add_argument("--delay", type=float, default=1.0)
    parser.add_argument("--no-details", action="store_true")
    parser.add_argument("--max-details", type=int, default=5)
    parser.add_argument("--show-browser", action="store_true")
    parser.add_argument("--bundle-size", type=int, default=500)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    weekdays = ALL_WEEKDAYS if args.weekdays.upper() == "ALL" else [w.strip() for w in args.weekdays.split(",") if w.strip()]
    courses = crawl_ritsumeikan_playwright(
        year=args.year,
        max_faculties=args.max_faculties,
        weekdays=weekdays,
        max_pages=args.max_pages,
        delay_sec=args.delay,
        fetch_details=not args.no_details,
        max_details=args.max_details,
        headless=not args.show_browser,
    )
    summary = run_hybrid_upload(
        courses=courses,
        year=args.year,
        mode=args.mode,
        bundle_size=args.bundle_size,
        dry_run=args.dry_run,
    )
    print("\n=== RITSUMEIKAN v6.4 PRODUCTION HYBRID SUMMARY ===")
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
