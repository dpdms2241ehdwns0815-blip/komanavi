#!/usr/bin/env python3
"""
KomaNavi v13 — Ritsumeikan University (`ritsumeikan`) Dedicated Crawler (Tier-1 Direct Aura API)
=================================================================================================
Target: https://syllabus.ritsumei.ac.jp/syllabus/s/?language=ja (Salesforce Experience / Aura)
Strategy:
  - Tier 1 Direct JSON API (`1수단`): bootstraps public Aura context (`fwuid`, `loaded`) once,
    then fetches faculty catalog lists (`R_SyllabusPublicPageController.getSyllabusRecords`) and
    batches 5 full details (`R_SyllabusDetailPageController.getSyllabusRecord` + `getSyllabusRelatedRecords`)
    per HTTP POST across 4 concurrent worker sessions.
  - Falls back to weekday partitioning only when a faculty exceeds the query limit.
  - Preserves canonical `ritsumei` `course_code` format (`11849`) for seamless R2 `--skip-existing` resume.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any, Dict, List, Optional, Set, Tuple

import requests

CRAWLERS_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLERS_DIR not in sys.path:
    sys.path.insert(0, CRAWLERS_DIR)

import _base_sync as base  # noqa: E402
from lib.crawler_engines import is_allowed_academic_url, resolve_page_limit  # noqa: E402

UNIV_ID = "ritsumeikan"
ENGINE_NAME = "salesforce_aura_api"
GRADE = "B"
ENTRY_URL = "https://syllabus.ritsumei.ac.jp/syllabus/s/?language=ja"
AURA_URL = "https://syllabus.ritsumei.ac.jp/syllabus/s/sfsites/aura?r=1&aura.ApexAction.execute=1"
DETAIL_URL_BASE = "https://syllabus.ritsumei.ac.jp/syllabus/s/r-syllabus"
ALL_WEEKDAYS = ["月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日", "日曜日"]
AURA_WEEK_CODES = ["月", "火", "水", "木", "金", "土", "日"]
DETAIL_BATCH_SIZE = 5
FACULTY_FETCH_LIMIT = 10000

_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
)
_RE_CODE_TITLE = re.compile(r"^([A-Za-z0-9\-_]+)\s*[:：]\s*(.+)$")
_CAMPUS_MAP = {
    "衣笠": "衣笠キャンパス",
    "びわこ・くさつ": "びわこ・くさつキャンパス",
    "BKC": "びわこ・くさつキャンパス",
    "大阪いばらき": "大阪いばらきキャンパス",
    "OIC": "大阪いばらきキャンパス",
    "朱雀": "朱雀キャンパス",
}


def parse_ritsumei_row(cells: List[str], year: str, fac_fallback: str) -> Optional[Dict[str, Any]]:
    """Parse a table row cell list into a normalized course stub (kept for legacy callers/tests)."""
    non_empty = [re.sub(r"\s+", " ", c).strip() for c in cells]
    if non_empty and not non_empty[0]:
        non_empty = non_empty[1:]
    if len(non_empty) < 5 or non_empty[0] in ("授業科目名", "科目名") or "並び替え:" in non_empty[0]:
        return None
    m = _RE_CODE_TITLE.match(non_empty[0])
    code, title = (
        (m.group(1).strip(), m.group(2).strip())
        if m
        else (hashlib.sha1(non_empty[0].encode("utf-8")).hexdigest()[:10].upper(), non_empty[0])
    )
    sem_raw = non_empty[2]
    day, period = base.parse_day_period(non_empty[3])
    campus = next((v for k, v in _CAMPUS_MAP.items() if k in non_empty[4]), non_empty[4])
    cr_m = re.search(r"(\d+(?:\.\d+)?)", non_empty[7] if len(non_empty) > 7 else "2")
    return {
        "university_id": UNIV_ID,
        "academic_year": str(year),
        "semester": base.normalize_semester(sem_raw),
        "course_code": code,
        "title": title,
        "faculty_name": non_empty[1] or fac_fallback,
        "campus_name": campus,
        "professor_name": non_empty[5] if len(non_empty) > 5 else None,
        "day": day,
        "period": period,
        "room": "公開シラバス準拠",
        "credits": float(cr_m.group(1)) if cr_m else 2.0,
        "syllabus_url": ENTRY_URL,
        "raw_syllabus_text": " / ".join(non_empty),
        "_language": non_empty[6] if len(non_empty) > 6 else "日本語",
    }


def _parse_aura_list_record(rec: Dict[str, Any], year: str, fac_fallback: str) -> Optional[Dict[str, Any]]:
    """Convert an Aura `getSyllabusRecords` dict into a normalized course stub."""
    course_name = str(rec.get("R_SlCourseName__c") or rec.get("R_SlCourseNameEn__c") or "").strip()
    if not course_name:
        return None
    m = _RE_CODE_TITLE.match(course_name)
    code, title = (
        (m.group(1).strip(), m.group(2).strip())
        if m
        else (hashlib.sha1(course_name.encode("utf-8")).hexdigest()[:10].upper(), course_name)
    )
    rec_id = str(rec.get("Id") or "").strip()
    sem_raw = str(rec.get("R_SlTermName__c") or rec.get("R_SlCourseOpenPeriodName__c") or "").strip()
    day_period_raw = str(rec.get("R_SlWeekDayPeriod__c") or rec.get("R_SlCourseOpenPeriodName__c") or "").strip()
    day, period = base.parse_day_period(day_period_raw)
    campus_raw = str(rec.get("R_SlCampusInfo__c") or "").strip()
    campus = next((v for k, v in _CAMPUS_MAP.items() if k in campus_raw), campus_raw or "立命館大学")
    credits_raw = str(rec.get("R_SlCredits__c") or "2")
    cr_m = re.search(r"(\d+(?:\.\d+)?)", credits_raw)
    detail_url = f"{DETAIL_URL_BASE}/{rec_id}/{year}{code}" if rec_id else ENTRY_URL
    return {
        "university_id": UNIV_ID,
        "academic_year": str(year),
        "semester": base.normalize_semester(sem_raw or "春学期"),
        "course_code": code,
        "title": title,
        "faculty_name": str(rec.get("R_SlDepartmentId__c") or fac_fallback or "").strip() or fac_fallback,
        "campus_name": campus,
        "professor_name": str(rec.get("R_SlPersonalName__c") or "").strip() or None,
        "day": day,
        "period": period,
        "room": "公開シラバス準拠",
        "credits": float(cr_m.group(1)) if cr_m else 2.0,
        "syllabus_url": detail_url,
        "raw_syllabus_text": " / ".join(
            p for p in (course_name, sem_raw, day_period_raw, campus, str(rec.get("R_SlPersonalName__c") or "")) if p
        ),
        "_language": str(rec.get("R_SlSfLanguageUsedInClass__c") or "日本語").strip(),
        "_record_id": rec_id,
    }


def _format_aura_detail_text(detail: Dict[str, Any], related: Optional[Dict[str, Any]] = None) -> str:
    """Render full Japanese syllabus text from `getSyllabusRecord` + `getSyllabusRelatedRecords`."""
    sections: List[str] = []
    title = str(detail.get("R_SlCourseName__c") or detail.get("R_SlCourseNameEn__c") or "").strip()
    if title:
        sections.append(f"授業科目名：{title}")
    meta_pairs = [
        ("開講年度", detail.get("R_SlYear__c")),
        ("学部・研究科", detail.get("R_SlDepartmentId__c")),
        ("開講学期", detail.get("R_SlTermName__c") or detail.get("R_SlCourseOpenPeriodName__c")),
        ("曜日・時限", detail.get("R_SlWeekDayPeriod__c")),
        ("キャンパス", detail.get("R_SlCampusInfo__c")),
        ("担当教員", detail.get("R_SlPersonalName__c")),
        ("使用言語", detail.get("R_SlSfLanguageUsedInClass__c")),
        ("単位数", detail.get("R_SlCredits__c")),
    ]
    meta_line = " / ".join(f"{lbl}: {str(val).strip()}" for lbl, val in meta_pairs if val not in (None, ""))
    if meta_line:
        sections.append(meta_line)

    room_raw = str(detail.get("R_SlClassRoomInfo__c") or "").strip()
    if room_raw and room_raw not in ("施設なし/施設なし", "未定", ""):
        sections.append(f"教室名称：{room_raw}")

    text_fields = [
        ("授業形態", detail.get("R_SlSfClassFormat__c") or detail.get("R_SlSfClassFormatEn__c")),
        ("授業の概要・方法", detail.get("R_SlSfOutlineMethodOfTheClass__c") or detail.get("R_SlSfOutlineMethodOfTheClassEn__c")),
        ("受講生の到達目標", detail.get("R_SlSfGoalsToBeAchievedByStudents__c") or detail.get("R_SlSfGoalsToBeAchievedByStudentsEn__c")),
        ("授業外学習の指示", detail.get("R_SlSfRecommendationsforPrivateStudy__c")),
        ("受講上の注意", detail.get("R_SlSfNotes__c") or detail.get("R_SlSfAdviceOnResearch__c")),
        ("関連科目", detail.get("R_SlSfRecommendedCourses__c")),
        ("連絡方法", detail.get("R_SlSfMethodsOfCommunication__c")),
    ]
    for label, val in text_fields:
        txt = str(val or "").strip()
        if txt:
            sections.append(f"【{label}】\n{txt}")

    eval_parts: List[str] = []
    for lbl, key in (
        ("定期試験", "R_SlSfEvaluationExamRate__c"),
        ("レポート", "R_SlSfEvaluationReportRate__c"),
        ("その他", "R_SlSfEvaluationOthersRate__c"),
    ):
        rate = detail.get(key)
        if rate not in (None, ""):
            eval_parts.append(f"{lbl} {str(rate).strip()}%")
    eval_notes = "\n".join(
        str(detail.get(k) or "").strip()
        for k in (
            "R_SlSfEvaluationMethodOthers__c",
            "R_SlSfEvaluationMethodReport__c",
            "R_SlSfEvaluationMethodExam__c",
            "R_SlSfEvaluationMethodNotes__c",
        )
        if str(detail.get(k) or "").strip()
    )
    if eval_parts or eval_notes:
        header = "成績評価方法：" + ("、".join(eval_parts) if eval_parts else "")
        sections.append(f"{header}\n{eval_notes}".strip())

    if isinstance(related, dict):
        sched_lines: List[str] = []
        for item in related.get("R_SyllabusSchedule") or []:
            if not isinstance(item, dict):
                continue
            num = item.get("R_SlSfCourseSchedule__c") or item.get("R_SlSfDisplayOrder__c") or ""
            theme = str(item.get("R_SlSfTheme__c") or item.get("R_SlSfThemeEn__c") or "").strip()
            kw = str(item.get("R_SlSfKeyword__c") or item.get("R_SlSfKeywordEn__c") or "").strip()
            if theme or kw:
                sched_lines.append(f"第{num}回: {theme} {kw}".strip())
        if sched_lines:
            sections.append("【授業計画】\n" + "\n".join(sched_lines[:40]))
        for rel_key, rel_items in related.items():
            if rel_key == "R_SyllabusSchedule" or not isinstance(rel_items, list) or not rel_items:
                continue
            extra_lines = []
            for row in rel_items[:20]:
                if isinstance(row, dict):
                    vals = [str(v).strip() for k, v in row.items() if k != "Id" and k != "RecordTypeId" and not isinstance(v, dict) and v]
                    if vals:
                        extra_lines.append(" / ".join(vals[:6]))
            if extra_lines:
                sections.append(f"【{rel_key}】\n" + "\n".join(extra_lines))

    return "\n\n".join(sections).strip()


def _new_session() -> requests.Session:
    sess = requests.Session()
    sess.headers.update({"User-Agent": _USER_AGENT, "Accept-Language": "ja,en-US;q=0.9"})
    return sess


def _bootstrap_aura_context(session: requests.Session) -> Tuple[str, int, str]:
    """Fetch public SPA shell once and extract Salesforce Aura `fwuid` & `app` hash."""
    if not is_allowed_academic_url(ENTRY_URL):
        raise ValueError(f"SSRF_BLOCKED:{ENTRY_URL}")
    resp = session.get(ENTRY_URL, timeout=(10.0, 25.0))
    resp.raise_for_status()
    html = resp.text or ""
    fw_m = re.search(r'"fwuid"\s*:\s*"([^"]+)"', html)
    app_m = re.search(r'APPLICATION@markup://siteforce:communityApp["\']?\s*:\s*["\']([^"\']+)["\']', html)
    if not fw_m or not app_m:
        for chunk in re.findall(r"/syllabus/s/sfsites/l/([^\"'\s<>]+)", html):
            dec = urllib.parse.unquote(chunk)
            if not fw_m:
                fw_m = re.search(r'"fwuid"\s*:\s*"([^"]+)"', dec)
            if not app_m:
                app_m = re.search(r'APPLICATION@markup://siteforce:communityApp["\']?\s*:\s*["\']([^"\']+)["\']', dec)
    if not fw_m:
        raise ValueError("AURA_BOOTSTRAP_FWUID_MISSING")
    app_hash = app_m.group(1) if app_m else ""
    loaded = {"APPLICATION@markup://siteforce:communityApp": app_hash} if app_hash else {}
    ctx = json.dumps(
        {
            "mode": "PROD",
            "fwuid": fw_m.group(1),
            "app": "siteforce:communityApp",
            "loaded": loaded,
            "dn": [],
            "globals": {},
            "uad": True,
        },
        separators=(",", ":"),
    )
    return ctx, resp.status_code, str(resp.url or ENTRY_URL)


def _apex_action(action_id: str, classname: str, method: str, action_params: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": action_id,
        "descriptor": "aura://ApexActionController/ACTION$execute",
        "callingDescriptor": "UNKNOWN",
        "params": {
            "namespace": "",
            "classname": classname,
            "method": method,
            "params": {"action": action_params},
            "cacheable": False,
            "isContinuation": False,
        },
    }


def _call_aura_actions(
    session: requests.Session,
    ctx_holder: Dict[str, Any],
    actions: List[Dict[str, Any]],
    *,
    timeout: float = 35.0,
) -> List[Dict[str, Any]]:
    if not is_allowed_academic_url(AURA_URL):
        raise ValueError(f"SSRF_BLOCKED:{AURA_URL}")
    for attempt in range(2):
        resp = session.post(
            AURA_URL,
            data={
                "message": json.dumps({"actions": actions}, separators=(",", ":")),
                "aura.context": ctx_holder["ctx"],
                "aura.pageURI": "/syllabus/s/?language=ja",
                "aura.token": "null",
            },
            timeout=(10.0, timeout),
        )
        if resp.status_code >= 400:
            resp.raise_for_status()
        payload = resp.json()
        if "exceptionEvent" in payload and "ClientOutOfSync" in str(payload.get("exceptionMessage") or "") and attempt == 0:
            ctx_holder["ctx"], _, _ = _bootstrap_aura_context(session)
            continue
        return payload.get("actions") or []
    return []


def _extract_action_result(act: Dict[str, Any]) -> Any:
    if act.get("state") != "SUCCESS":
        raise RuntimeError(f"Aura action error: {act.get('error') or act.get('state')}")
    outer = act.get("returnValue") or {}
    inner = outer.get("returnValue") if isinstance(outer, dict) and "returnValue" in outer else outer
    if isinstance(inner, dict) and "result" in inner:
        return inner["result"]
    return inner


def _fetch_details_aura(
    courses: List[Dict[str, Any]],
    ctx_holder: Dict[str, Any],
    delay: float,
    max_details: int,
) -> int:
    targets = [c for c in courses if c.get("_record_id")]
    if max_details > 0:
        targets = targets[:max_details]
    if not targets:
        return 0

    batches = [targets[i : i + DETAIL_BATCH_SIZE] for i in range(0, len(targets), DETAIL_BATCH_SIZE)]
    workers = base.resolve_detail_workers(univ_id=UNIV_ID, default_workers=4)
    guard = base.get_active_failure_guard()
    thread_local = threading.local()
    started_details = time.monotonic()

    def get_sess() -> requests.Session:
        sess = getattr(thread_local, "session", None)
        if sess is None:
            sess = _new_session()
            thread_local.session = sess
        return sess

    def process_batch(batch: List[Dict[str, Any]]) -> int:
        if guard is not None:
            guard.wait_cooldown()
        sess = get_sess()
        actions: List[Dict[str, Any]] = []
        for idx, course in enumerate(batch):
            rid = course["_record_id"]
            actions.append(
                _apex_action(
                    f"{idx * 2 + 1};a",
                    "R_SyllabusDetailPageController",
                    "getSyllabusRecord",
                    {"recordId": rid, "recordTypeDeveloperName": "R_Syllabus"},
                )
            )
            actions.append(
                _apex_action(
                    f"{idx * 2 + 2};a",
                    "R_SyllabusDetailPageController",
                    "getSyllabusRelatedRecords",
                    {"recordId": rid},
                )
            )
        try:
            res_actions = _call_aura_actions(sess, ctx_holder, actions, timeout=35.0)
        except Exception as exc:
            http_st = getattr(getattr(exc, "response", None), "status_code", None)
            if guard is not None:
                guard.record_failure(url=AURA_URL, method="POST", http_status=http_st, exception=exc)
            return 0

        enriched = 0
        for idx, course in enumerate(batch):
            try:
                rec_act = res_actions[idx * 2]
                rel_act = res_actions[idx * 2 + 1] if idx * 2 + 1 < len(res_actions) else {"state": "SUCCESS", "returnValue": {}}
                detail = _extract_action_result(rec_act)
                if not isinstance(detail, dict):
                    if guard is not None:
                        guard.record_failure(url=course["syllabus_url"], method="POST", http_status=200, empty_parse=True)
                    continue
                related = _extract_action_result(rel_act) if rel_act.get("state") == "SUCCESS" else None
                full_text = _format_aura_detail_text(detail, related if isinstance(related, dict) else None)
                if len(full_text) < 150:
                    if guard is not None:
                        guard.record_failure(url=course["syllabus_url"], method="POST", http_status=200, empty_parse=True)
                    continue
                room_raw = str(detail.get("R_SlClassRoomInfo__c") or "").strip()
                if room_raw and room_raw not in ("施設なし/施設なし", "未定"):
                    course["room"] = room_raw
                rid = str(detail.get("Id") or course.get("_record_id") or "")
                cname = str(detail.get("Name") or f"{course['academic_year']}{course['course_code']}")
                detail_url = f"{DETAIL_URL_BASE}/{rid}/{cname}" if rid else course["syllabus_url"]
                base.enrich_course_with_detail_text(course, full_text, detail_url=detail_url, guard=guard)
                if guard is not None:
                    guard.record_success()
                enriched += 1
            except Exception as exc:
                if guard is not None:
                    guard.record_failure(url=course["syllabus_url"], method="POST", http_status=200, exception=exc)
        if delay > 0:
            time.sleep(min(delay, 0.25))
        return enriched

    total_enriched = 0
    try:
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futs = [pool.submit(process_batch, b) for b in batches]
            for fut in as_completed(futs):
                total_enriched += fut.result()
    finally:
        base.record_detail_elapsed(started_details)
    return total_enriched


def crawl_courses(
    year: str = "2026",
    max_faculties: int = 0,
    max_pages: int = 0,
    max_details: int = 0,
    delay: float = 0.0,
    dry_run: bool = False,
    existing_codes: Optional[Set[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    page_limit = resolve_page_limit(max_pages)
    skip_set = existing_codes or set()
    sess = _new_session()
    ctx, http_st, final_url = _bootstrap_aura_context(sess)
    ctx_holder: Dict[str, Any] = {"ctx": ctx}
    diag: Dict[str, Any] = {
        "http_status": http_st,
        "final_url": final_url,
        "body_snippet": "",
        "pages_crawled": 0,
        "verified_tier": 1,
    }

    init_actions = _call_aura_actions(
        sess,
        ctx_holder,
        [
            _apex_action("1;a", "R_SyllabusPublicPageController", "getSyllabusSearchSettingsRecords", {}),
            _apex_action(
                "2;a",
                "R_SyllabusPublicPageController",
                "getSyllabusRecordCount",
                {
                    "lang": "ja", "keyword": None, "faculty": None, "year": str(year),
                    "term": None, "week": [], "period": [], "professionalCareer": None,
                    "subject1": None, "limits": 50000,
                },
            ),
        ],
    )
    faculties = _extract_action_result(init_actions[0]) or []
    global_total = _extract_action_result(init_actions[1])
    if isinstance(global_total, int) and global_total > 0:
        base.observe_list_page(
            f"<html><body><h1>Ritsumeikan {year}</h1><p>全{global_total}件</p></body></html>",
            ENTRY_URL,
            method="POST",
            params={"year": year, "faculty": "ALL"},
            global_total=True,
        )

    target_facs = faculties[:max_faculties] if max_faculties > 0 else faculties
    collected: Dict[str, Dict[str, Any]] = {}
    sample_cap = max(50 * page_limit, max_details or 12) if max_pages > 0 else 0

    def query_list(fac_code: Optional[str], week_filter: List[str]) -> List[Dict[str, Any]]:
        acts = _call_aura_actions(
            sess,
            ctx_holder,
            [
                _apex_action(
                    "10;a",
                    "R_SyllabusPublicPageController",
                    "getSyllabusRecords",
                    {
                        "lang": "ja", "keyword": None, "faculty": fac_code, "year": str(year),
                        "term": None, "week": week_filter, "period": [], "professionalCareer": None,
                        "subject1": None, "limits": FACULTY_FETCH_LIMIT,
                    },
                )
            ],
            timeout=45.0,
        )
        rows = _extract_action_result(acts[0]) or []
        diag["pages_crawled"] += 1
        return rows if isinstance(rows, list) else []

    for fac in target_facs:
        fac_code = str(fac.get("R_CollegeCode__c") or "").strip()
        fac_name = str(fac.get("R_CollegeNameFull__c") or fac.get("Label") or fac_code).strip()
        if not fac_code:
            continue
        recs = query_list(fac_code, [])
        if len(recs) >= FACULTY_FETCH_LIMIT:
            recs = []
            for wk in AURA_WEEK_CODES:
                recs.extend(query_list(fac_code, [wk]))
        for rec in recs:
            stub = _parse_aura_list_record(rec, str(year), fac_name)
            if not stub:
                continue
            code = stub["course_code"]
            if code not in collected:
                collected[code] = stub
                if sample_cap and len(collected) >= sample_cap:
                    break
        if sample_cap and len(collected) >= sample_cap:
            break

    courses = list(collected.values())
    diag["body_snippet"] = f"faculty_count={len(target_facs)} global_total={global_total} collected={len(courses)}"
    need_details = [c for c in courses if c["course_code"] not in skip_set]
    if need_details:
        _fetch_details_aura(need_details, ctx_holder, delay, max_details)
    for c in courses:
        c.pop("_record_id", None)
    return courses, diag


def run_self_test() -> None:
    row = parse_ritsumei_row(
        ["", "11849:専門演習Ⅰ(A1)", "法学部", "春セメスター", "月4", "衣笠", "吉原 雅人", "日本語", "2"],
        "2026",
        "法学部",
    )
    assert row and row["course_code"] == "11849" and row["day"] == 0 and row["period"] == 4
    stub = _parse_aura_list_record(
        {
            "Id": "a0ifD000003RvVtQAK",
            "R_SlCourseName__c": "11849:専門演習Ⅰ(A1)",
            "R_SlDepartmentId__c": "法学部",
            "R_SlTermName__c": "春学期",
            "R_SlWeekDayPeriod__c": "月4",
            "R_SlCampusInfo__c": "衣笠",
            "R_SlPersonalName__c": "吉原 雅人",
            "R_SlCredits__c": "2",
        },
        "2026",
        "法学部",
    )
    assert stub and stub["course_code"] == "11849" and stub["day"] == 0 and stub["period"] == 4
    assert "r-syllabus/a0ifD000003RvVtQAK/202611849" in stub["syllabus_url"]
    txt = _format_aura_detail_text(
        {
            "R_SlCourseName__c": "11849:専門演習Ⅰ(A1)",
            "R_SlClassRoomInfo__c": "存心館ZS302号教室",
            "R_SlSfEvaluationExamRate__c": "0",
            "R_SlSfEvaluationOthersRate__c": "100",
            "R_SlSfEvaluationMethodOthers__c": "リサーチペーパー提出と授業への積極的参加で評価する。",
            "R_SlSfOutlineMethodOfTheClass__c": "専門演習Ⅰは自主的・自発的学習の場です。",
        },
        {"R_SyllabusSchedule": [{"R_SlSfCourseSchedule__c": "1", "R_SlSfTheme__c": "ガイダンス"}]},
    )
    assert "教室名称：存心館ZS302号教室" in txt and "第1回: ガイダンス" in txt
    print(f"[SELF-TEST PASSED] {UNIV_ID} Aura API crawler verified.")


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
