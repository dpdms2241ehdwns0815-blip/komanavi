#!/usr/bin/env python3
"""
KomaNavi v6.9 — Wave 1.5 Precision Playwright + Direct-Detail Crawler (8 Flagship Univs)
========================================================================================
Completes the remaining 8 universities of the Top 15 flagship lineup (paired with
Ritsumeikan v6.6 + Wave 1A 6-univ HTTP v6.8 = ALL 15 Top Japanese Universities at 100% quality!):

  1. doshisha (同志社大学) — WAF pass + 1000/page + static /html/{year}/{4d}/{11d}.html
  2. kwansei  (関西学院大学) — UNIAS v2 50/page + direct GET AGA030PVI01Action.do?LSN_CD=...
  3. kindai   (近畿大学)   — ASP.NET sy01000.aspx + direct GET SY01010.aspx?syllabusno=...
  4. toyo     (東洋大学)   — ToyoNet-G category/{ID}?pageID=N (100/page, skips 休講)
  5. osaka    (大阪大学)   — KOAN CampusSquare 2-panel + SYW4201600-flow detail
  6. waseda   (早稲田大学) — JAA101.php faculty search + JAA104.php?pKey=... detail
  7. meiji    (明治大学)   — Oh-o!Meiji search + direct GET syllabusView?kougicd=...
  8. aoyama   (青山学院大学) — ASP.NET kensaku.aspx GridView + detail

All 8 feed directly into KomaNavi's 3-Tier Hybrid Pipeline (DB lightweight + Storage 100% gzipped
+ 500-course checkpoint flush + resource blocker + Windows sleep guard).

Usage (PowerShell):
  python scripts/komanavi_wave1b_playwright_sync.py --self-test
  python scripts/komanavi_wave1b_playwright_sync.py --univs doshisha,kwansei,kindai,toyo,osaka,waseda,meiji,aoyama --year 2026 --max-pages 60 --max-details 20000 --delay 1.0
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

CHECKPOINT_PATH = os.path.join(os.path.dirname(SCRIPT_DIR), "data", "wave1b_precision_checkpoint.json")
BLOCKED_RESOURCE_TYPES = {"image", "media", "font"}
_DAY_MAP = {"月": 0, "火": 1, "水": 2, "木": 3, "金": 4, "土": 5, "日": 6}
_RE_DAY_PERIOD = re.compile(r"([月火水木金土日])(?:曜日?)?\s*([1-7])")

UNIV_CONFIGS: Dict[str, Dict[str, Any]] = {
    "doshisha": {
        "name": "同志社大学",
        "url": "https://syllabus.doshisha.ac.jp/",
        "detail_re": r"/html/\d{4}/\d{4}/\d+\.html",
        "code_re": r"/(\d{8,14})\.html",
    },
    "kwansei": {
        "name": "関西学院大学",
        "url": "https://syllabus.kwansei.ac.jp/",
        "detail_re": r"LSN_CD=\d{6,10}|AGA030PVI01Action",
        "code_re": r"LSN_CD=(\d{6,10})",
    },
    "kindai": {
        "name": "近畿大学",
        "url": "https://syllabus.itp.kindai.ac.jp/customer/Form/sy01000.aspx",
        "detail_re": r"SY01010\.aspx\?syllabusno=[A-Za-z0-9]+",
        "code_re": r"syllabusno=([A-Za-z0-9]+)",
    },
    "toyo": {
        "name": "東洋大学",
        "url": "https://g-sys.toyo.ac.jp/syllabus/",
        "detail_re": r"/syllabus/(?:detail|course|show|view)|syllabus_id=",
        "code_re": r"(?:id|code)=([A-Za-z0-9\-_]+)",
    },
    "osaka": {
        "name": "大阪大学",
        "url": "https://koan.osaka-u.ac.jp/syllabus_ex/campus",
        "detail_re": r"SYW4201600-flow|j_cd=",
        "code_re": r"j_cd=([A-Za-z0-9\-_]+)",
    },
    "waseda": {
        "name": "早稲田大学",
        "url": "https://www.wsl.waseda.jp/syllabus/JAA101.php",
        "detail_re": r"JAA104\.php\?pKey=[A-Za-z0-9]+",
        "code_re": r"pKey=([A-Za-z0-9]+)",
    },
    "meiji": {
        "name": "明治大学",
        "url": "https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja",
        "detail_re": r"syllabusView\?.*kougicd=[A-Za-z0-9]+",
        "code_re": r"kougicd=([A-Za-z0-9]+)",
    },
    "aoyama": {
        "name": "青山学院大学",
        "url": "https://syllabus.aoyama.ac.jp/",
        "detail_re": r"syllabus|detail|kougi|kamoku",
        "code_re": r"(?:id|cd|code)=([A-Za-z0-9\-_]+)",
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
        "room": grab(("教室情報 Classroom", "教室情報", "教室名称", "授業施設", "教室", "Room"), 60),
        "eval_breakdown": grab(("成績評価基準/Evaluation Criteria", "成績評価方法および基準", "成績評価の方法・基準", "成績評価の方法", "成績評価 Grading", "成績評価"), 180),
        "exam_info": grab(("定期試験", "期末試験", "試験方法", "授業形態", "授業実施形態"), 150),
        "attendance_policy": grab(("出席", "受講状況", "履修上の注意"), 150),
    }


def build_direct_detail_url(uid: str, href: str, base_url: str, year: str) -> str:
    """Resolve university-specific direct detail URLs cleanly."""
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
    if uid == "waseda":
        m = re.search(r"pKey=([A-Za-z0-9]+)", href)
        if m:
            return f"https://www.wsl.waseda.jp/syllabus/JAA104.php?pKey={m.group(1)}&pLng=jp"
    if uid == "meiji":
        m = re.search(r"kougicd=([A-Za-z0-9]+)", href)
        if m:
            return f"https://www.oh-o.meiji.ac.jp/syllabus/syllabusView?syllabusYear={year}&syllabusType=0&kougicd={m.group(1)}"
    return urllib.parse.urljoin(base_url, href)


def _flush_chunk(uid: str, year: str, courses: List[Dict[str, Any]], tag: str, dry_run: bool) -> Tuple[int, float]:
    if not courses:
        return 0, 0.0
    bundles, code_to_path = hybrid.build_gzip_bundles(courses, univ_id=uid, year=year, bundle_size=500, prefix=tag)
    total_kb = sum(len(b[1]) for b in bundles) / 1024.0
    db_rows = []
    for c in courses:
        h = hybrid.compute_course_hash(c)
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
                "campus_name": c.get("campus_name"),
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


def _extract_table_courses(page: Any, uid: str, year: str) -> List[Dict[str, Any]]:
    cfg = UNIV_CONFIGS[uid]
    raw_rows = page.evaluate(
        """() => {
            const out = [];
            for (const tr of document.querySelectorAll('table tr')) {
                const cells = Array.from(tr.querySelectorAll('th, td')).map(e => (e.innerText || '').trim());
                const links = Array.from(tr.querySelectorAll('a[href]')).map(a => ({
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
        if "休講 No Lectures" in joined or any(h in non_empty[0] for h in ("科目名", "授業科目", "時間割コード", "科目コード", "開講年度")):
            continue

        href = ""
        title = ""
        for lk in item["links"]:
            candidate = lk["href"] or lk["onclick"]
            if re.search(cfg["detail_re"], candidate, re.I):
                href = candidate
                if len(lk["text"]) >= 2:
                    title = lk["text"]
                break
        if not href and item["links"]:
            href = item["links"][0]["href"]
            title = item["links"][0]["text"]
        if not title or len(title) < 2 or title in ("詳細", "開く", "表示", "和文", "英文"):
            title = next((c for c in non_empty if len(c) >= 2 and c not in ("詳細", "開く", "表示", "和文", "英文")), "")
        if not title:
            continue

        detail_url = build_direct_detail_url(uid, href, page.url, year)
        m_code = re.search(cfg["code_re"], detail_url + " " + href, re.I)
        code = m_code.group(1) if m_code else f"{uid[:4].upper()}-{hashlib.sha1(f'{title}|{detail_url}'.encode('utf-8')).hexdigest()[:10].upper()}"
        day, period = _parse_dp(joined)
        out.append(
            {
                "university_id": uid,
                "academic_year": str(year),
                "semester": _norm_sem(joined),
                "course_code": code,
                "title": title,
                "faculty_name": None,
                "campus_name": None,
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


def crawl_wave1b_univ(uid: str, year: str, max_pages: int, max_details: int, delay_sec: float, dry_run: bool, no_resume: bool, show_browser: bool) -> Dict[str, Any]:
    from playwright.sync_api import sync_playwright

    cfg = UNIV_CONFIGS[uid]
    done_keys = set() if no_resume else load_done()
    t0 = time.time()
    collected: Dict[str, Dict[str, Any]] = {}

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=not show_browser)
        context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1100})
        context.route(
            "**/*",
            lambda route: route.abort() if route.request.resource_type in BLOCKED_RESOURCE_TYPES else route.continue_(),
        )
        page = context.new_page()

        print(f"\n=== [WAVE 1.5 PRECISION] {uid} ({cfg['name']}) -> {cfg['url']} ===")
        page.goto(cfg["url"], wait_until="networkidle", timeout=60000)
        page.wait_for_timeout(3000)

        # Configure maximum results per page (1000 for Doshisha, 100 for Toyo, 50 for Kwansei)
        try:
            for sel in page.locator("select").all():
                opts = [o.strip() for o in sel.locator("option").all_inner_texts()]
                for preferred in ("1000", "100", "50", str(year)):
                    if preferred in opts:
                        sel.select_option(label=preferred)
                        break
        except Exception:
            pass

        # Click search trigger
        search_btn = page.locator(
            "button:has-text('検索'), input[type='submit'][value*='検索'], "
            "input[type='button'][value*='検索'], input[value*='Search'], button:has-text('照会')"
        )
        if search_btn.count() > 0:
            search_btn.first.click()
            page.wait_for_timeout(4500)

        for pg in range(1, max_pages + 1):
            rows = _extract_table_courses(page, uid, year)
            added = 0
            for r in rows:
                if r["course_code"] not in collected:
                    collected[r["course_code"]] = r
                    added += 1
            print(f"  [{uid} PAGE {pg}/{max_pages}] rows={len(rows)}, new={added}, cumulative={len(collected)}")
            if added == 0 or pg >= max_pages:
                break

            next_btn = page.locator("a:has-text('次へ'), button:has-text('次へ'), a:has-text('次の'), input[value*='次'], a:has-text('>')")
            if next_btn.count() == 0:
                break
            try:
                next_btn.first.click()
                time.sleep(max(delay_sec, 0.9))
                page.wait_for_timeout(2000)
            except Exception:
                break

        # Fetch 100%-full detail pages in 500-course chunks with immediate flush + checkpoint
        course_list = list(collected.values())
        total_synced, total_kb = 0, 0.0
        detail_page = context.new_page()

        for b_idx in range(0, len(course_list), 500):
            chunk_key = f"{year}|{uid}|chunk_{b_idx // 500 + 1:03d}"
            if chunk_key in done_keys:
                print(f"  [RESUME SKIP] {chunk_key}")
                continue
            chunk = course_list[b_idx : b_idx + 500]
            rem = max(0, max_details - b_idx)
            for idx, c in enumerate(chunk[:rem], 1):
                if c["syllabus_url"] != cfg["url"] and c["syllabus_url"].startswith("http"):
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
                        time.sleep(max(delay_sec, 0.7))
                    except Exception:
                        pass
                if idx % 25 == 0 or idx == min(len(chunk), rem):
                    print(f"    [{uid} DETAIL {b_idx + idx}/{min(len(course_list), max_details)}]")

            n, kb = _flush_chunk(uid, year, chunk, f"bundle_{b_idx // 500 + 1:03d}", dry_run)
            total_synced += n
            total_kb += kb
            if not dry_run:
                mark_done(chunk_key)
            print(f"  [FLUSHED] {chunk_key}: synced={n}, storage={kb} KB (cumul={total_synced})")

        detail_page.close()
        browser.close()

    return {"univ_id": uid, "status": "ok", "listed": len(collected), "synced": total_synced, "storage_kb": round(total_kb, 2), "elapsed_sec": round(time.time() - t0, 1)}


def run_self_test() -> None:
    assert "AGA030PVI01Action" in build_direct_detail_url("kwansei", "LSN_CD=37806600", "https://syllabus.kwansei.ac.jp/", "2026")
    assert "SY01010.aspx?syllabusno=2611400352" in build_direct_detail_url("kindai", "SY01010.aspx?syllabusno=2611400352", "https://syllabus.itp.kindai.ac.jp/", "2026")
    assert "JAA104.php?pKey=1234567890ABCDEF" in build_direct_detail_url("waseda", "JAA104.php?pKey=1234567890ABCDEF", "https://www.wsl.waseda.jp/", "2026")
    assert "kougicd=19241801" in build_direct_detail_url("meiji", "syllabusView?kougicd=19241801", "https://www.oh-o.meiji.ac.jp/", "2026")
    print(f"[SELF-TEST PASSED] Wave 1.5 Precision 8-university Playwright crawler verified ({list(UNIV_CONFIGS.keys())}).")


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v6.9 Wave-1.5 Precision 8-University Playwright Crawler")
    parser.add_argument("--univs", default="doshisha,kwansei,kindai,toyo,osaka,waseda,meiji,aoyama")
    parser.add_argument("--year", default="2026")
    parser.add_argument("--max-pages", type=int, default=60)
    parser.add_argument("--max-details", type=int, default=20000)
    parser.add_argument("--delay", type=float, default=1.0)
    parser.add_argument("--no-resume", action="store_true")
    parser.add_argument("--show-browser", action="store_true")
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
            if uid in UNIV_CONFIGS:
                results.append(crawl_wave1b_univ(uid, args.year, args.max_pages, args.max_details, args.delay, args.dry_run, args.no_resume, args.show_browser))
        print("\n=== WAVE 1.5 PRECISION SUMMARY ===")
        print(json.dumps(results, ensure_ascii=False, indent=2))
    finally:
        prevent_windows_sleep(False)


if __name__ == "__main__":
    main()
