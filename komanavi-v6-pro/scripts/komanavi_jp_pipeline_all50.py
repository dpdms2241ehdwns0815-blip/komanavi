#!/usr/bin/env python3
"""
KomaNavi v5 Production Pipeline (Japanese-Only / Multi-University Adapters + On-Demand Gemini 4 Neon)
=====================================================================================================
실서비스 전수 DB(1대학 수천~1만+ 강의) 구축을 위한 로컬/서버 실행용 파이프라인입니다.
- 언어 정책: 100% 일본어 전용 (한국어/영어 필드 완전 제거)
- 지원 어댑터 (7개 주요 대학 + 범용 CampusSquare/HTML 파서):
  1) utokyo   : 東京大学授業カタログ (https://catalog.he.u-tokyo.ac.jp/)
  2) osaka    : 大阪大学 KOAN 外部公開シラバス (https://koan.osaka-u.ac.jp/syllabus_ex/campus)
  3) tsukuba  : 筑波大学 KdB 公式CSVインポーター + 個別URLパーサー (https://kdb.tsukuba.ac.jp/)
  4) waseda   : 早稲田大学 Webシラバス検索 (https://www.wsl.waseda.jp/syllabus/JAA101.php -> JAA104.php)
  5) keio     : 慶應義塾大学 ローカル保存HTML/CSVパーサー (※自動大量取得禁止規定を厳守)
  6) meiji    : 明治大学 Oh-o! Meiji 公開シラバス (https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja)
  7) doshisha : 同志社大学 公開シラバスHTML (https://syllabus.doshisha.ac.jp/)
- 2단계: Supabase `courses` 테이블 대량 Upsert (AI 토큰 비용 0원)
- 3단계: 인기/필수 강의 사전 생성 또는 사용자 첫 클릭 시 온디맨드 `gemini-4-neon` 호출 -> `course_ai_tips` 캐싱

필요 패키지:
  pip install requests beautifulsoup4 google-genai supabase
환경변수:
  export GEMINI_API_KEY="..."
  export SUPABASE_URL="https://xxxx.supabase.co"
  export SUPABASE_SERVICE_ROLE_KEY="..."
"""

from __future__ import annotations

import argparse
import csv
import glob
import json
import os
import re
import time
import urllib.robotparser
from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass
from typing import Any, Dict, Iterable, List, Optional
from urllib.parse import parse_qs, urljoin, urlparse

import requests
from bs4 import BeautifulSoup
try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"))
    load_dotenv()
except ImportError:
    pass

# =============================================================================
# 1. 데이터 모델 및 공통 유틸리티 (일본어 전용)
# =============================================================================

@dataclass
class RawCourseJP:
    university_id: str
    academic_year: str
    semester: str
    course_code: str
    title: str
    faculty_name: str
    campus_name: str
    professor_name: str
    day: int
    period: int
    room: str
    credits: float
    category: str
    eval_breakdown: str
    exam_info: str
    attendance_policy: str
    syllabus_url: str
    raw_syllabus_text: str


DAY_MAP = {"月": 0, "火": 1, "水": 2, "木": 3, "金": 4, "土": 5}


def parse_day_period(text: str) -> tuple[int, int]:
    """例: '火曜3限' / 'S1: 火曜3限、A1: 月曜5限' / '月3,4' / '水2' -> (day, period)"""
    m_pair = re.search(r"([月火水木金土])(?:曜(?:日)?)?\s*([1-6])\s*限?", text)
    if m_pair:
        return DAY_MAP[m_pair.group(1)], int(m_pair.group(2))
    day = 6
    period = 0
    best_idx = len(text) + 1
    for k, v in DAY_MAP.items():
        idx = text.find(k)
        if idx != -1 and idx < best_idx:
            best_idx = idx
            day = v
    m = re.search(r"(?<![A-Za-z])([1-6])\s*限?", text)
    if m:
        period = int(m.group(1))
    return day, period


def infer_semester(text: str) -> str:
    if any(k in text for k in ("春学期", "Sセメスター", "前期", "春AB", "春A", "春B", "春C")):
        return "春学期"
    if any(k in text for k in ("秋学期", "Aセメスター", "後期", "秋AB", "秋A", "秋B", "秋C")):
        return "秋学期"
    has_s = bool(re.search(r"\bS[12]?\b", text))
    has_a = bool(re.search(r"\b(?:A[12]?|W)\b", text))
    if has_s and has_a:
        return "通年"
    if has_s:
        return "Sセメスター"
    if has_a:
        return "Aセメスター"
    if "集中" in text:
        return "集中"
    return "通年"


def parse_credits(text: str, default: float = 2.0) -> float:
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:単位)?", str(text))
    return float(m.group(1)) if m else default


def check_robots_allowed(base_url: str, target_url: str, user_agent: str = "KomaNaviBot/1.0") -> bool:
    rp = urllib.robotparser.RobotFileParser()
    rp.set_url(urljoin(base_url, "/robots.txt"))
    try:
        rp.read()
        return rp.can_fetch(user_agent, target_url)
    except Exception:
        return True


def write_jsonl(courses: Iterable[RawCourseJP], output_jsonl: str) -> int:
    count = 0
    with open(output_jsonl, "w", encoding="utf-8") as fout:
        for c in courses:
            fout.write(json.dumps(asdict(c), ensure_ascii=False) + "\n")
            count += 1
    return count


# =============================================================================
# 2. 대학별 공개 시라버스 크롤러/임포터 어댑터 베이스
# =============================================================================

class BaseSyllabusAdapter(ABC):
    university_id: str
    university_name: str
    base_url: str
    allows_auto_crawl: bool = True

    def __init__(self, delay_sec: float = 1.5) -> None:
        self.delay_sec = max(delay_sec, 1.0)  # 최소 1초 이상 정중 크롤링 강제
        self.session = requests.Session()
        self.session.headers.update({
            "User-Agent": "KomaNaviBot/1.0 (+academic-syllabus-indexer; polite-rate-limit)"
        })

    def _polite_get(self, url: str) -> Optional[requests.Response]:
        if not check_robots_allowed(self.base_url, url):
            print(f"[SKIP] robots.txt disallows: {url}")
            return None
        time.sleep(self.delay_sec)
        resp = self.session.get(url, timeout=25)
        if resp.status_code != 200:
            print(f"[WARN] HTTP {resp.status_code}: {url}")
            return None
        resp.encoding = resp.apparent_encoding or "utf-8"
        return resp

    @abstractmethod
    def fetch_courses(self, year: str = "2026", max_pages: int = 100, **kwargs: Any) -> List[RawCourseJP]:
        raise NotImplementedError


