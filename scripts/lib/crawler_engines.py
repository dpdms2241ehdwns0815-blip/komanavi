#!/usr/bin/env python3
"""
KomaNavi v11.0 [Phase A] — Common Japanese University Crawler Engines & Quality Gate
====================================================================================
Implements the 4 major Japanese university syllabus crawling patterns + white-hat
security & reliability guardrails:
  1. SessionHttpEngine    : Cookie-preserving HTTP/HTML crawler with SSRF redirect guard
  2. CampusSquareEngine   : CampusSquare (`slbssrch.do` / `campussquare.do`) form engine
  3. AspNetWebFormsEngine : ASP.NET WebForms (`__VIEWSTATE` / `__EVENTVALIDATION`) postback engine
  4. PlaywrightFormEngine : Headless Chromium form engine with strict `finally` cleanup & 90m timeout

Built-in Guardrails:
  - Auto-encoding detection (CP932 / Shift_JIS / EUC-JP / UTF-8) + Japanese char ratio check
  - SSRF protection: blocks private IPs & redirects outside `.ac.jp` / allowed university domains
  - PII masking: redacts professor personal email addresses & phone numbers
  - Pagination: default `--max-pages 0` (auto to last page, hard cap 5,000p), maximizes page size,
    immediately stops if consecutive page course code sets repeat twice
  - Zero-course failure: NEVER returns `status: ok` on 0 courses; prints status_code, final url,
    first 500 body chars, logs `failed` to `crawl_health_logs`, and registers in `retry_queue`
  - Deterministic Storage path `{year}/{univ_id}/{slice_hash}.json.gz`, uploads Storage FIRST then
    upserts lightweight DB rows (`raw_syllabus_text=None`, skips unchanged `syllabus_hash`)
  - Exponential backoff 5x retries on all Supabase HTTP calls
  - Quality gate: fails universities (except `keio`, `tokai`) whose average detail length < 500 chars

Usage:
  python scripts/lib/crawler_engines.py --self-test
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import ipaddress
import json
import os
import random
import re
import socket
import ssl
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence, Set, Tuple

try:
    from bs4 import BeautifulSoup
except ImportError:  # pragma: no cover
    BeautifulSoup = None  # type: ignore

try:
    import requests
    from requests.adapters import HTTPAdapter as _RequestsHTTPAdapter
except ImportError:  # pragma: no cover
    requests = None  # type: ignore
    _RequestsHTTPAdapter = None  # type: ignore

SCRIPT_LIB_DIR = os.path.dirname(os.path.abspath(__file__))
SCRIPTS_DIR = os.path.dirname(SCRIPT_LIB_DIR)
REPO_ROOT = os.path.dirname(SCRIPTS_DIR)
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

from lib.failure_guard import (  # noqa: E402
    CircuitBreakerTripped,
    FailureGuard,
    get_active_failure_guard,
    mask_sensitive_text,
    sanitize_url_for_log,
)
from lib.completeness_oracle import CompletenessOracle, PARTIAL_TIME_BUDGET, parse_site_reported_total  # noqa: E402

REGISTRY_PATH = os.path.join(SCRIPTS_DIR, "komanavi_verified_urls_50.json")
RETRY_QUEUE_PS1_PATH = os.path.join(REPO_ROOT, "data", "retry_queue.ps1")
RETRY_QUEUE_JSON_PATH = os.path.join(REPO_ROOT, "data", "retry_queue.json")
FAILED_DOM_DIR = os.path.join(REPO_ROOT, "data", "failed_dom")
MAX_FAILED_DOM_BYTES = 20 * 1024  # 20 KB cap for failed HTML/text snapshots

BUCKET_NAME = os.environ.get("KOMANAVI_STORAGE_BUCKET", "syllabus-raw")
USER_AGENT = "KomaNaviBot/11.0 (+https://komanavi.app; polite academic syllabus indexer)"
BROWSER_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
MAX_PAGES_HARD_CAP = 5000
DEFAULT_TIMEOUT_SEC = 90 * 60  # 90 minutes
DEFAULT_BUNDLE_SIZE = 500
DEFAULT_CHUNK_FLUSH_SIZE = 100
MAX_FULL_RAW_CHARS = 8000
MIN_AVG_DETAIL_CHARS = 500
QUALITY_GATE_EXEMPT_UNIVS = frozenset({"keio", "tokai"})
BASE_BLOCKED_RESOURCE_TYPES = frozenset({"image", "media", "font"})
PROXY_BLOCKED_RESOURCE_TYPES = frozenset({"image", "media", "font", "stylesheet", "imageset"})
PROXY_BLOCKED_EXTENSIONS = (
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".woff",
    ".woff2",
    ".css",
    ".svg",
    ".ico",
    ".ttf",
    ".eot",
    ".otf",
)
BLOCKED_RESOURCE_TYPES = (
    PROXY_BLOCKED_RESOURCE_TYPES
    if (os.environ.get("JP_PROXY_URL") or os.environ.get("KOMANAVI_JP_PROXY_URL") or "").strip()
    else BASE_BLOCKED_RESOURCE_TYPES
)

_TRANSIENT_ERROR_PATTERNS = (
    "execution context was destroyed",
    "target page, context or browser has been closed",
    "navigation failed because page was closed",
    "frame was detached",
    "net::err_timed_out",
    "net::err_connection_reset",
    "read timed out",
    "connect timeout",
    "timeout ",
    "temporarily unavailable",
    "connection aborted",
    "connectionreseterror",
    "10054",
    "remotedisconnected",
    "brokenpipe",
    "chunkedencodingerror",
)


def is_transient_crawl_error(err: Any) -> bool:
    """Return True when an exception or error string indicates a transient browser/network glitch."""
    msg = str(err or "").strip().lower()
    if not msg:
        return False
    return any(pat in msg for pat in _TRANSIENT_ERROR_PATTERNS)


def run_with_transient_retry(
    fn: Callable[[], Any],
    *,
    max_retries: int = 1,
    wait_sec: float = 5.0,
    label: str = "",
) -> Any:
    """Execute `fn()` and auto-retry once after `wait_sec` on transient Playwright/network errors."""
    attempts = 0
    while True:
        try:
            return fn()
        except (CircuitBreakerTripped, SSRFBlockedError, CrawlTimeoutError):
            raise
        except Exception as exc:
            if attempts >= max_retries or not is_transient_crawl_error(exc):
                raise
            attempts += 1
            tag = f" [{label}]" if label else ""
            print(
                f"[AUTO-RETRY]{tag} transient error ({str(exc)[:160]}); waiting {wait_sec:.1f}s before retry {attempts}/{max_retries}...",
                flush=True,
            )
            if wait_sec > 0:
                time.sleep(wait_sec)

DEFAULT_ALLOWED_DOMAINS: Set[str] = {
    "waseda.jp",
    "keio.jp",
    "toyo.jp",
    "aoyama.jp",
    "chiba-u.jp",
    "tamagawa.jp",
    "senshu-u.jp",
    "chibakoudai.jp",
    "kogakuin.jp",
}


class SSRFBlockedError(RuntimeError):
    """Raised when an initial URL or redirect target points outside allowed academic domains."""


class CrawlTimeoutError(TimeoutError):
    """Raised when a crawl exceeds its configured deadline (default 90 minutes)."""


# ---------------------------------------------------------------------------
# 1. Encoding Detection & Japanese Character Ratio Validation
# ---------------------------------------------------------------------------
_RE_META_CHARSET = re.compile(
    rb"""(?:charset\s*=\s*["']?|encoding\s*=\s*["'])([A-Za-z0-9_\-]+)""",
    re.IGNORECASE,
)
_RE_JP_CHARS = re.compile(r"[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\u3400-\u4DBF]")
_RE_NON_WS = re.compile(r"\S")


def japanese_char_ratio(text: str) -> float:
    """Return ratio of Japanese (Hiragana/Katakana/Kanji) characters over non-whitespace characters."""
    if not text:
        return 0.0
    non_ws = len(_RE_NON_WS.findall(text))
    if non_ws == 0:
        return 0.0
    jp = len(_RE_JP_CHARS.findall(text))
    return jp / float(non_ws)


def validate_japanese_text(text: str, min_ratio: float = 0.05) -> bool:
    """Check whether decoded page/syllabus text contains a meaningful proportion of Japanese text."""
    stripped = re.sub(r"<[^>]+>", " ", text or "")
    return japanese_char_ratio(stripped) >= min_ratio


def _normalize_charset_name(cs: Optional[str]) -> Optional[str]:
    if not cs:
        return None
    c = cs.strip().lower().replace("_", "-")
    mapping = {
        "shift-jis": "cp932",
        "shiftjis": "cp932",
        "sjis": "cp932",
        "x-sjis": "cp932",
        "ms932": "cp932",
        "windows-31j": "cp932",
        "cp932": "cp932",
        "euc-jp": "euc_jp",
        "eucjp": "euc_jp",
        "utf-8": "utf-8",
        "utf8": "utf-8",
    }
    return mapping.get(c, c)


def decode_jp_bytes(raw: bytes, header_charset: Optional[str] = None) -> Tuple[str, str]:
    """
    Lossless CP932-priority Japanese byte decoder protecting Gaiji / Windows-31J characters
    (Ⅰ~Ⅹ, ①~⑳, 髙, 﨑). Never uses bare `shift_jis` ahead of `cp932`, and if replacement
    characters (`\\ufffd`) occur, falls back strictly in order: `cp932` -> `euc_jp` -> `utf-8`.
    Returns (decoded_text, detected_encoding).
    """
    if not raw:
        return "", "utf-8"

    if raw.startswith(b"\xef\xbb\xbf"):
        return raw[3:].decode("utf-8", errors="replace"), "utf-8-sig"

    meta_match = _RE_META_CHARSET.search(raw[:4096])
    declared = _normalize_charset_name(meta_match.group(1).decode("ascii", errors="ignore")) if meta_match else None
    hdr_norm = _normalize_charset_name(header_charset)

    candidates: List[str] = []
    # When legacy Shift_JIS / CP932 is hinted (or no UTF-8 hint), prioritize CP932 over Shift_JIS
    for hint in (
        declared,
        hdr_norm,
        "cp932",
        "euc_jp",
        "utf-8",
    ):
        if hint and hint not in candidates:
            candidates.append(hint)

    best_text = ""
    best_enc = "cp932"
    best_score = -1e9

    for enc in candidates:
        try:
            strict_text = raw.decode(enc, errors="strict")
            if "\ufffd" in strict_text:
                continue
            plain = re.sub(r"<[^>]+>", " ", strict_text)
            jp_ratio = japanese_char_ratio(plain)
            hint_bonus = 0.08 if enc == candidates[0] else (0.04 if enc == "utf-8" else 0.0)
            score = 10.0 + jp_ratio * 5.0 + hint_bonus
            if score > best_score:
                best_score = score
                best_text = strict_text
                best_enc = enc
        except (UnicodeDecodeError, LookupError):
            continue

    if best_score > 0:
        return best_text, best_enc

    # Lossless-first fallback order on corrupt byte sequences: cp932 -> euc_jp -> utf-8
    for enc in ("cp932", "euc_jp", "utf-8"):
        try:
            text = raw.decode(enc, errors="replace")
            if "\ufffd" not in text:
                return text, enc
            repl_penalty = text.count("\ufffd") / max(len(text), 1)
            jp_ratio = japanese_char_ratio(re.sub(r"<[^>]+>", " ", text))
            score = jp_ratio * 5.0 - repl_penalty * 25.0
            if score > best_score:
                best_score = score
                best_text = text
                best_enc = enc
        except LookupError:
            continue

    return best_text, best_enc


# ---------------------------------------------------------------------------
# 2. SSRF Protection & Allowed Domain Verification
# ---------------------------------------------------------------------------
def _load_registry_domains() -> Set[str]:
    domains = set(DEFAULT_ALLOWED_DOMAINS)
    if os.path.exists(REGISTRY_PATH):
        try:
            with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
            for u in data.get("universities", []):
                url = u.get("url") or ""
                host = (urllib.parse.urlparse(url).hostname or "").lower()
                if host:
                    domains.add(host)
        except Exception:
            pass
    return domains


_CACHED_ALLOWED_DOMAINS: Optional[Set[str]] = None


def _is_private_or_reserved_ip(host: str) -> bool:
    try:
        ip = ipaddress.ip_address(host.strip("[]"))
        return (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        )
    except ValueError:
        return False


def is_allowed_academic_url(
    url: str,
    extra_allowed_domains: Optional[Iterable[str]] = None,
    resolve_dns: bool = False,
) -> bool:
    """
    SSRF guard: allows only http/https URLs whose hostname is under `.ac.jp` or an explicitly
    allowlisted university domain, and never points to private/loopback/metadata IP ranges.
    """
    global _CACHED_ALLOWED_DOMAINS
    if not url or not isinstance(url, str):
        return False

    try:
        parsed = urllib.parse.urlparse(url.strip())
    except Exception:
        return False

    if parsed.scheme not in ("http", "https"):
        return False

    host = (parsed.hostname or "").lower().rstrip(".")
    if not host:
        return False

    if host in ("localhost", "localhost.localdomain") or host.endswith((".local", ".internal", ".arpa")):
        return False

    if _is_private_or_reserved_ip(host):
        return False

    if _CACHED_ALLOWED_DOMAINS is None:
        _CACHED_ALLOWED_DOMAINS = _load_registry_domains()

    allowed = set(_CACHED_ALLOWED_DOMAINS)
    if extra_allowed_domains:
        for d in extra_allowed_domains:
            norm = d.strip().lower().lstrip(".")
            if norm:
                allowed.add(norm)

    domain_ok = host.endswith(".ac.jp") or any(host == d or host.endswith(f".{d}") for d in allowed)
    if not domain_ok:
        return False

    if resolve_dns:
        try:
            infos = socket.getaddrinfo(host, None)
            for info in infos:
                addr = info[4][0]
                if _is_private_or_reserved_ip(addr):
                    return False
        except OSError:
            return False

    return True


# ---------------------------------------------------------------------------
# 3. PII Masking (Professor Personal Email & Phone Redaction)
# ---------------------------------------------------------------------------
_RE_EMAIL = re.compile(
    r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?![A-Za-z0-9._%+-])"
)
# Matches JP mobile (090/080/070), landline (03-xxxx-xxxx, 075-xxx-xxxx, (075)xxx-xxxx), toll-free, +81
_RE_PHONE = re.compile(
    r"(?:(?:\+81[\s\-]?|0)(?:\d{1,4}[\-\s\(\)ー－]\d{1,4}[\-\s\）\)ー－]?\d{3,4}|[789]0\d{8}))"
)


def mask_personal_contacts(text: Optional[str]) -> str:
    """Mask personal email addresses and phone numbers in syllabus text or metadata."""
    if not text:
        return ""
    masked = _RE_EMAIL.sub("[EMAIL_REDACTED]", str(text))
    masked = _RE_PHONE.sub("[PHONE_REDACTED]", masked)
    return masked


def sanitize_course_pii(course: Dict[str, Any]) -> Dict[str, Any]:
    """Return a copy of course dict with personal emails & phone numbers masked."""
    out = dict(course)
    for field_name in (
        "raw_syllabus_text",
        "eval_breakdown",
        "exam_info",
        "attendance_policy",
        "professor_name",
        "room",
    ):
        val = out.get(field_name)
        if isinstance(val, str) and val:
            out[field_name] = mask_personal_contacts(val)
    return out


# ---------------------------------------------------------------------------
# 4. Pagination Guard, Page-Size Maximization & 90-Minute Deadline
# ---------------------------------------------------------------------------
def resolve_page_limit(max_pages: int = 0) -> int:
    """Default 0 = auto-traverse to last page, hard-capped at 5,000 pages."""
    if max_pages is None or max_pages <= 0:
        return MAX_PAGES_HARD_CAP
    return min(int(max_pages), MAX_PAGES_HARD_CAP)


class CrawlDeadline:
    """Enforces a hard crawl timeout (default 90 minutes = 5,400 seconds)."""

    def __init__(self, timeout_sec: float = DEFAULT_TIMEOUT_SEC):
        self.timeout_sec = max(float(timeout_sec), 1.0)
        self.started_at = time.monotonic()

    @property
    def elapsed_sec(self) -> float:
        return time.monotonic() - self.started_at

    @property
    def remaining_sec(self) -> float:
        return max(0.0, self.timeout_sec - self.elapsed_sec)

    def check(self, context: str = "") -> None:
        if self.elapsed_sec >= self.timeout_sec:
            raise CrawlTimeoutError(
                f"Crawl exceeded timeout ({self.timeout_sec:.0f}s){f' during {context}' if context else ''}"
            )


