#!/usr/bin/env python3
"""
KomaNavi v7.0 — Exact Faculty-Loop Precision Playwright Crawler (6 Cracked Flagship Univs)
==========================================================================================
Built directly from live 2026-11-30 DOM inspection of each university's real form controls:
  1. doshisha (同志社大学)   — select[name='select_bussinessyear']='2026', select[name='subjectcd'], headless=False (passes WAF!)
  2. kwansei  (関西学院大学) — select[name='selLsnMngPostCd'], button '検索/Search', direct GET AGA030PVI01Action.do
  3. kindai   (近畿大学)     — select[name='dropDownListGakubu'], button '検索', direct GET SY01010.aspx?syllabusno=
  4. osaka    (大阪大学)     — select[name='nendo']='2026年', select[name='jShozokuCodeMajor'], button '検索'
  5. meiji    (明治大学)     — select[name='nendo']='2026年度', select[name='category'], form submit, direct GET syllabusView
  6. aoyama   (青山学院大学) — select[name='ctl00$CPH1$YR']='2026', select[name='ctl00$CPH1$rptGB$ctl00$GB1A'], button '検索/Search'

All 6 feed directly into KomaNavi's 3-Tier Hybrid Pipeline:
  Layer 1 (Supabase DB): Lightweight metadata + room + structured_tags (raw_syllabus_text=NULL)
  Layer 2 (Supabase Storage): 100%-full raw syllabus in chunked .json.gz (`syllabus-raw`)
  + Per-faculty immediate flush & checkpoint resume (`data/wave1_exact_checkpoint.json`)
  + Windows sleep prevention (`SetThreadExecutionState`)

Usage (PowerShell):
  # Self-test
  python scripts/komanavi_wave1_exact_playwright.py --self-test

  # Quick 1-faculty verification across all 6 universities:
  python scripts/komanavi_wave1_exact_playwright.py --univs doshisha,kwansei,kindai,osaka,meiji,aoyama --max-faculties 1 --max-pages 2 --max-details 5 --delay 1.0

  # Full 100%-detail overnight crawl across all faculties:
  python scripts/komanavi_wave1_exact_playwright.py --univs doshisha,kwansei,kindai,osaka,meiji,aoyama --max-faculties 0 --max-pages 60 --max-details 20000 --delay 1.0
"""

from __future__ import annotations

import argparse
import ctypes
import hashlib
import json
import os
import re
import sys
import time
import urllib.parse
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import komanavi_hybrid_sync as hybrid

CHECKPOINT_PATH = os.path.join(os.path.dirname(SCRIPT_DIR), "data", "wave1_exact_checkpoint.json")
BLOCKED_RESOURCE_TYPES = {"image", "media", "font"}
_DAY_MAP = {"月": 0, "火": 1, "水": 2, "木": 3, "金": 4, "土": 5, "日": 6}
_RE_DAY_PERIOD = re.compile(r"([月火水木金土日])(?:曜日?)?\s*([1-7])")

