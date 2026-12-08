"""Adapters for official catalogues whose public list and detail views share a platform."""

from __future__ import annotations

import csv
import html as html_lib
import json
import re
import ssl
import subprocess
import time
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit

from bs4 import BeautifulSoup
from requests.adapters import HTTPAdapter

import _base_sync as base
from lib.crawler_engines import (
    CampusSquareEngine, PaginationGuard, SessionHttpEngine, install_playwright_route_guard, resolve_page_limit,
)
from lib.university_registry import PUBLIC_CATALOG_ENGINES


def _course(school, year, code, title, url, *, schedule="", professor=None, faculty=None):
    day, period = base.parse_day_period(schedule)
    return {
        "university_id": school["id"], "academic_year": str(year),
        "course_code": code, "title": title, "syllabus_url": url,
        "faculty_name": faculty, "professor_name": professor,
        "semester": base.normalize_semester(schedule), "day": day, "period": period,
    }


def _campusmate_rows(school, year, html, result_url):
    courses = {}
    for link in BeautifulSoup(html, "html.parser").select("a[href*='slbssbdr.do']"):
        title = link.get_text(" ", strip=True)
        if not title or title in {"参照", "詳細", "表示"}:
            continue
        target = urljoin(result_url, link["href"])
        if urlsplit(target).hostname != urlsplit(result_url).hostname:
            continue
        params = parse_qs(urlsplit(target).query)
        code = (params.get("value(kougicd)") or [""])[0]
        if not code:
            continue
        row = link.find_parent("tr")
        cells = row.find_all("td", recursive=False) if row else []
        schedule = cells[4].get_text(" ", strip=True) if len(cells) >= 6 else ""
        professor = cells[5].get_text(" ", strip=True) if len(cells) >= 6 else None
        if row is None:
            details = link.find_parent("li")
            schedule = details.get_text(" ", strip=True) if details else schedule
        courses[code] = _course(school, year, code, title, target, schedule=schedule, professor=professor)
    return list(courses.values())


def _limits(max_pages, max_details, dry_run):
    return resolve_page_limit(max_pages), max_details or (12 if dry_run else 0)


def _remaining_details(courses, existing_codes, limit):
    targets = [course for course in courses if course["course_code"] not in (existing_codes or set())]
    return targets[:limit] if limit else targets


def _campusmate(school, *, year, max_pages, max_details, delay, dry_run, existing_codes, **_):
    from playwright.sync_api import sync_playwright

    page_limit, detail_limit = _limits(max_pages, max_details, dry_run)
    collected = {}
    entry = school["url"]
    diag = {"http_status": None, "final_url": entry, "pages_crawled": 0, "raw_html": "", "verified_tier": 2}
    pagination = PaginationGuard(max_pages=page_limit, duplicate_limit=1)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        try:
            context = browser.new_context(locale="ja-JP")
            page = context.new_page()
            install_playwright_route_guard(page)
            response = None
            for attempt in range(2):
                response = page.goto(entry, wait_until="domcontentloaded", timeout=45000)
                diag.update(http_status=response.status if response else None, final_url=page.url, raw_html=page.content())
                if response and response.status >= 400:
                    return [], diag
                try:
                    page.locator("select[name='value(nendo)']:visible").first.select_option(str(year), timeout=20000)
                    with page.expect_navigation(wait_until="domcontentloaded", timeout=60000):
                        page.locator("input[value*='検索']:visible").first.click()
                    break
                except Exception:
                    if attempt == 1:
                        raise
                    time.sleep(2.0)
            diag.update(final_url=page.url, raw_html=page.content())
            base.observe_list_page(diag["raw_html"], page.url, method="POST", params={"value(nendo)": year})
            for number in range(1, page_limit + 1):
                rows = _campusmate_rows(school, year, page.content(), page.url)
                if not pagination.should_continue([course["course_code"] for course in rows]):
                    break
                collected.update((course["course_code"], course) for course in rows)
                diag["pages_crawled"] += 1
                if number >= page_limit:
                    break
                if delay:
                    time.sleep(delay)
                if not base.next_classic_results_page(page, number):
                    break
            http = _NativeTlsGetEngine(urlsplit(entry).hostname, delay)
            for cookie in context.cookies(entry):
                http.session.cookies.set(cookie["name"], cookie["value"], domain=cookie["domain"], path=cookie["path"])
            eff_workers = 2 if school["id"] == "meijo" else base.resolve_detail_workers(univ_id=school["id"])
            base.enrich_courses_http(http, list(collected.values()), delay_sec=delay,
                                     existing_codes=existing_codes, max_details=detail_limit,
                                     workers=eff_workers)
        finally:
            browser.close()
    return list(collected.values()), diag


