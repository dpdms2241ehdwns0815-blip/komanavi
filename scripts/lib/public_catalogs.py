"""Adapters for official catalogues whose public list and detail views share a platform."""

from __future__ import annotations

import asyncio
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
    BLOCKED_RESOURCE_TYPES, CampusSquareEngine, PaginationGuard, SessionHttpEngine,
    install_playwright_route_guard, is_allowed_academic_url, resolve_page_limit,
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
                    time.sleep(min(delay, 0.15))
                if not base.next_classic_results_page(page, number):
                    break
            http = _NativeTlsGetEngine(urlsplit(entry).hostname, min(delay, 0.10))
            for cookie in context.cookies(entry):
                http.session.cookies.set(cookie["name"], cookie["value"], domain=cookie["domain"], path=cookie["path"])
            eff_workers = 2 if school["id"] == "meijo" else base.resolve_detail_workers(univ_id=school["id"])
            base.enrich_courses_http(http, list(collected.values()), delay_sec=min(delay, 0.10),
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
    eff_delay = min(float(delay or 0.0), 0.02)
    http = _SeikeiCampusmateEngine(school["url"], delay_sec=eff_delay)
    status, entry_url, entry_html, _ = http.fetch(school["url"])
    diag = {"http_status": status, "final_url": entry_url, "raw_html": entry_html, "pages_crawled": 0, "verified_tier": 1}
    if status >= 400:
        return [], diag
    entry_soup = BeautifulSoup(entry_html, "html.parser")
    form = entry_soup.find("form")
    if form is None or not form.select_one(f"select[name='value(nendo)'] option[value='{year}']"):
        return [], diag

    base_action, base_data = http.extract_form_payload(entry_html, str(year))
    for field in form.select("select[name]"):
        option = field.select_one("option[selected]") or field.select_one("option")
        if option is not None:
            base_data[field["name"]] = str(option.get("value") or "")
    base_data.update({"value(nendo)": str(year), "value(methodname)": "sylkougi_search", "buttonName": "searchKougi"})

    # Seikei's detail page omits faculty names; partition by `value(kaisyocd)` (15 options) to tag every course.
    faculty_slices: list[tuple[str, str | None]] = [("", None)]
    if school["id"] == "seikei":
        k_opts = [
            (str(opt.get("value") or "").strip(), re.sub(r"\s+", " ", opt.get_text(" ", strip=True)).strip())
            for opt in form.select("select[name='value(kaisyocd)'] option")
            if str(opt.get("value") or "").strip()
        ]
        if k_opts:
            faculty_slices = [(k_opts[0][0], k_opts[0][1])] if (dry_run and max_pages == 1) else k_opts

    collected = {}
    observed_once = False
    for slice_idx, (k_val, k_label) in enumerate(faculty_slices):
        remaining_pages = max(1, page_limit - diag["pages_crawled"]) if page_limit < 10_000 else page_limit
        if diag["pages_crawled"] >= page_limit:
            break
        if slice_idx > 0:
            # CampusMate invalidates prior search form timestamps/session state after pagination;
            # re-fetch the entry form so slices #2..#N get a fresh timestamp and action URL.
            st_ref, ref_url, ref_html, _ = http.fetch(school["url"])
            if st_ref >= 400 or not ref_html:
                continue
            ref_soup = BeautifulSoup(ref_html, "html.parser")
            ref_form = ref_soup.find("form")
            if ref_form is None:
                continue
            action, data = http.extract_form_payload(ref_html, str(year))
            for field in ref_form.select("select[name]"):
                option = field.select_one("option[selected]") or field.select_one("option")
                if option is not None:
                    data[field["name"]] = str(option.get("value") or "")
            data.update({"value(nendo)": str(year), "value(methodname)": "sylkougi_search", "buttonName": "searchKougi"})
            url = ref_url
        else:
            action = base_action
            url = entry_url
            data = dict(base_data)
        if k_val:
            data["value(kaisyocd)"] = k_val
        slice_seen = set()
        pagination = PaginationGuard(max_pages=remaining_pages, duplicate_limit=1)
        page_size = "20"
        for number in range(1, remaining_pages + 1):
            status, url, html, _ = http.fetch(urljoin(url, action), method="POST", data=data)
            diag.update(http_status=status, final_url=url, raw_html=html)
            if not observed_once and number == 1:
                observed_once = True
                base.observe_list_page(
                    html, url, method="POST",
                    params={"value(nendo)": year, "value(kaisyocd)": k_val or "ALL"},
                    global_total=(len(faculty_slices) == 1),
                )
            if status >= 400:
                break
            counter = base.parse_site_reported_total(html)
            if number == 1 and (counter is None or counter > 20) and "maxDispListCount" in html and 'value="200"' in html:
                act200, d200 = http.extract_form_payload(html, str(year))
                d200.pop("dummy", None)
                d200.pop("value(methodname)", None)
                d200.update({
                    "value(pageCount)": "", "value(maxCount)": "200",
                    "navigateKougiList": "dummy", "maxDispListCount": "200",
                })
                st200, u200, h200, _ = http.fetch(urljoin(url, act200), method="POST", data=d200)
                if st200 < 400 and h200 and "slbssbdr.do" in h200:
                    url, html = u200, h200
                    page_size = "200"
                    diag.update(http_status=st200, final_url=url, raw_html=html)
                    counter = base.parse_site_reported_total(html) or counter
            rows = _campusmate_rows(school, year, html, url)
            if not pagination.should_continue([row["course_code"] for row in rows]):
                break
            for row in rows:
                code = row["course_code"]
                slice_seen.add(code)
                if k_label:
                    row["faculty_name"] = k_label
                if code in collected:
                    if k_label:
                        collected[code]["faculty_name"] = base.merge_faculty_names(collected[code].get("faculty_name"), k_label)
                else:
                    collected[code] = row
            diag["pages_crawled"] += 1
            if counter is not None and len(slice_seen) >= counter:
                break
            if number >= remaining_pages:
                break
            action, data = http.extract_form_payload(html, str(year))
            if page_size == "200":
                data.pop("dummy", None)
                data.pop("value(methodname)", None)
                data.update({
                    "value(pageCount)": str(number + 1), "value(maxCount)": "200",
                    "navigateKougiList": "dummy", "maxDispListCount": "200",
                })
            else:
                data.update({
                    "value(pageCount)": str(number + 1), "value(maxCount)": data.get("value(maxCount)") or "20",
                    "navigateKougiList": "navigateKougiList", "dummy": "dummy",
                })
            if delay:
                time.sleep(delay)
    base.enrich_courses_http(http, list(collected.values()), delay_sec=eff_delay,
                             existing_codes=existing_codes, max_details=detail_limit,
                             workers=max(8, base.resolve_detail_workers(univ_id=school["id"])),
                             univ_id=school["id"])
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

    def __init__(self, *args, allow_tlsv1: bool = False, verify_cert: bool = True, **kwargs):
        self.allow_tlsv1 = allow_tlsv1
        self.verify_cert = verify_cert
        super().__init__(*args, **kwargs)

    def init_poolmanager(self, *args, **kwargs):
        ctx = ssl.create_default_context()
        if self.allow_tlsv1 and hasattr(ssl, "TLSVersion"):
            ctx.minimum_version = ssl.TLSVersion.TLSv1
        try:
            ctx.set_ciphers("DEFAULT:@SECLEVEL=0" if self.allow_tlsv1 else "DEFAULT:@SECLEVEL=1")
        except ssl.SSLError:
            pass
        ctx.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0x4)
        if not self.verify_cert:
            # Clear check_hostname before CERT_NONE to avoid ValueError in Python 3.11+ ssl/urllib3
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        kwargs["ssl_context"] = ctx
        return super().init_poolmanager(*args, **kwargs)