# --- (1) 東京大学: catalog.he.u-tokyo.ac.jp ---
class UTokyoCatalogAdapter(BaseSyllabusAdapter):
    university_id = "utokyo"
    university_name = "東京大学"
    base_url = "https://catalog.he.u-tokyo.ac.jp/"

    def fetch_courses(self, year: str = "2026", max_pages: int = 500, **kwargs: Any) -> List[RawCourseJP]:
        results: List[RawCourseJP] = []
        seen_urls: set[str] = set()
        for page in range(1, max_pages + 1):
            list_url = f"{self.base_url}result?q=&year={year}&page={page}"
            resp = self._polite_get(list_url)
            if not resp:
                break
            soup = BeautifulSoup(resp.text, "html.parser")
            detail_links = soup.select(".catalog-search-result-card-header-name a[href*='detail?code=']")
            if not detail_links:
                detail_links = soup.select("a[href*='detail?code=']")
            if not detail_links:
                break
            for link in detail_links:
                detail_url = urljoin(self.base_url, link.get("href", ""))
                if detail_url in seen_urls:
                    continue
                seen_urls.add(detail_url)
                code = parse_qs(urlparse(detail_url).query).get("code", [f"UT-{page}-{len(results)}"])[0]
                d_resp = self._polite_get(detail_url)
                if not d_resp:
                    continue
                d_soup = BeautifulSoup(d_resp.text, "html.parser")
                title_el = d_soup.select_one(".catalog-page-common-container h1") or d_soup.find("h1") or d_soup.find("h2")
                title = title_el.get_text(" ", strip=True) if title_el else "未定"

                data_row = d_soup.select_one(".catalog-page-detail-table-row:not(.catalog-page-detail-table-header)")
                prof_el = data_row.select_one(".lecturer-cell") if data_row else None
                sem_el = data_row.select_one(".semester-cell") if data_row else None
                period_el = data_row.select_one(".period-cell") if data_row else None

                prof = re.sub(r"\s+", " ", prof_el.get_text(" ", strip=True)) if prof_el else "公開シラバス準拠"
                sem_text = sem_el.get_text(" ", strip=True) if sem_el else ""
                period_text = period_el.get_text(" ", strip=True) if period_el else ""
                day, period = parse_day_period(period_text)

                sub_meta: Dict[str, str] = {}
                for srow in d_soup.select(".catalog-page-detail-sub-table-row"):
                    for th_sel, td_sel in ((".th1-cell", ".td1-cell"), (".th2-cell", ".td2-cell")):
                        th = srow.select_one(th_sel)
                        td = srow.select_one(td_sel)
                        if th and td:
                            k = th.get_text(" ", strip=True)
                            v = td.get_text(" ", strip=True)
                            if k:
                                sub_meta[k] = v

                faculty_name = sub_meta.get("開講所属") or "公開シラバス準拠"
                credits_val = parse_credits(sub_meta.get("単位", "2.0"), default=2.0)

                cards: Dict[str, str] = {}
                for card in d_soup.select(".catalog-page-detail-card"):
                    hdr = card.select_one(".catalog-page-detail-card-header")
                    bdy = card.select_one(".catalog-page-detail-card-body")
                    if hdr and bdy:
                        cards[hdr.get_text(" ", strip=True)] = re.sub(r"\s+", " ", bdy.get_text(" ", strip=True))

                eval_text = cards.get("成績評価方法") or "公開シラバス準拠"
                exam_info = "筆記試験なし（平常点・レポート等）" if "筆記試験を行わない" in eval_text else ("筆記試験・レポート等" if ("試験" in eval_text or "レポート" in eval_text) else "公開シラバス準拠")
                nav_el = d_soup.select_one("#catalog-nav")
                nav_text = nav_el.get_text(" ", strip=True) if nav_el else ""
                aim_el = d_soup.select_one(".catalog-page-detail-lecture-aim")
                aim_text = re.sub(r"\s+", " ", aim_el.get_text(" ", strip=True)) if aim_el else ""

                syllabus_parts = [f"開講所属:{faculty_name}", f"学期:{sem_text}", f"時限:{period_text}"]
                if aim_text:
                    syllabus_parts.append(f"ねらい:{aim_text}")
                for label in ("授業計画", "授業の方法", "成績評価方法", "履修上の注意"):
                    if label in cards:
                        syllabus_parts.append(f"【{label}】{cards[label]}")
                raw_text = " / ".join(syllabus_parts)[:4000]

                campus = (
                    "柏キャンパス" if ("柏" in raw_text or "新領域" in faculty_name) else
                    "駒場キャンパス" if ("駒場" in raw_text or "教養" in faculty_name or "前期課程" in nav_text) else
                    "本郷キャンパス"
                )
                category = "外国語" if "外国語" in title else ("教養" if "前期課程" in nav_text else "専門選択")
                semester_val = infer_semester(f"{sem_text} {period_text}")

                results.append(RawCourseJP(
                    university_id=self.university_id,
                    academic_year=year,
                    semester=semester_val,
                    course_code=code,
                    title=title,
                    faculty_name=faculty_name,
                    campus_name=campus,
                    professor_name=prof or "公開シラバス準拠",
                    day=day,
                    period=period,
                    room="公開シラバス準拠",
                    credits=credits_val,
                    category=category,
                    eval_breakdown=eval_text[:500],
                    exam_info=exam_info,
                    attendance_policy="公開シラバス準拠",
                    syllabus_url=detail_url,
                    raw_syllabus_text=raw_text,
                ))
        return results


# --- (2) 大阪大学: KOAN 外部公開シラバス (CampusSquare系) ---
class OsakaKoanAdapter(BaseSyllabusAdapter):
    university_id = "osaka"
    university_name = "大阪大学"
    base_url = "https://koan.osaka-u.ac.jp/"

    def fetch_courses(self, year: str = "2026", max_pages: int = 100, **kwargs: Any) -> List[RawCourseJP]:
        """
        KOAN外部公開シラバス (https://koan.osaka-u.ac.jp/syllabus_ex/campus) は
        セッションCookie + 検索フォームPOSTで一覧テーブルを返す構成です。
        """
        entry_url = f"{self.base_url}syllabus_ex/campus"
        resp = self._polite_get(entry_url)
        if not resp:
            return []
        soup = BeautifulSoup(resp.text, "html.parser")
        results: List[RawCourseJP] = []
        for idx, row in enumerate(soup.select("table tr")):
            cols = [td.get_text(" ", strip=True) for td in row.find_all("td")]
            if len(cols) < 4:
                continue
            code, title, prof, term_slot = cols[0], cols[1], cols[2], cols[3]
            day, period = parse_day_period(term_slot)
            campus = "吹田キャンパス" if "吹田" in term_slot else ("箕面キャンパス" if "箕面" in term_slot else "豊中キャンパス")
            results.append(RawCourseJP(
                university_id=self.university_id,
                academic_year=year,
                semester=infer_semester(term_slot),
                course_code=code or f"OU-{idx}",
                title=title,
                faculty_name="公開シラバス準拠",
                campus_name=campus,
                professor_name=prof or "公開シラバス準拠",
                day=day,
                period=period,
                room="公開シラバス準拠",
                credits=parse_credits(" ".join(cols)),
                category="専門選択",
                eval_breakdown="公開シラバス準拠",
                exam_info="公開シラバス準拠",
                attendance_policy="公開シラバス準拠",
                syllabus_url=entry_url,
                raw_syllabus_text=" / ".join(cols)[:4000],
            ))
        return results