class _SeikeiCampusmateEngine(CampusSquareEngine):
    """Campusmate HTTP engine that rebootstraps session cookies once on transient HTTP 500 session errors."""

    def __init__(self, entry_url: str, delay_sec: float = 0.0):
        super().__init__(delay_sec=delay_sec)
        self.entry_url = entry_url

    def fork(self):
        clone = _SeikeiCampusmateEngine(self.entry_url, delay_sec=self.delay_sec)
        if self.session is not None and clone.session is not None:
            clone.session.headers.update(self.session.headers)
            clone.session.cookies.update(self.session.cookies)
            clone.session.proxies.update(self.session.proxies)
        return clone

    def fetch(self, url, **kwargs):
        method = str(kwargs.get("method") or "GET").upper()
        st, fu, html, enc = super().fetch(url, **kwargs)
        if method == "GET" and (
            st == 500 or ("不正な操作が実行されました" in (html or ""))
        ):
            try:
                super().fetch(self.entry_url)
                st, fu, html, enc = super().fetch(url, **kwargs)
            except Exception:
                pass
        return st, fu, html, enc


def _seikei_http(school, *, year, max_pages, max_details, delay, dry_run, existing_codes, **_):
    page_limit, detail_limit = _limits(max_pages, max_details, dry_run)
    http = _SeikeiCampusmateEngine(school["url"], delay_sec=delay)
    status, url, html, _ = http.fetch(school["url"])
    diag = {"http_status": status, "final_url": url, "raw_html": html, "pages_crawled": 0, "verified_tier": 1}
    if status >= 400:
        return [], diag
    form = BeautifulSoup(html, "html.parser").find("form")
    if form is None or not form.select_one(f"select[name='value(nendo)'] option[value='{year}']"):
        return [], diag
    action, data = http.extract_form_payload(html, str(year))
    for field in form.select("select[name]"):
        option = field.select_one("option[selected]") or field.select_one("option")
        if option is not None:
            data[field["name"]] = str(option.get("value") or "")
    data.update({"value(nendo)": str(year), "value(methodname)": "sylkougi_search", "buttonName": "searchKougi"})
    collected = {}
    pagination = PaginationGuard(max_pages=page_limit, duplicate_limit=1)
    for number in range(1, page_limit + 1):
        status, url, html, _ = http.fetch(urljoin(url, action), method="POST", data=data)
        diag.update(http_status=status, final_url=url, raw_html=html)
        if number == 1:
            base.observe_list_page(html, url, method="POST", params={"value(nendo)": year})
        if status >= 400:
            break
        rows = _campusmate_rows(school, year, html, url)
        if not pagination.should_continue([row["course_code"] for row in rows]):
            break
        collected.update((row["course_code"], row) for row in rows)
        diag["pages_crawled"] += 1
        counter = base.parse_site_reported_total(html)
        if counter is not None and len(collected) >= counter:
            break
        if number >= page_limit:
            break
        action, data = http.extract_form_payload(html, str(year))
        data.update({
            "value(pageCount)": str(number + 1), "value(maxCount)": data.get("value(maxCount)") or "20",
            "navigateKougiList": "navigateKougiList", "dummy": "dummy",
        })
        if delay:
            time.sleep(delay)
    base.enrich_courses_http(http, list(collected.values()), delay_sec=delay,
                             existing_codes=existing_codes, max_details=detail_limit,
                             workers=base.resolve_detail_workers(univ_id=school["id"]))
    return list(collected.values()), diag