class _MeijoCampusmateEngine(CampusSquareEngine):
    """Verified HTTPS + TLSv1.0/SECLEVEL=0 adapter for Meijo Campusmate public catalog."""

    def __init__(self, delay_sec: float = 0.35, request_timeout: float | tuple[float, float] = (20.0, 25.0)):
        super().__init__(delay_sec=delay_sec, request_timeout=request_timeout)
        if self.session is not None:
            self.session.mount("https://", _LegacyTlsHttpAdapter(allow_tlsv1=True))

    def fork(self):
        clone = _MeijoCampusmateEngine(delay_sec=self.delay_sec, request_timeout=self.request_timeout)
        if self.session is not None and clone.session is not None:
            clone.session.headers.update(self.session.headers)
            clone.session.cookies.update(self.session.cookies)
            clone.session.proxies.update(self.session.proxies)
        return clone


def _meijo_http(school, *, year, max_pages, max_details, delay, dry_run, existing_codes, **_):
    page_limit, detail_limit = _limits(max_pages, max_details, dry_run)
    eff_delay = max(float(delay or 0.0), 0.35)
    http = _MeijoCampusmateEngine(delay_sec=eff_delay, request_timeout=(20.0, 25.0))
    status, url, html, _ = http.fetch(school["url"])
    diag = {"http_status": status, "final_url": url, "raw_html": html, "pages_crawled": 0, "verified_tier": 1}
    if status >= 400:
        return [], diag
    form = BeautifulSoup(html, "html.parser").find("form")
    if form is None:
        return [], diag
    action, data = http.extract_form_payload(html, str(year))
    for field in form.select("select[name]"):
        option = field.select_one("option[selected]") or field.select_one("option")
        if option is not None:
            data[field["name"]] = str(option.get("value") or "")
    data.update({
        "value(nendo)": str(year),
        "value(methodname)": "sylkougi_search",
        "buttonName": "searchKougi",
    })
    status, url, html, _ = http.fetch(urljoin(url, action), method="POST", data=data)
    diag.update(http_status=status, final_url=url, raw_html=html)
    if status < 400 and html:
        base.observe_list_page(html, url, method="POST", params={"value(nendo)": year})
    else:
        return [], diag

    collected = {}
    pagination = PaginationGuard(max_pages=page_limit, duplicate_limit=1)
    for number in range(1, page_limit + 1):
        res_form = BeautifulSoup(html, "html.parser").find("form")
        action = res_form.get("action") or url if res_form is not None else url
        data = {
            inp.get("name"): inp.get("value", "")
            for inp in (res_form.select("input[name]") if res_form is not None else [])
            if inp.get("type") not in ("submit", "button", "reset")
        }
        data.pop("dummy", None)
        data.pop("value(methodname)", None)
        data.update({
            "value(pageCount)": "" if number == 1 else str(number),
            "value(maxCount)": "200",
            "navigateKougiList": "dummy",
            "maxDispListCount": "200",
        })
        status, url, html, _ = http.fetch(urljoin(url, action), method="POST", data=data)
        diag.update(http_status=status, final_url=url, raw_html=html)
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
    base.enrich_courses_http(
        http,
        list(collected.values()),
        delay_sec=eff_delay,
        existing_codes=existing_codes,
        max_details=detail_limit,
        workers=1,
        univ_id=school["id"],
    )
    return list(collected.values()), diag


