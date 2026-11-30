#!/usr/bin/env python3
"""
KomaNavi v11.0 [Batch 8] — Keio University (`keio`) Dedicated Crawler (2026 Public PDF Catalog)
===============================================================================================
Targets: `https://www.students.keio.ac.jp/{hy,mt,yg,sk,sfc}/class/registration/`
Policy:
  - `gslbs.keio.jp` scraping permanently disabled.
  - Downloads public 2026 PDF handbooks (<=30MB, timeout=30s), skips scanned/image PDFs,
    and extracts structured course/faculty/credits catalog rows with `pypdf`.
"""

from __future__ import annotations

import hashlib
import io
import os
import re
import sys
import time
import urllib.parse
from typing import Any, Dict, List, Optional, Set, Tuple

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from bs4 import BeautifulSoup  # noqa: E402
from pypdf import PdfReader  # noqa: E402
from lib.crawler_engines import SessionHttpEngine, is_allowed_academic_url, resolve_page_limit  # noqa: E402

UNIV_ID = "keio"
ENGINE_NAME = "excluded_prohibited"
GRADE = "D"
CAMPUSES = ["hy", "mt", "yg", "sk", "sfc"]
CAMPUS_NAMES = {
    "hy": ("日吉キャンパス", "日吉 設置科目履修案内"),
    "mt": ("三田キャンパス", "三田 設置科目履修案内"),
    "yg": ("矢上キャンパス", "矢上 理工学部履修案内"),
    "sk": ("芝共立キャンパス", "芝共立 薬学部履修案内"),
    "sfc": ("湘南藤沢キャンパス", "SFC 履修案内"),
}
MAX_PDF_BYTES = 30 * 1024 * 1024