def _chromium_details(context, courses, existing_codes, detail_limit, delay):
    """Fetch normal document URLs in four tabs on the same public search session."""
    from playwright.sync_api import Error as BrowserError

    targets = _remaining_details(courses, existing_codes, detail_limit)
    if not targets:
        return
    tabs = [context.new_page() for _ in range(min(4, len(targets)))]
    for tab in tabs:
        install_playwright_route_guard(tab)
    guard = base.get_active_failure_guard()
    if guard:
        guard.step = "DETAIL"
    started = time.monotonic()
    try:
        for start in range(0, len(targets), len(tabs)):
            batch = list(zip(tabs, targets[start:start + len(tabs)]))
            for tab, course in batch:
                tab.evaluate("(url) => { setTimeout(() => location.href = url, 0); }", course["syllabus_url"])
            for tab, course in batch:
                url = course["syllabus_url"]
                try:
                    tab.wait_for_url(url, wait_until="domcontentloaded", timeout=25000)
                    body = tab.locator("body").inner_text(timeout=12000)
                    if not _record_detail(course, body, tab.url):
                        guard and guard.record_failure(url=url, http_status=200, empty_parse=True)
                except BrowserError as exc:
                    guard and guard.record_failure(url=url, exception=exc)
            if delay:
                time.sleep(delay)
    finally:
        base.record_detail_elapsed(started)
        for tab in tabs:
            tab.close()


_DETAIL_CONTENT = re.compile(r"授業|講義|到達目標|成績評価|Course (?:Description|Objectives)|Grading", re.I)


def _record_detail(course, text, url):
    if len(text.strip()) < 150 or not _DETAIL_CONTENT.search(text):
        return False
    base.enrich_course_with_detail_text(course, text, detail_url=url)
    guard = base.get_active_failure_guard()
    if guard:
        guard.record_success()
    return True


def _manabo(school, *, year, max_pages, max_details, delay, dry_run, existing_codes, **_):
    page_limit, detail_limit = _limits(max_pages, max_details, dry_run)
    engine = SessionHttpEngine(delay_sec=delay)
    url = school["url"]
    endpoint = urljoin(url, "/")
    params = {
        "action": "addon_syllabus_summary_view_ajax_search_list",
        "school_year": str(year), "annual_code": "0", "viewcount": "50",
    }
    collected = {}
    diag = {"http_status": None, "final_url": url, "pages_crawled": 0, "raw_html": "", "verified_tier": 1}
    pagination = PaginationGuard(max_pages=page_limit, duplicate_limit=1)
    for n in range(page_limit):
        params["p"] = str(n + 1 if n else 0)
        status, _, html, _ = engine.fetch(endpoint, method="POST", data=params,
                                          headers={"Referer": url, "X-Requested-With": "XMLHttpRequest"})
        diag.update(http_status=status, raw_html=html)
        if not n:
            base.observe_list_page(html, url, method="POST", params={"year": str(year), "pagesize": 50})
        if status >= 400:
            break
        document = BeautifulSoup(html, "html.parser")
        rows = {}
        for row in document.select("tr.syllabus-row"):
            cells = row.find_all("td", recursive=False)
            link = row.select_one("a[href*='/syllabus/view/']")
            if not link or len(cells) < 7:
                continue
            values = [cell.get_text(" ", strip=True) for cell in cells]
            target = urljoin(url, link["href"])
            code = urlsplit(target).path.rsplit("/", 1)[-1]
            rows[code] = _course(school, year, code, values[4], target, faculty=values[1],
                                 schedule=f"{values[2]} {values[3]}", professor=values[5])
        if not pagination.should_continue(list(rows)):
            break
        collected.update(rows)
        diag["pages_crawled"] += 1
        counter = base.parse_site_reported_total(html)
        if not rows or (counter is not None and len(collected) >= counter):
            break
        if delay and n + 1 < page_limit:
            time.sleep(delay)
    base.enrich_courses_http(engine, list(collected.values()), delay_sec=delay,
                             existing_codes=existing_codes, max_details=detail_limit,
                             workers=base.resolve_detail_workers(univ_id=school["id"]))
    return list(collected.values()), diag


class _LegacyTlsHttpAdapter(HTTPAdapter):
    """Verified HTTPS adapter supporting OpenSSL SECLEVEL=1 + legacy renegotiation for JP university servers."""

    def init_poolmanager(self, *args, **kwargs):
        ctx = ssl.create_default_context()
        try:
            ctx.set_ciphers("DEFAULT:@SECLEVEL=1")
        except ssl.SSLError:
            pass
        ctx.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0x4)
        kwargs["ssl_context"] = ctx
        return super().init_poolmanager(*args, **kwargs)