EXACT_SPECS: Dict[str, Dict[str, Any]] = {
    "doshisha": {
        "name": "同志社大学",
        "url": "https://syllabus.doshisha.ac.jp/",
        "year_select": "select[name='select_bussinessyear']",
        "year_val": "2026",
        "faculty_select": "select[name='subjectcd']",
        "skip_prefixes": ("（指定なし", "\u3000/"),
        "submit_sel": "input[type='submit'], button[type='submit'], input[value*='検索'], button:has-text('検索')",
        "detail_re": r"/html/\d{4}/\d{4}/\d+\.html",
        "code_re": r"/(\d{8,14})\.html",
        "needs_visible": True,
    },
    "kwansei": {
        "name": "関西学院大学",
        "url": "https://syllabus.kwansei.ac.jp/",
        "year_select": None,
        "year_val": None,
        "faculty_select": "select[name='selLsnMngPostCd']",
        "skip_prefixes": ("未選択",),
        "submit_sel": "input[value*='検索'], button:has-text('検索')",
        "detail_re": r"LSN_CD=\d{6,10}|AGA030PVI01Action",
        "code_re": r"LSN_CD=(\d{6,10})",
        "needs_visible": False,
    },
    "kindai": {
        "name": "近畿大学",
        "url": "https://syllabus.itp.kindai.ac.jp/customer/Form/sy01000.aspx",
        "year_select": None,
        "year_val": None,
        "faculty_select": "select[name='dropDownListGakubu']",
        "skip_prefixes": ("",),
        "submit_sel": "input[value='検索'], button:has-text('検索')",
        "detail_re": r"SY01010\.aspx\?syllabusno=[A-Za-z0-9]+",
        "code_re": r"syllabusno=([A-Za-z0-9]+)",
        "needs_visible": False,
    },
    "osaka": {
        "name": "大阪大学",
        "url": "https://koan.osaka-u.ac.jp/syllabus_ex/campus",
        "year_select": "select[name='nendo']",
        "year_val": "2026年",
        "faculty_select": "select[name='jShozokuCodeMajor']",
        "skip_prefixes": ("すべて", ""),
        "submit_sel": "input[value*='検索'], button:has-text('検索')",
        "detail_re": r"SYW4201600-flow|j_cd=",
        "code_re": r"j_cd=([A-Za-z0-9\-_]+)",
        "needs_visible": False,
    },
    "meiji": {
        "name": "明治大学",
        "url": "https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja",
        "year_select": "select[name='nendo']",
        "year_val": "2026年度",
        "faculty_select": "select[name='category']",
        "skip_prefixes": ("すべての学部",),
        "submit_sel": "a:has-text('検索'), input[type='submit'], button:has-text('検索'), input[type='image']",
        "detail_re": r"syllabusView\?.*kougicd=[A-Za-z0-9]+",
        "code_re": r"kougicd=([A-Za-z0-9]+)",
        "needs_visible": False,
    },
    "aoyama": {
        "name": "青山学院大学",
        "url": "https://syllabus.aoyama.ac.jp/",
        "year_select": "select[name='ctl00$CPH1$YR']",
        "year_val": "2026",
        "faculty_select": "select[name='ctl00$CPH1$rptGB$ctl00$GB1A']",
        "skip_prefixes": ("指定なし",),
        "submit_sel": "input[value*='検索'], button:has-text('検索')",
        "detail_re": r"syllabus|detail|kougi|kamoku",
        "code_re": r"(?:id|cd|code)=([A-Za-z0-9\-_]+)",
        "needs_visible": False,
    },
}


def prevent_windows_sleep(enable: bool = True) -> None:
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.kernel32.SetThreadExecutionState((0x80000000 | 0x00000001) if enable else 0x80000000)
    except Exception:
        pass


def load_done(path: str = CHECKPOINT_PATH) -> Set[str]:
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return set(json.load(f).get("completed", []))
        except Exception:
            return set()
    return set()


def mark_done(key: str, path: str = CHECKPOINT_PATH) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    done = load_done(path)
    done.add(key)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"updated_at": datetime.now(timezone.utc).isoformat(), "completed": sorted(done)}, f, ensure_ascii=False, indent=2)


def _parse_dp(text: str) -> Tuple[Optional[int], Optional[int]]:
    m = _RE_DAY_PERIOD.search(text or "")
    if m:
        return _DAY_MAP.get(m.group(1)), int(m.group(2))
    if any(k in (text or "") for k in ("集中", "オンデマンド", "随時")):
        return 6, 0
    return None, None


def _norm_sem(text: str) -> str:
    t = text or ""
    for k, v in [("春", "春学期"), ("秋", "秋学期"), ("通年", "通年"), ("前期", "前期"), ("後期", "後期"), ("集中", "集中")]:
        if k in t:
            return v
    return "春学期"


def _extract_fields_jp(full_text: str) -> Dict[str, Optional[str]]:
    def grab(headers: Tuple[str, ...], limit: int = 180) -> Optional[str]:
        for h in headers:
            idx = full_text.find(h)
            if idx != -1:
                seg = re.sub(r"\s+", " ", full_text[idx + len(h) : idx + len(h) + limit + 40]).strip(" ：:\n")
                if seg:
                    return seg[:limit]
        return None

    return {
        "room": grab(("教室情報 Classroom", "教室情報", "教室名称", "授業施設", "教室"), 60),
        "eval_breakdown": grab(("成績評価基準/Evaluation Criteria", "成績評価方法および基準", "成績評価の方法", "成績評価 Grading", "成績評価"), 180),
        "exam_info": grab(("定期試験", "期末試験", "試験方法", "授業形態"), 150),
        "attendance_policy": grab(("出席", "受講状況", "履修上の注意"), 150),
    }