class _NativeTlsGetEngine(SessionHttpEngine):
    """Fetch public detail documents with verified SECLEVEL=1 TLS + unverified-SSL/curl fallback."""

    def __init__(self, hostname, delay_sec=0, *, insecure_ssl: bool = False):
        super().__init__(delay_sec=delay_sec)
        self.hostname = hostname
        self.native_tls = False
        self.insecure_ssl = bool(insecure_ssl)
        self._mount_tls_adapter()

    def _mount_tls_adapter(self):
        if self.session is None:
            return
        self.session.verify = not self.insecure_ssl
        self.session.mount("https://", _LegacyTlsHttpAdapter(verify_cert=not self.insecure_ssl))

    def fork(self):
        clone = _NativeTlsGetEngine(self.hostname, self.delay_sec, insecure_ssl=self.insecure_ssl)
        if self.session is not None and clone.session is not None:
            clone.session.cookies.update(self.session.cookies)
            clone.session.verify = self.session.verify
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
                err_low = str(exc).lower()
                if any(tok in err_low for tok in ("cert", "verify", "issuer", "self-signed", "self signed")):
                    if not self.insecure_ssl:
                        import urllib3

                        urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
                        self.insecure_ssl = True
                        self._mount_tls_adapter()
                        return super().fetch(url, **kwargs)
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
        cell_texts = [td.get_text(" ", strip=True) for td in cells]
        if cell_texts and cell_texts[0] == code:
            # Compact graduate matrices (e.g. Matrix9005) place code at col 0, title at col 1, credits at col 2.
            title = cell_texts[1] if len(cell_texts) > 1 and cell_texts[1] else (cell_texts[3] if len(cell_texts) > 3 else "")
            credit = cell_texts[2] if len(cell_texts) > 2 else ""
        else:
            title = (cell_texts[3] if len(cell_texts) > 3 and cell_texts[3] else (cell_texts[1] if len(cell_texts) > 1 else ""))
            credit = cell_texts[4] if len(cell_texts) > 4 else ""
        course = _course(school, year, code, title, target, faculty=faculty)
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
    "courseName": "開講所属",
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
    eff_delay = min(float(delay or 0.0), 0.04)
    http = _KagoshimaHttp(delay_sec=eff_delay)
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
    course_org_map = {
        str(row["code"]).strip(): str(row.get("name") or row.get("name_en") or "").strip()
        for row in (data.get("courseList") or [])
        if str(row.get("academic_year")) == str(year) and str(row.get("language_class")) == "1" and str(row.get("code") or "").strip()
    }
    if not course_org_map:
        course_org_map = {
            str(row["code"]).strip(): str(row.get("name") or row.get("name_en") or "").strip()
            for row in (data.get("courseList") or [])
            if str(row.get("code") or "").strip() and (row.get("name") or row.get("name_en"))
        }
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
            fac_code = str(row.get("course_code") or "").strip()
            record = _course(school, year, code, row.get("syllabus_name") or row.get("syllabus_name_en"),
                             urljoin(entry, f"/showDetail/ja/{code}"),
                             faculty=course_org_map.get(fac_code) or None,
                             schedule=" ".join(str(row.get(field) or "") for field in ("semester_name", "day_name", "time_name")),
                             professor=row.get("teacher"))
            rows[code] = record
        if not pagination.should_continue(list(rows)):
            break
        collected.update(rows)
        diag["pages_crawled"] += 1
        if len(collected) >= int(total):
            break
        if eff_delay and number + 1 < page_limit:
            time.sleep(eff_delay)
    base.enrich_courses_http(http, list(collected.values()), delay_sec=eff_delay,
                             existing_codes=existing_codes, max_details=detail_limit,
                             workers=max(8, base.resolve_detail_workers(univ_id=school["id"])),
                             univ_id=school["id"])
    return list(collected.values()), diag


_UNIPA_GUEST_URLS = {
    "kokugakuin": "https://ksmapy.kokugakuin.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006",
    "tohokugakuin": "https://unipa.mytg.tohoku-gakuin.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006",
}

_UNIPA_VALID_ROOTS = {"大学", "学部", "学部生", "大学院", "大学院修士", "大学院博士", "専攻科", "別科"}
_KONAN_FACULTY_LABEL_MAP = {
    "文": "文学部",
    "理": "理学部",
    "経済": "経済学部",
    "法": "法学部",
    "経営": "経営学部",
    "理工": "理工学部",
    "知能情報": "知能情報学部",
    "マネジメント創造": "マネジメント創造学部",
    "フロンティア": "フロンティアサイエンス学部",
    "学部等連携課程": "全学共通",
    "人文（修士）": "人文科学研究科",
    "人文（博士）": "人文科学研究科",
    "自然（修士）": "自然科学研究科",
    "自然（博士）": "自然科学研究科",
    "社会（修士）": "社会科学研究科",
    "社会（博士）": "社会科学研究科",
    "ビジネス(修士）": "ビジネス研究科",
    "フロント（修士）": "フロンティアサイエンス研究科",
    "フロント（博士）": "フロンティアサイエンス研究科",
    "法学（博士）": "法学研究科",
}


def extract_unipa_faculty_options(
    raw_options: list[tuple[str, str]] | list[list[str]],
    univ_id: str = "",
) -> list[tuple[str, str]]:
    """Extract clean depth-2 (value, normalized_faculty_label) options from UNIPA `cgksSearchType0_input`."""
    out: list[tuple[str, str]] = []
    seen_values: set[str] = set()
    seen_labels: set[str] = set()
    for item in raw_options or []:
        if not item or len(item) < 2:
            continue
        val = str(item[0] or "").strip()
        txt = re.sub(r"\s+", " ", str(item[1] or "")).strip()
        if not val or not txt or val in seen_values:
            continue
        parts = txt.split(" ")
        if len(parts) != 2:
            continue
        root, leaf = parts[0], parts[1]
        if root not in _UNIPA_VALID_ROOTS:
            continue
        if any(skip in leaf for skip in ("非正規", "特別学生", "その他", "科目等", "聴講")):
            continue
        if univ_id == "konan":
            label = _KONAN_FACULTY_LABEL_MAP.get(leaf, leaf)
        elif univ_id == "kokugakuin" and leaf == "観光まちづくり":
            label = "観光まちづくり学部"
        elif root == "大学院" and leaf in ("前期", "後期"):
            label = f"大学院（{leaf}）"
        else:
            label = leaf
        # Dedupe identical labels (e.g. tohokugakuin B5 & B51 both `人間情報学研究科`)
        if univ_id != "konan" and label in seen_labels:
            continue
        seen_values.add(val)
        seen_labels.add(label)
        out.append((val, label))
    return out