class _NativeTlsGetEngine(SessionHttpEngine):
    """Fetch public detail documents with verified SECLEVEL=1 TLS + platform curl fallback."""

    def __init__(self, hostname, delay_sec=0):
        super().__init__(delay_sec=delay_sec)
        self.hostname = hostname
        self.native_tls = False
        if self.session is not None:
            self.session.mount("https://", _LegacyTlsHttpAdapter())

    def fork(self):
        clone = _NativeTlsGetEngine(self.hostname, self.delay_sec)
        clone.session.cookies.update(self.session.cookies)
        clone.native_tls = self.native_tls
        return clone

    def fetch(self, url, **kwargs):
        parts = urlsplit(url)
        if parts.scheme != "https" or parts.netloc != self.hostname:
            raise ValueError("Unexpected public detail URL")
        clean_url = url.replace(parts.path, parts.path.split(";", 1)[0], 1)
        if self.native_tls:
            return self._curl_get(clean_url)
        last_ssl_exc = None
        for attempt in range(2):
            try:
                return super().fetch(url, **kwargs)
            except OSError as exc:
                from requests.exceptions import SSLError

                if not isinstance(exc, SSLError):
                    raise
                last_ssl_exc = exc
                if attempt == 0:
                    time.sleep(0.5)
        try:
            res = self._curl_get(clean_url)
            # Only switch to native curl persistently if curl succeeds while Python SSL failed
            self.native_tls = True
            return res
        except OSError:
            raise last_ssl_exc

    @staticmethod
    def _curl_get(url):
        ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        flag_sets = [
            ["--ciphers", "DEFAULT@SECLEVEL=1", "--tlsv1.2"],
            ["--ciphers", "DEFAULT@SECLEVEL=1"],
            ["--tlsv1.2"],
            [],
        ]
        last_rc = 1
        for extra in flag_sets:
            result = subprocess.run(
                [
                    "curl", "--disable", "--silent", "--show-error",
                    "--connect-timeout", "15", "--max-time", "25",
                    "--retry", "2", "--retry-delay", "1",
                    "-A", ua, "--proto", "=https", *extra,
                    "--write-out", "\n%{http_code}", url,
                ],
                capture_output=True, timeout=35, check=False,
            )
            last_rc = result.returncode
            if last_rc == 0:
                listing, _, status = result.stdout.rpartition(b"\n")
                return int(status), url, str(BeautifulSoup(listing, "html.parser")), "utf-8"
        raise OSError(f"Verified HTTP request failed (curl {last_rc})")


def _sit_options(document, selector, year, faculty):
    select = document.select_one(selector)
    if select is None:
        return [("", "")]
    values = []
    for option in select.select("option[value]"):
        value = str(option["value"])
        classes = option.get("class") or []
        if not value or option.has_attr("disabled"):
            continue
        if selector == "select#division" and faculty not in classes:
            continue
        supported = all(
            (int(year) > int(boundary) if compare == "gt" else int(year) <= int(boundary))
            for compare, boundary in re.findall(r"\b(gt|le)(\d{4})\b", " ".join(classes))
        )
        if supported:
            values.append((value, option.get_text(" ", strip=True)))
    return values


def _sit_matrix_paths(document, page_url, year):
    selection = parse_qs(urlsplit(page_url).query)
    faculty, group = selection["f"][0], selection["b"][0]
    if not document.select_one(f"select#enterYear option[value='{year}']"):
        return
    divisions = _sit_options(document, "select#division", year, faculty)
    categories = _sit_options(document, "select#keiretu", year, faculty)
    for division, label in divisions:
        applicable = [k for k, _ in categories]
        if "0" in applicable:
            applicable = [k for k in ("0", "51") if k in applicable]
        for category in applicable:
            # The public menu uses 900 for teaching qualifications at most faculties.
            dept = "900" if category == "51" and group != "4" and division else division
            subclass = dept[3:] if category != "51" else ""
            category = "" if category == "0" else category
            yield urljoin(page_url, f"syllabus/{year}/Matrix{dept[:3]}{group}{category}{subclass}.html.en"), label