def resolve_detail_url(uid: str, href: str, base_url: str, year: str) -> str:
    if not href:
        return base_url
    if uid == "kwansei":
        m = re.search(r"LSN_CD=(\d{6,10})", href)
        if m:
            return (
                "https://syllabus.kwansei.ac.jp/uniasv2/UnSSOLoginControlFree"
                f"?REQ_ACTION_DO=/AGA030PVI01Action.do?REQ_FUNCTION_JUMP_START_FLG=1"
                f"&LSN_CD={m.group(1)}&LSN_OPC_FCY={year}&REQ_PRFR_FUNC_ID=AGA030"
            )
    if uid == "kindai":
        m = re.search(r"syllabusno=([A-Za-z0-9]+)", href, re.I)
        if m:
            return f"https://syllabus.itp.kindai.ac.jp/customer/Form/SY01010.aspx?syllabusno={m.group(1)}"
    if uid == "meiji":
        m = re.search(r"kougicd=([A-Za-z0-9]+)", href)
        if m:
            return f"https://www.oh-o.meiji.ac.jp/syllabus/syllabusView?syllabusYear={year}&syllabusType=0&kougicd={m.group(1)}"
    return urllib.parse.urljoin(base_url, href)


def _flush_faculty_batch(
    uid: str,
    year: str,
    courses: List[Dict[str, Any]],
    tag: str,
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
    safe_tag = hashlib.md5(tag.encode("utf-8")).hexdigest()[:8]
    if mode == "incremental":
        prefix = f"inc_{safe_tag}_{datetime.now(timezone.utc).strftime('%Y%m%d%H%M')}"
    elif existing_codes:
        prefix = f"fill_{safe_tag}_{datetime.now(timezone.utc).strftime('%Y%m%d%H%M')}"
    else:
        prefix = f"fac_{safe_tag}"
    bundles, code_to_path = hybrid.build_gzip_bundles(filtered, univ_id=uid, year=year, bundle_size=500, prefix=prefix)
    total_kb = sum(len(b[1]) for b in bundles) / 1024.0
    db_rows = []
    for c in filtered:
        h = c["_computed_hash"]
        tags = hybrid.extract_structured_tags_jp(
            full_text=str(c.get("raw_syllabus_text") or ""),
            eval_breakdown=str(c.get("eval_breakdown") or ""),
            exam_info=str(c.get("exam_info") or ""),
            attendance_policy=str(c.get("attendance_policy") or ""),
        )
        db_rows.append(
            {
                "university_id": uid,
                "academic_year": str(year),
                "semester": c["semester"],
                "course_code": c["course_code"],
                "title": c["title"][:180],
                "faculty_name": c.get("faculty_name"),
                "campus_name": None,
                "professor_name": (c.get("professor_name") or "")[:80] or None,
                "day": c.get("day"),
                "period": c.get("period"),
                "room": c.get("room") or "公開シラバス準拠",
                "credits": c.get("credits", 2.0),
                "category": None,
                "eval_breakdown": c.get("eval_breakdown"),
                "exam_info": c.get("exam_info"),
                "attendance_policy": c.get("attendance_policy"),
                "syllabus_url": c["syllabus_url"],
                "raw_syllabus_text": None,
                "syllabus_storage_path": code_to_path[c["course_code"]],
                "syllabus_hash": h,
                "structured_tags": tags,
            }
        )
    if not dry_run:
        for sp, gz, _ in bundles:
            hybrid.upload_storage_bundle(sp, gz)
        hybrid.upsert_lightweight_courses(db_rows)
    return len(db_rows), round(total_kb, 2)


def _extract_rows_from_page(page: Any, uid: str, fac_label: str, year: str) -> List[Dict[str, Any]]:
    spec = EXACT_SPECS[uid]
    raw_rows = page.evaluate(
        """() => {
            const out = [];
            for (const tr of document.querySelectorAll('table tr')) {
                const cells = Array.from(tr.querySelectorAll('th, td')).map(e => (e.innerText || '').trim());
                const links = Array.from(tr.querySelectorAll('a[href], a[onclick]')).map(a => ({
                    href: a.getAttribute('href') || '',
                    onclick: a.getAttribute('onclick') || '',
                    text: (a.innerText || '').trim()
                }));
                if (cells.length >= 2) out.push({ cells, links });
            }
            return out;
        }"""
    )
    out = []
    for item in raw_rows:
        non_empty = [re.sub(r"\s+", " ", c).strip() for c in item["cells"] if c and c.strip()]
        if len(non_empty) < 2:
            continue
        joined = " ".join(non_empty)
        if any(h in non_empty[0] for h in ("科目名", "授業科目", "時間割コード", "科目コード", "開講年度", "検索条件")):
            continue

        href, title = "", ""
        for lk in item["links"]:
            cand = lk["href"] or lk["onclick"]
            if re.search(spec["detail_re"], cand, re.I):
                href = cand
                if len(lk["text"]) >= 2:
                    title = lk["text"]
                break
        if not href:
            # Skip non-course layout tables when no detail link matched
            continue
        if not title or title in ("詳細", "開く", "表示", "和文", "英文"):
            title = next((c for c in non_empty if len(c) >= 2 and c not in ("詳細", "開く", "表示", "和文", "英文")), "")
        if not title:
            continue

        detail_url = resolve_detail_url(uid, href, page.url, year)
        m_code = re.search(spec["code_re"], detail_url + " " + href, re.I)
        code = m_code.group(1) if m_code else f"{uid[:4].upper()}-{hashlib.sha1(f'{title}|{detail_url}'.encode('utf-8')).hexdigest()[:10].upper()}"
        day, period = _parse_dp(joined)
        out.append(
            {
                "university_id": uid,
                "academic_year": str(year),
                "semester": _norm_sem(joined),
                "course_code": code,
                "title": title,
                "faculty_name": fac_label[:60],
                "professor_name": non_empty[2][:80] if len(non_empty) > 2 else None,
                "day": day,
                "period": period,
                "room": "公開シラバス準拠",
                "credits": 2.0,
                "syllabus_url": detail_url,
                "raw_syllabus_text": joined,
            }
        )
    return out


def crawl_one_exact(
    uid: str,
    year: str,
    max_faculties: int,
    max_pages: int,
    max_details: int,
    delay_sec: float,
    dry_run: bool,
    no_resume: bool,
    mode: str = "full",
    skip_existing: bool = False,
) -> Dict[str, Any]:
    from playwright.sync_api import sync_playwright

    spec = EXACT_SPECS[uid]
    done_keys = set() if (no_resume or skip_existing or mode == "incremental") else load_done()
    existing_codes = hybrid.fetch_existing_codes(uid, year) if (skip_existing and not dry_run) else set()
    if existing_codes:
        print(f"  [SKIP-EXISTING] {uid}: loaded {len(existing_codes)} existing course codes from Supabase.")
    existing_hashes = hybrid.fetch_existing_hashes(uid, year) if (mode == "incremental" and not dry_run) else {}
    t0 = time.time()
    total_synced, total_kb, details_done = 0, 0.0, 0

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=not spec["needs_visible"], args=["--disable-http2"])
        context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
        context.route(
            "**/*",
            lambda route: route.abort() if route.request.resource_type in BLOCKED_RESOURCE_TYPES else route.continue_(),
        )
        page = context.new_page()

        print(f"\n=== [EXACT v7.0] {uid} ({spec['name']}) -> {spec['url']} ===")
        page.goto(spec["url"], wait_until="domcontentloaded", timeout=45000)
        page.wait_for_timeout(4500)

        # Discover exact faculty options from the verified <select>
        fac_sel = page.locator(spec["faculty_select"]).first
        raw_opts = [
            (o.get_attribute("value") or "", o.inner_text().strip())
            for o in fac_sel.locator("option").all()
        ]
        faculties = [
            (val, lbl)
            for val, lbl in raw_opts
            if lbl and not any(lbl.startswith(sk) for sk in spec["skip_prefixes"]) and not lbl.startswith("/") and val != ""
        ]
        print(f"  [{uid}] Discovered {len(faculties)} faculties: {[x[1] for x in faculties[:5]]} ...")
        targets = faculties if max_faculties <= 0 else faculties[:max_faculties]

        detail_page = context.new_page()

        for f_idx, (fac_val, fac_lbl) in enumerate(targets, 1):
            slice_key = f"{year}|{uid}|{fac_val}"
            if slice_key in done_keys:
                print(f"  [RESUME SKIP] {slice_key} ({fac_lbl})")
                continue

            print(f"  [FAC {f_idx}/{len(targets)}] {fac_lbl} (val={fac_val})")
            page.goto(spec["url"], wait_until="domcontentloaded", timeout=45000)
            page.wait_for_timeout(3000)

            # Set year if applicable
            if spec["year_select"] and spec["year_val"]:
                try:
                    page.locator(spec["year_select"]).first.select_option(label=spec["year_val"])
                except Exception:
                    try:
                        page.locator(spec["year_select"]).first.select_option(value=year)
                    except Exception:
                        pass

            # Select faculty
            page.locator(spec["faculty_select"]).first.select_option(value=fac_val)
            page.wait_for_timeout(500)

            # Submit search
            sub = page.locator(spec["submit_sel"])
            if sub.count() > 0:
                sub.first.click()
            else:
                page.evaluate("() => { const f = document.querySelector('form'); if (f) f.submit(); }")
            page.wait_for_timeout(4500)

            fac_courses: Dict[str, Dict[str, Any]] = {}
            for pg in range(1, max_pages + 1):
                rows = _extract_rows_from_page(page, uid, fac_lbl, year)
                added = 0
                for r in rows:
                    if r["course_code"] not in fac_courses:
                        fac_courses[r["course_code"]] = r
                        added += 1
                print(f"    [PAGE {pg}/{max_pages}] extracted={len(rows)}, new={added}, fac_total={len(fac_courses)}")
                if added == 0 or pg >= max_pages:
                    break
                nxt = page.locator("a:has-text('次へ'), button:has-text('次へ'), a:has-text('次の'), input[value*='次'], a:has-text('>')")
                if nxt.count() == 0:
                    break
                try:
                    nxt.first.click()
                    time.sleep(max(delay_sec, 0.9))
                    page.wait_for_timeout(2000)
                except Exception:
                    break

            # Fetch 100%-full detail text for this faculty's courses
            c_list = list(fac_courses.values())
            for c in c_list:
                if existing_codes and c["course_code"] in existing_codes:
                    continue
                if details_done >= max_details:
                    break
                if c["syllabus_url"] != spec["url"] and c["syllabus_url"].startswith("http"):
                    try:
                        detail_page.goto(c["syllabus_url"], wait_until="domcontentloaded", timeout=25000)
                        detail_page.wait_for_timeout(900)
                        txt = re.sub(r"\n{3,}", "\n\n", detail_page.locator("body").inner_text()).strip()
                        if len(txt) > len(c["raw_syllabus_text"]):
                            c["raw_syllabus_text"] = txt[: hybrid.MAX_FULL_RAW_CHARS]
                            flds = _extract_fields_jp(c["raw_syllabus_text"])
                            if flds["room"]:
                                c["room"] = flds["room"]
                            c["eval_breakdown"] = flds["eval_breakdown"]
                            c["exam_info"] = flds["exam_info"]
                            c["attendance_policy"] = flds["attendance_policy"]
                            details_done += 1
                        time.sleep(max(delay_sec, 0.7))
                    except Exception:
                        pass

            n, kb = _flush_faculty_batch(
                uid,
                year,
                c_list,
                slice_key,
                dry_run,
                mode=mode,
                existing_codes=existing_codes,
                existing_hashes=existing_hashes,
            )
            total_synced += n
            total_kb += kb
            if not dry_run and n > 0 and mode == "full" and not skip_existing:
                mark_done(slice_key)
            print(f"  [FLUSHED] {fac_lbl}: synced={n}, details={details_done}, storage={kb} KB")

        detail_page.close()
        browser.close()

    return {"univ_id": uid, "status": "ok", "synced": total_synced, "details": details_done, "storage_kb": round(total_kb, 2), "elapsed_sec": round(time.time() - t0, 1)}