# --- (3) 筑波大学: KdB 公式CSVエクスポート標準インポーター ---
class TsukubaKdbAdapter(BaseSyllabusAdapter):
    university_id = "tsukuba"
    university_name = "筑波大学"
    base_url = "https://kdb.tsukuba.ac.jp/"

    def fetch_courses(self, year: str = "2026", max_pages: int = 1, csv_path: Optional[str] = None, **kwargs: Any) -> List[RawCourseJP]:
        """
        筑波大学KdB (https://kdb.tsukuba.ac.jp/) は全学開設科目の公式CSVダウンロードを提供しているため、
        スクレイピング負荷ゼロで全数(1万件+)を取り込めます。
        """
        if not csv_path or not os.path.exists(csv_path):
            raise FileNotFoundError("筑波大学KdBからエクスポートしたCSVファイルパス (--file) を指定してください。")
        results: List[RawCourseJP] = []
        with open(csv_path, "r", encoding="utf-8-sig", newline="") as fin:
            reader = csv.DictReader(fin)
            for row in reader:
                code = (row.get("科目番号") or row.get("Course Number") or "").strip()
                title = (row.get("科目名") or row.get("Course Name") or "").strip()
                if not code or not title:
                    continue
                term = (row.get("実施学期") or row.get("Module") or "").strip()
                slot = (row.get("曜時限") or row.get("Period") or "").strip()
                prof = (row.get("担当教員") or row.get("Instructor") or "公開シラバス準拠").strip()
                overview = (row.get("授業概要") or row.get("Overview") or "").strip()
                day, period = parse_day_period(slot)
                results.append(RawCourseJP(
                    university_id=self.university_id,
                    academic_year=year,
                    semester=infer_semester(term),
                    course_code=code,
                    title=title,
                    faculty_name="公開シラバス準拠",
                    campus_name="筑波キャンパス（第一〜第三・体芸・医学エリア）",
                    professor_name=prof,
                    day=day,
                    period=period,
                    room=(row.get("教室") or "公開シラバス準拠").strip(),
                    credits=parse_credits(row.get("単位数", "2.0")),
                    category="専門選択",
                    eval_breakdown="公開シラバス準拠",
                    exam_info="公開シラバス準拠",
                    attendance_policy="公開シラバス準拠",
                    syllabus_url=f"https://kdb.tsukuba.ac.jp/syllabi/{year}/{code}/jpn",
                    raw_syllabus_text=f"{title} / {term} / {slot} / {prof} / {overview}"[:4000],
                ))
        return results


# --- (4) 早稲田大学: wsl.waseda.jp/syllabus (JAA101 -> JAA104?pKey=...) ---
class WasedaSyllabusAdapter(BaseSyllabusAdapter):
    university_id = "waseda"
    university_name = "早稲田大学"
    base_url = "https://www.wsl.waseda.jp/"

    def fetch_courses(
        self,
        year: str = "2026",
        max_pages: int = 50,
        school_code: str = "11",  # 例: 11=政経, 12=法, 16=商, 21=国際教養
        **kwargs: Any,
    ) -> List[RawCourseJP]:
        """
        早稲田大学Webシラバス (JAA101.php / JAA104.php?pKey=...&pLng=jp) を
        学部コード単位で丁寧に取得するアダプターです。
        """
        search_url = f"{self.base_url}syllabus/JAA101.php?pLng=jp"
        if not check_robots_allowed(self.base_url, search_url):
            print(f"[SKIP] robots.txt disallows: {search_url}")
            return []

        results: List[RawCourseJP] = []
        for page in range(1, max_pages + 1):
            payload = {
                "p_number": "100",
                "p_page": str(page),
                "p_gakubu": school_code,
                "p_nendo": year,
                "pLng": "jp",
            }
            time.sleep(self.delay_sec)
            resp = self.session.post(f"{self.base_url}syllabus/JAA103.php", data=payload, timeout=25)
            if resp.status_code != 200:
                break
            soup = BeautifulSoup(resp.text, "html.parser")
            pkeys = re.findall(r"post_submit\('JAA104DtlSub','([A-Za-z0-9]+)'\)", resp.text)
            if not pkeys:
                break
            for pkey in dict.fromkeys(pkeys):
                detail_url = f"{self.base_url}syllabus/JAA104.php?pKey={pkey}&pLng=jp"
                d_resp = self._polite_get(detail_url)
                if not d_resp:
                    continue
                d_soup = BeautifulSoup(d_resp.text, "html.parser")
                body = re.sub(r"\s+", " ", d_soup.get_text(" ", strip=True))
                title_el = d_soup.select_one(".ct-vh, h2, h1")
                title = title_el.get_text(strip=True) if title_el else pkey
                day, period = parse_day_period(body[:600])
                campus = (
                    "戸山キャンパス" if "戸山" in body else
                    "西早稲田キャンパス" if "西早稲田" in body else
                    "所沢キャンパス" if "所沢" in body else "早稲田キャンパス"
                )
                results.append(RawCourseJP(
                    university_id=self.university_id,
                    academic_year=year,
                    semester=infer_semester(body[:600]),
                    course_code=pkey,
                    title=title,
                    faculty_name=f"学部コード:{school_code}",
                    campus_name=campus,
                    professor_name="公開シラバス準拠",
                    day=day,
                    period=period,
                    room="公開シラバス準拠",
                    credits=parse_credits(body[:800]),
                    category="専門選択",
                    eval_breakdown="公開シラバス準拠",
                    exam_info="公開シラバス準拠",
                    attendance_policy="公開シラバス準拠",
                    syllabus_url=detail_url,
                    raw_syllabus_text=body[:4000],
                ))
        return results


# --- (5) 慶應義塾大学: 自動大量取得禁止規定を厳守するローカルHTMLパーサー ---
class KeioLocalImportAdapter(BaseSyllabusAdapter):
    university_id = "keio"
    university_name = "慶應義塾大学"
    base_url = "https://gslbs.keio.jp/"
    allows_auto_crawl = False

    def fetch_courses(self, year: str = "2026", max_pages: int = 1, html_dir: Optional[str] = None, **kwargs: Any) -> List[RawCourseJP]:
        """
        【重要・利用規約遵守】
        慶應義塾大学シラバス (https://gslbs.keio.jp/pub-syllabus/search) は公式に
        「自動プログラム等による大量アクセス・自動取得の禁止」を明記しています。
        そのため自動巡回は行わず、ユーザーが手動保存したローカルHTMLディレクトリ (--dir) のみをパースします。
        """
        if not html_dir or not os.path.isdir(html_dir):
            raise ValueError(
                "慶應義塾大学は自動大量取得が禁止されているため、手動保存したHTMLフォルダ (--dir) を指定してください。"
            )
        results: List[RawCourseJP] = []
        for path in sorted(glob.glob(os.path.join(html_dir, "*.html"))):
            with open(path, "r", encoding="utf-8", errors="ignore") as fin:
                soup = BeautifulSoup(fin.read(), "html.parser")
            body = re.sub(r"\s+", " ", soup.get_text(" ", strip=True))
            title_el = soup.find("h1") or soup.find("h2")
            title = title_el.get_text(strip=True) if title_el else os.path.basename(path)
            code = os.path.splitext(os.path.basename(path))[0]
            day, period = parse_day_period(body[:600])
            campus = (
                "日吉キャンパス" if "日吉" in body else
                "矢上キャンパス" if "矢上" in body else
                "湘南藤沢キャンパス" if ("SFC" in body or "湘南藤沢" in body) else "三田キャンパス"
            )
            results.append(RawCourseJP(
                university_id=self.university_id,
                academic_year=year,
                semester=infer_semester(body[:600]),
                course_code=code,
                title=title,
                faculty_name="公開シラバス準拠",
                campus_name=campus,
                professor_name="公開シラバス準拠",
                day=day,
                period=period,
                room="公開シラバス準拠",
                credits=parse_credits(body[:800]),
                category="専門選択",
                eval_breakdown="公開シラバス準拠",
                exam_info="公開シラバス準拠",
                attendance_policy="公開シラバス準拠",
                syllabus_url="https://gslbs.keio.jp/pub-syllabus/search",
                raw_syllabus_text=body[:4000],
            ))
        return results