def _sit_courses(school, document, result_url, year, faculty):
    for tag in document.select("script:not([src])"):
        source = tag.string or ""
        match = re.search(r"tr#([\w-]+).*?\bmove\(([^)]*)\)", source, re.S)
        if not match:
            continue
        args = next(csv.reader([match[2]], quotechar="'", skipinitialspace=True))
        if len(args) != 15:
            continue
        matrix, folder, group, sub, edition, _, code, detail, fid, _, recent_year, recent_id, _, recent_fid, recent_status = args
        row = document.find("tr", id=match[1])
        cells = row.find_all("td", recursive=False) if row else []
        if len(cells) < 5 or not re.fullmatch(r"[\w-]+", code):
            continue
        if recent_year and recent_status == "1":
            edition, detail, fid = recent_year, recent_id, recent_fid
        suffix = f"-{fid}" if sub == "true" else ""
        if not re.fullmatch(r"\d{4}/[a-z0-9]+/\d+[-A-Za-z0-9]*", f"{edition}/{folder}/{detail}{suffix}"):
            continue
        query = {"y": year, "g": group}
        if matrix and matrix[-1].isalpha():
            query["c"] = matrix[-1]
        target = urljoin(result_url, f"../{edition}/{folder}/{detail}{suffix}.html.en?{urlencode(query)}")
        title = cells[3].get_text(" ", strip=True)
        course = _course(school, year, code, title, target, faculty=faculty)
        credit = cells[4].get_text(" ", strip=True)
        if re.fullmatch(r"\d+(?:\.\d+)?", credit):
            course["credits"] = float(credit)
        yield course


def _sit_static(school, *, year, max_pages, max_faculties, max_details, delay, dry_run, existing_codes, **_):
    page_limit, detail_limit = _limits(max_pages, max_details, dry_run)
    entry = school["url"]
    engine = _NativeTlsGetEngine(urlsplit(entry).hostname, delay)
    status, _, html, _ = engine.fetch(entry)
    diag = {"http_status": status, "final_url": entry, "pages_crawled": 0, "raw_html": html, "verified_tier": 1}
    if status >= 400:
        return [], diag
    programs = {
        urljoin(entry, link["href"])
        for link in BeautifulSoup(html, "html.parser").select("a[href*='?f='][href*='&b=']")
        if link["href"].endswith(tuple(f"&b={n}" for n in range(1, 7)))
    }
    collected, seen = {}, set()
    for program in sorted(programs, key=lambda target: parse_qs(urlsplit(target).query)["b"][0])[:max_faculties or None]:
        code, _, program_html, _ = engine.fetch(program)
        if code >= 400:
            diag.update(http_status=code, raw_html=program_html)
            break
        menu = BeautifulSoup(program_html, "html.parser")
        for url, faculty in _sit_matrix_paths(menu, program, year):
            if len(seen) >= page_limit:
                break
            if url in seen:
                continue
            seen.add(url)
            code, _, matrix, _ = engine.fetch(url)
            if code in {403, 429} or code >= 500:
                return list(collected.values()), {**diag, "http_status": code, "raw_html": matrix}
            if code != 200:
                continue
            base.observe_list_page(matrix, url, global_total=False)
            courses = list(_sit_courses(school, BeautifulSoup(matrix, "html.parser"), url, year, faculty))
            collected.update((course["course_code"], course) for course in courses)
            diag["pages_crawled"] += 1
        if len(seen) >= page_limit:
            break
    base.enrich_courses_http(engine, list(collected.values()), delay_sec=delay,
                             existing_codes=existing_codes, max_details=detail_limit,
                             workers=base.resolve_detail_workers(univ_id=school["id"]))
    return list(collected.values()), diag


_KAGOSHIMA_SECTIONS = {
    "overview": "授業概要", "learningGoal": "到達目標", "curriculum": "授業計画",
    "way": "授業方法", "necessaryLearningTime": "授業時間外学習",
    "textbook": "教科書", "referenceDocument": "参考文献", "evaluationCriteria": "成績評価方法",
    "attendCondition": "履修条件",
}