class PaginationGuard:
    """
    Guards against infinite pagination loops:
      - Caps pages at `resolve_page_limit(max_pages)` (hard max 5,000)
      - Immediately halts if consecutive pages return the exact same course code set TWICE in a row.
    """

    def __init__(self, max_pages: int = 0, duplicate_limit: int = 2):
        self.max_pages = resolve_page_limit(max_pages)
        self.duplicate_limit = max(1, duplicate_limit)
        self.pages_seen = 0
        self._prev_codes: Optional[frozenset] = None
        self._consecutive_same = 0
        self.stop_reason: Optional[str] = None

    def should_continue(self, page_course_codes: Sequence[str]) -> bool:
        self.pages_seen += 1
        current = frozenset(str(c).strip() for c in page_course_codes if str(c).strip())

        if self.pages_seen > self.max_pages:
            self.stop_reason = f"hard_page_cap_{self.max_pages}"
            return False

        if not current:
            self.stop_reason = "empty_page"
            return False

        if self.pages_seen % 20 == 0:
            print(f"    [PAGE_HEARTBEAT] pages_seen={self.pages_seen} page_codes={len(current)}", flush=True)

        if self._prev_codes is not None and current == self._prev_codes:
            self._consecutive_same += 1
            if self._consecutive_same >= self.duplicate_limit:
                self.stop_reason = f"duplicate_codes_{self.duplicate_limit}x"
                return False
        else:
            self._consecutive_same = 0
            self._prev_codes = current

        return True


def maximize_page_size_params(html: str) -> Dict[str, str]:
    """
    Inspect HTML `<select>` controls for page-size / display-count dropdowns and pick the
    largest numeric option value (e.g., 100 / 200 / 500 / 1000) to minimize HTTP round-trips.
    """
    if not BeautifulSoup or not html:
        return {}
    soup = BeautifulSoup(html, "html.parser")
    updates: Dict[str, str] = {}
    keywords = ("count", "limit", "rows", "size", "disp", "hyoji", "ken", "perpage", "r_num", "list")

    for sel in soup.find_all("select"):
        name = (sel.get("name") or sel.get("id") or "").strip()
        if not name:
            continue
        low = name.lower()
        opt_vals: List[Tuple[int, str]] = []
        for opt in sel.find_all("option"):
            val = (opt.get("value") or opt.get_text(strip=True) or "").strip()
            txt = opt.get_text(strip=True)
            m = re.fullmatch(r"(\d{2,4})", val) or re.search(r"(\d{2,4})\s*件", txt)
            if m:
                num = int(m.group(1))
                if 20 <= num <= 5000:
                    opt_vals.append((num, val or m.group(1)))
        if opt_vals and (any(k in low for k in keywords) or len(opt_vals) >= 2):
            best_num, best_val = max(opt_vals, key=lambda x: x[0])
            if best_num >= 50:
                updates[name] = best_val
    return updates


# ---------------------------------------------------------------------------
# 5. Supabase HTTP Retry (5x Exponential Backoff), Health Logs & Retry Queue
# ---------------------------------------------------------------------------
def _supabase_env() -> Tuple[str, str]:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY environment variables are required.")
    return url, key


def supabase_request_with_retry(
    method: str,
    url: str,
    headers: Dict[str, str],
    data: Optional[bytes] = None,
    timeout: float = 45.0,
    max_retries: int = 5,
    base_delay: float = 1.0,
    opener: Optional[Callable[..., Any]] = None,
) -> Tuple[int, bytes, Dict[str, str]]:
    """
    Execute an HTTP request to Supabase REST/Storage/RPC with up to 5 exponential-backoff retries
    on transient 408/429/5xx HTTP errors or network timeouts.
    """
    call = opener or urllib.request.urlopen
    last_err: Optional[Exception] = None

    for attempt in range(1, max_retries + 1):
        req = urllib.request.Request(url, data=data, headers=headers, method=method.upper())
        try:
            with call(req, timeout=timeout) as resp:
                status = getattr(resp, "status", 200)
                body = resp.read()
                resp_headers = dict(resp.headers.items()) if hasattr(resp, "headers") else {}
                if status in (408, 429) or status >= 500:
                    raise urllib.error.HTTPError(url, status, f"HTTP {status}", resp.headers, None)
                return status, body, resp_headers
        except urllib.error.HTTPError as e:
            err_bytes = b""
            try:
                err_bytes = e.read() or b""
            except Exception as read_exc:
                err_bytes = f"(failed reading error body: {read_exc})".encode("utf-8")
            err_text = err_bytes.decode("utf-8", errors="replace").strip()
            safe_url = url.split("?", 1)[0]
            print(
                f"[SUPABASE_HTTP_ERR] {method.upper()} {safe_url} -> HTTP {e.code}: {err_text[:1000]}",
                file=sys.stderr,
                flush=True,
            )
            detailed_err = urllib.error.HTTPError(
                e.url,
                e.code,
                f"{e.msg} | {err_text[:400]}" if err_text else e.msg,
                e.headers,
                io.BytesIO(err_bytes),
            )
            last_err = detailed_err
            retryable = e.code in (408, 429, 500, 502, 503, 504)
            if not retryable or attempt == max_retries:
                raise detailed_err from e
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            last_err = e
            if attempt == max_retries:
                raise

        delay = base_delay * (2 ** (attempt - 1)) + random.uniform(0.0, 0.25)
        time.sleep(delay)

    raise RuntimeError(f"Supabase request failed after {max_retries} retries: {last_err}")


def call_supabase_rpc(
    rpc_name: str,
    payload: Optional[Dict[str, Any]] = None,
    timeout: float = 30.0,
) -> Any:
    """Invoke a Supabase Postgres RPC function via service_role with 5x exponential backoff."""
    base_url, service_key = _supabase_env()
    body = json.dumps(payload or {}, ensure_ascii=False).encode("utf-8")
    _, raw, _ = supabase_request_with_retry(
        "POST",
        f"{base_url}/rest/v1/rpc/{rpc_name}",
        headers={
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/json",
        },
        data=body,
        timeout=timeout,
    )
    return json.loads(raw.decode("utf-8")) if raw else None


_HEALTH_LOG_STATUS_MAP: Dict[str, str] = {
    "ok": "ok",
    "failed": "failed",
    "skipped": "skipped",
    "paused": "paused",
    "healthy": "ok",
    "broken": "failed",
    "partial": "paused",
    "partial_time_budget": "skipped",
    "deferred_next_run": "skipped",
    "unchanged_skip": "skipped",
    "maintenance_deferred": "skipped",
    "year_not_opened_yet": "skipped",
    "auth_wall_detected": "failed",
    "drift_quarantined": "failed",
}

CRAWLER_TO_DB_UNIV_ID: Dict[str, str] = {
    "ritsumeikan": "ritsumei",
    "kwansei": "kwangaku",
    "aoyama": "aogaku",
}

ALLOWED_DB_SEMESTERS = frozenset({"春学期", "秋学期", "通年", "Sセメスター", "Aセメスター", "前期", "後期", "集中", "その他"})
ALLOWED_DB_CATEGORIES = frozenset({"教養", "外国語", "専門必修", "専門選択", "自由"})
_COURSES_CONFLICT_CANDIDATES = (
    "university_id,semester,course_code",
    "university_id,academic_year,course_code",
)
_RESOLVED_COURSES_ON_CONFLICT: Optional[str] = None


def resolve_db_university_id(univ_id: str) -> str:
    """Map registry crawler IDs (`ritsumeikan`, `kwansei`, `aoyama`) to DB `public.universities.id`."""
    uid = (univ_id or "").strip()
    return CRAWLER_TO_DB_UNIV_ID.get(uid, uid)