# --- (6) 明治大学: Oh-o! Meiji 公開シラバス ---
class MeijiSyllabusAdapter(BaseSyllabusAdapter):
    university_id = "meiji"
    university_name = "明治大学"
    base_url = "https://www.oh-o.meiji.ac.jp/"

    def fetch_courses(self, year: str = "2026", max_pages: int = 50, **kwargs: Any) -> List[RawCourseJP]:
        entry_url = f"{self.base_url}syllabus/search?langCd=ja"
        resp = self._polite_get(entry_url)
        if not resp:
            return []
        soup = BeautifulSoup(resp.text, "html.parser")
        results: List[RawCourseJP] = []
        for idx, link in enumerate(soup.select("a[href*='syllabus/detail']")):
            detail_url = urljoin(self.base_url, link.get("href", ""))
            d_resp = self._polite_get(detail_url)
            if not d_resp:
                continue
            d_soup = BeautifulSoup(d_resp.text, "html.parser")
            body = re.sub(r"\s+", " ", d_soup.get_text(" ", strip=True))
            title_el = d_soup.find("h1") or d_soup.find("h2")
            title = title_el.get_text(strip=True) if title_el else f"MEIJI-{idx}"
            day, period = parse_day_period(body[:600])
            campus = (
                "和泉キャンパス" if "和泉" in body else
                "生田キャンパス" if "生田" in body else
                "中野キャンパス" if "中野" in body else "駿河台キャンパス"
            )
            results.append(RawCourseJP(
                university_id=self.university_id,
                academic_year=year,
                semester=infer_semester(body[:600]),
                course_code=f"MJ-{year}-{idx:05d}",
                title=title,
                faculty_name="公開シラバス準拠",
                campus_name=campus,
                professor_name="公開シラバス準拠",
                day=day,
                period=period,
                room="公開シラバス準拠",
                credits=parse_credits(body[:800]),
                category="専門選択",
                eval_breakdown="公開シラバス準拠",
                exam_info="公開シラバス準拠",
                attendance_policy="公開シラバス準拠",
                syllabus_url=detail_url,
                raw_syllabus_text=body[:4000],
            ))
        return results


# --- (7) 同志社大学: syllabus.doshisha.ac.jp (静的HTMLアーカイブ構造) ---
class DoshishaSyllabusAdapter(BaseSyllabusAdapter):
    university_id = "doshisha"
    university_name = "同志社大学"
    base_url = "https://syllabus.doshisha.ac.jp/"

    def fetch_courses(self, year: str = "2026", max_pages: int = 100, **kwargs: Any) -> List[RawCourseJP]:
        """
        同志社大学シラバスは `/html/{year}/{dept}/{code}.html` 形式の静的HTMLで構成されます。
        """
        index_url = f"{self.base_url}html/{year}/"
        resp = self._polite_get(index_url)
        if not resp:
            return []
        soup = BeautifulSoup(resp.text, "html.parser")
        results: List[RawCourseJP] = []
        links = soup.select(f"a[href*='/html/{year}/'][href$='.html']")[: max_pages * 20]
        for link in links:
            detail_url = urljoin(self.base_url, link.get("href", ""))
            code = os.path.splitext(os.path.basename(urlparse(detail_url).path))[0]
            d_resp = self._polite_get(detail_url)
            if not d_resp:
                continue
            d_soup = BeautifulSoup(d_resp.text, "html.parser")
            body = re.sub(r"\s+", " ", d_soup.get_text(" ", strip=True))
            title_el = d_soup.find("h1") or d_soup.find("h2")
            title = title_el.get_text(strip=True) if title_el else code
            day, period = parse_day_period(body[:600])
            campus = "京田辺キャンパス" if "京田辺" in body else "今出川キャンパス"
            results.append(RawCourseJP(
                university_id=self.university_id,
                academic_year=year,
                semester=infer_semester(body[:600]),
                course_code=code,
                title=title,
                faculty_name="公開シラバス準拠",
                campus_name=campus,
                professor_name="公開シラバス準拠",
                day=day,
                period=period,
                room="公開シラバス準拠",
                credits=parse_credits(body[:800]),
                category="専門選択",
                eval_breakdown="公開シラバス準拠",
                exam_info="公開シラバス準拠",
                attendance_policy="公開シラバス準拠",
                syllabus_url=detail_url,
                raw_syllabus_text=body[:4000],
            ))
        return results


ADAPTERS: Dict[str, type[BaseSyllabusAdapter]] = {
    "utokyo": UTokyoCatalogAdapter,
    "osaka": OsakaKoanAdapter,
    "tsukuba": TsukubaKdbAdapter,
    "waseda": WasedaSyllabusAdapter,
    "keio": KeioLocalImportAdapter,
    "meiji": MeijiSyllabusAdapter,
    "doshisha": DoshishaSyllabusAdapter,
}




# =============================================================================
# 2.5 全50大学シラバス基盤別汎用アダプター & 50校自動レジストリ
# =============================================================================