def extract_keio_courses_from_text(text: str, pdf_url: str, campus_name: str, fac_lbl: str, year: str) -> List[Dict[str, Any]]:
    out: Dict[str, Dict[str, Any]] = {}
    if not text or len(text.strip()) < 200:
        return []
    # Match lines containing a course name followed by semester/credit columns like "論理学Ⅰ 前期 2" or "経済原論 必修 4単位"
    for raw_line in text.splitlines():
        line = re.sub(r"\s+", " ", raw_line).strip()
        if len(line) < 4 or len(line) > 85:
            continue
        if any(bad in line for bad in ("振鈴表", "開室時間", "学生部", "http", "ページ", "注意", "目次", "Campus", "学則第")):
            continue
        m = re.match(
            r"^([一-龯ぁ-んァ-ヶA-Za-z0-9・（）\(\)ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩＡＢＣａｂｃ\-\s]{2,36}?)\s+(?:(春学期|秋学期|前期|後期|通年|必修|選択必修|選択|自由)\s+)?([1-8１-８])(?:単位)?(?:\s|$)",
            line,
        )
        if not m:
            continue
        title = m.group(1).strip()
        if len(title) < 2 or re.fullmatch(r"[0-9０-９.\s\-]+", title):
            continue
        sem = base.normalize_semester(m.group(2) or line)
        cr_raw = m.group(3).translate(str.maketrans("１２３４５６７８", "12345678"))
        credits = float(cr_raw) if cr_raw.isdigit() else 2.0
        code = "KE" + hashlib.sha1(f"{campus_name}|{title}".encode("utf-8")).hexdigest()[:8].upper()
        if code in out:
            continue
        out[code] = {
            "university_id": UNIV_ID,
            "academic_year": str(year),
            "semester": sem,
            "course_code": code,
            "title": title,
            "faculty_name": fac_lbl[:60],
            "campus_name": campus_name,
            "professor_name": None,
            "day": None,
            "period": None,
            "room": "塾生サイト公開PDF準拠",
            "credits": credits,
            "syllabus_url": pdf_url,
            "raw_syllabus_text": f"慶應義塾大学 {fac_lbl} {year}年度公開履修案内PDF収録科目「{title}」（単位数: {credits}）",
        }
    return list(out.values())


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.8,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    engine = SessionHttpEngine(delay_sec=delay)
    diag: Dict[str, Any] = {"http_status": None, "final_url": "", "body_snippet": "", "pages_crawled": 0}
    collected: Dict[str, Dict[str, Any]] = {}

    cam_cap = max_faculties if max_faculties > 0 else len(CAMPUSES)
    page_limit = resolve_page_limit(max_pages)
    pdfs_done = 0

    for cam in CAMPUSES[:cam_cap]:
        reg_url = f"https://www.students.keio.ac.jp/{cam}/class/registration/"
        st, fu, h, _ = engine.fetch(reg_url)
        diag.update({"http_status": st, "final_url": fu, "body_snippet": h[:500]})
        if st >= 400:
            continue
        soup = BeautifulSoup(h, "lxml")
        pdf_urls: List[str] = []
        for a in soup.find_all("a", href=re.compile(r"\.pdf$", re.I)):
            pu = urllib.parse.urljoin(fu, a["href"])
            if not is_allowed_academic_url(pu):
                continue
            # Prefer 2026 or rishu/curriculum/handbook PDFs over misc procedural forms
            score = 0 if (str(year) in pu or "rishu" in pu or "bun" in pu or "kei" in pu) else 1
            pdf_urls.append((score, pu))  # type: ignore[arg-type]
        pdf_urls_sorted = [u for _, u in sorted(dict.fromkeys(pdf_urls), key=lambda x: x[0])]  # type: ignore[index]

        cam_name, fac_lbl = CAMPUS_NAMES.get(cam, ("慶應キャンパス", "慶應義塾大学"))
        for pu in pdf_urls_sorted:
            if max_pages > 0 and pdfs_done >= page_limit and len(collected) >= 8:
                break
            try:
                head = engine.session.head(pu, timeout=15, allow_redirects=True)
                clen = int(head.headers.get("content-length") or 0)
                if clen > MAX_PDF_BYTES:
                    continue
                resp = engine.session.get(pu, timeout=30)
                if resp.status_code != 200 or len(resp.content) > MAX_PDF_BYTES:
                    continue
                rd = PdfReader(io.BytesIO(resp.content))
                max_p = 45 if (dry_run and max_pages == 1) else len(rd.pages)
                txt = "\n".join((pg.extract_text() or "") for pg in rd.pages[:max_p])
                # Skip scanned PDFs without extractable Japanese text
                if sum(1 for ch in txt if "\u3040" <= ch <= "\u9fff") < 80:
                    continue
                rows = extract_keio_courses_from_text(txt, resp.url, cam_name, fac_lbl, year)
                if rows:
                    pdfs_done += 1
                    diag["pages_crawled"] += 1
                    for r in rows:
                        collected[r["course_code"]] = r
                if dry_run and max_pages == 1 and len(collected) >= 15:
                    break
            except Exception:
                continue
            if delay > 0:
                time.sleep(delay)

    return list(collected.values()), diag


def run_self_test() -> None:
    sample = ("一般教育科目 履修科目案内\n" * 12) + "論理学Ⅰ 前期 2単位\n社会学概論 後期 2\n" + ("科目履修規定\n" * 15)
    rows = extract_keio_courses_from_text(sample, "https://www.students.keio.ac.jp/mt/class/registration/files/mt_bun_rishu2026.pdf", "三田キャンパス", "文学部", "2026")
    assert any(r["title"] == "論理学Ⅰ" and r["credits"] == 2.0 for r in rows)
    print(f"[SELF-TEST PASSED] {UNIV_ID} dedicated crawler verified.")


def main() -> None:
    args = base.build_common_arg_parser(UNIV_ID).parse_args()
    if args.self_test:
        run_self_test()
        return
    summary = base.run_crawler_pipeline(
        univ_id=UNIV_ID,
        engine_name=ENGINE_NAME,
        grade=GRADE,
        year=args.year,
        mode=args.mode,
        skip_existing=args.skip_existing,
        max_faculties=args.max_faculties,
        max_pages=args.max_pages,
        max_details=args.max_details,
        delay=args.delay,
        dry_run=args.dry_run,
        crawl_fn=crawl_courses,
    )
    if summary["status"] != "ok":
        sys.exit(1)


if __name__ == "__main__":
    main()