def _unipa_rows(school, year, raw_rows, guest, faculty_name=None):
    for row in raw_rows:
        cells = row["cells"]
        if len(cells) < 6:
            continue
        match = re.match(r"^([A-Za-z0-9_-]+)\s+(.+)", cells[1], re.S)
        if not match or str(year) not in cells[4]:
            continue
        code, title = match.groups()
        course = _course(school, year, code, title.strip(), guest,
                         faculty=faculty_name,
                         schedule=f"{cells[4]} {cells[0]}", professor=cells[2])
        credits = re.search(r"\d+(?:\.\d+)?", cells[5])
        if credits:
            course["credits"] = float(credits[0])
        yield row["id"], course


_UNIPA_JSF_FETCH_SCRIPT = """async (ids) => {
    const form = document.querySelector("form#funcForm") || document.querySelector("form");
    if (!form || !ids || !ids.length) return {};
    const action = form.getAttribute("action") || window.location.pathname;
    const actionUrl = new URL(action, window.location.href).href;
    const out = {};
    const parser = new DOMParser();

    const readToken = (name) => {
        const el = form.querySelector(`input[name="${name}"]`);
        return el ? (el.value || "") : "";
    };
    const writeToken = (name, val) => {
        if (!val) return;
        const scope = name === "rx-token" ? document : form;
        for (const el of scope.querySelectorAll(`input[name="${name}"]`)) {
            el.value = val;
        }
    };

    let viewState = readToken("javax.faces.ViewState");
    let rxToken = readToken("rx-token");

    for (const linkId of ids) {
        try {
            const params = new URLSearchParams();
            for (const inp of form.querySelectorAll('input[type="hidden"]')) {
                if (!inp.name) continue;
                if (inp.name === "javax.faces.ViewState") continue;
                if (inp.name === "rx-token") continue;
                params.append(inp.name, inp.value || "");
            }
            if (viewState) params.set("javax.faces.ViewState", viewState);
            if (rxToken) params.set("rx-token", rxToken);
            params.set("javax.faces.partial.ajax", "true");
            params.set("javax.faces.source", linkId);
            params.set("javax.faces.partial.execute", "@all");
            params.set("javax.faces.partial.render", "pkx02301");
            params.set(linkId, linkId);

            const resp = await fetch(actionUrl, {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                    "Faces-Request": "partial/ajax",
                    "X-Requested-With": "XMLHttpRequest",
                },
                body: params.toString(),
            });
            if (!resp.ok) continue;
            const xmlText = await resp.text();
            const doc = parser.parseFromString(xmlText, "text/xml");
            let bestText = "";
            for (const upd of doc.querySelectorAll("update")) {
                const uid = upd.getAttribute("id") || "";
                const cdata = upd.textContent || "";
                if (uid.includes("ViewState")) {
                    viewState = cdata.trim();
                } else if (uid.includes("rx-token")) {
                    const mTok = cdata.match(/value="([^"]+)"/);
                    rxToken = mTok ? mTok[1] : cdata.trim();
                } else if (uid.includes("pkx02301") || cdata.length > bestText.length) {
                    const tmp = document.createElement("div");
                    tmp.innerHTML = cdata;
                    const txt = (tmp.innerText || tmp.textContent || "").trim();
                    if (txt.length > bestText.length) bestText = txt;
                }
                if (!uid.includes("rx-token") && cdata.includes('name="rx-token"')) {
                    const mTok2 = cdata.match(/name="rx-token"[^>]*value="([^"]+)"/);
                    if (mTok2) rxToken = mTok2[1];
                }
            }
            if (bestText.length > 100) {
                out[linkId] = bestText;
            }
        } catch (e) {
            // Fall back cleanly per item if one JSF partial fetch errors
        }
    }
    writeToken("javax.faces.ViewState", viewState);
    writeToken("rx-token", rxToken);
    return out;
}"""


def unipa_fetch_details_via_jsf(page, link_ids: list[str], *, timeout_ms: int = 20000) -> dict[str, str]:
    """Batch-fetch UNIPA PrimeFaces modal details using ViewState + rx-token chained in-page fetch()."""
    if not link_ids:
        return {}
    try:
        return page.evaluate(_UNIPA_JSF_FETCH_SCRIPT, link_ids) or {}
    except Exception:
        return {}