class _KagoshimaHttp(SessionHttpEngine):
    def fork(self):
        return _KagoshimaHttp(delay_sec=self.delay_sec)

    def fetch(self, url, **kwargs):
        status, final_url, body, encoding = super().fetch(url, **kwargs)
        if status == 200 and urlsplit(url).path.startswith("/showDetail/"):
            node = BeautifulSoup(body, "html.parser").select_one("user-syllabus-detail")
            if node is None or not node.get(":data"):
                return status, final_url, "", encoding
            values = json.loads(node[":data"])
            sections = []
            for key, label in _KAGOSHIMA_SECTIONS.items():
                value = values.get(key) or values.get(f"{key}En")
                if isinstance(value, str) and value.strip():
                    text = BeautifulSoup(value, "html.parser").get_text(" ", strip=True)
                    sections.append(f"<h2>{label}</h2><p>{html_lib.escape(text)}</p>")
            body = "".join(sections)
        return status, final_url, body, encoding


def _kagoshima(school, *, year, max_pages, max_details, delay, dry_run, existing_codes, **_):
    page_limit, detail_limit = _limits(max_pages, max_details, dry_run)
    http = _KagoshimaHttp(delay_sec=delay)
    source = school["url"]
    status, entry, html, _ = http.fetch(source)
    diag = {"http_status": status, "final_url": entry, "pages_crawled": 0,
            "raw_html": html, "verified_tier": 1}
    if status >= 400:
        return [], diag
    document = BeautifulSoup(html, "html.parser")
    search = document.select_one("user-syllabus-search")
    token = document.select_one("meta[name='csrf-token']")
    if not search or not token or not search.get(":data"):
        return [], diag
    data = json.loads(search[":data"])
    if not any(str(row["academic_year"]) == str(year) for row in data["academicYearList"]):
        return [], diag
    def codes(group):
        return list(dict.fromkeys(row["code"] for row in data[group]
                                  if str(row["academic_year"]) == str(year) and str(row["language_class"]) == "1"))
    size = max(int(item["code"]) for item in data["perPageList"] if str(item["code"]).isdigit())
    filters = {
        "languageClass": "1", "academicYear": str(year), "courseCode": "", "programCodes": [],
        "dayCodes": codes("dayList"), "timeCodes": codes("timeList"), "yearCodes": [], "perPage": size,
        **dict.fromkeys(("overview", "syllabusName", "syllabusNameEn", "syllabusClassCode", "formCode",
                         "directOnlineCode", "teacher", "workExperienceCode", "semesterCode"), ""),
    }
    endpoint = urljoin(entry, "/seachList")
    headers = {"X-CSRF-TOKEN": token["content"], "X-Requested-With": "XMLHttpRequest",
               "Referer": entry, "Accept": "application/json"}
    collected = {}
    pagination = PaginationGuard(max_pages=page_limit, duplicate_limit=1)
    for number in range(page_limit):
        filters["firstRowNo"] = number * size
        response = None
        for attempt in range(3):
            try:
                response = http.session.post(endpoint, json=filters, headers=headers, timeout=25, allow_redirects=False)
                if response.status_code < 500 and response.status_code != 429:
                    break
            except Exception:
                if attempt == 2:
                    raise
            time.sleep(1.5 * (attempt + 1))
        diag["http_status"] = response.status_code
        if not response.ok or response.is_redirect:
            diag["raw_html"] = response.text
            break
        result = response.json()
        total = result["searchedCount"]
        if number == 0:
            # The list is JSON. Pass the server counter and only the public search controls to the oracle.
            base.observe_list_page(f"<p>全{int(total)}件</p>", endpoint, method="POST",
                                   params={"year": year, "pagesize": size})
        rows = {}
        for row in result.get("syllabusList") or []:
            if str(row.get("academic_year")) != str(year) or not str(row.get("id")).isdigit():
                continue
            code = str(row["id"])
            record = _course(school, year, code, row.get("syllabus_name") or row.get("syllabus_name_en"),
                             urljoin(entry, f"/showDetail/ja/{code}"),
                             schedule=" ".join(str(row.get(field) or "") for field in ("semester_name", "day_name", "time_name")),
                             professor=row.get("teacher"))
            rows[code] = record
        if not pagination.should_continue(list(rows)):
            break
        collected.update(rows)
        diag["pages_crawled"] += 1
        if len(collected) >= int(total):
            break
        if delay and number + 1 < page_limit:
            time.sleep(delay)
    base.enrich_courses_http(http, list(collected.values()), delay_sec=delay,
                             existing_codes=existing_codes, max_details=detail_limit,
                             workers=base.resolve_detail_workers(univ_id=school["id"]))
    return list(collected.values()), diag