UNIVERSITY_REGISTRY_50: List[Dict[str, str]] = [
  {
    "id": "utokyo",
    "name": "東京大学",
    "url": "https://catalog.he.u-tokyo.ac.jp/",
    "default_campus": "本郷キャンパス",
    "family": "specialized"
  },
  {
    "id": "kyoto",
    "name": "京都大学",
    "url": "https://www.kyoto-u.ac.jp/ja/about/publication/publish-education/class",
    "default_campus": "吉田キャンパス",
    "family": "web_html"
  },
  {
    "id": "osaka",
    "name": "大阪大学",
    "url": "https://koan.osaka-u.ac.jp/syllabus_ex/campus",
    "default_campus": "豊中キャンパス",
    "family": "specialized"
  },
  {
    "id": "tohoku",
    "name": "東北大学",
    "url": "https://qsl.cds.tohoku.ac.jp/",
    "default_campus": "川内キャンパス",
    "family": "web_html"
  },
  {
    "id": "nagoya",
    "name": "名古屋大学",
    "url": "https://www.nagoya-u.ac.jp/academics/curriculum/syllabus/index.html",
    "default_campus": "東山キャンパス",
    "family": "web_html"
  },
  {
    "id": "kyushu",
    "name": "九州大学",
    "url": "https://syllabus.kyushu-u.ac.jp/",
    "default_campus": "伊都キャンパス",
    "family": "web_html"
  },
  {
    "id": "hokudai",
    "name": "北海道大学",
    "url": "http://syllabus01.academic.hokudai.ac.jp/Syllabi/Public/Syllabus/SylSearch.aspx",
    "default_campus": "札幌キャンパス",
    "family": "aspx_portal"
  },
  {
    "id": "isct",
    "name": "東京科学大学",
    "url": "https://syllabus.s.isct.ac.jp/guide",
    "default_campus": "大岡山キャンパス",
    "family": "web_html"
  },
  {
    "id": "hitotsubashi",
    "name": "一橋大学",
    "url": "https://www.hit-u.ac.jp/kyomu/info/ct.html",
    "default_campus": "国立キャンパス",
    "family": "web_html"
  },
  {
    "id": "kobe",
    "name": "神戸大学",
    "url": "https://www.kobe-u.ac.jp/ja/academics/syllabus/",
    "default_campus": "六甲台キャンパス（第1・第2）",
    "family": "web_html"
  },
  {
    "id": "tsukuba",
    "name": "筑波大学",
    "url": "https://kdb.tsukuba.ac.jp/",
    "default_campus": "筑波キャンパス（第一〜第三・体芸・医学エリア）",
    "family": "specialized"
  },
  {
    "id": "chiba",
    "name": "千葉大学",
    "url": "https://syllabus.gs.chiba-u.jp/",
    "default_campus": "西千葉キャンパス",
    "family": "web_html"
  },
  {
    "id": "ynu",
    "name": "横浜国立大学",
    "url": "https://risyu.jmk.ynu.ac.jp/gakumu_portal/login.aspx",
    "default_campus": "常盤台キャンパス",
    "family": "local_import"
  },
  {
    "id": "hiroshima",
    "name": "広島大学",
    "url": "https://momiji.hiroshima-u.ac.jp/syllabusHtml/",
    "default_campus": "東広島キャンパス",
    "family": "web_html"
  },
  {
    "id": "tmu",
    "name": "東京都立大学",
    "url": "https://kyouikujouhou.eas.tmu.ac.jp/syllabus/flame.html",
    "default_campus": "南大沢キャンパス",
    "family": "web_html"
  },
  {
    "id": "omu",
    "name": "大阪公立大学",
    "url": "https://www.omu.ac.jp/campus-life/academic-calendar",
    "default_campus": "森之宮キャンパス",
    "family": "web_html"
  },
  {
    "id": "ocha",
    "name": "お茶の水女子大学",
    "url": "https://tw.ao.ocha.ac.jp/Syllabus/",
    "default_campus": "大塚キャンパス",
    "family": "web_html"
  },
  {
    "id": "tufs",
    "name": "東京外国語大学",
    "url": "https://gakumu-web1.tufs.ac.jp/portal/Public/Syllabus/SylSearchMain.aspx",
    "default_campus": "府中キャンパス",
    "family": "aspx_portal"
  },
  {
    "id": "okayama",
    "name": "岡山大学",
    "url": "https://kyomu.adm.okayama-u.ac.jp/Portal/Public/Syllabus/SearchMain.aspx",
    "default_campus": "津島キャンパス",
    "family": "aspx_portal"
  },
  {
    "id": "kanazawa",
    "name": "金沢大学",
    "url": "https://eduweb.sta.kanazawa-u.ac.jp/portal/Public/Syllabus/SearchMain.aspx",
    "default_campus": "角間キャンパス",
    "family": "aspx_portal"
  },
  {
    "id": "waseda",
    "name": "早稲田大学",
    "url": "https://www.wsl.waseda.jp/syllabus/JAA101.php",
    "default_campus": "早稲田キャンパス",
    "family": "specialized"
  },
  {
    "id": "keio",
    "name": "慶應義塾大学",
    "url": "https://gslbs.keio.jp/pub-syllabus/search",
    "default_campus": "三田キャンパス",
    "family": "specialized"
  },
  {
    "id": "sophia",
    "name": "上智大学",
    "url": "https://piloti.sophia.ac.jp/jpn/academic/syllabus/",
    "default_campus": "四谷キャンパス",
    "family": "web_html"
  },
  {
    "id": "tus",
    "name": "東京理科大学",
    "url": "https://www.tus.ac.jp/academics/degree/syllabus/",
    "default_campus": "神楽坂キャンパス",
    "family": "web_html"
  },
  {
    "id": "icu",
    "name": "国際基督教大学",
    "url": "https://www.icu.ac.jp/academics/undergraduate/list_syllabi/",
    "default_campus": "三鷹キャンパス",
    "family": "web_html"
  },
  {
    "id": "meiji",
    "name": "明治大学",
    "url": "https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja",
    "default_campus": "駿河台キャンパス",
    "family": "specialized"
  },
  {
    "id": "aoyama",
    "name": "青山学院大学",
    "url": "https://syllabus.aoyama.ac.jp/",
    "default_campus": "青山キャンパス",
    "family": "web_html"
  },
  {
    "id": "rikkyo",
    "name": "立教大学",
    "url": "https://sy.rikkyo.ac.jp/",
    "default_campus": "池袋キャンパス",
    "family": "web_html"
  },
  {
    "id": "chuo",
    "name": "中央大学",
    "url": "https://syllabus.chuo-u.ac.jp/syllabus/",
    "default_campus": "多摩キャンパス",
    "family": "web_html"
  },
  {
    "id": "hosei",
    "name": "法政大学",
    "url": "https://syllabus.hosei.ac.jp/",
    "default_campus": "市ケ谷キャンパス",
    "family": "web_html"
  },
  {
    "id": "doshisha",
    "name": "同志社大学",
    "url": "https://syllabus.doshisha.ac.jp/",
    "default_campus": "今出川キャンパス",
    "family": "specialized"
  },
  {
    "id": "ritsumeikan",
    "name": "立命館大学",
    "url": "https://www.ritsumei.ac.jp/pathways-future/syllabus/",
    "default_campus": "衣笠キャンパス",
    "family": "web_html"
  },
  {
    "id": "kwansei",
    "name": "関西学院大学",
    "url": "https://syllabus.kwansei.ac.jp/",
    "default_campus": "西宮上ケ原キャンパス",
    "family": "web_html"
  },
  {
    "id": "kansai",
    "name": "関西大学",
    "url": "https://syllabus3.jm.kansai-u.ac.jp/syllabus/search/curri/CurriSearchTop.html",
    "default_campus": "千里山キャンパス",
    "family": "web_html"
  },
  {
    "id": "nihon",
    "name": "日本大学",
    "url": "https://www.nihon-u.ac.jp/disclosure/education/detail/",
    "default_campus": "水道橋キャンパス（法・経済学部）",
    "family": "web_html"
  },
  {
    "id": "toyo",
    "name": "東洋大学",
    "url": "https://g-sys.toyo.ac.jp/syllabus/category",
    "default_campus": "白山キャンパス",
    "family": "web_html"
  },
  {
    "id": "komazawa",
    "name": "駒澤大学",
    "url": "https://www.komazawa-u.ac.jp/campuslife/studies/undergraduate/registration/syllabus.html",
    "default_campus": "駒沢キャンパス",
    "family": "web_html"
  },
  {
    "id": "senshu",
    "name": "専修大学",
    "url": "https://syllabus.acc.senshu-u.ac.jp/syllsenshu/slbssrch.do",
    "default_campus": "神田キャンパス",
    "family": "campus_square"
  },
  {
    "id": "kindai",
    "name": "近畿大学",
    "url": "https://syllabus.itp.kindai.ac.jp/customer/Form/sy01000.aspx",
    "default_campus": "東大阪キャンパス",
    "family": "aspx_portal"
  },
  {
    "id": "tokai",
    "name": "東海大学",
    "url": "https://tips-syllabus.u-tokai.ac.jp/campussb/campussquare.do",
    "default_campus": "湘南キャンパス",
    "family": "campus_square"
  },
  {
    "id": "niigata",
    "name": "新潟大学",
    "url": "https://syllabus.niigata-u.ac.jp/",
    "default_campus": "五十嵐キャンパス",
    "family": "web_html"
  },
  {
    "id": "shinshu",
    "name": "信州大学",
    "url": "https://campus-3.shinshu-u.ac.jp/syllabusj/Top",
    "default_campus": "松本キャンパス",
    "family": "web_html"
  },
  {
    "id": "kumamoto",
    "name": "熊本大学",
    "url": "https://syllabus.kumamoto-u.ac.jp/",
    "default_campus": "黒髪キャンパス",
    "family": "web_html"
  },
  {
    "id": "chibatech",
    "name": "千葉工業大学",
    "url": "https://portal.chibatech.ac.jp/",
    "default_campus": "津田沼キャンパス",
    "family": "local_import"
  },
  {
    "id": "teikyo",
    "name": "帝京大学",
    "url": "https://www.teikyo-u.ac.jp/student",
    "default_campus": "板橋キャンパス",
    "family": "local_import"
  },
  {
    "id": "kyotosangyo",
    "name": "京都産業大学",
    "url": "https://syllabus.kyoto-su.ac.jp/syllabus_search/",
    "default_campus": "神山キャンパス",
    "family": "web_html"
  },
  {
    "id": "ryukoku",
    "name": "龍谷大学",
    "url": "https://syllabus.ws.ryukoku.ac.jp/acrsw/CSylNoSSO/CNoSSO.do",
    "default_campus": "深草キャンパス",
    "family": "campus_square"
  },
  {
    "id": "konan",
    "name": "甲南大学",
    "url": "https://spoon.adm.konan-u.ac.jp/",
    "default_campus": "岡本キャンパス",
    "family": "local_import"
  },
  {
    "id": "fukuoka",
    "name": "福岡大学",
    "url": "https://acex.jsysneo.fukuoka-u.ac.jp/kyogaku/syllabus/syllabus/public_html/index.php",
    "default_campus": "七隈キャンパス",
    "family": "web_html"
  },
  {
    "id": "meijigakuin",
    "name": "明治学院大学",
    "url": "https://porthepburn.meijigakuin.ac.jp/",
    "default_campus": "白金キャンパス",
    "family": "local_import"
  }
]