async def _unipa_parallel_async(school, *, year, page_limit, detail_limit, dry_run, existing_codes, workers: int = 5):
    """Run UNIPA with multiple concurrent browser contexts sharing one Chromium for slow JSF backends."""
    from playwright.async_api import TimeoutError as AsyncBrowserTimeout, async_playwright

    guest = _UNIPA_GUEST_URLS[school["id"]]
    diag = {"http_status": None, "final_url": guest, "pages_crawled": 0, "raw_html": "", "verified_tier": 3}
    collected = {}
    visited = set(existing_codes or ())
    attempts = 0
    guard = base.get_active_failure_guard()

    async def _guard_route(route):
        req = route.request
        if req.resource_type in BLOCKED_RESOURCE_TYPES or (
            req.is_navigation_request() and not is_allowed_academic_url(req.url)
        ):
            await route.abort()
        else:
            await route.continue_()

    def _is_kmh_post(resp):
        return resp.request.method == "POST" and urlsplit(resp.url).path.endswith("/Kmh00601.xhtml")

    def _is_kmh_search_post(resp):
        return _is_kmh_post(resp) and "funcForm%3Asearch" in (resp.request.post_data or "")

    async def _open_and_search(pg, semester, weekday, cgks_val="", is_primary=False, stagger_sec: float = 0.0):
        if stagger_sec > 0:
            await asyncio.sleep(stagger_sec)
        attempts_left = 2 if is_primary else 1
        last_exc: Exception | None = None
        for _ in range(attempts_left):
            try:
                resp = await pg.goto(guest, wait_until="domcontentloaded", timeout=45000)
                if is_primary:
                    diag.update(http_status=resp.status if resp else None, final_url=pg.url)
                    if resp and resp.status >= 400:
                        diag["raw_html"] = await pg.content()
                        return False
                await pg.locator("[id='funcForm:search']").wait_for(timeout=45000)
                y_inp = pg.locator("[id='funcForm:kaikoNendo_input']")
                if (await y_inp.input_value()) != str(year):
                    await y_inp.fill(str(year))
                    await y_inp.press("Tab")
                if cgks_val:
                    # Do NOT dispatch synthetic 'change' event on PrimeFaces cgks select:
                    # it triggers an intermediate cascading AJAX POST + ui-blockui overlay that races funcForm:search.
                    await pg.evaluate(
                        """(val) => {
                            const sel = document.getElementById('funcForm:cgksSearchType0_input');
                            if (sel) sel.value = val;
                        }""",
                        cgks_val,
                    )
                if semester is not None:
                    # Do NOT dispatch synthetic 'change' event on PrimeFaces kaikoGakki select:
                    # it triggers a cascading AJAX POST + rx-token rotation that races funcForm:search.
                    await pg.evaluate(
                        """(val) => {
                            const sel = document.getElementById('funcForm:kaikoGakki_input');
                            if (sel) sel.value = val;
                        }""",
                        semester,
                    )
                if weekday is not None:
                    await pg.locator(f"[id='funcForm:yobiList:{weekday}']").evaluate(
                        "(input) => input.closest('.ui-chkbox').querySelector('.ui-chkbox-box').click()"
                    )
                async with pg.expect_response(_is_kmh_search_post, timeout=45000) as submitted:
                    await pg.locator("[id='funcForm:search']").click()
                sub_resp = await submitted.value
                if is_primary:
                    diag["http_status"] = sub_resp.status
                if sub_resp.status >= 400:
                    if is_primary:
                        diag["raw_html"] = await pg.content()
                    return False
                try:
                    await pg.locator(
                        "a[id$=':jugyoKmkName'], .ui-paginator-current:visible, .ui-messages-warn:visible, .ui-messages-error:visible, .ui-messages-info:visible"
                    ).first.wait_for(timeout=8000)
                except Exception:
                    return False
                has_rows = await pg.locator("a[id$=':jugyoKmkName']").count() > 0
                if not has_rows:
                    msg_txt = await pg.evaluate(
                        "() => Array.from(document.querySelectorAll('.ui-messages, .ui-message')).map(e => (e.innerText||'').trim()).join(' ')"
                    )
                    if any(k in msg_txt for k in ("0件", "該当", "見つかりません", "存在しません")):
                        return "empty"
                    return False
                return True
            except Exception as exc:
                last_exc = exc
        if is_primary and last_exc is not None:
            diag["error"] = f"{type(last_exc).__name__}: {str(last_exc)[:180]}"
        return False

    async def _advance_page(pg):
        try:
            nxt = pg.locator(".ui-paginator-next:not(.ui-state-disabled):visible").first
            if not await nxt.count():
                return False
            old = await pg.locator(".ui-paginator-current:visible").first.inner_text()
            async with pg.expect_response(_is_kmh_post, timeout=18000):
                await nxt.click()
            await pg.wait_for_function(
                "(old) => document.querySelector('.ui-paginator-current')?.textContent.trim() !== old.trim()",
                arg=old, timeout=10000,
            )
            return True
        except Exception:
            return False

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        try:
            contexts = []
            pages = []
            for _ in range(workers):
                cx = await browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1000})
                await cx.route("**/*", _guard_route)
                pg = await cx.new_page()
                pg.set_default_timeout(12000)
                contexts.append(cx)
                pages.append(pg)

            async def _read_partition(semester, weekday, remaining, cgks_val="", faculty_name=None):
                nonlocal attempts
                statuses = await asyncio.gather(
                    *(_open_and_search(pg, semester, weekday, cgks_val=cgks_val, is_primary=(idx == 0), stagger_sec=idx * 0.25) for idx, pg in enumerate(pages))
                )
                if statuses[0] == "empty":
                    return True
                if not statuses[0]:
                    return False
                active_pages = [pg for pg, ok in zip(pages, statuses) if ok is True]
                main_pg = active_pages[0]
                listing = await main_pg.content()
                pag = main_pg.locator(".ui-paginator-current:visible").first
                count_text = await pag.inner_text() if await pag.count() else ""
                base.observe_list_page(
                    f"{listing}\n{count_text}", main_pg.url, method="POST",
                    params={"year": year, "cgks": cgks_val, "semester": semester or "", "weekday": weekday},
                    global_total=(not cgks_val and semester == "" and weekday is None),
                )
                pagination = PaginationGuard(max_pages=remaining, duplicate_limit=1)
                for number in range(remaining):
                    raw_rows = await main_pg.locator("a[id$=':jugyoKmkName']").evaluate_all(
                        """items => items.map(link => ({
                            id: link.id, cells: Array.from(link.closest('tr').cells, cell => cell.innerText.trim())
                        }))"""
                    )
                    rows = list(_unipa_rows(school, year, raw_rows, guest, faculty_name=faculty_name))
                    if not pagination.should_continue([course["course_code"] for _, course in rows]):
                        break
                    diag["pages_crawled"] += 1
                    pending_rows = []
                    for link_id, course in rows:
                        code = course["course_code"]
                        if code in collected:
                            if faculty_name:
                                collected[code]["faculty_name"] = base.merge_faculty_names(
                                    collected[code].get("faculty_name"), faculty_name
                                )
                        else:
                            collected[code] = course
                        if code in visited or (detail_limit and attempts >= detail_limit):
                            continue
                        visited.add(code)
                        attempts += 1
                        pending_rows.append((link_id, collected[code]))
                    if pending_rows:
                        started_batch = time.monotonic()
                        all_ids = [lid for lid, _ in pending_rows]
                        n_act = max(1, len(active_pages))
                        chunks = [all_ids[i::n_act] for i in range(n_act)]
                        part_dicts = await asyncio.gather(
                            *(pg.evaluate(_UNIPA_JSF_FETCH_SCRIPT, chk) for pg, chk in zip(active_pages, chunks) if chk)
                        )
                        jsf_texts = {}
                        for d_part in part_dicts:
                            if isinstance(d_part, dict):
                                jsf_texts.update(d_part)
                        for link_id, target_course in pending_rows:
                            body = jsf_texts.get(link_id, "")
                            if body and _record_detail(target_course, body, guest):
                                base.record_detail_elapsed(started_batch)
                                started_batch = time.monotonic()
                                continue
                            dialog = main_pg.locator("[id='pkx02301:dialog']")
                            started = time.monotonic()
                            try:
                                await main_pg.locator(f"[id='{link_id}']").click()
                                await dialog.wait_for(state="visible", timeout=12000)
                                body = await dialog.inner_text()
                                if not _record_detail(target_course, body, guest) and guard:
                                    guard.record_failure(url=guest, http_status=200, empty_parse=True)
                            except AsyncBrowserTimeout as exc:
                                if guard:
                                    guard.record_failure(url=guest, exception=exc)
                            finally:
                                base.record_detail_elapsed(started)
                                if await dialog.is_visible():
                                    await dialog.locator("a.ui-dialog-titlebar-close").first.click()
                                    await dialog.wait_for(state="hidden")
                    if number + 1 >= remaining:
                        break
                    adv = await asyncio.gather(*(_advance_page(pg) for pg in active_pages))
                    if not adv[0]:
                        break
                    active_pages = [pg for pg, ok in zip(active_pages, adv) if ok]
                return True

            faculty_opts: list[tuple[str, str]] = []
            try:
                boot_resp = await pages[0].goto(guest, wait_until="domcontentloaded", timeout=45000)
                if boot_resp and boot_resp.status < 400:
                    await pages[0].locator("[id='funcForm:search']").wait_for(timeout=45000)
                    raw_cgks = await pages[0].evaluate(
                        """() => Array.from(document.querySelectorAll("select[id='funcForm:cgksSearchType0_input'] option"))
                            .map(o => [(o.value || '').trim(), (o.textContent || '').replace(/\\s+/g, ' ').trim()])"""
                    )
                    faculty_opts = extract_unipa_faculty_options(raw_cgks, univ_id=school["id"])
            except Exception:
                faculty_opts = []

            if dry_run:
                if faculty_opts:
                    await _read_partition(None, 0, page_limit, cgks_val=faculty_opts[0][0], faculty_name=faculty_opts[0][1])
                else:
                    await _read_partition(None, 0, page_limit)
            elif faculty_opts:
                for cgks_val, fac_label in faculty_opts:
                    if diag["pages_crawled"] >= page_limit:
                        break
                    rem = max(1, page_limit - diag["pages_crawled"])
                    if not await _read_partition("", None, rem, cgks_val=cgks_val, faculty_name=fac_label):
                        for semester in ("01", "02"):
                            if diag["pages_crawled"] >= page_limit:
                                break
                            rem = max(1, page_limit - diag["pages_crawled"])
                            if not await _read_partition(semester, None, rem, cgks_val=cgks_val, faculty_name=fac_label):
                                for weekday in range(7):
                                    if diag["pages_crawled"] >= page_limit:
                                        break
                                    await _read_partition(
                                        semester, weekday, max(1, page_limit - diag["pages_crawled"]),
                                        cgks_val=cgks_val, faculty_name=fac_label,
                                    )
            else:
                if not await _read_partition("", None, page_limit):
                    for semester in ("01", "02"):
                        if not await _read_partition(semester, None, max(0, page_limit - diag["pages_crawled"])):
                            for weekday in range(7):
                                if diag["pages_crawled"] >= page_limit:
                                    break
                                await _read_partition(semester, weekday, max(0, page_limit - diag["pages_crawled"]))
                        if diag["pages_crawled"] >= page_limit:
                            break
        finally:
            await browser.close()
    return list(collected.values()), diag