_UNIPA_GUEST_URLS = {
    "kokugakuin": "https://ksmapy.kokugakuin.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006",
    "tohokugakuin": "https://unipa.mytg.tohoku-gakuin.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006",
}


def _unipa_rows(school, year, raw_rows, guest):
    for row in raw_rows:
        cells = row["cells"]
        if len(cells) < 6:
            continue
        match = re.match(r"^([A-Za-z0-9_-]+)\s+(.+)", cells[1], re.S)
        if not match or str(year) not in cells[4]:
            continue
        code, title = match.groups()
        course = _course(school, year, code, title.strip(), guest,
                         schedule=f"{cells[4]} {cells[0]}", professor=cells[2])
        credits = re.search(r"\d+(?:\.\d+)?", cells[5])
        if credits:
            course["credits"] = float(credits[0])
        yield row["id"], course


def _unipa(school, *, year, max_pages, max_details, delay, dry_run, existing_codes, **_):
    from playwright.sync_api import TimeoutError as BrowserTimeout, sync_playwright

    page_limit, detail_limit = _limits(max_pages, max_details, dry_run)
    guest = _UNIPA_GUEST_URLS[school["id"]]
    diag = {"http_status": None, "final_url": guest, "pages_crawled": 0, "raw_html": "", "verified_tier": 3}
    collected = {}
    visited = set(existing_codes or ())
    attempts = 0
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        try:
            context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1000})
            page = context.new_page()
            install_playwright_route_guard(page)
            page.set_default_timeout(12000)
            search_button = page.locator("[id='funcForm:search']")
            year_field = page.locator("[id='funcForm:kaikoNendo_input']")
            semester_field = page.locator("[id='funcForm:kaikoGakki_input']")
            links = page.locator("a[id$=':jugyoKmkName']")
            paginator = page.locator(".ui-paginator-current:visible").first
            guard = base.get_active_failure_guard()

            def primeface_post(response):
                return response.request.method == "POST" and urlsplit(response.url).path.endswith("/Kmh00601.xhtml")

            def open_search():
                response = page.goto(guest, wait_until="domcontentloaded", timeout=25000)
                diag.update(http_status=response.status if response else None, final_url=page.url)
                if response and response.status >= 400:
                    diag["raw_html"] = page.content()
                    return False
                search_button.wait_for(timeout=18000)
                if year_field.input_value() != str(year):
                    year_field.fill(str(year))
                    year_field.press("Tab")
                return True

            def apply_search(semester, weekday, keyword=None):
                if semester is not None:
                    semester_field.select_option(semester, force=True)
                if weekday is not None:
                    page.locator(f"[id='funcForm:yobiList:{weekday}']").evaluate(
                        "(input) => input.closest('.ui-chkbox').querySelector('.ui-chkbox-box').click()",
                    )
                if keyword:
                    page.locator("[id='funcForm:jugyoKamoku']").fill(keyword)
                with page.expect_response(primeface_post, timeout=18000) as submitted:
                    search_button.click()
                diag["http_status"] = submitted.value.status
                if submitted.value.status >= 400:
                    diag["raw_html"] = page.content()
                    return False
                try:
                    links.first.or_(paginator).first.wait_for(timeout=11000)
                except BrowserTimeout:
                    diag["body_snippet"] = page.locator("body").inner_text()[-500:]
                    diag["raw_html"] = page.content()
                    return False
                return True

            def read_pages(semester, weekday, remaining):
                nonlocal attempts
                listing = page.content()
                count_text = paginator.inner_text() if paginator.count() else ""
                base.observe_list_page(f"{listing}\n{count_text}", page.url, method="POST",
                                       params={"year": year, "semester": semester or "", "weekday": weekday},
                                       global_total=semester == "" and weekday is None)
                pagination = PaginationGuard(max_pages=remaining, duplicate_limit=1)
                for number in range(remaining):
                    raw_rows = links.evaluate_all("""items => items.map(link => ({
                        id: link.id, cells: Array.from(link.closest('tr').cells, cell => cell.innerText.trim())
                    }))""")
                    rows = list(_unipa_rows(school, year, raw_rows, guest))
                    if not pagination.should_continue([course["course_code"] for _, course in rows]):
                        break
                    diag["pages_crawled"] += 1
                    for link_id, course in rows:
                        code = course["course_code"]
                        collected.setdefault(code, course)
                        if code in visited or (detail_limit and attempts >= detail_limit):
                            continue
                        visited.add(code)
                        attempts += 1
                        dialog = page.locator("[id='pkx02301:dialog']")
                        started = time.monotonic()
                        try:
                            page.locator(f"[id='{link_id}']").click()
                            dialog.wait_for(state="visible", timeout=12000)
                            body = dialog.inner_text()
                            if not _record_detail(collected[code], body, guest) and guard:
                                guard.record_failure(url=guest, http_status=200, empty_parse=True)
                        except BrowserTimeout as exc:
                            if guard:
                                guard.record_failure(url=guest, exception=exc)
                        finally:
                            base.record_detail_elapsed(started)
                            if dialog.is_visible():
                                dialog.locator("a.ui-dialog-titlebar-close").first.click()
                                dialog.wait_for(state="hidden")
                        if delay:
                            time.sleep(delay)
                    next_page = page.locator(".ui-paginator-next:not(.ui-state-disabled):visible").first
                    if number + 1 >= remaining or not next_page.count():
                        break
                    old = paginator.inner_text()
                    with page.expect_response(primeface_post, timeout=18000):
                        next_page.click()
                    page.wait_for_function(
                        "(old) => document.querySelector('.ui-paginator-current')?.textContent.trim() !== old.trim()",
                        arg=old, timeout=10000,
                    )

            if dry_run:
                # One public Monday partition verifies the launcher without requesting a term-wide list.
                sample_keyword = "英語" if school["id"] == "kokugakuin" else None
                if open_search() and apply_search(None, 0, sample_keyword):
                    read_pages(None, 0, page_limit)
            else:
                if open_search() and apply_search("", None):
                    read_pages("", None, page_limit)
                else:
                    # Some installations require a search qualifier for otherwise broad requests.
                    for semester in ("01", "02"):
                        if not open_search():
                            break
                        if apply_search(semester, None):
                            read_pages(semester, None, max(0, page_limit - diag["pages_crawled"]))
                        else:
                            for weekday in range(7):
                                if diag["pages_crawled"] >= page_limit or not open_search():
                                    break
                                if apply_search(semester, weekday):
                                    read_pages(semester, weekday, max(0, page_limit - diag["pages_crawled"]))
                        if diag["pages_crawled"] >= page_limit:
                            break
        finally:
            browser.close()
    return list(collected.values()), diag