class CampusSquareGenericAdapter(BaseSyllabusAdapter):
    """CampusSquare / LiveCampus / .do 系公開シラバス汎用アダプター"""
    def __init__(self, university_id: str, university_name: str, base_url: str, default_campus: str, delay_sec: float = 1.5) -> None:
        super().__init__(delay_sec=delay_sec)
        self.university_id = university_id
        self.university_name = university_name
        self.base_url = base_url
        self.default_campus = default_campus

    def fetch_courses(self, year: str = "2026", max_pages: int = 50, **kwargs: Any) -> List[RawCourseJP]:
        resp = self._polite_get(self.base_url)
        if not resp:
            return []
        soup = BeautifulSoup(resp.text, "html.parser")
        results: List[RawCourseJP] = []
        for idx, row in enumerate(soup.select("table tr")[: max_pages * 50]):
            cols = [td.get_text(" ", strip=True) for td in row.find_all("td")]
            if len(cols) < 3:
                continue
            code = cols[0] or f"{self.university_id.upper()}-{idx:05d}"
            title = cols[1]
            prof = cols[2] if len(cols) > 2 else "公開シラバス準拠"
            meta = " ".join(cols)
            day, period = parse_day_period(meta)
            results.append(RawCourseJP(
                university_id=self.university_id,
                academic_year=year,
                semester=infer_semester(meta),
                course_code=code,
                title=title,
                faculty_name="公開シラバス準拠",
                campus_name=self.default_campus,
                professor_name=prof,
                day=day,
                period=period,
                room="公開シラバス準拠",
                credits=parse_credits(meta),
                category="専門選択",
                eval_breakdown="公開シラバス準拠",
                exam_info="公開シラバス準拠",
                attendance_policy="公開シラバス準拠",
                syllabus_url=self.base_url,
                raw_syllabus_text=meta[:4000],
            ))
        return results


class AspxSyllabusPortalAdapter(BaseSyllabusAdapter):
    """ASP.NET WebForms (.aspx / SylSearch / SearchMain) 系公開シラバス汎用アダプター"""
    def __init__(self, university_id: str, university_name: str, base_url: str, default_campus: str, delay_sec: float = 1.5) -> None:
        super().__init__(delay_sec=delay_sec)
        self.university_id = university_id
        self.university_name = university_name
        self.base_url = base_url
        self.default_campus = default_campus

    def fetch_courses(self, year: str = "2026", max_pages: int = 50, **kwargs: Any) -> List[RawCourseJP]:
        resp = self._polite_get(self.base_url)
        if not resp:
            return []
        soup = BeautifulSoup(resp.text, "html.parser")
        results: List[RawCourseJP] = []
        for idx, row in enumerate(soup.select("table tr")[: max_pages * 50]):
            cols = [td.get_text(" ", strip=True) for td in row.find_all("td")]
            if len(cols) < 3:
                continue
            meta = " ".join(cols)
            day, period = parse_day_period(meta)
            results.append(RawCourseJP(
                university_id=self.university_id,
                academic_year=year,
                semester=infer_semester(meta),
                course_code=cols[0] or f"{self.university_id.upper()}-{idx:05d}",
                title=cols[1],
                faculty_name="公開シラバス準拠",
                campus_name=self.default_campus,
                professor_name=cols[2] if len(cols) > 2 else "公開シラバス準拠",
                day=day,
                period=period,
                room="公開シラバス準拠",
                credits=parse_credits(meta),
                category="専門選択",
                eval_breakdown="公開シラバス準拠",
                exam_info="公開シラバス準拠",
                attendance_policy="公開シラバス準拠",
                syllabus_url=self.base_url,
                raw_syllabus_text=meta[:4000],
            ))
        return results


class GenericWebSyllabusAdapter(BaseSyllabusAdapter):
    """静的HTML・独自Web検索系公開シラバス汎用アダプター (robots.txt・レート制限厳守)"""
    def __init__(self, university_id: str, university_name: str, base_url: str, default_campus: str, delay_sec: float = 1.5) -> None:
        super().__init__(delay_sec=delay_sec)
        self.university_id = university_id
        self.university_name = university_name
        self.base_url = base_url
        self.default_campus = default_campus

    def fetch_courses(self, year: str = "2026", max_pages: int = 50, **kwargs: Any) -> List[RawCourseJP]:
        resp = self._polite_get(self.base_url)
        if not resp:
            return []
        soup = BeautifulSoup(resp.text, "html.parser")
        results: List[RawCourseJP] = []
        links = soup.select("a[href*='syllabus'], a[href*='detail'], a[href$='.html']")[: max_pages * 20]
        for idx, link in enumerate(links):
            detail_url = urljoin(self.base_url, link.get("href", ""))
            if not detail_url.startswith("http"):
                continue
            d_resp = self._polite_get(detail_url)
            if not d_resp:
                continue
            d_soup = BeautifulSoup(d_resp.text, "html.parser")
            body = re.sub(r"\s+", " ", d_soup.get_text(" ", strip=True))
            title_el = d_soup.find("h1") or d_soup.find("h2")
            title = title_el.get_text(strip=True) if title_el else link.get_text(strip=True) or f"{self.university_id.upper()}-{idx}"
            day, period = parse_day_period(body[:600])
            results.append(RawCourseJP(
                university_id=self.university_id,
                academic_year=year,
                semester=infer_semester(body[:600]),
                course_code=f"{self.university_id.upper()}-{year}-{idx:05d}",
                title=title,
                faculty_name="公開シラバス準拠",
                campus_name=self.default_campus,
                professor_name="公開シラバス準拠",
                day=day,
                period=period,
                room="公開シラバス準拠",
                credits=parse_credits(body[:800]),
                category="専門選択",
                eval_breakdown="公開シラバス準拠",
                exam_info="公開シラバス準拠",
                attendance_policy="公開シラバス準拠",
                syllabus_url=detail_url,
                raw_syllabus_text=body[:4000],
            ))
        return results