def _unipa(school, *, year, max_pages, max_details, delay, dry_run, existing_codes, **_):
    from playwright.sync_api import TimeoutError as BrowserTimeout, sync_playwright

    page_limit, detail_limit = _limits(max_pages, max_details, dry_run)
    if school["id"] == "tohokugakuin":
        return asyncio.run(
            _unipa_parallel_async(
                school, year=year, page_limit=page_limit, detail_limit=detail_limit,
                dry_run=dry_run, existing_codes=existing_codes, workers=5,
            )
        )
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
            page.set_default_timeout(25000)
            search_button = page.locator("[id='funcForm:search']")
            year_field = page.locator("[id='funcForm:kaikoNendo_input']")
            semester_field = page.locator("[id='funcForm:kaikoGakki_input']")
            links = page.locator("a[id$=':jugyoKmkName']")
            paginator = page.locator(".ui-paginator-current:visible").first
            guard = base.get_active_failure_guard()

            def primeface_post(response):
                return response.request.method == "POST" and urlsplit(response.url).path.endswith("/Kmh00601.xhtml")

            def primeface_search_post(response):
                return primeface_post(response) and "funcForm%3Asearch" in (response.request.post_data or "")

            def _reset_browser_session():
                nonlocal context, page, search_button, year_field, semester_field, links, paginator
                try:
                    context.close()
                except Exception:
                    pass
                context = browser.new_context(locale="ja-JP", viewport={"width": 1440, "height": 1000})
                page = context.new_page()
                install_playwright_route_guard(page)
                page.set_default_timeout(25000)
                search_button = page.locator("[id='funcForm:search']")
                year_field = page.locator("[id='funcForm:kaikoNendo_input']")
                semester_field = page.locator("[id='funcForm:kaikoGakki_input']")
                links = page.locator("a[id$=':jugyoKmkName']")
                paginator = page.locator(".ui-paginator-current:visible").first

            def open_search():
                for open_try in range(2):
                    response = page.goto(guest, wait_until="domcontentloaded", timeout=45000)
                    diag.update(http_status=response.status if response else None, final_url=page.url)
                    if response and response.status >= 400:
                        diag["raw_html"] = page.content()
                        try:
                            diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
                        except Exception:
                            pass
                        return False
                    try:
                        search_button.wait_for(timeout=45000)
                    except BrowserTimeout:
                        try:
                            diag["body_snippet"] = (page.locator("body").inner_text() or "")[:500]
                            diag["raw_html"] = (page.content() or "")[:20480]
                        except Exception:
                            pass
                        if open_try == 0:
                            time.sleep(2.0)
                            continue
                        raise
                    if year_field.input_value() != str(year):
                        year_field.fill(str(year))
                        year_field.press("Tab")
                    return True
                return False

            def apply_search(semester, weekday, keyword=None, cgks_val="", jugyo_kbn=None):
                if cgks_val:
                    page.evaluate(
                        """(val) => {
                            const sel = document.getElementById('funcForm:cgksSearchType0_input');
                            if (sel) sel.value = val;
                        }""",
                        cgks_val,
                    )
                if semester is not None:
                    # Do NOT dispatch synthetic 'change' event on PrimeFaces kaikoGakki select:
                    # it triggers a cascading AJAX POST + rx-token rotation that races funcForm:search.
                    page.evaluate(
                        """(val) => {
                            const sel = document.getElementById('funcForm:kaikoGakki_input');
                            if (sel) sel.value = val;
                        }""",
                        semester,
                    )
                if weekday is not None:
                    page.locator(f"[id='funcForm:yobiList:{weekday}']").evaluate(
                        "(input) => input.closest('.ui-chkbox').querySelector('.ui-chkbox-box').click()",
                    )
                if jugyo_kbn is not None:
                    page.locator(f"[id='funcForm:jugyoKbnList:{jugyo_kbn}']").evaluate(
                        "(input) => input.closest('.ui-chkbox').querySelector('.ui-chkbox-box').click()",
                    )
                if keyword:
                    page.locator("[id='funcForm:jugyoKamoku']").fill(keyword)
                try:
                    with page.expect_response(primeface_search_post, timeout=45000) as submitted:
                        search_button.click()
                except BrowserTimeout:
                    diag["body_snippet"] = (page.locator("body").inner_text() or "")[-500:]
                    return False
                diag["http_status"] = submitted.value.status
                if submitted.value.status >= 400:
                    diag["raw_html"] = page.content()
                    return False
                try:
                    page.locator(
                        "a[id$=':jugyoKmkName'], .ui-paginator-current:visible, .ui-messages-warn:visible, .ui-messages-error:visible, .ui-messages-info:visible, .errMessageDlgAlt2:visible"
                    ).first.wait_for(timeout=18000)
                except BrowserTimeout:
                    diag["body_snippet"] = page.locator("body").inner_text()[-500:]
                    diag["raw_html"] = page.content()
                    return False
                if page.locator(".errMessageDlgAlt2:visible").count() > 0:
                    _reset_browser_session()
                    return "comm_error"
                if links.count() == 0:
                    msg_txt = page.evaluate(
                        "() => Array.from(document.querySelectorAll('.ui-messages, .ui-message')).map(e => (e.innerText||'').trim()).join(' ')"
                    )
                    if "通信中にエラー" in msg_txt or "セッション" in msg_txt:
                        _reset_browser_session()
                        return "comm_error"
                    if any(k in msg_txt for k in ("0件", "該当", "見つかりません", "存在しません")):
                        return "empty"
                    return False
                return True

            def read_pages(semester, weekday, remaining, cgks_val="", faculty_name=None):
                nonlocal attempts
                listing = page.content()
                count_text = paginator.inner_text() if paginator.count() else ""
                base.observe_list_page(f"{listing}\n{count_text}", page.url, method="POST",
                                       params={"year": year, "cgks": cgks_val, "semester": semester or "", "weekday": weekday},
                                       global_total=(not cgks_val and semester == "" and weekday is None))
                pagination = PaginationGuard(max_pages=remaining, duplicate_limit=1)
                for number in range(remaining):
                    raw_rows = links.evaluate_all("""items => items.map(link => ({
                        id: link.id, cells: Array.from(link.closest('tr').cells, cell => cell.innerText.trim())
                    }))""")
                    rows = list(_unipa_rows(school, year, raw_rows, guest, faculty_name=faculty_name))
                    if not pagination.should_continue([course["course_code"] for _, course in rows]):
                        break
                    diag["pages_crawled"] += 1
                    pending_rows = []
                    for link_id, course in rows:
                        code = course["course_code"]
                        if code in collected:
                            if faculty_name:
                                collected[code]["faculty_name"] = base.merge_faculty_names(
                                    collected[code].get("faculty_name"), faculty_name
                                )
                        else:
                            collected[code] = course
                        if code in visited or (detail_limit and attempts >= detail_limit):
                            continue
                        visited.add(code)
                        attempts += 1
                        pending_rows.append((link_id, collected[code]))

                    if pending_rows:
                        started_batch = time.monotonic()
                        all_ids = [lid for lid, _ in pending_rows]
                        jsf_texts = unipa_fetch_details_via_jsf(page, all_ids)
                        for link_id, target_course in pending_rows:
                            body = jsf_texts.get(link_id, "")
                            if body and _record_detail(target_course, body, guest):
                                base.record_detail_elapsed(started_batch)
                                started_batch = time.monotonic()
                                continue
                            # Fallback to modal click only if in-page JSF fetch returned short/empty
                            dialog = page.locator("[id='pkx02301:dialog']")
                            started = time.monotonic()
                            try:
                                page.locator(f"[id='{link_id}']").click()
                                dialog.wait_for(state="visible", timeout=12000)
                                body = dialog.inner_text()
                                if not _record_detail(target_course, body, guest) and guard:
                                    guard.record_failure(url=guest, http_status=200, empty_parse=True)
                            except BrowserTimeout as exc:
                                if guard:
                                    guard.record_failure(url=guest, exception=exc)
                            finally:
                                base.record_detail_elapsed(started)
                                if dialog.is_visible():
                                    dialog.locator("a.ui-dialog-titlebar-close").first.click()
                                    dialog.wait_for(state="hidden")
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

            faculty_opts: list[tuple[str, str]] = []
            if open_search():
                try:
                    raw_cgks = page.evaluate(
                        """() => Array.from(document.querySelectorAll("select[id='funcForm:cgksSearchType0_input'] option"))
                            .map(o => [(o.value || '').trim(), (o.textContent || '').replace(/\\s+/g, ' ').trim()])"""
                    )
                    faculty_opts = extract_unipa_faculty_options(raw_cgks, univ_id=school["id"])
                except Exception:
                    faculty_opts = []

                if dry_run:
                    sample_keyword = "英語" if school["id"] == "kokugakuin" else None
                    if faculty_opts:
                        cgks_val, fac_label = faculty_opts[0]
                        if apply_search(None, 0, sample_keyword, cgks_val=cgks_val):
                            read_pages(None, 0, page_limit, cgks_val=cgks_val, faculty_name=fac_label)
                    else:
                        if apply_search(None, 0, sample_keyword):
                            read_pages(None, 0, page_limit)
                elif faculty_opts:
                    for idx_f, (cgks_val, fac_label) in enumerate(faculty_opts):
                        if diag["pages_crawled"] >= page_limit:
                            break
                        if idx_f > 0 and not open_search():
                            break
                        rem = max(1, page_limit - diag["pages_crawled"])
                        # Kokugakuin's unfiltered whole-faculty queries exceed >50s or the 1,000-row cap;
                        # go straight to semester/weekday/jugyoKbn partitions.
                        if school["id"] == "kokugakuin":
                            res0 = False
                        else:
                            res0 = apply_search("", None, cgks_val=cgks_val)
                            if res0 == "comm_error" and open_search():
                                res0 = apply_search("", None, cgks_val=cgks_val)
                        if res0 == "empty":
                            continue
                        if res0 is True:
                            read_pages("", None, rem, cgks_val=cgks_val, faculty_name=fac_label)
                        else:
                            for semester in ("01", "02"):
                                if diag["pages_crawled"] >= page_limit or not open_search():
                                    break
                                rem = max(1, page_limit - diag["pages_crawled"])
                                if school["id"] == "kokugakuin" and cgks_val in ("11", "12", "13", "15", "16"):
                                    res1 = False
                                else:
                                    res1 = apply_search(semester, None, cgks_val=cgks_val)
                                    if res1 == "comm_error" and open_search():
                                        res1 = apply_search(semester, None, cgks_val=cgks_val)
                                if res1 == "empty":
                                    continue
                                if res1 is True:
                                    read_pages(semester, None, rem, cgks_val=cgks_val, faculty_name=fac_label)
                                else:
                                    for weekday in range(7):
                                        if diag["pages_crawled"] >= page_limit or not open_search():
                                            break
                                        res2 = apply_search(semester, weekday, cgks_val=cgks_val)
                                        if res2 == "comm_error" and open_search():
                                            res2 = apply_search(semester, weekday, cgks_val=cgks_val)
                                        if res2 is True:
                                            read_pages(
                                                semester, weekday, max(1, page_limit - diag["pages_crawled"]),
                                                cgks_val=cgks_val, faculty_name=fac_label,
                                            )
                                    # Also capture non-weekday intensive/on-demand/practicum courses via jugyoKbnList
                                    jugyo_ids = page.evaluate(
                                        """() => Array.from(document.querySelectorAll("input[id^='funcForm:jugyoKbnList:']"))
                                            .map(el => { const m = (el.id || '').match(/:(\\d+)$/); return m ? parseInt(m[1], 10) : null; })
                                            .filter(v => v !== null)"""
                                    ) or []
                                    for jkb in jugyo_ids:
                                        if diag["pages_crawled"] >= page_limit or not open_search():
                                            break
                                        res_j = apply_search(semester, None, cgks_val=cgks_val, jugyo_kbn=jkb)
                                        if res_j == "comm_error" and open_search():
                                            res_j = apply_search(semester, None, cgks_val=cgks_val, jugyo_kbn=jkb)
                                        if res_j is True:
                                            read_pages(
                                                semester, None, max(1, page_limit - diag["pages_crawled"]),
                                                cgks_val=cgks_val, faculty_name=fac_label,
                                            )
                else:
                    if apply_search("", None):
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
    if school["id"] in ("seikei", "gakushuin"):
        return _seikei_http(school, **kwargs)
    if school["id"] == "meijo":
        return _meijo_http(school, **kwargs)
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