def crawl_public_catalog(school, **kwargs):
    handlers = {"campusmate_public": _campusmate, "manabo_public": _manabo,
                "sit_static_public": _sit_static, "kagoshima_public": _kagoshima,
                "unipa_guest_public": _unipa}
    if school["id"] == "seikei":
        return _seikei_http(school, **kwargs)
    return handlers[PUBLIC_CATALOG_ENGINES[school["id"]]](school, **kwargs)


def run_self_test():
    school = {"id": "example"}
    entry = "https://example.ac.jp/slbssrch.do"
    html = """
    <table><tr><td>1</td><td>A105</td><td>
    <a href="/slbssbdr.do?value(kougicd)=A105">基礎数学</a>
    <a href="/slbssbdr.do?value(kougicd)=A105">参照</a>
    </td><td></td><td>前期 月3限</td><td>山田</td></tr></table>
    <a href="https://other.example.ac.jp/slbssbdr.do?value(kougicd)=ZZZ">Other</a>
    """
    rows = _campusmate_rows(school, "2026", html, entry)
    assert len(rows) == 1
    assert (rows[0]["course_code"], rows[0]["day"], rows[0]["period"]) == ("A105", 0, 3)
    assert _remaining_details(rows, {"A105"}, 2) == []
    assert _limits(2, 0, True) == (2, 12)
    guest = list(_unipa_rows(school, "2026", [{
        "id": "funcForm:table:0:jugyoKmkName",
        "cells": ["月1", "A105 基礎数学", "山田", "通常", "2026年度 前期", "2単位"],
    }], entry))
    assert len(guest) == 1 and guest[0][1]["credits"] == 2
    assert base.parse_site_reported_total("711件　(1 / 8)") == 711
    print("[SELF-TEST PASSED] Public catalogue adapters")