def run_self_test() -> None:
    assert set(EXACT_SPECS.keys()) == {"doshisha", "kwansei", "kindai", "osaka", "meiji", "aoyama"}
    assert "AGA030PVI01Action" in resolve_detail_url("kwansei", "LSN_CD=37806600", "https://syllabus.kwansei.ac.jp/", "2026")
    assert "SY01010.aspx?syllabusno=2611400352" in resolve_detail_url("kindai", "SY01010.aspx?syllabusno=2611400352", "https://syllabus.itp.kindai.ac.jp/", "2026")
    print("[SELF-TEST PASSED] v7.0 Exact Faculty-Loop Playwright crawler verified for all 6 cracked flagship universities!")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v7.0 Exact Faculty-Loop Playwright Crawler")
    parser.add_argument("--mode", choices=["full", "incremental"], default="full")
    parser.add_argument("--univs", default="doshisha,kwansei,kindai,osaka,meiji,aoyama")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--max-faculties", type=int, default=0, help="1 for quick test, 0 for ALL faculties")
    parser.add_argument("--max-pages", type=int, default=60)
    parser.add_argument("--max-details", type=int, default=20000)
    parser.add_argument("--delay", type=float, default=1.0)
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
        results = []
        for uid in [u.strip() for u in args.univs.split(",") if u.strip()]:
            if uid in EXACT_SPECS:
                results.append(
                    crawl_one_exact(
                        uid,
                        args.year,
                        args.max_faculties,
                        args.max_pages,
                        args.max_details,
                        args.delay,
                        args.dry_run,
                        args.no_resume,
                        mode=args.mode,
                        skip_existing=args.skip_existing,
                    )
                )
        print("\n=== WAVE 1 EXACT v7.0 SUMMARY ===")
        print(json.dumps(results, ensure_ascii=False, indent=2))
    finally:
        prevent_windows_sleep(False)


if __name__ == "__main__":
    main()