class LocalHtmlCsvImportAdapter(BaseSyllabusAdapter):
    """要認証ポータル・自動取得禁止大学向け ローカル保存HTML/CSVインポーター"""
    allows_auto_crawl = False

    def __init__(self, university_id: str, university_name: str, base_url: str, default_campus: str, delay_sec: float = 1.5) -> None:
        super().__init__(delay_sec=delay_sec)
        self.university_id = university_id
        self.university_name = university_name
        self.base_url = base_url
        self.default_campus = default_campus

    def fetch_courses(self, year: str = "2026", max_pages: int = 1, html_dir: Optional[str] = None, csv_path: Optional[str] = None, **kwargs: Any) -> List[RawCourseJP]:
        results: List[RawCourseJP] = []
        if csv_path and os.path.exists(csv_path):
            with open(csv_path, "r", encoding="utf-8-sig", newline="") as fin:
                for idx, row in enumerate(csv.DictReader(fin)):
                    title = (row.get("科目名") or row.get("title") or "").strip()
                    if not title:
                        continue
                    code = (row.get("科目番号") or row.get("course_code") or f"{self.university_id.upper()}-{idx:05d}").strip()
                    meta = " ".join(str(v) for v in row.values())
                    day, period = parse_day_period(meta)
                    results.append(RawCourseJP(
                        university_id=self.university_id,
                        academic_year=year,
                        semester=infer_semester(meta),
                        course_code=code,
                        title=title,
                        faculty_name=row.get("学部", "公開シラバス準拠"),
                        campus_name=self.default_campus,
                        professor_name=row.get("担当教員", "公開シラバス準拠"),
                        day=day,
                        period=period,
                        room=row.get("教室", "公開シラバス準拠"),
                        credits=parse_credits(row.get("単位数", "2.0")),
                        category="専門選択",
                        eval_breakdown="公開シラバス準拠",
                        exam_info="公開シラバス準拠",
                        attendance_policy="公開シラバス準拠",
                        syllabus_url=self.base_url,
                        raw_syllabus_text=meta[:4000],
                    ))
            return results

        if html_dir and os.path.isdir(html_dir):
            for path in sorted(glob.glob(os.path.join(html_dir, "*.html"))):
                with open(path, "r", encoding="utf-8", errors="ignore") as fin:
                    soup = BeautifulSoup(fin.read(), "html.parser")
                body = re.sub(r"\s+", " ", soup.get_text(" ", strip=True))
                title_el = soup.find("h1") or soup.find("h2")
                title = title_el.get_text(strip=True) if title_el else os.path.basename(path)
                day, period = parse_day_period(body[:600])
                results.append(RawCourseJP(
                    university_id=self.university_id,
                    academic_year=year,
                    semester=infer_semester(body[:600]),
                    course_code=os.path.splitext(os.path.basename(path))[0],
                    title=title,
                    faculty_name="公開シラバス準拠",
                    campus_name=self.default_campus,
                    professor_name="公開シラバス準拠",
                    day=day,
                    period=period,
                    room="公開シラバス準拠",
                    credits=parse_credits(body[:800]),
                    category="専門選択",
                    eval_breakdown="公開シラバス準拠",
                    exam_info="公開シラバス準拠",
                    attendance_policy="公開シラバス準拠",
                    syllabus_url=self.base_url,
                    raw_syllabus_text=body[:4000],
                ))
            return results

        raise ValueError(f"{self.university_name} はポータル認証または規約上の制約があるため --dir (HTMLフォルダ) または --file (CSV) を指定してください。")


def create_adapter(univ_id: str, delay_sec: float = 1.5) -> BaseSyllabusAdapter:
    """全50大学IDに対応したアダプターファクトリ"""
    if univ_id in ADAPTERS:
        return ADAPTERS[univ_id](delay_sec=delay_sec)
    meta = next((u for u in UNIVERSITY_REGISTRY_50 if u["id"] == univ_id), None)
    if not meta:
        raise KeyError(f"Unknown university id: {univ_id}")
    fam = meta["family"]
    cls_map = {
        "campus_square": CampusSquareGenericAdapter,
        "aspx_portal": AspxSyllabusPortalAdapter,
        "web_html": GenericWebSyllabusAdapter,
        "local_import": LocalHtmlCsvImportAdapter,
    }
    return cls_map[fam](
        university_id=meta["id"],
        university_name=meta["name"],
        base_url=meta["url"],
        default_campus=meta["default_campus"],
        delay_sec=delay_sec,
    )


ALL_50_UNIV_IDS: List[str] = [u["id"] for u in UNIVERSITY_REGISTRY_50]


def upsert_master_json_to_supabase(master_json_path: str) -> Dict[str, int]:
    """komanavi_all50_master_jp.json を Supabase の universities / faculties / campuses へ一括Upsert"""
    from supabase import create_client

    sb = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])
    with open(master_json_path, "r", encoding="utf-8") as fin:
        data = json.load(fin)

    u_rows, f_rows, c_rows = [], [], []
    for u in data["universities"]:
        rules = u.get("academicRules", {})
        u_rows.append({
            "id": u["id"],
            "name": u["name"],
            "short_name": u["shortName"],
            "domain": u["domain"],
            "mono": u["mono"],
            "region": u["region"],
            "tier": u["tier"],
            "gpa_scale": u["gpaScale"],
            "campus_radius_mode": u["campusRadiusMode"],
            "syllabus_public_url": u.get("syllabusPublicUrl", ""),
            "required_total_credits": rules.get("requiredTotalCredits", 124),
            "cap_limit_per_semester": rules.get("capLimitPerSemester"),
            "gpa_formula_note": rules.get("gpaFormulaNote", ""),
            "reverify_cycle": rules.get("reverifyCycle", ""),
        })
        for fac in u.get("faculties", []):
            f_rows.append({
                "university_id": u["id"],
                "name": fac["name"],
                "departments": fac.get("departments", []),
                "credit_rule_note": fac.get("creditRuleNote", ""),
            })
        for camp in u.get("campuses", []):
            center = camp.get("center", [35.68, 139.76])
            c_rows.append({
                "university_id": u["id"],
                "code": camp["code"],
                "name": camp["name"],
                "station": camp.get("station", ""),
                "road_main": camp.get("roadMain", ""),
                "road_sub": camp.get("roadSub", ""),
                "river_name": camp.get("riverName", ""),
                "center_lat": float(center[0]),
                "center_lng": float(center[1]),
                "boundary": camp.get("boundary", []),
            })

    sb.table("universities").upsert(u_rows, on_conflict="id").execute()
    for i in range(0, len(f_rows), 200):
        sb.table("faculties").upsert(f_rows[i:i+200], on_conflict="university_id,name").execute()
    for i in range(0, len(c_rows), 200):
        sb.table("campuses").upsert(c_rows[i:i+200], on_conflict="university_id,code").execute()
    return {"universities": len(u_rows), "faculties": len(f_rows), "campuses": len(c_rows)}


# =============================================================================
# 3. 日本語専用 AI試験対策ジェネレーター (Gemini 4 Neon / High Thinking)
# =============================================================================