def log_crawl_health(
    univ_id: str,
    year: str,
    status: str,
    engine: str = "",
    crawled_count: int = 0,
    synced_count: int = 0,
    avg_detail_chars: int = 0,
    http_status: Optional[int] = None,
    final_url: Optional[str] = None,
    error_summary: Optional[str] = None,
    body_snippet: Optional[str] = None,
    elapsed_sec: float = 0.0,
    runner_id: Optional[str] = None,
    entry_fingerprint: Optional[str] = None,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """Record crawl outcome into `public.crawl_health_logs` (non-fatal telemetry with safe status mapping)."""
    db_status = _HEALTH_LOG_STATUS_MAP.get(str(status or "").strip().lower(), "skipped")
    row: Dict[str, Any] = {
        "university_id": resolve_db_university_id(univ_id),
        "academic_year": str(year),
        "engine": engine or None,
        "status": db_status,
        "crawled_count": int(crawled_count),
        "synced_count": int(synced_count),
        "avg_detail_chars": int(avg_detail_chars),
        "http_status": http_status,
        "final_url": sanitize_url_for_log(final_url)[:500] or None,
        "error_summary": mask_sensitive_text(error_summary or "")[:500] or None,
        "body_snippet": mask_sensitive_text(mask_personal_contacts(body_snippet or ""))[:500] or None,
        "elapsed_sec": round(float(elapsed_sec), 2),
        "runner_id": runner_id or f"{socket.gethostname()}:{os.getpid()}",
    }
    if entry_fingerprint:
        row["entry_fingerprint"] = entry_fingerprint[:128]
    if dry_run or not (os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY")):
        return row
    base_url, service_key = _supabase_env()
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }
    try:
        supabase_request_with_retry(
            "POST",
            f"{base_url}/rest/v1/crawl_health_logs",
            headers=headers,
            data=json.dumps(row, ensure_ascii=False).encode("utf-8"),
            timeout=25.0,
        )
    except urllib.error.HTTPError as exc:
        if exc.code == 400 and "entry_fingerprint" in row:
            fallback_row = dict(row)
            fallback_row.pop("entry_fingerprint", None)
            try:
                supabase_request_with_retry(
                    "POST",
                    f"{base_url}/rest/v1/crawl_health_logs",
                    headers=headers,
                    data=json.dumps(fallback_row, ensure_ascii=False).encode("utf-8"),
                    timeout=25.0,
                )
                return fallback_row
            except Exception as inner_exc:
                print(f"[WARN] crawl_health_logs fallback failed (non-fatal): {inner_exc}", file=sys.stderr)
        else:
            print(f"[WARN] crawl_health_logs skipped (non-fatal): {exc}", file=sys.stderr)
    except Exception as exc:
        print(f"[WARN] crawl_health_logs skipped (non-fatal): {exc}", file=sys.stderr)
    return row


def save_failed_dom_snapshot(
    univ_id: str,
    html_or_text: str,
    *,
    failed_dom_dir: str = FAILED_DOM_DIR,
    max_bytes: int = MAX_FAILED_DOM_BYTES,
) -> Optional[str]:
    """Save masked HTML/text snapshot (up to 20 KB) to `data/failed_dom/<univ_id>.html`."""
    safe_uid = re.sub(r"[^a-zA-Z0-9_\-]", "_", (univ_id or "unknown").strip()) or "unknown"
    content = mask_sensitive_text(mask_personal_contacts(str(html_or_text or ""))).strip()
    if not content:
        return None
    raw_bytes = content.encode("utf-8", errors="replace")
    if len(raw_bytes) > max_bytes:
        raw_bytes = raw_bytes[:max_bytes]
        content = raw_bytes.decode("utf-8", errors="ignore")
    os.makedirs(failed_dom_dir, exist_ok=True)
    out_path = os.path.join(failed_dom_dir, f"{safe_uid}.html")
    tmp_path = f"{out_path}.{os.getpid()}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        f.write(content)
    os.replace(tmp_path, out_path)
    return out_path


def _load_retry_queue_dict(json_path: str = RETRY_QUEUE_JSON_PATH) -> Dict[str, Any]:
    if not os.path.exists(json_path):
        return {}
    try:
        with open(json_path, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _write_retry_queue_files(
    queue: Dict[str, Any],
    year: str,
    ps1_path: str = RETRY_QUEUE_PS1_PATH,
    json_path: str = RETRY_QUEUE_JSON_PATH,
) -> None:
    os.makedirs(os.path.dirname(json_path), exist_ok=True)
    tmp_json = f"{json_path}.{os.getpid()}.tmp"
    with open(tmp_json, "w", encoding="utf-8") as f:
        json.dump(queue, f, ensure_ascii=False, indent=2)
    os.replace(tmp_json, json_path)

    lines = [
        "# KomaNavi v11.0 Auto-Generated Retry Queue (Failed / Quality-Gate Rejected Universities)",
        f"# Updated: {datetime.now(timezone.utc).isoformat()}",
    ]
    grade_a = [u for u, info in sorted(queue.items()) if info.get("grade") == "A"]
    grade_b = [u for u, info in sorted(queue.items()) if info.get("grade") != "A" and u != "ritsumeikan"]
    if "ritsumeikan" in queue:
        y = queue["ritsumeikan"].get("year", year)
        lines.append(
            f"python scripts\\crawlers\\ritsumeikan_sync.py --year {y} --mode incremental --skip-existing"
        )
    if grade_a:
        lines.append(
            f"python scripts\\komanavi_grade_a_sync.py --mode full --univs {','.join(grade_a)} --year {year} --max-pages 0 --max-details 20000"
        )
    if grade_b:
        lines.append(
            f"python scripts\\komanavi_shared_playwright_sync.py --mode full --univs {','.join(grade_b)} --year {year} --max-pages 0 --max-details 20000"
        )

    tmp_ps1 = f"{ps1_path}.{os.getpid()}.tmp"
    with open(tmp_ps1, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    os.replace(tmp_ps1, ps1_path)


_RETRY_QUEUE_THREAD_LOCK = threading.Lock()


class _RetryQueueFileLock:
    """Thread + cross-process lock protecting `retry_queue.json` across up to 15 parallel workers."""

    def __init__(self, target_json_path: str) -> None:
        self._lock_path = f"{target_json_path}.lock"
        self._fh: Any = None

    def __enter__(self) -> "_RetryQueueFileLock":
        _RETRY_QUEUE_THREAD_LOCK.acquire()
        try:
            os.makedirs(os.path.dirname(self._lock_path) or ".", exist_ok=True)
            self._fh = open(self._lock_path, "a+", encoding="utf-8")
            deadline = time.monotonic() + 3.0
            while True:
                try:
                    if os.name == "nt":
                        import msvcrt

                        self._fh.seek(0)
                        msvcrt.locking(self._fh.fileno(), msvcrt.LK_NBLCK, 1)
                    else:
                        import fcntl

                        fcntl.flock(self._fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except OSError:
                    if time.monotonic() >= deadline:
                        break
                    time.sleep(0.05)
        except Exception:
            pass
        return self

    def __exit__(self, *_exc: Any) -> None:
        try:
            if self._fh is not None:
                try:
                    if os.name == "nt":
                        import msvcrt

                        self._fh.seek(0)
                        msvcrt.locking(self._fh.fileno(), msvcrt.LK_UNLCK, 1)
                    else:
                        import fcntl

                        fcntl.flock(self._fh.fileno(), fcntl.LOCK_UN)
                except OSError:
                    pass
                self._fh.close()
                self._fh = None
        finally:
            _RETRY_QUEUE_THREAD_LOCK.release()


def clear_retry_queue_entry(
    univ_id: str,
    year: str = "2026",
    ps1_path: str = RETRY_QUEUE_PS1_PATH,
    json_path: str = RETRY_QUEUE_JSON_PATH,
) -> bool:
    """Remove a recovered university from `data/retry_queue.json` and refresh `data/retry_queue.ps1`."""
    with _RetryQueueFileLock(json_path):
        queue = _load_retry_queue_dict(json_path)
        if univ_id not in queue:
            return False
        queue.pop(univ_id, None)
        _write_retry_queue_files(queue, year=year, ps1_path=ps1_path, json_path=json_path)
        return True


def register_retry_queue(
    univ_id: str,
    year: str,
    reason: str,
    grade: str = "B",
    ps1_path: str = RETRY_QUEUE_PS1_PATH,
    json_path: str = RETRY_QUEUE_JSON_PATH,
    *,
    crawled: int = 0,
    synced: int = 0,
    avg_detail_chars: int = 0,
    http_status: Optional[int] = None,
    failed_dom_path: Optional[str] = None,
) -> Dict[str, Any]:
    """Register a failed university into `data/retry_queue.json` and regenerate `data/retry_queue.ps1`."""
    with _RetryQueueFileLock(json_path):
        queue = _load_retry_queue_dict(json_path)
        entry: Dict[str, Any] = {
            "university_id": univ_id,
            "year": str(year),
            "grade": grade,
            "reason": str(reason or "unknown_error")[:400],
            "crawled": int(crawled),
            "synced": int(synced),
            "avg_detail_chars": int(avg_detail_chars),
            "http_status": http_status,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        if failed_dom_path:
            entry["failed_dom_path"] = failed_dom_path
        queue[univ_id] = entry
        _write_retry_queue_files(queue, year=year, ps1_path=ps1_path, json_path=json_path)
        return queue[univ_id]


# ---------------------------------------------------------------------------
# 6. Deterministic Storage Bundles & Storage-Before-DB Upsert + Quality Gate
# ---------------------------------------------------------------------------
def compute_course_hash(course: Dict[str, Any]) -> str:
    """Deterministic SHA-256 digest of key course fields + raw text content for diffing."""
    raw_text = str(course.get("raw_syllabus_text", "") or "")
    payload = {
        "course_code": str(course.get("course_code", "")).strip(),
        "title": str(course.get("title", "")).strip(),
        "professor_name": str(course.get("professor_name", "")).strip(),
        "semester": str(course.get("semester", "")).strip(),
        "day": course.get("day"),
        "period": course.get("period"),
        "eval_breakdown": str(course.get("eval_breakdown", "")).strip(),
        "syllabus_url": str(course.get("syllabus_url", "")).strip(),
        "raw_sha": hashlib.sha256(raw_text.encode("utf-8")).hexdigest()[:16],
    }
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:24]


def compute_slice_hash(courses_slice: Sequence[Dict[str, Any]]) -> str:
    """Deterministic 16-char hex hash for a bundle slice so re-runs write to the exact same path."""
    fingerprints = sorted(
        f"{str(c.get('course_code', '')).strip()}:{c.get('_computed_hash') or compute_course_hash(c)}"
        for c in courses_slice
        if str(c.get("course_code", "")).strip()
    )
    joined = "|".join(fingerprints).encode("utf-8")
    return hashlib.sha256(joined).hexdigest()[:16]


def build_deterministic_bundles(
    courses: List[Dict[str, Any]],
    univ_id: str,
    year: str,
    bundle_size: int = DEFAULT_BUNDLE_SIZE,
) -> Tuple[List[Tuple[str, bytes, int]], Dict[str, str]]:
    """
    Build deterministic gzipped JSON bundles at `{year}/{univ_id}/{slice_hash}.json.gz`.
    """
    sorted_courses = sorted(courses, key=lambda c: str(c.get("course_code", "")).strip())
    bundles: List[Tuple[str, bytes, int]] = []
    code_to_path: Dict[str, str] = {}

    for idx in range(0, len(sorted_courses), bundle_size):
        chunk = sorted_courses[idx : idx + bundle_size]
        slice_hash = compute_slice_hash(chunk)
        storage_path = f"{year}/{univ_id}/{slice_hash}.json.gz"

        bundle_dict: Dict[str, Dict[str, Any]] = {}
        for c in chunk:
            code = str(c.get("course_code", "")).strip()
            if not code:
                continue
            full_raw = str(c.get("raw_syllabus_text", "") or "")[:MAX_FULL_RAW_CHARS]
            bundle_dict[code] = {
                "title": c.get("title"),
                "professor_name": c.get("professor_name"),
                "eval_breakdown": c.get("eval_breakdown"),
                "exam_info": c.get("exam_info"),
                "attendance_policy": c.get("attendance_policy"),
                "syllabus_url": c.get("syllabus_url"),
                "raw_syllabus_text": full_raw,
            }
            code_to_path[code] = storage_path

        raw_json = json.dumps(bundle_dict, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8")
        gz_bytes = gzip.compress(raw_json, compresslevel=9, mtime=0)
        bundles.append((storage_path, gz_bytes, len(raw_json)))

    return bundles, code_to_path


def evaluate_quality_gate(
    univ_id: str,
    courses: Sequence[Dict[str, Any]],
    *,
    min_avg_chars: Optional[int] = None,
) -> Tuple[bool, int, str]:
    """
    Quality Gate:
      - 0 courses -> ALWAYS failed (never status: ok!)
      - Average detail length (`raw_syllabus_text`) < min_avg_chars (default 500) -> failed (except `keio`, `tokai`)
    """
    if not courses:
        return False, 0, "empty_course_list"

    lengths = [len(str(c.get("raw_syllabus_text", "") or "").strip()) for c in courses]
    avg_len = int(round(sum(lengths) / max(len(lengths), 1)))

    if univ_id.lower() in QUALITY_GATE_EXEMPT_UNIVS:
        return True, avg_len, "exempt_passed"

    threshold = int(min_avg_chars) if (min_avg_chars is not None and min_avg_chars > 0) else MIN_AVG_DETAIL_CHARS
    if avg_len < threshold:
        return False, avg_len, f"avg_detail_chars_{avg_len}_below_{threshold}"

    return True, avg_len, "passed"


def fetch_existing_hashes_retry(univ_id: str, year: str) -> Dict[str, str]:
    base_url, service_key = _supabase_env()
    db_univ_id = resolve_db_university_id(univ_id)
    existing: Dict[str, str] = {}
    offset = 0
    page_size = 1000
    while True:
        qs = urllib.parse.urlencode(
            {
                "select": "course_code,syllabus_hash",
                "university_id": f"eq.{db_univ_id}",
                "academic_year": f"eq.{year}",
                "limit": str(page_size),
                "offset": str(offset),
            }
        )
        _, raw, _ = supabase_request_with_retry(
            "GET",
            f"{base_url}/rest/v1/courses?{qs}",
            headers={"apikey": service_key, "Authorization": f"Bearer {service_key}"},
            timeout=30.0,
        )
        rows = json.loads(raw.decode("utf-8"))
        if not rows:
            break
        for r in rows:
            code = r.get("course_code")
            if code:
                existing[str(code)] = str(r.get("syllabus_hash") or "")
        if len(rows) < page_size:
            break
        offset += page_size
    return existing


def fetch_legacy_payload_course_codes(
    univ_id: str,
    year: str,
    *,
    request_fn: Optional[Callable[..., Tuple[int, bytes, Any]]] = None,
) -> Set[str]:
    """Return course codes whose legacy long syllabus fields still need scrubbing.

    Select only course codes so legacy syllabus text is never transferred back
    to the crawler. Callers remove these codes from skip sets so their normal
    R2-first upsert clears the legacy DB columns in-place.
    """
    if request_fn is None:
        base_url, service_key = _supabase_env()
        requester = supabase_request_with_retry
    else:
        base_url, service_key = "https://offline.local", "offline"
        requester = request_fn
    db_univ_id = resolve_db_university_id(univ_id)
    dirty_codes: Set[str] = set()
    offset = 0
    page_size = 1000
    legacy_filter = (
        "(eval_breakdown.neq.{},exam_info.not.is.null,attendance_policy.not.is.null,"
        "syllabus_hash.not.is.null,syllabus_storage_path.not.is.null,raw_syllabus_text.not.is.null)"
    )

    while True:
        qs = urllib.parse.urlencode(
            {
                "select": "course_code",
                "university_id": f"eq.{db_univ_id}",
                "academic_year": f"eq.{year}",
                "or": legacy_filter,
                "limit": str(page_size),
                "offset": str(offset),
            }
        )
        _, raw, _ = requester(
            "GET",
            f"{base_url}/rest/v1/courses?{qs}",
            headers={"apikey": service_key, "Authorization": f"Bearer {service_key}"},
            timeout=30.0,
        )
        rows = json.loads(raw.decode("utf-8"))
        if not rows:
            break
        dirty_codes.update(
            str(row["course_code"]).strip()
            for row in rows
            if row.get("course_code") and str(row["course_code"]).strip()
        )
        if len(rows) < page_size:
            break
        offset += page_size
    return dirty_codes


def upload_storage_bundle_retry(storage_path: str, gz_bytes: bytes) -> None:
    base_url, service_key = _supabase_env()
    encoded_path = "/".join(urllib.parse.quote(seg, safe="") for seg in storage_path.split("/"))
    endpoint = f"{base_url}/storage/v1/object/{BUCKET_NAME}/{encoded_path}"
    status, _, _ = supabase_request_with_retry(
        "POST",
        endpoint,
        headers={
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/gzip",
            "x-upsert": "true",
        },
        data=gz_bytes,
        timeout=60.0,
    )
    if status not in (200, 201):
        raise RuntimeError(f"Storage upload failed ({status}) for {storage_path}")


def _dedupe_rows_for_conflict(rows: List[Dict[str, Any]], conflict_spec: str) -> List[Dict[str, Any]]:
    keys = [k.strip() for k in conflict_spec.split(",") if k.strip()]
    deduped: Dict[Tuple[str, ...], Dict[str, Any]] = {}
    for row in rows:
        sig = tuple(str(row.get(k) or "") for k in keys)
        deduped[sig] = row
    return list(deduped.values())


def _sanitize_db_course_fields(row: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(row)
    sem = str(out.get("semester") or "春学期").strip()
    out["semester"] = sem if sem in ALLOWED_DB_SEMESTERS else "その他"

    cat = out.get("category")
    if cat is not None and str(cat).strip() not in ALLOWED_DB_CATEGORIES:
        out["category"] = "専門選択"

    day = out.get("day")
    if isinstance(day, bool) or not isinstance(day, int) or not (0 <= day <= 6):
        day = None
    out["day"] = day
    dow = out.get("day_of_week")
    if isinstance(dow, bool) or not isinstance(dow, int) or not (0 <= dow <= 5):
        out["day_of_week"] = day if (day is not None and 0 <= day <= 5) else 0

    period = out.get("period")
    if isinstance(period, bool) or not isinstance(period, int) or period < 1:
        period = 1
    elif period > 6:
        period = 6
    out["period"] = period

    try:
        cr = float(out.get("credits", 2.0))
        out["credits"] = round(min(16.0, max(0.5, cr)), 1)
    except (TypeError, ValueError):
        out["credits"] = 2.0

    prof = str(out.get("professor_name") or out.get("professor") or "").strip()
    out["professor"] = (prof or "未定")[:80]

    campus_code = str(out.get("campus_code") or out.get("campus_name") or "main").strip()
    out["campus_code"] = (campus_code or "main")[:60]

    # Full syllabus detail lives only in the R2 raw bundle/catalog. Keep the
    # public.courses row small and actively clear any legacy text on conflict.
    out["eval_breakdown"] = {}
    out["exam_info"] = None
    out["attendance_policy"] = None
    out["syllabus_hash"] = None
    out["syllabus_storage_path"] = None
    out["raw_syllabus_text"] = None

    if not isinstance(out.get("ai_tags"), list):
        out["ai_tags"] = []

    if not isinstance(out.get("structured_tags"), dict):
        out["structured_tags"] = {}

    return out


_LAST_UPSERT_STALE_INVALIDATED: int = 0


def find_hash_changed_course_ids(
    batch: List[Dict[str, Any]],
    base_url: str,
    service_key: str,
    *,
    lookup_fn: Optional[Callable[[str, str, List[str]], List[Dict[str, Any]]]] = None,
) -> List[str]:
    """
    Before upserting `batch`, look up existing `(id, course_code, syllabus_hash)` rows and return
    the `courses.id` values whose `syllabus_hash` actually changed (`existing != incoming`).
    """
    grouped: Dict[Tuple[str, str], Dict[str, str]] = {}
    for r in batch:
        uid = str(r.get("university_id") or "").strip()
        yr = str(r.get("academic_year") or "").strip()
        code = str(r.get("course_code") or "").strip()
        new_h = str(r.get("syllabus_hash") or "").strip()
        if uid and yr and code and new_h:
            grouped.setdefault((uid, yr), {})[code] = new_h

    changed_ids: List[str] = []
    for (uid, yr), code_map in grouped.items():
        codes = list(code_map.keys())
        for idx in range(0, len(codes), 50):
            slice_codes = codes[idx : idx + 50]
            try:
                if lookup_fn is not None:
                    existing_rows = lookup_fn(uid, yr, slice_codes)
                else:
                    in_list = ",".join(slice_codes)
                    qs = urllib.parse.urlencode(
                        {
                            "select": "id,course_code,syllabus_hash",
                            "university_id": f"eq.{uid}",
                            "academic_year": f"eq.{yr}",
                            "course_code": f"in.({in_list})",
                        }
                    )
                    _, raw, _ = supabase_request_with_retry(
                        "GET",
                        f"{base_url}/rest/v1/courses?{qs}",
                        headers={"apikey": service_key, "Authorization": f"Bearer {service_key}"},
                        timeout=20.0,
                    )
                    existing_rows = json.loads(raw.decode("utf-8") or "[]")
            except Exception as exc:
                print(f"[WARN] changed-course lookup skipped (non-fatal): {exc}", file=sys.stderr)
                continue

            for er in existing_rows or []:
                cid = er.get("id")
                ecode = str(er.get("course_code") or "").strip()
                old_h = str(er.get("syllabus_hash") or "").strip()
                new_h = code_map.get(ecode, "")
                if cid and new_h and old_h != new_h:
                    changed_ids.append(str(cid))
    return changed_ids


def invalidate_stale_course_ai_tips(
    course_ids: List[str],
    base_url: str = "",
    service_key: str = "",
    *,
    patch_fn: Optional[Callable[[List[str], Dict[str, Any]], int]] = None,
) -> int:
    """
    Transition `course_ai_tips.status` from `ready`/`pending` to `stale` for courses whose
    syllabus content changed during upsert (mirrors v13 SQL `promote_university_batch_v13`).
    """
    unique_ids = list(dict.fromkeys(str(cid).strip() for cid in course_ids if str(cid).strip()))
    if not unique_ids:
        return 0
    if patch_fn is None and (not base_url or not service_key):
        base_url, service_key = _supabase_env()

    payload = {
        "status": "stale",
        "last_ai_synced_at": datetime.now(timezone.utc).isoformat(),
    }
    invalidated = 0
    for idx in range(0, len(unique_ids), 50):
        slice_ids = unique_ids[idx : idx + 50]
        try:
            if patch_fn is not None:
                invalidated += int(patch_fn(slice_ids, payload) or 0)
            else:
                in_list = ",".join(slice_ids)
                qs = urllib.parse.urlencode(
                    {
                        "course_id": f"in.({in_list})",
                        "status": "in.(ready,pending)",
                        "select": "course_id",
                    }
                )
                _, raw, _ = supabase_request_with_retry(
                    "PATCH",
                    f"{base_url}/rest/v1/course_ai_tips?{qs}",
                    headers={
                        "apikey": service_key,
                        "Authorization": f"Bearer {service_key}",
                        "Content-Type": "application/json",
                        "Prefer": "return=representation",
                    },
                    data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                    timeout=20.0,
                )
                updated_rows = json.loads(raw.decode("utf-8") or "[]")
                invalidated += len(updated_rows) if isinstance(updated_rows, list) else 0
        except Exception as exc:
            print(f"[WARN] course_ai_tips stale invalidation skipped (non-fatal): {exc}", file=sys.stderr)
    return invalidated


def upsert_lightweight_courses_retry(
    rows: List[Dict[str, Any]],
    batch_size: int = 200,
    *,
    stale_lookup_fn: Optional[Callable[[str, str, List[str]], List[Dict[str, Any]]]] = None,
    stale_patch_fn: Optional[Callable[[List[str], Dict[str, Any]], int]] = None,
    invalidate_stale_tips: bool = True,
) -> int:
    global _RESOLVED_COURSES_ON_CONFLICT, _LAST_UPSERT_STALE_INVALIDATED
    _LAST_UPSERT_STALE_INVALIDATED = 0
    if not rows:
        return 0
    if stale_lookup_fn is not None and stale_patch_fn is not None:
        base_url, service_key = "https://offline.local", "offline"
    else:
        base_url, service_key = _supabase_env()
    candidates = (
        (_RESOLVED_COURSES_ON_CONFLICT,)
        if _RESOLVED_COURSES_ON_CONFLICT
        else _COURSES_CONFLICT_CANDIDATES
    )
    # Compare source hashes before removing them from the database payload.
    changed_ids_by_batch: Dict[int, List[str]] = {}
    if invalidate_stale_tips:
        for idx in range(0, len(rows), batch_size):
            source_batch = rows[idx : idx + batch_size]
            changed_ids_by_batch[idx] = find_hash_changed_course_ids(
                source_batch, base_url, service_key, lookup_fn=stale_lookup_fn
            )
    sanitized_rows = [_sanitize_db_course_fields(r) for r in rows]
    total = 0

    for idx in range(0, len(sanitized_rows), batch_size):
        raw_batch = sanitized_rows[idx : idx + batch_size]
        changed_ids = changed_ids_by_batch.get(idx, [])
        sent = False
        last_exc: Optional[Exception] = None
        for oc in candidates:
            batch = _dedupe_rows_for_conflict(raw_batch, oc)
            endpoint = f"{base_url}/rest/v1/courses?on_conflict={oc}"
            try:
                status, _, _ = supabase_request_with_retry(
                    "POST",
                    endpoint,
                    headers={
                        "apikey": service_key,
                        "Authorization": f"Bearer {service_key}",
                        "Content-Type": "application/json",
                        "Prefer": "resolution=merge-duplicates,return=minimal",
                    },
                    data=json.dumps(batch, ensure_ascii=False).encode("utf-8"),
                    timeout=60.0,
                )
                if status not in (200, 201, 204):
                    raise RuntimeError(f"DB upsert failed ({status})")
                _RESOLVED_COURSES_ON_CONFLICT = oc
                total += len(batch)
                sent = True
                break
            except urllib.error.HTTPError as exc:
                last_exc = exc
                if exc.code == 400 and "42P10" in str(exc):
                    continue
                raise
        if not sent and last_exc is not None:
            raise last_exc

        if sent and changed_ids:
            stale_n = invalidate_stale_course_ai_tips(
                changed_ids,
                base_url,
                service_key,
                patch_fn=stale_patch_fn,
            )
            _LAST_UPSERT_STALE_INVALIDATED += stale_n
            if stale_n > 0:
                print(f"  [STALE_AI_TIPS] Invalidated {stale_n} cached course_ai_tips after syllabus update.", flush=True)
    return total


def _extract_tags_safe(c: Dict[str, Any]) -> Dict[str, Any]:
    try:
        import komanavi_rakutan_tagger as rt

        return rt.extract_v10_tags_jp(
            str(c.get("raw_syllabus_text", "") or ""),
            str(c.get("eval_breakdown", "") or ""),
            str(c.get("exam_info", "") or ""),
            str(c.get("attendance_policy", "") or ""),
        )
    except Exception:
        return {}


def sync_courses_storage_then_db(
    univ_id: str,
    year: str,
    courses: List[Dict[str, Any]],
    existing_hashes: Optional[Dict[str, str]] = None,
    bundle_size: int = DEFAULT_CHUNK_FLUSH_SIZE,
    dry_run: bool = False,
    upload_fn: Optional[Callable[[str, bytes], None]] = None,
    upsert_fn: Optional[Callable[[List[Dict[str, Any]]], int]] = None,
    chunk_size: int = DEFAULT_CHUNK_FLUSH_SIZE,
) -> Dict[str, Any]:
    """
    1. Sanitizes PII (emails/phones) on all courses.
    2. Computes `syllabus_hash` and skips unchanged courses (identical `syllabus_hash` -> NO UPDATE!).
    3. Commits in incremental chunks of up to `chunk_size` (default 100) courses:
       builds deterministic `{year}/{univ_id}/{slice_hash}.json.gz`, uploads Storage FIRST,
       and immediately upserts those lightweight DB rows (`raw_syllabus_text=None`) so partial
       runs interrupted mid-crawl never lose previously flushed chunks.
    """
    sanitized = [sanitize_course_pii(c) for c in courses if str(c.get("course_code", "")).strip()]

    if existing_hashes is None:
        existing_hashes = {} if dry_run else fetch_existing_hashes_retry(univ_id, year)

    to_sync: List[Dict[str, Any]] = []
    skipped_unchanged = 0
    for c in sanitized:
        code = str(c["course_code"]).strip()
        h = compute_course_hash(c)
        c["_computed_hash"] = h
        if existing_hashes.get(code) == h:
            skipped_unchanged += 1
            continue
        to_sync.append(c)

    if not to_sync:
        return {
            "synced": 0,
            "skipped_unchanged": skipped_unchanged,
            "bundles": 0,
            "storage_paths": [],
            "chunks_committed": 0,
        }

    eff_chunk = max(1, min(int(chunk_size or DEFAULT_CHUNK_FLUSH_SIZE), int(bundle_size or DEFAULT_CHUNK_FLUSH_SIZE)))
    uploader = upload_fn or upload_storage_bundle_retry
    upserter = upsert_fn or upsert_lightweight_courses_retry

    total_synced = 0
    total_bundles = 0
    all_paths: List[str] = []
    chunks_committed = 0
    stale_tips_invalidated = 0

    for offset in range(0, len(to_sync), eff_chunk):
        chunk_items = to_sync[offset : offset + eff_chunk]
        bundles, code_to_path = build_deterministic_bundles(
            chunk_items, univ_id=univ_id, year=year, bundle_size=eff_chunk
        )

        db_rows: List[Dict[str, Any]] = []
        for c in chunk_items:
            code = str(c["course_code"]).strip()
            tags = c.get("structured_tags")
            if not isinstance(tags, dict) or not tags:
                tags = _extract_tags_safe(c)
            db_rows.append(
                {
                    "university_id": resolve_db_university_id(univ_id),
                    "academic_year": str(year),
                    "semester": c.get("semester") or "春学期",
                    "course_code": code,
                    "title": str(c.get("title") or "未定")[:200],
                    "faculty_name": c.get("faculty_name"),
                    "campus_name": c.get("campus_name"),
                    "professor_name": c.get("professor_name"),
                    "day": c.get("day"),
                    "period": c.get("period"),
                    "room": c.get("room") or "公開シラバス準拠",
                    "credits": c.get("credits", 2.0),
                    "category": c.get("category"),
                    "eval_breakdown": {},
                    "exam_info": None,
                    "attendance_policy": None,
                    "syllabus_url": c.get("syllabus_url"),
                    "raw_syllabus_text": None,  # Layer 1 strictly NULL; full text lives in gzipped Storage
                    "syllabus_storage_path": None,
                    "syllabus_hash": None,
                    "structured_tags": tags,
                }
            )

        if not dry_run:
            # STRICT ORDER PER CHUNK: Storage upload MUST succeed before DB upsert!
            for storage_path, gz_bytes, _ in bundles:
                uploader(storage_path, gz_bytes)
            upserter(db_rows)
            if upsert_fn is None:
                stale_tips_invalidated += int(_LAST_UPSERT_STALE_INVALIDATED)

        total_synced += len(db_rows)
        total_bundles += len(bundles)
        all_paths.extend(b[0] for b in bundles)
        chunks_committed += 1

    return {
        "synced": total_synced,
        "skipped_unchanged": skipped_unchanged,
        "bundles": total_bundles,
        "storage_paths": all_paths,
        "chunks_committed": chunks_committed,
        "stale_tips_invalidated": stale_tips_invalidated,
    }


_ACTIVE_FLUSHER_LOCAL = threading.local()


class IncrementalChunkFlusher:
    """Thread-safe 100-course buffer that uploads Storage bundles + upserts DB mid-crawl."""

    def __init__(
        self,
        *,
        univ_id: str,
        year: str,
        existing_hashes: Optional[Dict[str, str]] = None,
        existing_codes: Optional[Set[str]] = None,
        chunk_size: int = DEFAULT_CHUNK_FLUSH_SIZE,
        dry_run: bool = False,
        normalize_fn: Optional[Callable[[List[Dict[str, Any]]], List[Dict[str, Any]]]] = None,
        upload_fn: Optional[Callable[[str, bytes], None]] = None,
        upsert_fn: Optional[Callable[[List[Dict[str, Any]]], int]] = None,
    ) -> None:
        self.univ_id = univ_id
        self.year = str(year)
        self.existing_hashes: Dict[str, str] = dict(existing_hashes or {})
        self.existing_codes: Set[str] = set(existing_codes or ())
        self.chunk_size = max(1, int(chunk_size or DEFAULT_CHUNK_FLUSH_SIZE))
        self.dry_run = dry_run
        self.normalize_fn = normalize_fn
        self.upload_fn = upload_fn
        self.upsert_fn = upsert_fn
        self._lock = threading.Lock()
        self._buffer: Dict[str, Dict[str, Any]] = {}
        self.flushed_codes: Set[str] = set()
        self.total_synced: int = 0
        self.total_skipped_unchanged: int = 0
        self.chunks_flushed: int = 0

    def add(self, course: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Buffer an enriched course and immediately flush once `chunk_size` items collect."""
        code = str(course.get("course_code") or "").strip()
        if not code:
            return None
        with self._lock:
            if code in self.flushed_codes or code in self.existing_codes:
                return None
            self._buffer[code] = dict(course)
            if len(self._buffer) < self.chunk_size:
                return None
            batch = list(self._buffer.values())
            self._buffer.clear()
            return self._commit_batch_locked(batch)

    def flush(self, extra_courses: Optional[Sequence[Dict[str, Any]]] = None) -> Dict[str, Any]:
        """Flush all remaining buffered courses plus any unsynced tail from `extra_courses`."""
        with self._lock:
            pending: Dict[str, Dict[str, Any]] = dict(self._buffer)
            self._buffer.clear()
            for raw in extra_courses or ():
                code = str(raw.get("course_code") or "").strip()
                if not code or code in self.flushed_codes or code in self.existing_codes:
                    continue
                if code not in pending:
                    pending[code] = dict(raw)
            if not pending:
                return {"synced": 0, "skipped_unchanged": 0, "chunks_committed": 0}
            return self._commit_batch_locked(list(pending.values()))

    def _commit_batch_locked(self, batch: List[Dict[str, Any]]) -> Dict[str, Any]:
        prepared = self.normalize_fn(batch) if self.normalize_fn else [dict(c) for c in batch]
        prepared = [
            c
            for c in prepared
            if str(c.get("course_code") or "").strip()
            and str(c["course_code"]).strip() not in self.flushed_codes
            and str(c["course_code"]).strip() not in self.existing_codes
        ]
        if not prepared:
            return {"synced": 0, "skipped_unchanged": 0, "chunks_committed": 0}
        res = sync_courses_storage_then_db(
            univ_id=self.univ_id,
            year=self.year,
            courses=prepared,
            existing_hashes=self.existing_hashes,
            bundle_size=self.chunk_size,
            chunk_size=self.chunk_size,
            dry_run=self.dry_run,
            upload_fn=self.upload_fn,
            upsert_fn=self.upsert_fn,
        )
        for c in prepared:
            code = str(c["course_code"]).strip()
            self.flushed_codes.add(code)
            self.existing_codes.add(code)
            if "_computed_hash" in c:
                self.existing_hashes[code] = c["_computed_hash"]
        self.total_synced += int(res.get("synced") or 0)
        self.total_skipped_unchanged += int(res.get("skipped_unchanged") or 0)
        self.chunks_flushed += int(res.get("chunks_committed") or 0)
        if not self.dry_run and res.get("synced"):
            print(
                f"  [CHUNK_FLUSH] {self.univ_id}: +{res['synced']} courses synced "
                f"(total_synced={self.total_synced}, chunks={self.chunks_flushed})",
                flush=True,
            )
        return res


def set_active_chunk_flusher(flusher: Optional[IncrementalChunkFlusher]) -> None:
    """Bind an `IncrementalChunkFlusher` to the current thread."""
    _ACTIVE_FLUSHER_LOCAL.flusher = flusher


def get_active_chunk_flusher() -> Optional[IncrementalChunkFlusher]:
    """Return the active `IncrementalChunkFlusher` on this thread, if any."""
    return getattr(_ACTIVE_FLUSHER_LOCAL, "flusher", None)


def push_course_to_active_flusher(course: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Forward a newly enriched course to the active flusher if one is registered."""
    flusher = get_active_chunk_flusher()
    if flusher is None or flusher.dry_run:
        return None
    txt_len = len(str(course.get("raw_syllabus_text") or "").strip())
    if flusher.univ_id.lower() not in QUALITY_GATE_EXEMPT_UNIVS and txt_len < 150:
        return None
    return flusher.add(course)


# ---------------------------------------------------------------------------
# 7. CrawlResult & Zero-Course / Quality-Gate Finalizer
# ---------------------------------------------------------------------------
@dataclass
class CrawlResult:
    univ_id: str
    year: str
    engine: str
    status: str  # "ok" | "failed"
    courses: List[Dict[str, Any]] = field(default_factory=list)
    http_status: Optional[int] = None
    final_url: str = ""
    body_snippet: str = ""
    avg_detail_chars: int = 0
    error_summary: str = ""
    elapsed_sec: float = 0.0
    pages_crawled: int = 0
    stop_reason: Optional[str] = None
    min_avg_detail_chars: Optional[int] = None
    failed_dom_html: str = ""
    failed_dom_path: Optional[str] = None
    failure_report: Optional[Dict[str, Any]] = None
    completeness: Optional[Dict[str, Any]] = None


def finalize_crawl_result(
    result: CrawlResult,
    grade: str = "B",
    dry_run: bool = False,
    retry_ps1_path: str = RETRY_QUEUE_PS1_PATH,
    retry_json_path: str = RETRY_QUEUE_JSON_PATH,
    failed_dom_dir: str = FAILED_DOM_DIR,
    listing_guard: Optional[FailureGuard] = None,
    quality_courses: Optional[List[Dict[str, Any]]] = None,
    write_retry_queue: bool = True,
) -> CrawlResult:
    """
    Enforces:
      - 0 courses NEVER returns `status: ok` -> prints status_code, final url, first 500 chars of body,
        saves <=20KB DOM snapshot (`data/failed_dom/<univ_id>.html`), logs `failed`, and queues retry.
      - Quality gate: avg detail chars < min_avg_detail_chars (default 500, except keio/tokai) -> failed.
    """
    if listing_guard is not None:
        codes = {str(c["course_code"]) for c in result.courses if c.get("course_code")}
        details = {str(c["course_code"]) for c in result.courses if c.get("course_code")
                   and len(str(c.get("raw_syllabus_text") or "")) >= 500}
        coverage = CompletenessOracle().evaluate(
            result.univ_id, result.year, grade, discovered=len(codes), crawled=len(codes),
            detail_completed=len(details), site_reported_total=listing_guard.site_reported_total,
            timed_out=listing_guard.last_category == PARTIAL_TIME_BUDGET,
            bounded_sample=dry_run,
        )
        result.completeness = coverage.to_summary()
        if coverage.failure_categories and result.status == "ok":
            evidence = listing_guard.list_evidence
            try:
                result.error_summary = listing_guard.record_failure(
                    url=str(evidence.get("url") or result.final_url), method=str(evidence.get("method") or "GET"),
                    raw_html=str(evidence.get("raw_html") or result.failed_dom_html),
                    http_status=result.http_status, parameters=evidence.get("parameters"),
                    failure_category=coverage.failure_categories[0],
                )
            except CircuitBreakerTripped as exc:
                result.error_summary = exc.category
            result.status = "failed"
            result.failure_report = listing_guard.to_diagnostic_entry()
            result.failed_dom_path = result.failure_report.get("failed_dom_path")

    passed, avg_chars, gate_reason = evaluate_quality_gate(
        result.univ_id,
        result.courses if quality_courses is None else quality_courses,
        min_avg_chars=result.min_avg_detail_chars,
    )
    result.avg_detail_chars = avg_chars

    if not passed or result.status == "failed":
        result.status = "failed"
        result.error_summary = mask_sensitive_text(result.error_summary or gate_reason)
        snippet = mask_sensitive_text(mask_personal_contacts((result.body_snippet or "")[:500]))
        result.body_snippet = snippet
        dom_source = result.failed_dom_html or result.body_snippet or result.error_summary
        if result.failed_dom_path:
            saved_dom = result.failed_dom_path
        elif dry_run:
            saved_dom = None
        else:
            saved_dom = save_failed_dom_snapshot(result.univ_id, dom_source, failed_dom_dir=failed_dom_dir)
        result.failed_dom_path = saved_dom
        print(
            f"[FAILED] univ={result.univ_id} engine={result.engine} reason={result.error_summary} "
            f"courses={len(result.courses)} avg_chars={avg_chars} "
            f"status_code={result.http_status} final_url={sanitize_url_for_log(result.final_url)}\n"
            f"  body[:500]={snippet!r}"
        )
        log_crawl_health(
            univ_id=result.univ_id,
            year=result.year,
            status="failed",
            engine=result.engine,
            crawled_count=len(result.courses),
            avg_detail_chars=avg_chars,
            http_status=result.http_status,
            final_url=result.final_url,
            error_summary=result.error_summary,
            body_snippet=snippet,
            elapsed_sec=result.elapsed_sec,
            dry_run=dry_run,
        )
        if write_retry_queue:
            register_retry_queue(
                univ_id=result.univ_id,
                year=result.year,
                reason=result.error_summary,
                grade=grade,
                ps1_path=retry_ps1_path,
                json_path=retry_json_path,
                crawled=len(result.courses),
                synced=0,
                avg_detail_chars=avg_chars,
                http_status=result.http_status,
                failed_dom_path=saved_dom,
            )
    else:
        result.status = "ok"
        if not dry_run:
            clear_retry_queue_entry(
                result.univ_id,
                year=result.year,
                ps1_path=retry_ps1_path,
                json_path=retry_json_path,
            )
        log_crawl_health(
            univ_id=result.univ_id,
            year=result.year,
            status="ok",
            engine=result.engine,
            crawled_count=len(result.courses),
            avg_detail_chars=avg_chars,
            http_status=result.http_status,
            final_url=result.final_url,
            elapsed_sec=result.elapsed_sec,
            dry_run=dry_run,
        )

    return result


def resolve_jp_proxy_url() -> Optional[str]:
    """Return configured Japan HTTP/SOCKS proxy URL when `JP_PROXY_URL` (or `KOMANAVI_JP_PROXY_URL`) is set."""
    for k in ("JP_PROXY_URL", "KOMANAVI_JP_PROXY_URL"):
        val = (os.environ.get(k) or "").strip()
        if val:
            return val
    return None


def resolve_playwright_proxy(proxy_url: Optional[str] = None) -> Optional[Dict[str, str]]:
    """Convert `http(s)://[user:pass@]host:port` into Playwright `proxy={...}` dict."""
    raw = (proxy_url or resolve_jp_proxy_url() or "").strip()
    if not raw:
        return None
    parsed = urllib.parse.urlparse(raw)
    if not parsed.scheme or not parsed.hostname:
        return {"server": raw}
    port_part = f":{parsed.port}" if parsed.port else ""
    cfg: Dict[str, str] = {"server": f"{parsed.scheme}://{parsed.hostname}{port_part}"}
    if parsed.username:
        cfg["username"] = urllib.parse.unquote(parsed.username)
    if parsed.password:
        cfg["password"] = urllib.parse.unquote(parsed.password)
    return cfg


def launch_chromium_safe(
    playwright_obj: Any,
    *,
    headless: bool = True,
    extra_args: Optional[Sequence[str]] = None,
) -> Any:
    """
    Launch Chromium safely across Windows Desktop, Ubuntu CI containers, and optional `JP_PROXY_URL`.
    Forces `headless=True` on headless Linux/CI where `DISPLAY` is absent so `headless=False` crawlers never crash.
    """
    eff_headless = bool(headless)
    if not eff_headless and sys.platform != "win32" and not (os.environ.get("DISPLAY") or "").strip():
        eff_headless = True
    args_list: List[str] = ["--disable-http2"]
    if sys.platform != "win32":
        args_list.extend(["--no-sandbox", "--disable-dev-shm-usage"])
    if extra_args:
        for a in extra_args:
            if a not in args_list:
                args_list.append(a)
    launch_kw: Dict[str, Any] = {"headless": eff_headless, "args": args_list}
    px = resolve_playwright_proxy()
    if px:
        launch_kw["proxy"] = px
    return playwright_obj.chromium.launch(**launch_kw)


def is_blocked_proxy_asset_url(url: str) -> bool:
    """Return True if URL path targets an image, font, or stylesheet extension."""
    try:
        path = urllib.parse.urlparse(str(url or "").strip()).path.lower()
    except Exception:
        return False
    return bool(path) and path.endswith(PROXY_BLOCKED_EXTENSIONS)


def should_abort_playwright_request(req: Any, *, proxy_active: Optional[bool] = None) -> bool:
    """
    Decide whether Playwright should abort a request via `route.abort()`.
    When `JP_PROXY_URL` is active, aggressively blocks stylesheets, images, fonts,
    and `.png/.jpg/.jpeg/.gif/.webp/.woff/.woff2/.css` URLs to minimize paid proxy bandwidth.
    """
    if req.is_navigation_request() and not is_allowed_academic_url(req.url):
        return True
    is_proxy = bool(resolve_jp_proxy_url()) if proxy_active is None else bool(proxy_active)
    blocked_types = PROXY_BLOCKED_RESOURCE_TYPES if is_proxy else BASE_BLOCKED_RESOURCE_TYPES
    if getattr(req, "resource_type", "") in blocked_types:
        return True
    if is_proxy and is_blocked_proxy_asset_url(getattr(req, "url", "")):
        return True
    return False


def install_playwright_route_guard(context: Any, *, proxy_active: Optional[bool] = None) -> None:
    """Install SSRF + bandwidth-saving route interceptor on a Playwright BrowserContext."""

    def _route_guard(route: Any) -> None:
        req = route.request
        if req.is_navigation_request() and not is_allowed_academic_url(req.url):
            route.abort("blockedbyclient")
            return
        if should_abort_playwright_request(req, proxy_active=proxy_active):
            route.abort()
            return
        route.continue_()

    context.route("**/*", _route_guard)


# ---------------------------------------------------------------------------
# 8. Pattern 1: SessionHttpEngine (Session-Preserving HTTP + SSRF Guard)
# ---------------------------------------------------------------------------
def _build_academic_tls_adapter() -> Any:
    """Build a verified HTTPSAdapter supporting SECLEVEL=1 + legacy renegotiation + Keep-Alive pool."""
    if _RequestsHTTPAdapter is None:
        return None

    class _AcademicTlsAdapter(_RequestsHTTPAdapter):
        def init_poolmanager(self, *args: Any, **kwargs: Any) -> Any:
            ctx = ssl.create_default_context()
            try:
                ctx.set_ciphers("DEFAULT:@SECLEVEL=1")
            except ssl.SSLError:
                pass
            ctx.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0x4)
            kwargs["ssl_context"] = ctx
            return super().init_poolmanager(*args, **kwargs)

    return _AcademicTlsAdapter(pool_connections=12, pool_maxsize=12)


class SessionHttpEngine:
    """
    Pattern 1: Cookie/session-preserving HTTP engine with:
      - Strict SSRF protection on initial URL and EVERY redirect hop
      - Automatic CP932/Shift_JIS/EUC-JP/UTF-8 decoding + Japanese ratio check
      - Page-size maximization, 5,000p hard cap, 2x duplicate code termination, 90m timeout
    """

    engine_name = "session_http"

    def __init__(
        self,
        delay_sec: float = 1.0,
        timeout_sec: float = DEFAULT_TIMEOUT_SEC,
        request_timeout: float = 25.0,
        extra_allowed_domains: Optional[Iterable[str]] = None,
        max_redirects: int = 5,
        user_agent: Optional[str] = None,
    ):
        self.delay_sec = max(0.0, float(delay_sec))
        self.timeout_sec = timeout_sec
        self.request_timeout = request_timeout
        self.extra_allowed_domains = set(extra_allowed_domains or [])
        self.max_redirects = max_redirects
        self.user_agent = user_agent or USER_AGENT
        self.session = requests.Session() if requests is not None else None
        if self.session is not None:
            tls_adapter = _build_academic_tls_adapter()
            if tls_adapter is not None:
                self.session.mount("https://", tls_adapter)
            self.session.headers.update({"User-Agent": self.user_agent, "Accept-Language": "ja,en;q=0.5"})
            jp_px = resolve_jp_proxy_url()
            if jp_px:
                self.session.proxies.update({"http": jp_px, "https": jp_px})

    def fork(self, *, copy_cookies: bool = True) -> "SessionHttpEngine":
        """Use an independent requests session for one detail worker."""
        worker = SessionHttpEngine(
            timeout_sec=self.timeout_sec, request_timeout=self.request_timeout,
            delay_sec=self.delay_sec, extra_allowed_domains=self.extra_allowed_domains,
            max_redirects=self.max_redirects, user_agent=self.user_agent,
        )
        if self.session is not None and worker.session is not None:
            worker.session.headers.update(self.session.headers)
            if copy_cookies:
                worker.session.cookies.update(self.session.cookies)
            worker.session.proxies.update(self.session.proxies)
        return worker

    def fetch(
        self,
        url: str,
        method: str = "GET",
        params: Optional[Dict[str, Any]] = None,
        data: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, str]] = None,
        deadline: Optional[CrawlDeadline] = None,
        list_total_is_global: Optional[bool] = None,
    ) -> Tuple[int, str, str, str]:
        """
        SSRF-safe HTTP request with manual redirect validation.
        Returns (status_code, final_url, decoded_html, detected_encoding).
        """
        if self.session is None:
            raise RuntimeError("The `requests` library is required for SessionHttpEngine.")

        current_url = url
        current_method = method.upper()
        current_data = data
        current_params = params

        for hop in range(self.max_redirects + 1):
            if deadline:
                deadline.check(f"http_fetch:{current_url}")
            if not is_allowed_academic_url(current_url, self.extra_allowed_domains):
                raise SSRFBlockedError(f"Blocked disallowed URL/redirect target: {current_url}")

            resp = None
            last_req_exc: Optional[Exception] = None
            req_timeout = (
                (min(10.0, float(self.request_timeout)), float(self.request_timeout))
                if isinstance(self.request_timeout, (int, float))
                else self.request_timeout
            )
            for req_try in range(3):
                try:
                    resp = self.session.request(
                        method=current_method,
                        url=current_url,
                        params=current_params if hop == 0 else None,
                        data=current_data if hop == 0 else None,
                        headers=headers,
                        timeout=req_timeout,
                        allow_redirects=False,
                    )
                    break
                except (ConnectionResetError, BrokenPipeError, TimeoutError, OSError) as exc:
                    last_req_exc = exc
                    if req_try < 2:
                        time.sleep(1.5 * (2**req_try))
                        continue
                    raise
                except Exception as exc:
                    # Retry transient `requests` ConnectionError/Timeout/ChunkedEncodingError (e.g. WinError 10054)
                    if req_try < 2 and is_transient_crawl_error(exc):
                        last_req_exc = exc
                        time.sleep(1.5 * (2**req_try))
                        continue
                    raise
            if resp is None and last_req_exc is not None:
                raise last_req_exc

            if (
                resp is not None
                and resp.status_code == 403
                and str(self.session.headers.get("User-Agent") or "") == USER_AGENT
                and not (headers and "User-Agent" in headers)
            ):
                retry_hdrs = dict(headers or {})
                retry_hdrs["User-Agent"] = BROWSER_USER_AGENT
                retry_hdrs.setdefault("Referer", current_url)
                try:
                    retry_resp = self.session.request(
                        method=current_method,
                        url=current_url,
                        params=current_params if hop == 0 else None,
                        data=current_data if hop == 0 else None,
                        headers=retry_hdrs,
                        timeout=req_timeout,
                        allow_redirects=False,
                    )
                    if retry_resp.status_code != 403:
                        self.user_agent = BROWSER_USER_AGENT
                        self.session.headers["User-Agent"] = BROWSER_USER_AGENT
                    resp = retry_resp
                except Exception:
                    pass

            if resp.status_code in (301, 302, 303, 307, 308) and resp.headers.get("Location"):
                next_url = urllib.parse.urljoin(current_url, resp.headers["Location"].strip())
                if not is_allowed_academic_url(next_url, self.extra_allowed_domains):
                    raise SSRFBlockedError(f"Blocked SSRF redirect {current_url} -> {next_url}")
                current_url = next_url
                if resp.status_code in (301, 302, 303):
                    current_method = "GET"
                    current_data = None
                continue

            header_cs = None
            ct = resp.headers.get("Content-Type", "")
            m = re.search(r"charset=([^\s;]+)", ct, re.IGNORECASE)
            if m:
                header_cs = m.group(1)

            decoded, enc = decode_jp_bytes(resp.content, header_charset=header_cs)
            guard = get_active_failure_guard()
            if guard is not None and list_total_is_global is not None and resp.status_code == 200:
                guard.observe_list_page(decoded, resp.url, method=method, params={**(params or {}), **(data or {})},
                                        global_total=list_total_is_global)
            return resp.status_code, current_url, decoded, enc

        raise RuntimeError(f"Exceeded max redirects ({self.max_redirects}) for {url}")

    def crawl_paginated(
        self,
        univ_id: str,
        year: str,
        start_url: str,
        parse_page_fn: Callable[[str, str], Tuple[List[Dict[str, Any]], Optional[str]]],
        max_pages: int = 0,
        grade: str = "A",
        dry_run: bool = False,
        failure_guard: Optional[FailureGuard] = None,
    ) -> CrawlResult:
        """
        Walk pages starting at `start_url` using `parse_page_fn(html, current_url) -> (courses, next_url)`.
        """
        deadline = CrawlDeadline(self.timeout_sec)
        guard = PaginationGuard(max_pages=max_pages)
        fg = failure_guard or get_active_failure_guard() or FailureGuard(target_id=univ_id, step="LIST")
        all_courses: Dict[str, Dict[str, Any]] = {}
        current_url: Optional[str] = start_url
        last_status: Optional[int] = None
        last_url = start_url
        last_body = ""
        cb_tripped: Optional[CircuitBreakerTripped] = None

        try:
            while current_url:
                deadline.check(f"{univ_id}:page_{guard.pages_seen + 1}")
                req_t0 = time.monotonic()
                status, final_url, html, _ = self.fetch(current_url, deadline=deadline)
                elapsed_ms = (time.monotonic() - req_t0) * 1000.0
                last_status, last_url, last_body = status, final_url, html
                if status >= 400:
                    fg.record_failure(
                        url=current_url,
                        http_status=status,
                        final_url=final_url,
                        body_excerpt=html,
                        raw_html=html,
                        elapsed_ms=elapsed_ms,
                    )
                    break

                if guard.pages_seen == 0:
                    fg.observe_list_page(html, final_url)
                page_courses, next_url = parse_page_fn(html, final_url)
                codes = [str(c.get("course_code", "")).strip() for c in page_courses if str(c.get("course_code", "")).strip()]

                if not codes and guard.pages_seen == 0:
                    fg.record_failure(
                        url=current_url,
                        http_status=status,
                        final_url=final_url,
                        body_excerpt=html,
                        raw_html=html,
                        elapsed_ms=elapsed_ms,
                        empty_parse=True,
                    )
                elif codes:
                    fg.record_success()

                if not guard.should_continue(codes):
                    break

                for c in page_courses:
                    code = str(c.get("course_code", "")).strip()
                    if code:
                        all_courses[code] = sanitize_course_pii(c)

                if not next_url:
                    break
                next_abs = urllib.parse.urljoin(final_url, next_url)
                if not is_allowed_academic_url(next_abs, self.extra_allowed_domains):
                    raise SSRFBlockedError(f"Blocked pagination link outside allowed domain: {next_abs}")
                current_url = next_abs
                if self.delay_sec > 0:
                    time.sleep(self.delay_sec)
        except CircuitBreakerTripped as cb:
            cb_tripped = cb
        except Exception as err:
            try:
                fg.record_failure(
                    url=current_url or last_url,
                    http_status=last_status,
                    final_url=last_url,
                    body_excerpt=last_body,
                    raw_html=last_body,
                    exception=err,
                )
            except CircuitBreakerTripped as cb:
                cb_tripped = cb
            rep = cb_tripped.report if cb_tripped else fg.to_diagnostic_entry()
            res = CrawlResult(
                univ_id=univ_id,
                year=year,
                engine=self.engine_name,
                status="failed",
                courses=list(all_courses.values()),
                http_status=last_status,
                final_url=last_url,
                body_snippet=last_body[:500],
                error_summary=str(cb_tripped or err),
                elapsed_sec=deadline.elapsed_sec,
                pages_crawled=guard.pages_seen,
                stop_reason="CIRCUIT_BREAKER_TRIPPED" if cb_tripped else guard.stop_reason,
                failed_dom_path=rep.get("failed_dom_path"),
                failure_report=rep,
            )
            return finalize_crawl_result(res, grade=grade, dry_run=dry_run, listing_guard=fg)

        if cb_tripped is not None:
            rep = cb_tripped.report
            res = CrawlResult(
                univ_id=univ_id,
                year=year,
                engine=self.engine_name,
                status="failed",
                courses=list(all_courses.values()),
                http_status=last_status,
                final_url=last_url,
                body_snippet=last_body[:500],
                error_summary=str(cb_tripped),
                elapsed_sec=deadline.elapsed_sec,
                pages_crawled=guard.pages_seen,
                stop_reason="CIRCUIT_BREAKER_TRIPPED",
                failed_dom_path=rep.get("failed_dom_path"),
                failure_report=rep,
            )
            return finalize_crawl_result(res, grade=grade, dry_run=dry_run, listing_guard=fg)

        res = CrawlResult(
            univ_id=univ_id,
            year=year,
            engine=self.engine_name,
            status="ok",
            courses=list(all_courses.values()),
            http_status=last_status,
            final_url=last_url,
            body_snippet=last_body[:500],
            elapsed_sec=deadline.elapsed_sec,
            pages_crawled=guard.pages_seen,
            stop_reason=guard.stop_reason,
            failure_report=fg.to_diagnostic_entry() if fg.failed > 0 else None,
        )
        return finalize_crawl_result(res, grade=grade, dry_run=dry_run, listing_guard=fg)


# ---------------------------------------------------------------------------
# 9. Pattern 2: CampusSquareEngine (CampusSquare `slbssrch.do` / `campussquare.do`)
# ---------------------------------------------------------------------------
class CampusSquareEngine(SessionHttpEngine):
    """
    Pattern 2: Japanese CampusSquare / Campusmate syllabus search engine:
      - Bootstraps session cookie & hidden form fields (e.g. `_flowExecutionKey`, `nendo`, tokens)
      - Maximizes `displayCount` / `r_num` select option
      - Submits search form and iterates pages until last page / 2x duplicate guard
    """

    engine_name = "campussquare"

    @staticmethod
    def extract_form_payload(html: str, year: str, extra_fields: Optional[Dict[str, str]] = None) -> Tuple[str, Dict[str, str]]:
        """Extract form action, hidden inputs, academic year field, and maximized display count."""
        if not BeautifulSoup:
            return "", dict(extra_fields or {})
        soup = BeautifulSoup(html, "html.parser")
        form = soup.find("form")
        action = str(form.get("action") or "") if form else ""
        payload: Dict[str, str] = {}

        if form:
            for inp in form.find_all("input"):
                name = (inp.get("name") or "").strip()
                if not name:
                    continue
                itype = (inp.get("type") or "text").lower()
                if itype in ("hidden", "text", "search"):
                    payload[name] = str(inp.get("value") or "")
                elif itype in ("radio", "checkbox") and inp.has_attr("checked"):
                    payload[name] = str(inp.get("value") or "on")

            for sel in form.find_all("select"):
                name = (sel.get("name") or "").strip()
                if not name:
                    continue
                if any(k in name.lower() for k in ("nendo", "year", "fiscal")):
                    for opt in sel.find_all("option"):
                        val = str(opt.get("value") or opt.get_text(strip=True))
                        if str(year) in val:
                            payload[name] = val
                            break

        # Maximize display count dropdown if present
        payload.update(maximize_page_size_params(html))
        if extra_fields:
            payload.update(extra_fields)
        return action, payload

    def crawl_campussquare(
        self,
        univ_id: str,
        year: str,
        entry_url: str,
        parse_page_fn: Callable[[str, str], Tuple[List[Dict[str, Any]], Optional[Dict[str, str]]]],
        search_overrides: Optional[Dict[str, str]] = None,
        max_pages: int = 0,
        grade: str = "B",
        dry_run: bool = False,
        failure_guard: Optional[FailureGuard] = None,
    ) -> CrawlResult:
        """
        1. GET `entry_url` to establish CampusSquare JSESSIONID & hidden fields.
        2. POST search form with maximized page size.
        3. Loop via `parse_page_fn(html, url) -> (courses, next_post_params_or_None)`.
        """
        deadline = CrawlDeadline(self.timeout_sec)
        guard = PaginationGuard(max_pages=max_pages)
        fg = failure_guard or get_active_failure_guard() or FailureGuard(target_id=univ_id, step="LIST")
        all_courses: Dict[str, Dict[str, Any]] = {}
        last_status: Optional[int] = None
        last_url = entry_url
        last_body = ""
        cb_tripped: Optional[CircuitBreakerTripped] = None

        try:
            req_t0 = time.monotonic()
            status, final_url, entry_html, _ = self.fetch(entry_url, method="GET", deadline=deadline)
            last_status, last_url, last_body = status, final_url, entry_html
            if status >= 400:
                fg.record_failure(
                    url=entry_url,
                    http_status=status,
                    final_url=final_url,
                    body_excerpt=entry_html,
                    raw_html=entry_html,
                    elapsed_ms=(time.monotonic() - req_t0) * 1000.0,
                )
            action, form_data = self.extract_form_payload(entry_html, year=year, extra_fields=search_overrides)
            post_url = urllib.parse.urljoin(final_url, action) if action else final_url

            next_payload: Optional[Dict[str, str]] = form_data
            while next_payload is not None:
                deadline.check(f"{univ_id}:cs_page_{guard.pages_seen + 1}")
                step_t0 = time.monotonic()
                status, final_url, html, _ = self.fetch(post_url, method="POST", data=next_payload, deadline=deadline)
                step_ms = (time.monotonic() - step_t0) * 1000.0
                last_status, last_url, last_body = status, final_url, html
                if status >= 400:
                    fg.record_failure(
                        url=post_url,
                        method="POST",
                        http_status=status,
                        final_url=final_url,
                        body_excerpt=html,
                        raw_html=html,
                        elapsed_ms=step_ms,
                    )
                    break

                if guard.pages_seen == 0:
                    fg.observe_list_page(html, final_url, method="POST", params=next_payload)
                page_courses, next_step = parse_page_fn(html, final_url)
                codes = [str(c.get("course_code", "")).strip() for c in page_courses if str(c.get("course_code", "")).strip()]
                if not codes and guard.pages_seen == 0:
                    fg.record_failure(
                        url=post_url,
                        method="POST",
                        http_status=status,
                        final_url=final_url,
                        body_excerpt=html,
                        raw_html=html,
                        elapsed_ms=step_ms,
                        empty_parse=True,
                    )
                elif codes:
                    fg.record_success()

                if not guard.should_continue(codes):
                    break

                for c in page_courses:
                    code = str(c.get("course_code", "")).strip()
                    if code:
                        all_courses[code] = sanitize_course_pii(c)

                if not next_step:
                    break
                _, fresh_hidden = self.extract_form_payload(html, year=year)
                fresh_hidden.update(next_step)
                next_payload = fresh_hidden
                if self.delay_sec > 0:
                    time.sleep(self.delay_sec)
        except CircuitBreakerTripped as cb:
            cb_tripped = cb
        except Exception as err:
            try:
                fg.record_failure(
                    url=last_url,
                    http_status=last_status,
                    final_url=last_url,
                    body_excerpt=last_body,
                    raw_html=last_body,
                    exception=err,
                )
            except CircuitBreakerTripped as cb:
                cb_tripped = cb
            rep = cb_tripped.report if cb_tripped else fg.to_diagnostic_entry()
            res = CrawlResult(
                univ_id=univ_id,
                year=year,
                engine=self.engine_name,
                status="failed",
                courses=list(all_courses.values()),
                http_status=last_status,
                final_url=last_url,
                body_snippet=last_body[:500],
                error_summary=str(cb_tripped or err),
                elapsed_sec=deadline.elapsed_sec,
                pages_crawled=guard.pages_seen,
                stop_reason="CIRCUIT_BREAKER_TRIPPED" if cb_tripped else guard.stop_reason,
                failed_dom_path=rep.get("failed_dom_path"),
                failure_report=rep,
            )
            return finalize_crawl_result(res, grade=grade, dry_run=dry_run, listing_guard=fg)

        if cb_tripped is not None:
            rep = cb_tripped.report
            res = CrawlResult(
                univ_id=univ_id,
                year=year,
                engine=self.engine_name,
                status="failed",
                courses=list(all_courses.values()),
                http_status=last_status,
                final_url=last_url,
                body_snippet=last_body[:500],
                error_summary=str(cb_tripped),
                elapsed_sec=deadline.elapsed_sec,
                pages_crawled=guard.pages_seen,
                stop_reason="CIRCUIT_BREAKER_TRIPPED",
                failed_dom_path=rep.get("failed_dom_path"),
                failure_report=rep,
            )
            return finalize_crawl_result(res, grade=grade, dry_run=dry_run, listing_guard=fg)

        res = CrawlResult(
            univ_id=univ_id,
            year=year,
            engine=self.engine_name,
            status="ok",
            courses=list(all_courses.values()),
            http_status=last_status,
            final_url=last_url,
            body_snippet=last_body[:500],
            elapsed_sec=deadline.elapsed_sec,
            pages_crawled=guard.pages_seen,
            stop_reason=guard.stop_reason,
            failure_report=fg.to_diagnostic_entry() if fg.failed > 0 else None,
        )
        return finalize_crawl_result(res, grade=grade, dry_run=dry_run, listing_guard=fg)


# ---------------------------------------------------------------------------
# 10. Pattern 3: AspNetWebFormsEngine (__VIEWSTATE / __EVENTVALIDATION PostBack)
# ---------------------------------------------------------------------------
class AspNetWebFormsEngine(SessionHttpEngine):
    """
    Pattern 3: ASP.NET WebForms (`SearchMain.aspx` / `sy01000.aspx`) engine:
      - Automatically extracts `__VIEWSTATE`, `__VIEWSTATEGENERATOR`, `__EVENTVALIDATION`, etc.
      - Builds `__doPostBack(eventTarget, eventArgument)` payloads for search & GridView paging.
    """

    engine_name = "aspnet_webforms"

    @staticmethod
    def extract_webforms_state(html: str) -> Dict[str, str]:
        """Extract all hidden ASP.NET WebForms state tokens from HTML."""
        state: Dict[str, str] = {}
        if not BeautifulSoup or not html:
            return state
        soup = BeautifulSoup(html, "html.parser")
        for inp in soup.find_all("input", attrs={"type": re.compile(r"^hidden$", re.I)}):
            name = (inp.get("name") or "").strip()
            if name:
                state[name] = str(inp.get("value") or "")
        return state

    @staticmethod
    def parse_dopostback(href_or_onclick: str) -> Optional[Tuple[str, str]]:
        """Parse `__doPostBack('ctl00$GridView1','Page$2')` -> (eventTarget, eventArgument)."""
        m = re.search(r"__doPostBack\s*\(\s*['\"]([^'\"]+)['\"]\s*,\s*['\"]([^'\"]*)['\"]\s*\)", href_or_onclick or "")
        if not m:
            return None
        return m.group(1), m.group(2)

    def crawl_webforms(
        self,
        univ_id: str,
        year: str,
        entry_url: str,
        parse_page_fn: Callable[[str, str], Tuple[List[Dict[str, Any]], Optional[Tuple[str, str]]]],
        initial_post_fields: Optional[Dict[str, str]] = None,
        max_pages: int = 0,
        grade: str = "B",
        dry_run: bool = False,
        failure_guard: Optional[FailureGuard] = None,
    ) -> CrawlResult:
        """
        1. GET `entry_url` to capture initial `__VIEWSTATE` / `__EVENTVALIDATION`.
        2. POST initial search fields (plus maximized page size dropdown).
        3. Follow `parse_page_fn(html, url) -> (courses, (eventTarget, eventArgument) | None)` postbacks.
        """
        deadline = CrawlDeadline(self.timeout_sec)
        guard = PaginationGuard(max_pages=max_pages)
        fg = failure_guard or get_active_failure_guard() or FailureGuard(target_id=univ_id, step="LIST")
        all_courses: Dict[str, Dict[str, Any]] = {}
        last_status: Optional[int] = None
        last_url = entry_url
        last_body = ""
        cb_tripped: Optional[CircuitBreakerTripped] = None

        try:
            req_t0 = time.monotonic()
            status, final_url, entry_html, _ = self.fetch(entry_url, method="GET", deadline=deadline)
            last_status, last_url, last_body = status, final_url, entry_html
            if status >= 400:
                fg.record_failure(
                    url=entry_url,
                    http_status=status,
                    final_url=final_url,
                    body_excerpt=entry_html,
                    raw_html=entry_html,
                    elapsed_ms=(time.monotonic() - req_t0) * 1000.0,
                )

            payload = self.extract_webforms_state(entry_html)
            payload.update(maximize_page_size_params(entry_html))
            if initial_post_fields:
                payload.update(initial_post_fields)

            post_url = final_url
            while True:
                deadline.check(f"{univ_id}:webforms_page_{guard.pages_seen + 1}")
                step_t0 = time.monotonic()
                status, final_url, html, _ = self.fetch(post_url, method="POST", data=payload, deadline=deadline)
                step_ms = (time.monotonic() - step_t0) * 1000.0
                last_status, last_url, last_body = status, final_url, html
                if status >= 400:
                    fg.record_failure(
                        url=post_url,
                        method="POST",
                        http_status=status,
                        final_url=final_url,
                        body_excerpt=html,
                        raw_html=html,
                        elapsed_ms=step_ms,
                    )
                    break

                if guard.pages_seen == 0:
                    fg.observe_list_page(html, final_url, method="POST", params=payload)
                page_courses, next_postback = parse_page_fn(html, final_url)
                codes = [str(c.get("course_code", "")).strip() for c in page_courses if str(c.get("course_code", "")).strip()]
                if not codes and guard.pages_seen == 0:
                    fg.record_failure(
                        url=post_url,
                        method="POST",
                        http_status=status,
                        final_url=final_url,
                        body_excerpt=html,
                        raw_html=html,
                        elapsed_ms=step_ms,
                        empty_parse=True,
                    )
                elif codes:
                    fg.record_success()

                if not guard.should_continue(codes):
                    break

                for c in page_courses:
                    code = str(c.get("course_code", "")).strip()
                    if code:
                        all_courses[code] = sanitize_course_pii(c)

                if not next_postback:
                    break

                target, arg = next_postback
                payload = self.extract_webforms_state(html)
                payload["__EVENTTARGET"] = target
                payload["__EVENTARGUMENT"] = arg
                post_url = final_url
                if self.delay_sec > 0:
                    time.sleep(self.delay_sec)
        except CircuitBreakerTripped as cb:
            cb_tripped = cb
        except Exception as err:
            try:
                fg.record_failure(
                    url=last_url,
                    http_status=last_status,
                    final_url=last_url,
                    body_excerpt=last_body,
                    raw_html=last_body,
                    exception=err,
                )
            except CircuitBreakerTripped as cb:
                cb_tripped = cb
            rep = cb_tripped.report if cb_tripped else fg.to_diagnostic_entry()
            res = CrawlResult(
                univ_id=univ_id,
                year=year,
                engine=self.engine_name,
                status="failed",
                courses=list(all_courses.values()),
                http_status=last_status,
                final_url=last_url,
                body_snippet=last_body[:500],
                error_summary=str(cb_tripped or err),
                elapsed_sec=deadline.elapsed_sec,
                pages_crawled=guard.pages_seen,
                stop_reason="CIRCUIT_BREAKER_TRIPPED" if cb_tripped else guard.stop_reason,
                failed_dom_path=rep.get("failed_dom_path"),
                failure_report=rep,
            )
            return finalize_crawl_result(res, grade=grade, dry_run=dry_run, listing_guard=fg)

        if cb_tripped is not None:
            rep = cb_tripped.report
            res = CrawlResult(
                univ_id=univ_id,
                year=year,
                engine=self.engine_name,
                status="failed",
                courses=list(all_courses.values()),
                http_status=last_status,
                final_url=last_url,
                body_snippet=last_body[:500],
                error_summary=str(cb_tripped),
                elapsed_sec=deadline.elapsed_sec,
                pages_crawled=guard.pages_seen,
                stop_reason="CIRCUIT_BREAKER_TRIPPED",
                failed_dom_path=rep.get("failed_dom_path"),
                failure_report=rep,
            )
            return finalize_crawl_result(res, grade=grade, dry_run=dry_run, listing_guard=fg)

        res = CrawlResult(
            univ_id=univ_id,
            year=year,
            engine=self.engine_name,
            status="ok",
            courses=list(all_courses.values()),
            http_status=last_status,
            final_url=last_url,
            body_snippet=last_body[:500],
            elapsed_sec=deadline.elapsed_sec,
            pages_crawled=guard.pages_seen,
            stop_reason=guard.stop_reason,
            failure_report=fg.to_diagnostic_entry() if fg.failed > 0 else None,
        )
        return finalize_crawl_result(res, grade=grade, dry_run=dry_run, listing_guard=fg)


# ---------------------------------------------------------------------------
# 11. Pattern 4: PlaywrightFormEngine (Strict `finally` Cleanup + 90m Timeout)
# ---------------------------------------------------------------------------
class PlaywrightFormEngine:
    """
    Pattern 4: Playwright JS/SPA/Form crawler engine with:
      - Route-level SSRF protection (blocks navigation outside `.ac.jp`/allowlisted domains)
      - Image/font/media blocking for speed & low RAM
      - Automatic page-size `<select>` maximization
      - Strict `try ... finally` browser/context/page teardown (never leaks zombie Chromium processes)
      - 90-minute crawl deadline enforcement
    """

    engine_name = "playwright_form"

    def __init__(
        self,
        delay_sec: float = 1.0,
        timeout_sec: float = DEFAULT_TIMEOUT_SEC,
        nav_timeout_ms: int = 30000,
        headless: bool = True,
        extra_allowed_domains: Optional[Iterable[str]] = None,
    ):
        self.delay_sec = max(0.0, float(delay_sec))
        self.timeout_sec = timeout_sec
        self.nav_timeout_ms = nav_timeout_ms
        self.headless = headless
        self.extra_allowed_domains = set(extra_allowed_domains or [])

    @staticmethod
    def maximize_playwright_page_size(page: Any) -> Optional[str]:
        """Select the largest numeric option in any page-size `<select>` element on the page."""
        try:
            return page.evaluate(
                """() => {
                  const selects = Array.from(document.querySelectorAll('select'));
                  for (const sel of selects) {
                    const key = ((sel.name || '') + ' ' + (sel.id || '')).toLowerCase();
                    const opts = Array.from(sel.options).map(o => {
                      const m = (o.value || '').match(/^(\\d{2,4})$/) || (o.text || '').match(/(\\d{2,4})\\s*件/);
                      return m ? { num: parseInt(m[1], 10), val: o.value } : null;
                    }).filter(Boolean).filter(x => x.num >= 20 && x.num <= 5000);
                    if (opts.length >= 2 || /count|limit|rows|size|disp|hyoji|ken|perpage/.test(key)) {
                      if (opts.length > 0) {
                        opts.sort((a, b) => b.num - a.num);
                        if (opts[0].num >= 50) {
                          sel.value = opts[0].val;
                          sel.dispatchEvent(new Event('change', { bubbles: true }));
                          return String(opts[0].num);
                        }
                      }
                    }
                  }
                  return null;
                }"""
            )
        except Exception:
            return None

    def crawl_with_handler(
        self,
        univ_id: str,
        year: str,
        entry_url: str,
        page_handler: Callable[[Any, PaginationGuard, CrawlDeadline], List[Dict[str, Any]]],
        max_pages: int = 0,
        grade: str = "B",
        dry_run: bool = False,
        failure_guard: Optional[FailureGuard] = None,
    ) -> CrawlResult:
        """
        Launch Playwright safely, navigate to `entry_url`, invoke `page_handler(page, guard, deadline)`,
        and ALWAYS tear down page/context/browser inside `finally`.
        """
        if not is_allowed_academic_url(entry_url, self.extra_allowed_domains):
            raise SSRFBlockedError(f"Blocked disallowed Playwright entry URL: {entry_url}")

        from playwright.sync_api import sync_playwright

        deadline = CrawlDeadline(self.timeout_sec)
        guard = PaginationGuard(max_pages=max_pages)
        fg = failure_guard or get_active_failure_guard() or FailureGuard(target_id=univ_id, step="LIST")
        last_status: Optional[int] = None
        last_url = entry_url
        last_body = ""
        last_html = ""
        courses: List[Dict[str, Any]] = []
        error_summary = ""
        cb_tripped: Optional[CircuitBreakerTripped] = None

        browser = None
        context = None
        page = None

        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=self.headless)
                try:
                    context = browser.new_context(
                        user_agent=USER_AGENT,
                        locale="ja-JP",
                        timezone_id="Asia/Tokyo",
                    )

                    def _route_guard(route: Any) -> None:
                        req = route.request
                        if req.resource_type in BLOCKED_RESOURCE_TYPES:
                            route.abort()
                            return
                        if req.is_navigation_request() and not is_allowed_academic_url(
                            req.url, self.extra_allowed_domains
                        ):
                            route.abort("blockedbyclient")
                            return
                        route.continue_()

                    context.route("**/*", _route_guard)
                    page = context.new_page()
                    page.set_default_timeout(self.nav_timeout_ms)

                    req_t0 = time.monotonic()
                    resp = page.goto(entry_url, wait_until="domcontentloaded", timeout=self.nav_timeout_ms)
                    req_ms = (time.monotonic() - req_t0) * 1000.0
                    last_status = resp.status if resp else None
                    last_url = page.url
                    if not is_allowed_academic_url(last_url, self.extra_allowed_domains):
                        raise SSRFBlockedError(f"Blocked Playwright redirect outside allowed domain: {last_url}")
                    if last_status is not None and last_status >= 400:
                        try:
                            last_html = (page.content() or "")[:20480]
                        except Exception:
                            last_html = ""
                        fg.record_failure(
                            url=entry_url,
                            http_status=last_status,
                            final_url=last_url,
                            body_excerpt=last_html,
                            raw_html=last_html,
                            elapsed_ms=req_ms,
                        )

                    self.maximize_playwright_page_size(page)
                    raw_courses = page_handler(page, guard, deadline)
                    courses = [sanitize_course_pii(c) for c in raw_courses if str(c.get("course_code", "")).strip()]
                    last_url = page.url
                    try:
                        last_body = (page.inner_text("body") or "")[:500]
                        last_html = (page.content() or "")[:20480]
                        if not fg.list_evidence:
                            fg.observe_list_page(last_html, last_url)
                    except Exception:
                        last_body = ""
                    if not courses:
                        fg.record_failure(
                            url=entry_url,
                            http_status=last_status or 200,
                            final_url=last_url,
                            body_excerpt=last_body or last_html,
                            raw_html=last_html or last_body,
                            empty_parse=True,
                        )
                    else:
                        fg.record_success()
                finally:
                    for obj in (page, context, browser):
                        if obj is not None:
                            try:
                                obj.close()
                            except Exception:
                                pass
        except CircuitBreakerTripped as cb:
            cb_tripped = cb
            error_summary = str(cb)
        except Exception as err:
            error_summary = str(err)
            try:
                fg.record_failure(
                    url=last_url,
                    http_status=last_status,
                    final_url=last_url,
                    body_excerpt=last_body or last_html,
                    raw_html=last_html or last_body,
                    exception=err,
                )
            except CircuitBreakerTripped as cb:
                cb_tripped = cb
                error_summary = str(cb)

        rep = cb_tripped.report if cb_tripped else (fg.to_diagnostic_entry() if fg.failed > 0 else None)
        res = CrawlResult(
            univ_id=univ_id,
            year=year,
            engine=self.engine_name,
            status="failed" if (error_summary or cb_tripped) else "ok",
            courses=courses,
            http_status=last_status,
            final_url=last_url,
            body_snippet=last_body[:500],
            error_summary=error_summary,
            elapsed_sec=deadline.elapsed_sec,
            pages_crawled=guard.pages_seen,
            stop_reason="CIRCUIT_BREAKER_TRIPPED" if cb_tripped else guard.stop_reason,
            failed_dom_html=last_html,
            failed_dom_path=rep.get("failed_dom_path") if isinstance(rep, dict) else None,
            failure_report=rep,
        )
        return finalize_crawl_result(res, grade=grade, dry_run=dry_run, listing_guard=fg)


# ---------------------------------------------------------------------------
# 11B. v13.10 Tier-1 Pre-Flight Fingerprint & 50-University Edge-Case Defenses
# ---------------------------------------------------------------------------
_DYNAMIC_TOKEN_INPUT_RE = re.compile(
    r"""<input\b[^>]*\bname\s*=\s*["']?(?:__VIEWSTATE|__VIEWSTATEGENERATOR|__EVENTVALIDATION|__PREVIOUSPAGE|javax\.faces\.ViewState|_flowExecutionKey|csrf_token|authenticity_token|_token|PHPSESSID|jsessionid)[^"'>]*["']?[^>]*>""",
    re.IGNORECASE,
)
_DYNAMIC_URL_SESSION_RE = re.compile(r"(?:;jsessionid=[A-Za-z0-9_\-.!]+|[?&](?:PHPSESSID|_flowExecutionKey)=[^&\"'>\s]+)", re.IGNORECASE)
_DYNAMIC_TIMESTAMP_RE = re.compile(
    r"\b20\d{2}[/\-.年]\s*\d{1,2}[/\-.月]\s*\d{1,2}日?\s+\d{1,2}:\d{2}(?::\d{2})?\b|\b20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+\-]\d{2}:?\d{2})?\b"
)
_UPDATED_HEADER_RE = re.compile(
    r"(?:最終更新日|更新日|データ更新日|Last\s*Updated)\s*[:：]?\s*([0-9]{4}[/\-.年][0-9]{1,2}[/\-.月][0-9]{1,2}日?)",
    re.IGNORECASE,
)
_MAINTENANCE_KEYWORDS = (
    "メンテナンス中",
    "サービス停止時間",
    "ただいまサービス停止中",
    "計画停電",
    "定期メンテナンス",
    "システムメンテナンスのため",
)
_SSO_AUTH_WALL_PATTERNS = (
    "login.microsoftonline.com",
    "/idp/profile/saml2",
    "samlrequest=",
    "shibboleth",
    "統合認証",
    "/auth/realms/",
)


def normalize_html_for_fingerprint(html_text: str) -> str:
    """
    Strip volatile session tokens (`__VIEWSTATE`, `__EVENTVALIDATION`, `javax.faces.ViewState`,
    `_flowExecutionKey`, CSRF tokens, session IDs) and live clock strings (`YYYY/MM/DD HH:MM:SS`)
    while preserving date-only update banners (`最終更新日: YYYY/MM/DD`) and search form structure.
    """
    if not html_text:
        return ""
    s = _DYNAMIC_TOKEN_INPUT_RE.sub("", html_text)
    s = _DYNAMIC_URL_SESSION_RE.sub("", s)
    s = re.sub(r"<script[\s\S]*?</script>", "", s, flags=re.IGNORECASE)
    s = re.sub(r"<!--[\s\S]*?-->", "", s)
    s = _DYNAMIC_TIMESTAMP_RE.sub("[LIVE_CLOCK_STRIPPED]", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def compute_preflight_entry_fingerprint(html_text: str) -> Dict[str, Any]:
    """
    Compute the KomaNavi v13 3-part composite Pre-Flight entry fingerprint:
      [1] Normalized `<form>` / `<select>` structure SHA-256
      [2] Total course hit count (`total_hit_count`)
      [3] Top update header date (`header_updated_date`)
    """
    norm_html = normalize_html_for_fingerprint(html_text)
    form_struct = norm_html
    if BeautifulSoup is not None and norm_html:
        soup = BeautifulSoup(norm_html, "lxml")
        forms = soup.find_all("form")
        if forms:
            form_parts: List[str] = []
            for f in forms:
                controls = [
                    f"{el.name}:{el.get('name','')}:{len(el.find_all('option'))}"
                    for el in f.find_all(["input", "select", "button"])
                ]
                form_parts.append(f"{f.get('action','')}|{'/'.join(controls)}")
            form_struct = "||".join(form_parts)

    form_hash = hashlib.sha256(form_struct.encode("utf-8")).hexdigest()[:24]

    total_hit_count = parse_site_reported_total(norm_html)

    header_updated_date = ""
    m_upd = _UPDATED_HEADER_RE.search(norm_html)
    if m_upd:
        header_updated_date = m_upd.group(1).strip()

    composite_raw = json.dumps(
        {
            "form_hash": form_hash,
            "total_hit_count": total_hit_count,
            "header_updated_date": header_updated_date,
        },
        sort_keys=True,
        ensure_ascii=False,
    )
    entry_fp = hashlib.sha256(composite_raw.encode("utf-8")).hexdigest()[:32]
    return {
        "entry_fingerprint": entry_fp,
        "form_hash": form_hash,
        "total_hit_count": total_hit_count,
        "header_updated_date": header_updated_date,
    }


_STATIC_NOTICE_MAINT_KEYWORDS = frozenset({"定期メンテナンス", "計画停電", "サービス停止時間", "システムメンテナンスのため"})
_LIVE_SEARCH_FORM_RE = re.compile(r"<select\b|funcForm|Pky00101|guestlogin|slbssrch|シラバス検索|講義検索", re.IGNORECASE)


def detect_overnight_maintenance(
    html_text: str,
    *,
    final_url: str = "",
    http_status: Optional[int] = None,
    now_utc: Optional[datetime] = None,
) -> Tuple[bool, str]:
    """
    Detect Japanese university overnight maintenance windows (JST 02:00..05:30 or
    explicit maintenance keywords) -> `MAINTENANCE_DEFERRED` (zero Circuit Breaker penalty).
    """
    url_low = (final_url or "").lower()
    body = html_text or ""
    if "maintenance.html" in url_low or "/maintenance" in url_low:
        return True, "MAINTENANCE_URL_REDIRECT"

    ref_utc = now_utc or datetime.now(timezone.utc)
    jst_dt = ref_utc.astimezone(timezone(timedelta(hours=9)))
    jst_minutes = jst_dt.hour * 60 + jst_dt.minute
    in_overnight_window = (2 * 60) <= jst_minutes <= (5 * 60 + 30)
    has_live_form = (http_status in (None, 200)) and bool(_LIVE_SEARCH_FORM_RE.search(body))

    for kw in _MAINTENANCE_KEYWORDS:
        if kw in body:
            # Ignore static maintenance schedule announcements on live, usable search forms outside 02:00-05:30 JST
            if has_live_form and not in_overnight_window and kw in _STATIC_NOTICE_MAINT_KEYWORDS:
                continue
            return True, f"MAINTENANCE_KEYWORD:{kw}"

    if in_overnight_window and (http_status in (502, 503, 504) or not body.strip()):
        return True, f"JST_OVERNIGHT_MAINTENANCE_WINDOW ({jst_dt.strftime('%H:%M')} JST)"
    return False, ""


def detect_sso_auth_wall(
    html_text: str,
    *,
    final_url: str = "",
    guest_fallback_url: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Detect SAML / Shibboleth / Microsoft Entra SSO redirects and return `AUTH_WALL_DETECTED`
    with an optional public guest syllabus endpoint fallback.
    """
    url_low = (final_url or "").lower()
    body_head = (html_text or "")[:4000]
    body_low = body_head.lower()

    # Check actual SSO redirect URL first
    matched = [pat for pat in _SSO_AUTH_WALL_PATTERNS if pat.lower() in url_low]
    if not matched:
        # Ignore optional login links embedded in public syllabus portals (e.g. Salesforce Experience Cloud)
        is_public_syllabus_host = any(tok in url_low for tok in ("syllabus.", "/syllabus/", "guestlogin"))
        stripped_scripts = re.sub(r"<script[\s\S]*?</script>", " ", body_low)
        for pat in _SSO_AUTH_WALL_PATTERNS:
            p_low = pat.lower()
            if p_low not in stripped_scripts:
                continue
            if is_public_syllabus_host and p_low in ("login.microsoftonline.com", "shibboleth", "/auth/realms/"):
                # Only treat as wall on a syllabus host if an actual <form action=...> posts to it
                if not re.search(rf"""<form[^>]+action\s*=\s*["'][^"']*{re.escape(p_low)}""", stripped_scripts):
                    continue
            matched.append(pat)

    if matched:
        return {
            "auth_wall_detected": True,
            "status": "AUTH_WALL_DETECTED",
            "matched_indicators": matched,
            "guest_fallback_url": guest_fallback_url,
        }
    return {
        "auth_wall_detected": False,
        "status": "OK",
        "matched_indicators": [],
        "guest_fallback_url": guest_fallback_url,
    }


def detect_academic_year_availability(
    html_text: str,
    target_year: str,
    *,
    now_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    During February-April academic year rollover, check whether `target_year` exists in
    year `<select>` options; if only `target_year - 1` is available, return `YEAR_NOT_OPENED_YET`.
    """
    ref_utc = now_utc or datetime.now(timezone.utc)
    jst_month = (ref_utc.astimezone(timezone(timedelta(hours=9)))).month
    if BeautifulSoup is None or not html_text:
        return {"year_available": True, "status": "OK", "fallback_year": str(target_year)}

    soup = BeautifulSoup(html_text, "lxml")
    year_options: Set[str] = set()
    for sel in soup.find_all("select"):
        ident = f"{sel.get('name', '')} {sel.get('id', '')}".lower()
        if any(k in ident for k in ("nendo", "year", "kaiko", "academic")):
            for opt in sel.find_all("option"):
                for txt in (str(opt.get("value") or ""), opt.get_text(strip=True)):
                    m = re.search(r"\b(20\d{2})\b", txt)
                    if m:
                        year_options.add(m.group(1))

    if year_options and str(target_year) not in year_options and jst_month in (2, 3, 4):
        prev_year = str(int(target_year) - 1)
        return {
            "year_available": False,
            "status": "YEAR_NOT_OPENED_YET",
            "available_years": sorted(year_options),
            "fallback_year": prev_year if prev_year in year_options else sorted(year_options)[-1],
        }
    return {
        "year_available": True,
        "status": "OK",
        "available_years": sorted(year_options),
        "fallback_year": str(target_year),
    }


# ---------------------------------------------------------------------------
# 12. Comprehensive Self-Test (`--self-test`)
# ---------------------------------------------------------------------------
def run_self_test() -> None:
    import tempfile

    # 1. Encoding auto-detection (UTF-8, CP932/Shift_JIS, EUC-JP) + JP ratio
    sample_jp = "<html><body><h1>立命館大学 国際関係論 シラバス</h1><p>成績評価方法：定期試験60%、レポート40%</p></body></html>"
    for enc_name, raw_enc in [("utf-8", "utf-8"), ("cp932", "cp932"), ("euc_jp", "euc_jp")]:
        encoded = sample_jp.encode(raw_enc)
        decoded, detected = decode_jp_bytes(encoded)
        assert "立命館大学" in decoded and "成績評価方法" in decoded, f"Decode failed for {enc_name} (got {detected})"
        assert validate_japanese_text(decoded), f"JP ratio check failed for {enc_name}"
    assert not validate_japanese_text("<html><body>Error 404 Not Found</body></html>")

    # 2. SSRF URL & redirect guard
    assert is_allowed_academic_url("https://syllabus.ritsumei.ac.jp/syllabus/s/")
    assert is_allowed_academic_url("https://www.wsl.waseda.jp/syllabus/JAA101.php")
    assert not is_allowed_academic_url("http://127.0.0.1:8080/admin")
    assert not is_allowed_academic_url("http://169.254.169.254/latest/meta-data/")
    assert not is_allowed_academic_url("https://evil.example.com/phishing")
    assert not is_allowed_academic_url("file:///etc/passwd")

    # 3. PII masking (emails + JP phone numbers)
    dirty = "担当教員連絡先: tanaka.taro@fc.ritsumei.ac.jp / TEL: 075-465-1111 / 携帯 090-1234-5678 / +81-3-1234-5678"
    cleaned = mask_personal_contacts(dirty)
    assert "tanaka.taro" not in cleaned and "[EMAIL_REDACTED]" in cleaned
    assert "075-465-1111" not in cleaned and "090-1234-5678" not in cleaned
    assert cleaned.count("[PHONE_REDACTED]") >= 3

    # 4. Pagination guard: default 0 -> 5000 cap, 2x consecutive identical code set stops immediately
    assert resolve_page_limit(0) == 5000
    assert resolve_page_limit(99999) == 5000
    assert resolve_page_limit(25) == 25
    pg = PaginationGuard(max_pages=0, duplicate_limit=2)
    assert pg.should_continue(["C001", "C002"]) is True
    assert pg.should_continue(["C001", "C002"]) is True  # 1st repeat
    assert pg.should_continue(["C001", "C002"]) is False  # 2nd consecutive repeat -> STOP!
    assert pg.stop_reason == "duplicate_codes_2x"

    # 5. Page-size maximization + CampusSquare & WebForms HTML parsing
    cs_html = """
    <form action="slbssrch.do">
      <input type="hidden" name="_flowExecutionKey" value="e1s1"/>
      <select name="nendo"><option value="2025">2025</option><option value="2026">2026</option></select>
      <select name="displayCount"><option value="20">20件</option><option value="100">100件</option><option value="500">500件</option></select>
    </form>
    """
    action, cs_payload = CampusSquareEngine.extract_form_payload(cs_html, year="2026")
    assert action == "slbssrch.do" and cs_payload["_flowExecutionKey"] == "e1s1"
    assert cs_payload["nendo"] == "2026" and cs_payload["displayCount"] == "500"

    wf_html = """
    <input type="hidden" name="__VIEWSTATE" value="ABC123"/>
    <input type="hidden" name="__EVENTVALIDATION" value="XYZ789"/>
    <a href="javascript:__doPostBack('ctl00$GridView1','Page$2')">Next</a>
    """
    wf_state = AspNetWebFormsEngine.extract_webforms_state(wf_html)
    assert wf_state["__VIEWSTATE"] == "ABC123" and wf_state["__EVENTVALIDATION"] == "XYZ789"
    assert AspNetWebFormsEngine.parse_dopostback("javascript:__doPostBack('ctl00$GridView1','Page$2')") == (
        "ctl00$GridView1",
        "Page$2",
    )

    # 6. Quality gate: 0 items -> failed; <500 chars -> failed; keio/tokai exempt; >=500 chars -> passed
    long_text = "【授業概要】日本の経済政策と国際貿易の歴史的変遷について一次資料を用いて多角的に検証する。" * 20
    assert len(long_text) >= 500
    short_course = {"course_code": "A100", "title": "テスト講義", "raw_syllabus_text": "短い原稿"}
    long_course = {"course_code": "A200", "title": "経済学入門", "raw_syllabus_text": long_text}
    assert evaluate_quality_gate("waseda", [])[0] is False
    assert evaluate_quality_gate("keio", [])[0] is False  # 0 courses is ALWAYS failed
    assert evaluate_quality_gate("waseda", [short_course])[0] is False
    assert evaluate_quality_gate("keio", [short_course])[0] is True  # exempt
    assert evaluate_quality_gate("tokai", [short_course])[0] is True  # exempt
    assert evaluate_quality_gate("waseda", [long_course])[0] is True

    # 7. Zero-course finalize -> NEVER status: ok + registers retry_queue
    with tempfile.TemporaryDirectory() as td:
        ps1_p = os.path.join(td, "retry_queue.ps1")
        json_p = os.path.join(td, "retry_queue.json")
        zero_res = finalize_crawl_result(
            CrawlResult(
                univ_id="utokyo",
                year="2026",
                engine="session_http",
                status="ok",
                courses=[],
                http_status=200,
                final_url="https://catalog.he.u-tokyo.ac.jp/",
                body_snippet="<html>メンテナンス中 contact: admin@u-tokyo.ac.jp</html>",
            ),
            grade="A",
            dry_run=True,
            retry_ps1_path=ps1_p,
            retry_json_path=json_p,
        )
        assert zero_res.status == "failed"
        assert "[EMAIL_REDACTED]" in zero_res.body_snippet
        assert os.path.exists(ps1_p) and "utokyo" in open(ps1_p, encoding="utf-8").read()

    # 8. Deterministic Storage path + Storage-before-DB order + unchanged hash skip
    call_order: List[str] = []

    def fake_upload(path: str, gz: bytes) -> None:
        call_order.append(f"upload:{path}")
        assert re.fullmatch(r"2026/waseda/[0-9a-f]{16}\.json\.gz", path), f"Non-deterministic path: {path}"
        assert len(gz) > 0

    def fake_upsert(rows: List[Dict[str, Any]]) -> int:
        call_order.append(f"upsert:{len(rows)}")
        assert all(r["raw_syllabus_text"] is None for r in rows), "raw_syllabus_text MUST be None in DB!"
        assert all(r["eval_breakdown"] == {} for r in rows), "eval_breakdown MUST be empty in DB!"
        assert all(r["exam_info"] is None and r["attendance_policy"] is None for r in rows), "Long detail text MUST stay in R2!"
        assert all(r["syllabus_hash"] is None and r["syllabus_storage_path"] is None for r in rows), "R2 metadata MUST stay out of public.courses!"
        return len(rows)

    c1 = dict(long_course, professor_name="早稲田 太郎 (taro@waseda.jp)")
    c2 = dict(long_course, course_code="A201", title="国際政治学")
    c2_hash = compute_course_hash(sanitize_course_pii(c2))
    sync_out = sync_courses_storage_then_db(
        univ_id="waseda",
        year="2026",
        courses=[c1, c2],
        existing_hashes={"A201": c2_hash},  # A201 unchanged -> must be skipped!
        dry_run=False,
        upload_fn=fake_upload,
        upsert_fn=fake_upsert,
    )
    assert sync_out["synced"] == 1 and sync_out["skipped_unchanged"] == 1
    assert call_order[0].startswith("upload:") and call_order[1] == "upsert:1"

    # Storage failure MUST block DB upsert
    upsert_called = False

    def failing_upload(_path: str, _gz: bytes) -> None:
        raise RuntimeError("Simulated Storage 503")

    def guard_upsert(_rows: List[Dict[str, Any]]) -> int:
        nonlocal upsert_called
        upsert_called = True
        return 0

    try:
        sync_courses_storage_then_db(
            univ_id="waseda",
            year="2026",
            courses=[c1],
            existing_hashes={},
            dry_run=False,
            upload_fn=failing_upload,
            upsert_fn=guard_upsert,
        )
        raise AssertionError("Expected Storage error to propagate")
    except RuntimeError:
        assert not upsert_called, "DB upsert must NEVER run after Storage upload failure!"

    # 9. v13 CP932 Gaiji lossless protection + 3-part Pre-Flight fingerprint + 50-univ edge cases
    gaiji_html = "<html><body><h1>経済学原論Ⅰ ① 担当：髙橋・山﨑</h1></body></html>"
    gaiji_dec, gaiji_enc = decode_jp_bytes(gaiji_html.encode("cp932"), header_charset="Shift_JIS")
    assert gaiji_enc == "cp932" and "Ⅰ" in gaiji_dec and "髙橋" in gaiji_dec and "山﨑" in gaiji_dec and "\ufffd" not in gaiji_dec

    pf_a = compute_preflight_entry_fingerprint(
        "<form action='/search'><input type='hidden' name='__VIEWSTATE' value='TOK_111'/><select name='fac'><option>1</option></select></form>"
        "<p>検索結果 1,240件 最終更新日: 2026/04/02 現在時刻 2026/04/02 10:01:02</p>"
    )
    pf_b = compute_preflight_entry_fingerprint(
        "<form action='/search'><input type='hidden' name='__VIEWSTATE' value='TOK_999'/><select name='fac'><option>1</option></select></form>"
        "<p>検索結果 1,240件 最終更新日: 2026/04/02 現在時刻 2026/04/02 23:59:59</p>"
    )
    assert pf_a["entry_fingerprint"] == pf_b["entry_fingerprint"] and pf_a["total_hit_count"] == 1240
    assert detect_overnight_maintenance("ただいまメンテナンス中です")[0] is True
    assert detect_sso_auth_wall("", final_url="https://sso.sophia.ac.jp/auth/realms/sophia?SAMLRequest=abc")["status"] == "AUTH_WALL_DETECTED"
    yr_chk = detect_academic_year_availability(
        "<select name='nendo'><option value='2025'>2025</option></select>",
        "2026",
        now_utc=datetime(2026, 3, 10, 1, 0, tzinfo=timezone.utc),
    )
    assert yr_chk["status"] == "YEAR_NOT_OPENED_YET" and yr_chk["fallback_year"] == "2025"

    # 10. Incremental 100-course chunk flush (Storage-before-DB per chunk + deduplication)
    chunk_ops: List[str] = []

    def chunk_upload(path: str, gz: bytes) -> None:
        chunk_ops.append(f"U:{path}:{len(gz)}")

    def chunk_upsert(rows: List[Dict[str, Any]]) -> int:
        chunk_ops.append(f"D:{len(rows)}")
        return len(rows)

    flusher = IncrementalChunkFlusher(
        univ_id="meiji",
        year="2026",
        chunk_size=100,
        dry_run=False,
        upload_fn=chunk_upload,
        upsert_fn=chunk_upsert,
    )
    set_active_chunk_flusher(flusher)
    try:
        for i in range(250):
            push_course_to_active_flusher(
                {
                    "course_code": f"MJ-{i:04d}",
                    "title": f"経済学講義 {i}",
                    "raw_syllabus_text": long_text,
                }
            )
        assert flusher.chunks_flushed == 2 and flusher.total_synced == 200
        # Duplicate code is ignored cleanly; tail 50 flushed on finalize
        push_course_to_active_flusher({"course_code": "MJ-0001", "title": "重複", "raw_syllabus_text": long_text})
        flusher.flush()
        assert flusher.chunks_flushed == 3 and flusher.total_synced == 250
        assert [op.split(":")[0] for op in chunk_ops] == ["U", "D", "U", "D", "U", "D"]
    finally:
        set_active_chunk_flusher(None)

    # 11. DB university alias resolution + partial_time_budget health log safe mapping + field sanitization
    assert resolve_db_university_id("ritsumeikan") == "ritsumei"
    assert resolve_db_university_id("kwansei") == "kwangaku"
    assert resolve_db_university_id("aoyama") == "aogaku"
    assert resolve_db_university_id("nihon") == "nihon"
    hl_partial = log_crawl_health("ritsumeikan", "2026", status="partial_time_budget", dry_run=True)
    assert hl_partial["status"] == "skipped" and hl_partial["university_id"] == "ritsumei"
    sanitized_row = _sanitize_db_course_fields({"semester": "夏学期", "category": "不明", "day": 9, "period": -1, "credits": 99})
    assert sanitized_row["semester"] == "その他" and sanitized_row["category"] == "専門選択"
    assert sanitized_row["day"] is None and sanitized_row["day_of_week"] == 0 and sanitized_row["period"] == 1
    assert sanitized_row["eval_breakdown"] == {}
    assert sanitized_row["exam_info"] is None and sanitized_row["attendance_policy"] is None
    assert sanitized_row["syllabus_hash"] is None and sanitized_row["syllabus_storage_path"] is None
    assert sanitized_row["raw_syllabus_text"] is None and sanitized_row["credits"] == 16.0

    legacy_lookup_requests: List[str] = []

    def fake_legacy_payload_lookup(method: str, url: str, **_kwargs: Any) -> Tuple[int, bytes, Dict[str, str]]:
        assert method == "GET"
        legacy_lookup_requests.append(url)
        return 200, json.dumps([{"course_code": "OLD-COURSE"}]).encode("utf-8"), {}

    legacy_codes = fetch_legacy_payload_course_codes(
        "ritsumeikan", "2026", request_fn=fake_legacy_payload_lookup
    )
    assert legacy_codes == {"OLD-COURSE"} and len(legacy_lookup_requests) == 1
    legacy_query = urllib.parse.parse_qs(urllib.parse.urlparse(legacy_lookup_requests[0]).query)
    assert legacy_query["select"] == ["course_code"]
    assert "eval_breakdown.neq.{}" in legacy_query["or"][0]
    assert "exam_info.not.is.null" in legacy_query["or"][0]
    assert "raw_syllabus_text.not.is.null" in legacy_query["or"][0]

    # 12. Failed DOM snapshot <=20KB + custom min_avg_chars (tsukuba=150) + stale AI tips invalidation + transient retry
    import tempfile
    with tempfile.TemporaryDirectory() as tmp_d:
        big_html = "<html><body>" + ("講義テスト" * 8000) + "</body></html>"
        dom_p = save_failed_dom_snapshot("tsukuba", big_html, failed_dom_dir=tmp_d)
        assert dom_p is not None and os.path.exists(dom_p) and os.path.getsize(dom_p) <= MAX_FAILED_DOM_BYTES

        rq_json = os.path.join(tmp_d, "retry_queue.json")
        rq_ps1 = os.path.join(tmp_d, "retry_queue.ps1")
        register_retry_queue("tsukuba", "2026", "avg_detail_chars_267_below_500", grade="C", ps1_path=rq_ps1, json_path=rq_json)
        assert "tsukuba" in _load_retry_queue_dict(rq_json)
        assert clear_retry_queue_entry("tsukuba", "2026", ps1_path=rq_ps1, json_path=rq_json) is True
        assert "tsukuba" not in _load_retry_queue_dict(rq_json)

    tsukuba_sample = [{"course_code": "GA101", "title": "情報科学", "raw_syllabus_text": "あ" * 267}]
    assert evaluate_quality_gate("tsukuba", tsukuba_sample)[0] is False
    assert evaluate_quality_gate("tsukuba", tsukuba_sample, min_avg_chars=150)[0] is True

    patched_tip_ids: List[str] = []
    changed_cids = find_hash_changed_course_ids(
        [{"university_id": "utokyo", "academic_year": "2026", "course_code": "C1", "syllabus_hash": "hash_v2"}],
        "https://offline.local",
        "key",
        lookup_fn=lambda _u, _y, _c: [{"id": "uuid-course-1", "course_code": "C1", "syllabus_hash": "hash_v1"}],
    )
    assert changed_cids == ["uuid-course-1"]
    inv_n = invalidate_stale_course_ai_tips(
        changed_cids,
        "https://offline.local",
        "key",
        patch_fn=lambda ids, payload: (patched_tip_ids.extend(ids) or len(ids)) if payload.get("status") == "stale" else 0,
    )
    assert inv_n == 1 and patched_tip_ids == ["uuid-course-1"]

    retry_counter = {"n": 0}

    def flaky_op() -> str:
        retry_counter["n"] += 1
        if retry_counter["n"] == 1:
            raise RuntimeError("Execution context was destroyed, most likely because of a navigation")
        return "recovered"

    assert run_with_transient_retry(flaky_op, max_retries=1, wait_sec=0.0, label="test") == "recovered"
    assert retry_counter["n"] == 2

    print(
        "[SELF-TEST PASSED] v13.10 Crawler Engines (4 patterns, CP932-Gaiji, PreFlight-3x, "
        "Maintenance/SSO/YearRollover, SSRF, PII mask, 100-Chunk Storage-before-DB, on_conflict/FK-guard, "
        "Stale-AI-Tips, FailedDOM-20KB, Transient-Retry) verified."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="KomaNavi v11.0 Common Crawler Engines & Quality Gate")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
    else:
        parser.print_help()