JP_STUDY_TIPS_PROMPT = """あなたは日本の大学履修・試験対策データベース「KomaNavi」の専門アナリストです。
以下の公式公開シラバス情報をもとに、**100%日本語のみ**（韓国語・英語は一切含めない）で厳密なJSONを返してください。
※ 著作権厳守: シラバス原文や他者レビューの丸写しは禁止し、すべて独自の構造化ガイド文章で作成してください。

【対象講義】
大学名: {university_name}
講義名: {title}
担当教員: {professor_name}
キャンパス: {campus_name}
開講時期: {academic_year}年度 {semester}
公開シラバス抜粋:
{raw_syllabus_text}

【出力JSONスキーマ (厳守)】
{{
  "summaryJp": "授業内容・核心テーマ・進行方式・実質難易度を180〜250字の日本語で簡潔に整理",
  "tags": ["#楽単傾向 または #標準難易度 または #鬼単注意", "#特徴タグ2", "#特徴タグ3", "#特徴タグ4"],
  "sampleReview": "体感難易度・週間所要時間・おすすめ対象を2〜3文の日本語で記述",
  "aiStudyTips": [
    "① 【出題構成・配点解剖】...（150〜250字の日本語）",
    "② 【頻出論点・過去問傾向】...（150〜250字の日本語）",
    "③ 【持込ルール・準備テンプレ】...（150〜250字の日本語）",
    "④ 【成績評価・出席・小課題のリアル】...（150〜250字の日本語）",
    "⑤ 【教授の攻略プロファイル】...（150〜250字の日本語）",
    "⑥ 【S/A+狙い vs 単位防衛(C) 2ルート戦略】...（150〜250字の日本語）",
    "⑦ 【楽単・鬼単の境界線】...（150〜250字の日本語）",
    "⑧ 【指定教科書・参考文献の必要性】...（150〜250字の日本語）"
  ]
}}
"""


def validate_ai_tips_jp(payload: Dict[str, Any]) -> None:
    """日本語専用・無欠性検証 (Assertion)"""
    raw = json.dumps(payload, ensure_ascii=False)
    assert not re.search(r"[가-힣]", raw), "Hangul detected in Japanese-only output"
    assert isinstance(payload.get("summaryJp"), str) and len(payload["summaryJp"]) >= 120, "summaryJp too short"
    tags = payload.get("tags", [])
    assert isinstance(tags, list) and len(tags) == 4 and all(t.startswith("#") for t in tags), "tags must be 4 #tags"
    tips = payload.get("aiStudyTips", [])
    assert isinstance(tips, list) and len(tips) == 8, "aiStudyTips must have 8 items"
    for i, tip in enumerate(tips, 1):
        assert len(tip) >= 130, f"aiStudyTips[{i}] too short ({len(tip)} chars)"


def generate_ai_study_tips_jp(
    university_name: str,
    course: Dict[str, Any],
    model_name: str = "gemini-4-neon",
) -> Dict[str, Any]:
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])
    prompt = JP_STUDY_TIPS_PROMPT.format(
        university_name=university_name,
        title=course.get("title", ""),
        professor_name=course.get("professor_name", "公開シラバス準拠"),
        campus_name=course.get("campus_name", "公開シラバス準拠"),
        academic_year=course.get("academic_year", "2026"),
        semester=course.get("semester", "春学期"),
        raw_syllabus_text=course.get("raw_syllabus_text", "")[:3500],
    )
    response = client.models.generate_content(
        model=model_name,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            thinking_config=types.ThinkingConfig(thinking_level="high"),
        ),
    )
    parsed = json.loads(response.text)
    validate_ai_tips_jp(parsed)
    return parsed


# =============================================================================
# 4. Supabase 大量Upsert & オンデマンドキャッシュ連携
# =============================================================================

def upsert_jsonl_to_supabase(jsonl_path: str, batch_size: int = 200) -> int:
    """JSONLの全講義データを Supabase `courses` テーブルへ一括Upsert (AIコスト0円)"""
    from supabase import create_client

    sb = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])
    buffer: List[Dict[str, Any]] = []
    total = 0
    with open(jsonl_path, "r", encoding="utf-8") as fin:
        for line in fin:
            if not line.strip():
                continue
            buffer.append(json.loads(line))
            if len(buffer) >= batch_size:
                sb.table("courses").upsert(buffer, on_conflict="university_id,academic_year,course_code").execute()
                total += len(buffer)
                buffer.clear()
    if buffer:
        sb.table("courses").upsert(buffer, on_conflict="university_id,academic_year,course_code").execute()
        total += len(buffer)
    return total


def get_or_create_course_ai_tips(supabase_client: Any, university_name: str, course_id: str) -> Dict[str, Any]:
    cached = supabase_client.table("course_ai_tips").select("*").eq("course_id", course_id).maybe_single().execute()
    if cached.data:
        return cached.data
    course_res = supabase_client.table("courses").select("*").eq("id", course_id).single().execute()
    tips = generate_ai_study_tips_jp(university_name, course_res.data)
    record = {
        "course_id": course_id,
        "summary_jp": tips["summaryJp"],
        "tags": tips["tags"],
        "ai_study_tips": tips["aiStudyTips"],
        "sample_review": tips["sampleReview"],
        "model_name": "gemini-4-neon",
    }
    supabase_client.table("course_ai_tips").upsert(record, on_conflict="course_id").execute()
    return record


# =============================================================================
# 5. CLI エントリポイント
# =============================================================================

def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v5 Japanese-Only Production Pipeline")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_crawl = sub.add_parser("crawl", help="大学別シラバス収集 / ローカルインポートを実行")
    p_crawl.add_argument("--univ", required=True, choices=sorted(ALL_50_UNIV_IDS))
    p_crawl.add_argument("--year", default="2026")
    p_crawl.add_argument("--max-pages", type=int, default=100)
    p_crawl.add_argument("--delay", type=float, default=1.5)
    p_crawl.add_argument("--file", dest="csv_path", default=None, help="筑波大学KdB公式CSVパス")
    p_crawl.add_argument("--dir", dest="html_dir", default=None, help="慶應義塾大学手動保存HTMLディレクトリ")
    p_crawl.add_argument("--school-code", default="11", help="早稲田大学学部コード")
    p_crawl.add_argument("--out", default=None, help="出力JSONLパス")

    p_up = sub.add_parser("upsert", help="JSONLをSupabase coursesテーブルへ一括投入")
    p_up.add_argument("--jsonl", required=True)
    p_up.add_argument("--batch-size", type=int, default=200)

    p_master = sub.add_parser("load-master", help="50大学統合マスターJSONをSupabaseへ一括投入")
    p_master.add_argument("--master", default="komanavi_all50_master_jp.json")

    sub.add_parser("list-univs", help="登録済みの全50大学とアダプター種別を表示")

    args = parser.parse_args()
    if args.cmd == "crawl":
        adapter = create_adapter(args.univ, delay_sec=args.delay)
        courses = adapter.fetch_courses(
            year=args.year,
            max_pages=args.max_pages,
            csv_path=args.csv_path,
            html_dir=args.html_dir,
            school_code=args.school_code,
        )
        out_path = args.out or f"{args.univ}_{args.year}_courses_jp.jsonl"
        n = write_jsonl(courses, out_path)
        print(f"[OK] {adapter.university_name}: {n} courses saved -> {out_path}")
    elif args.cmd == "upsert":
        n = upsert_jsonl_to_supabase(args.jsonl, batch_size=args.batch_size)
        print(f"[OK] Upserted {n} courses into Supabase.")
    elif args.cmd == "load-master":
        counts = upsert_master_json_to_supabase(args.master)
        print(f"[OK] Master upserted -> {counts}")
    elif args.cmd == "list-univs":
        for u in UNIVERSITY_REGISTRY_50:
            print(f"{u['id']:16s} | {u['family']:14s} | {u['name']} | {u['url']}")


if __name__ == "__main__":
    main()