"""
KomaNavi SRE Common Failure Classifier, Differential Circuit Breaker & Auto-Fix Payload Builder.

Provides:
  - 8-category failure classification (`classify_failure`) with `auto_fix_eligible` flag
  - Differential fail-fast `FailureGuard` (8 / 15 / 30 consecutive & <5% ratio @ 60+)
  - First-5 masked failure samples & stripped <=12KB HTML snapshot (`data/failed_dom/<target>_<step>.html`)
  - Sensitive credential/cookie/token/PII masking across all logs, samples & payloads
  - Unified `ANTIGRAVITY AUTO-FIX PAYLOAD` emission (stdout markers + JSON file + GitHub Step Summary)
"""

from __future__ import annotations

import json
import os
import re
import sys
import threading
import time
import urllib.parse
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Mapping, Optional, Sequence, Tuple

from lib.completeness_oracle import (
    COMPLETENESS_FAILURES,
    DETAIL_INCOMPLETE_RATIO,
    PARTIAL_TIME_BUDGET,
    SLOW_CRAWL_BOTTLENECK,
    UNDER_CRAWL_THRESHOLD,
    parse_site_reported_total,
)
from lib.university_registry import PUBLIC_CATALOG_ENGINES, registered_universities

JST = timezone(timedelta(hours=9))

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_FAILED_DOM_DIR = os.path.join(REPO_ROOT, "data", "failed_dom")
DEFAULT_DIAGNOSTICS_DIR = os.path.join(REPO_ROOT, "data", "diagnostics")
MAX_FAILED_DOM_BYTES_12KB = 12 * 1024
MAX_FAILURE_SAMPLES = 5

# ---------------------------------------------------------------------------
# 10 standard categories. DETAIL_INCOMPLETE_RATIO is a partial-budget subtype.
# ---------------------------------------------------------------------------
FAIL_NIGHT_MAINTENANCE = "NIGHT_MAINTENANCE"
FAIL_GEO_OR_WAF_BLOCKED = "GEO_OR_WAF_BLOCKED"
FAIL_WAF_UA_OR_HEADER_BLOCKED = "WAF_UA_OR_HEADER_BLOCKED"
FAIL_RATE_LIMIT_429 = "RATE_LIMIT_429"
FAIL_UPSTREAM_5XX_TRANSIENT = "UPSTREAM_5XX_TRANSIENT"
FAIL_SESSION_OR_AUTH_EXPIRED = "SESSION_OR_AUTH_EXPIRED"
FAIL_URL_OR_PARAM_ERROR = "URL_OR_PARAM_ERROR"
FAIL_DOM_OR_PARSER_ZERO = "DOM_OR_PARSER_ZERO"
FAIL_RUNTIME_CODE_ERROR = "RUNTIME_CODE_ERROR"

AUTO_FIX_ELIGIBLE_MAP: Dict[str, bool] = {
    FAIL_NIGHT_MAINTENANCE: False,
    FAIL_GEO_OR_WAF_BLOCKED: False,
    FAIL_WAF_UA_OR_HEADER_BLOCKED: True,
    FAIL_RATE_LIMIT_429: False,
    FAIL_UPSTREAM_5XX_TRANSIENT: False,
    FAIL_SESSION_OR_AUTH_EXPIRED: True,
    FAIL_URL_OR_PARAM_ERROR: True,
    FAIL_DOM_OR_PARSER_ZERO: True,
    FAIL_RUNTIME_CODE_ERROR: True,
    UNDER_CRAWL_THRESHOLD: True,
    PARTIAL_TIME_BUDGET: True,
    DETAIL_INCOMPLETE_RATIO: True,
    SLOW_CRAWL_BOTTLENECK: True,
}

RECOMMENDED_ACTIONS: Dict[str, str] = {
    FAIL_NIGHT_MAINTENANCE: "야간 점검 시간대(00:00~06:00 JST, 일부 대학 07:00 JST) 종료 후 09:00~09:30 JST 이후 자동 재실행·예약 실행 (코드 수정 금지, 기존 R2 보존)",
    FAIL_GEO_OR_WAF_BLOCKED: "일본 IP(Track B / JP_PROXY_URL) 실행 또는 WAF 차단 해제 대기 (코드 수정 금지, 기존 R2 보존)",
    FAIL_WAF_UA_OR_HEADER_BLOCKED: "User-Agent/Referer/세션 쿠키 부족으로 유발된 HTTP 403 차단 — 브라우저 UA·Referer 보강 또는 Tier 1 HTTP 전환 필요 (Auto-Fix 가능)",
    FAIL_RATE_LIMIT_429: "요청 지연(`--delay`) 상향 또는 동시성 축소 후 재실행 (코드 수정 불필요)",
    FAIL_UPSTREAM_5XX_TRANSIENT: "원본 대학 서버 일시 장애; 다음 배치 재시도 대기",
    FAIL_SESSION_OR_AUTH_EXPIRED: "세션/쿠키/SSO 부트스트랩 및 재로그인 흐름 점검 (Auto-Fix 가능)",
    FAIL_URL_OR_PARAM_ERROR: "요청 URL/쿼리/ViewState·PostBack 파라미터 갱신 필요 (Auto-Fix 가능)",
    FAIL_DOM_OR_PARSER_ZERO: "`failed_dom` HTML 확인 후 셀렉터/정규식/테이블 파서 수정 (Auto-Fix 가능)",
    FAIL_RUNTIME_CODE_ERROR: "스택/예외 타입 및 샘플 URL 기반으로 파서·형변환 코드 수정 (Auto-Fix 가능)",
    UNDER_CRAWL_THRESHOLD: "검색 조건·페이지네이션 전수화 후 재실행",
    PARTIAL_TIME_BUDGET: "체크포인트를 보존하고 상세조회 병렬화 또는 재실행",
    DETAIL_INCOMPLETE_RATIO: "미완료 상세조회 재실행",
    SLOW_CRAWL_BOTTLENECK: "5단계 고속화 사다리(1수단 직접API → 2수단 HTTP세션 → 3수단 in-page fetch → 4수단 리소스차단+4탭 → 5수단 분할)로 ≤60분(≤1.5s/건) 최적화 필요 (Auto-Fix 가능)",
}


def in_maintenance_window(window: Optional[str], now_utc: Optional[datetime] = None) -> bool:
    if not window:
        return False
    start, end = window.split("-", 1)
    now = (now_utc or datetime.now(timezone.utc)).astimezone(JST).strftime("%H:%M")
    return start <= now < end if start < end else now >= start or now < end


def university_maintenance_window(university_id: str) -> Optional[str]:
    return next((u.get("maintenance_window_jst") for u in registered_universities()
                 if university_id in (u["id"], u["db_id"])), None)

# Keyword tables
_NIGHT_MAINT_KEYWORDS = (
    "メンテナンス",
    "サービス時間外",
    "システム停止",
    "運用時間外",
    "休止中",
    "停止しております",
    "ただいまサービス停止中",
    "計画停電",
    "定期メンテナンス",
    "サービス停止",
)

_STRICT_GEO_WAF_KEYWORDS = (
    "海外から",
    "国内からのみ",
    "attention required! | cloudflare",
    "cloudflare",
    "cf-error",
    "imperva",
    "incapsula",
    "akamai",
    "bot protection",
    "your access to this site has been limited",
    "waf",
)

_WAF_OR_GEO_KEYWORDS = _STRICT_GEO_WAF_KEYWORDS + (
    "access denied",
    "forbidden",
)

_RATE_LIMIT_KEYWORDS = (
    "too many requests",
    "rate limit",
    "アクセスが集中",
    "リクエスト制限",
    "過剰なアクセス",
    "しばらく経ってから",
)

_SESSION_AUTH_KEYWORDS = (
    "認証エラー",
    "セッションタイムアウト",
    "session expired",
    "session timeout",
    "ログインしてください",
    "再度ログイン",
    "不正な遷移",
    "もう一度最初から",
    "有効期限が切れ",
    "login.microsoftonline.com",
    "/idp/profile/saml2",
    "shibboleth",
    "samlrequest=",
)

_SESSION_URL_HINTS = (
    "login",
    "signin",
    "session_timeout",
    "sessiontimeout",
    "timeout.html",
    "saml2",
    "shibboleth",
    "/auth/",
)

_PARAM_ERROR_KEYWORDS = (
    "invalid postback",
    "__viewstate",
    "viewstate verification",
    "パラメータが不正",
    "404 not found",
    "ページが見つかりません",
    "指定されたurl",
)

# Masking regexes
_RE_EMAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
_RE_JP_PHONE = re.compile(r"(?:\+81[\-\s]?|0)\d{1,4}[\-\s]?\d{1,4}[\-\s]?\d{3,4}")
_RE_JWT = re.compile(r"\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{6,}\b")
_RE_BEARER = re.compile(r"(?i)\b(Bearer|Basic)\s+[A-Za-z0-9._\-+/=]{8,}")
_RE_PROXY_CREDS = re.compile(r"(https?://)([^:@/\s]+):([^@/\s]+)@")
_RE_SENSITIVE_HEADER_LINE = re.compile(
    r"(?im)^(cookie|set-cookie|authorization|proxy-authorization|x-api-key|apikey)\s*:\s*[^\r\n]+"
)
_RE_SENSITIVE_KV = re.compile(
    r"(?i)\b(token|access_token|refresh_token|id_token|api_key|apikey|secret|secret_key|"
    r"client_secret|password|passwd|pwd|cookie|set-cookie|authorization|proxy-authorization|"
    r"jsessionid|phpsessid|sid|session_id|session|_flowExecutionKey|__VIEWSTATE|__EVENTVALIDATION|"
    r"signature|x-amz-signature|x-amz-credential|"
    r"supabase_service_role_key|r2_secret_access_key|r2_access_key_id)"
    r"(\s*[:=]\s*)([^\s&;\"',}]+)"
)
_RE_AWS_KEY = re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")
_RE_STRIP_TAGS = re.compile(r"(?is)<(script|style|svg)\b[^>]*>.*?</\1>")

_SPECIAL_CRAWLER_FILES: Dict[str, str] = {
    "tsukuba": "scripts/komanavi_tsukuba_csv_import.py",
    "ritsumeikan": "scripts/crawlers/ritsumeikan_sync.py",
    "ritsumei": "scripts/crawlers/ritsumeikan_sync.py",
}


class CircuitBreakerTripped(RuntimeError):
    """Raised immediately when a FailureGuard tier threshold is reached."""

    def __init__(
        self,
        *,
        target_id: str,
        step: str,
        category: str,
        auto_fix_eligible: bool,
        attempted: int,
        succeeded: int,
        failed: int,
        reason: str,
        report: Optional[Dict[str, Any]] = None,
    ) -> None:
        self.target_id = target_id
        self.step = step
        self.category = category
        self.auto_fix_eligible = auto_fix_eligible
        self.attempted = attempted
        self.succeeded = succeeded
        self.failed = failed
        self.reason = reason
        self.report = report or {}
        super().__init__(
            f"CIRCUIT_BREAKER_TRIPPED target={target_id} step={step} category={category} "
            f"fixable={auto_fix_eligible} ok={succeeded} fail={failed} reason={reason}"
        )


def mask_sensitive_text(text: Optional[str]) -> str:
    """Mask API keys, Bearer/Basic tokens, JWTs, cookies, proxy creds, emails, and JP phones."""
    s = str(text or "")
    if not s:
        return ""
    s = _RE_PROXY_CREDS.sub(r"\1[CREDENTIALS_REDACTED]@", s)
    s = _RE_SENSITIVE_HEADER_LINE.sub(r"\1: [REDACTED]", s)
    s = _RE_JWT.sub("[JWT_REDACTED]", s)
    s = _RE_BEARER.sub(r"\1 [TOKEN_REDACTED]", s)
    s = _RE_AWS_KEY.sub("[KEY_REDACTED]", s)
    s = _RE_SENSITIVE_KV.sub(r"\1\2[REDACTED]", s)
    s = re.sub(
        r"""<meta\b(?=[^>]*\bname\s*=\s*['"]?(?:csrf-token|xsrf-token)\b)[^>]*>""",
        '<meta name="csrf-token" content="[REDACTED]">', s, flags=re.IGNORECASE,
    )
    s = re.sub(r"(?i)(;jsessionid=)[^\s?&/'\"<>;]+", r"\1[REDACTED]", s)
    s = _RE_EMAIL.sub("[EMAIL_REDACTED]", s)
    s = _RE_JP_PHONE.sub("[PHONE_REDACTED]", s)
    return s


def sanitize_url_for_log(url: Optional[str]) -> str:
    """Strip credentials and sensitive query parameters from a URL string."""
    raw = str(url or "").strip()
    if not raw:
        return ""
    masked = mask_sensitive_text(raw)
    try:
        parsed = urllib.parse.urlsplit(masked)
        if not parsed.query:
            return masked
        pairs = urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
        sensitive_keys = {
            "token",
            "access_token",
            "refresh_token",
            "id_token",
            "key",
            "api_key",
            "apikey",
            "secret",
            "password",
            "pwd",
            "sid",
            "session",
            "phpsessid",
            "jsessionid",
            "_flowexecutionkey",
            "__viewstate",
            "__eventvalidation",
            "auth",
            "sig",
            "signature",
            "x-amz-signature",
            "x-amz-credential",
        }
        cleaned = [
            (k, "[REDACTED]" if k.lower() in sensitive_keys else mask_sensitive_text(v))
            for k, v in pairs
        ]
        new_q = urllib.parse.urlencode(cleaned, doseq=True)
        return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, parsed.path, new_q, ""))
    except Exception:
        return masked


def sanitize_headers(headers: Optional[Mapping[str, Any]]) -> Dict[str, str]:
    """Return lowercased headers with sensitive header values masked."""
    out: Dict[str, str] = {}
    if not headers:
        return out
    sensitive = {"authorization", "cookie", "set-cookie", "proxy-authorization", "x-api-key", "apikey",
                 "x-csrf-token", "x-xsrf-token"}
    for k, v in headers.items():
        lk = str(k).strip().lower()
        out[lk] = "[REDACTED]" if lk in sensitive else mask_sensitive_text(str(v))
    return out


def strip_html_for_failed_dom(html_text: Optional[str], max_bytes: int = MAX_FAILED_DOM_BYTES_12KB) -> str:
    """Remove <script>, <style>, <svg>, mask secrets/PII, and truncate to <= 12KB UTF-8."""
    raw = str(html_text or "")
    if not raw.strip():
        return ""
    stripped = _RE_STRIP_TAGS.sub("", raw)
    stripped = re.sub(r"<!--.*?-->", "", stripped, flags=re.DOTALL)
    stripped = re.sub(
        r"<input\b(?=[^>]*\btype\s*=\s*['\"]?(?:hidden|password|text|email)\b)[^>]*>",
        lambda match: re.sub(r"""\bvalue\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)""",
                             'value="[REDACTED]"', match[0], flags=re.IGNORECASE),
        stripped, flags=re.IGNORECASE,
    )
    stripped = re.sub(r"(?i)(https?://[^\s'\">]+)",
                      lambda match: sanitize_url_for_log(match[0]), stripped)
    masked = mask_sensitive_text(stripped).strip()
    encoded = masked.encode("utf-8", errors="replace")
    if len(encoded) > max_bytes:
        encoded = encoded[:max_bytes]
        masked = encoded.decode("utf-8", errors="ignore")
    return masked


def save_step_failed_dom(
    target_id: str,
    step: str,
    html_text: Optional[str],
    *,
    failed_dom_dir: str = DEFAULT_FAILED_DOM_DIR,
    max_bytes: int = MAX_FAILED_DOM_BYTES_12KB,
) -> Optional[str]:
    """Save stripped & masked <=12KB DOM snapshot to `data/failed_dom/<target_id>_<step>.html`."""
    content = strip_html_for_failed_dom(html_text, max_bytes=max_bytes)
    if not content:
        return None
    safe_target = re.sub(r"[^a-zA-Z0-9_\-]", "_", (target_id or "unknown").strip()) or "unknown"
    safe_step = re.sub(r"[^a-zA-Z0-9_\-]", "_", (step or "STEP").strip()) or "STEP"
    os.makedirs(failed_dom_dir, exist_ok=True)
    out_path = os.path.join(failed_dom_dir, f"{safe_target}_{safe_step}.html")
    tmp_path = f"{out_path}.{os.getpid()}.{threading.get_ident()}.tmp"
    with open(tmp_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(content)
    os.replace(tmp_path, out_path)
    return out_path


def resolve_crawler_file(target_id: str) -> str:
    """Resolve probable crawler source path for diagnostics (`scripts/crawlers/<id>_sync.py`)."""
    tid = str(target_id or "").strip().lower()
    if tid in PUBLIC_CATALOG_ENGINES:
        return "scripts/lib/public_catalogs.py"
    if tid in _SPECIAL_CRAWLER_FILES:
        cand = os.path.join(REPO_ROOT, _SPECIAL_CRAWLER_FILES[tid])
        if os.path.exists(cand):
            return _SPECIAL_CRAWLER_FILES[tid]
    rel = f"scripts/crawlers/{tid}_sync.py"
    if os.path.exists(os.path.join(REPO_ROOT, rel)):
        return rel
    return rel


def classify_failure(
    *,
    url: str = "",
    http_status: Optional[int] = None,
    final_url: str = "",
    headers: Optional[Mapping[str, Any]] = None,
    body_excerpt: str = "",
    exception: Optional[BaseException] = None,
    now_utc: Optional[datetime] = None,
    empty_parse: bool = False,
    missing_fields: bool = False,
    consecutive_tcp_timeouts: int = 0,
    maintenance_window_jst: Optional[str] = None,
    failure_category: Optional[str] = None,
    target_id: str = "",
) -> Tuple[str, bool, str]:
    """
    Classify a crawl failure and attach `auto_fix_eligible`.
    Returns `(category, auto_fix_eligible, short_reason)`.
    """
    jst_dt = (now_utc or datetime.now(timezone.utc)).astimezone(JST)
    in_night_window = 0 <= jst_dt.hour < 6

    body_str = str(body_excerpt or "")
    body_low = body_str.lower()
    url_low = str(url or "").lower()
    final_low = str(final_url or "").lower()
    hdrs = sanitize_headers(headers)

    if in_maintenance_window(maintenance_window_jst, now_utc):
        return FAIL_NIGHT_MAINTENANCE, False, f"configured_maintenance_window:{maintenance_window_jst}"

    exc_type = type(exception).__name__ if exception is not None else ""
    if exc_type == "CrawlTimeoutError":
        failure_category = PARTIAL_TIME_BUDGET
    exc_msg = str(exception or "") if exception is not None else ""
    exc_low = f"{exc_type} {exc_msg}".lower()

    is_tcp_timeout = any(
        tok in exc_low for tok in ("connecttimeout", "tcp timeout", "timed out", "connection timed out")
    )
    is_network_exc = any(
        tok in exc_low
        for tok in (
            "connectionreset",
            "connection reset",
            "connectionaborted",
            "brokenpipe",
            "remotedisconnected",
            "connectionerror",
            "readtimeout",
            "connecttimeout",
            "timeout",
            "gaierror",
            "sslerror",
            "nameresolution",
            "winerror 10054",
            "err_connection_timed_out",
            "err_timed_out",
            "err_connection_reset",
            "err_connection_refused",
            "err_name_not_resolved",
            "err_ssl_",
        )
    )
    is_code_exc = isinstance(
        exception,
        (
            AttributeError,
            KeyError,
            TypeError,
            IndexError,
            ValueError,
            ZeroDivisionError,
            UnicodeDecodeError,
            NameError,
        ),
    ) or any(
        tok in exc_low
        for tok in (
            "attributeerror",
            "keyerror",
            "typeerror",
            "unicodedecodeerror",
            "strict mode violation",
            "evaluation failed",
            "locator.",
        )
    )

    # 1. NIGHT_MAINTENANCE (`auto_fix_eligible = False`)
    if "maintenance.html" in final_low or "/maintenance" in final_low or "/maintenance" in url_low:
        return FAIL_NIGHT_MAINTENANCE, False, "maintenance_url"
    for kw in _NIGHT_MAINT_KEYWORDS:
        if kw in body_str:
            return FAIL_NIGHT_MAINTENANCE, False, f"maintenance_keyword:{kw}"
    if failure_category in COMPLETENESS_FAILURES and (http_status is None or 200 <= http_status < 300):
        return failure_category, True, failure_category.lower()
    if in_night_window and maintenance_window_jst is None:
        if http_status in (500, 502, 503, 504, 520, 521, 522, 523, 524):
            return FAIL_NIGHT_MAINTENANCE, False, f"jst_night_http_{http_status} ({jst_dt.strftime('%H:%M')} JST)"
        if is_network_exc and not is_code_exc:
            return FAIL_NIGHT_MAINTENANCE, False, f"jst_night_net:{exc_type or 'network'} ({jst_dt.strftime('%H:%M')} JST)"
        if (http_status is None or http_status >= 400) and not body_str.strip() and not is_code_exc:
            return FAIL_NIGHT_MAINTENANCE, False, f"jst_night_empty ({jst_dt.strftime('%H:%M')} JST)"

    # 2. RATE_LIMIT_429 (`auto_fix_eligible = False`)
    if http_status == 429:
        return FAIL_RATE_LIMIT_429, False, "http_429"
    if "retry-after" in hdrs and (http_status is None or http_status >= 400):
        return FAIL_RATE_LIMIT_429, False, f"retry_after_header:{hdrs['retry-after']}"
    for kw in _RATE_LIMIT_KEYWORDS:
        if kw in body_low or kw in body_str:
            return FAIL_RATE_LIMIT_429, False, f"rate_limit_text:{kw}"

    # 3. GEO_OR_WAF_BLOCKED (`auto_fix_eligible = False`) / WAF_UA_OR_HEADER_BLOCKED (`True`)
    waf_header_hit = any(
        k.startswith("cf-mitigated") or k.startswith("x-akamai") or k == "x-iinfo"
        for k in hdrs
    ) or any(v in hdrs.get("server", "").lower() for v in ("cloudflare", "akamai", "imperva"))
    strict_geo_kw_hit = any(kw in body_str or kw in body_low for kw in _STRICT_GEO_WAF_KEYWORDS)
    jp_only_target = False
    if target_id:
        try:
            jp_only_target = any(
                target_id in (u.get("id"), u.get("db_id")) and bool(u.get("jp_only"))
                for u in registered_universities()
            )
        except Exception:
            jp_only_target = False
    if failure_category == FAIL_GEO_OR_WAF_BLOCKED:
        return FAIL_GEO_OR_WAF_BLOCKED, False, f"http_{http_status or 403}_waf_or_geo"
    if http_status == 403 and not waf_header_hit and not strict_geo_kw_hit and not jp_only_target:
        return FAIL_WAF_UA_OR_HEADER_BLOCKED, True, "http_403_ua_or_header_blocked"
    if http_status in (403, 451):
        return FAIL_GEO_OR_WAF_BLOCKED, False, f"http_{http_status}_waf_or_geo"
    if waf_header_hit and (http_status is None or http_status >= 400):
        return FAIL_GEO_OR_WAF_BLOCKED, False, f"waf_header_http_{http_status}"
    for kw in _WAF_OR_GEO_KEYWORDS:
        if kw in body_str or kw in body_low:
            if http_status is None or http_status >= 400 or kw in ("海外から", "国内からのみ", "attention required! | cloudflare"):
                return FAIL_GEO_OR_WAF_BLOCKED, False, f"geo_waf_keyword:{kw}"
    if is_tcp_timeout and consecutive_tcp_timeouts >= 2:
        return FAIL_GEO_OR_WAF_BLOCKED, False, f"repeated_tcp_timeout:{consecutive_tcp_timeouts + 1}"

    # 4. SESSION_OR_AUTH_EXPIRED (`auto_fix_eligible = True`)
    if http_status in (401, 302):
        return FAIL_SESSION_OR_AUTH_EXPIRED, True, f"http_{http_status}_auth_redirect"
    if any(hint in final_low for hint in _SESSION_URL_HINTS) and (empty_parse or http_status in (200, 301, 302, 303, 307, 401)):
        return FAIL_SESSION_OR_AUTH_EXPIRED, True, "auth_or_timeout_url"
    for kw in _SESSION_AUTH_KEYWORDS:
        if kw in body_str or kw in body_low or kw in final_low:
            return FAIL_SESSION_OR_AUTH_EXPIRED, True, f"session_keyword:{kw}"

    # 5. URL_OR_PARAM_ERROR (`auto_fix_eligible = True`)
    if http_status in (400, 404, 405, 410):
        return FAIL_URL_OR_PARAM_ERROR, True, f"http_{http_status}"
    for kw in _PARAM_ERROR_KEYWORDS:
        if kw in body_low or kw in body_str:
            return FAIL_URL_OR_PARAM_ERROR, True, f"param_error:{kw}"

    # 6. UPSTREAM_5XX_TRANSIENT (`auto_fix_eligible = False`)
    if http_status in (500, 502, 503, 504, 520, 521, 522, 523, 524):
        return FAIL_UPSTREAM_5XX_TRANSIENT, False, f"http_{http_status}"
    if is_network_exc and not is_code_exc:
        return FAIL_UPSTREAM_5XX_TRANSIENT, False, f"transient_net:{exc_type or 'network'}"

    # 7. RUNTIME_CODE_ERROR (`auto_fix_eligible = True`)
    if exception is not None and (is_code_exc or http_status is None):
        return FAIL_RUNTIME_CODE_ERROR, True, f"runtime_{exc_type or 'Exception'}"

    # 8. DOM_OR_PARSER_ZERO (`auto_fix_eligible = True`)
    if http_status == 200 or empty_parse or missing_fields:
        reason = "missing_required_fields" if missing_fields else "dom_or_parser_zero"
        return FAIL_DOM_OR_PARSER_ZERO, True, reason

    if exception is not None:
        return FAIL_RUNTIME_CODE_ERROR, True, f"runtime_{exc_type}"
    return FAIL_UPSTREAM_5XX_TRANSIENT, False, f"http_{http_status or 'unknown'}"


def _parse_retry_after_seconds(headers: Mapping[str, str]) -> Optional[float]:
    raw = headers.get("retry-after", "").strip()
    if not raw:
        return None
    try:
        val = float(raw)
        return max(0.0, min(val, 60.0))
    except ValueError:
        return None


class FailureGuard:
    """
    Reusable per-target/per-step differential circuit breaker + 5-sample recorder + 12KB failed DOM saver.
    """

    def __init__(
        self,
        *,
        target_id: str,
        step: str = "DETAIL",
        crawler_file: Optional[str] = None,
        failed_dom_dir: str = DEFAULT_FAILED_DOM_DIR,
        now_fn: Optional[Callable[[], datetime]] = None,
        sleep_fn: Optional[Callable[[float], None]] = time.sleep,
        enable_429_backoff: bool = True,
    ) -> None:
        self.target_id = str(target_id or "unknown").strip()
        self.step = str(step or "DETAIL").strip().upper()
        self.crawler_file = crawler_file or resolve_crawler_file(self.target_id)
        self.failed_dom_dir = failed_dom_dir
        self._now_fn = now_fn or (lambda: datetime.now(timezone.utc))
        self._sleep_fn = sleep_fn
        self.enable_429_backoff = enable_429_backoff

        self._lock = threading.Lock()
        self.attempted = 0
        self.succeeded = 0
        self.failed = 0
        self.consecutive_failures = 0
        self.consecutive_tcp_timeouts = 0
        self.backoff_attempts_429 = 0
        self._cooldown_until: float = 0.0
        self.consecutive_by_category: Dict[str, int] = {}
        self.category_counts: Dict[str, int] = {}
        self.last_category: Optional[str] = None
        self.last_reason: str = ""
        self.auto_fix_eligible: bool = False
        self.tripped: bool = False
        self.trip_reason: str = ""
        self.failed_dom_path: Optional[str] = None
        self.samples: List[Dict[str, Any]] = []
        self.maintenance_window_jst = university_maintenance_window(self.target_id)
        self.site_reported_total: Optional[int] = None
        self.reported_partition_total: Optional[int] = None
        self.list_evidence: Dict[str, Any] = {}
        self.detail_codes: set[str] = set()
        self.detail_elapsed_sec = 0.0

    def observe_list_page(self, html: str, url: str, *, method: str = "GET",
                          params: Optional[Mapping] = None, global_total: bool = True) -> None:
        total = parse_site_reported_total(html)
        with self._lock:
            if not self.list_evidence:
                self.list_evidence = {
                    "raw_html": strip_html_for_failed_dom(html),
                    "url": sanitize_url_for_log(url),
                    "method": method,
                    "parameters": sanitize_list_parameters(params),
                }
            if total is not None:
                if global_total and total > 0 and self.site_reported_total is None:
                    self.site_reported_total = total
                elif not global_total and total > 0:
                    self.reported_partition_total = max(total, self.reported_partition_total or 0)

    def record_success(self) -> None:
        with self._lock:
            self.attempted += 1
            self.succeeded += 1
            self.consecutive_failures = 0
            self.consecutive_tcp_timeouts = 0
            self.backoff_attempts_429 = 0
            self.consecutive_by_category.clear()

    def record_failure(
        self,
        *,
        url: str = "",
        method: str = "GET",
        http_status: Optional[int] = None,
        final_url: str = "",
        headers: Optional[Mapping[str, Any]] = None,
        content_type: str = "",
        body_excerpt: str = "",
        raw_html: str = "",
        elapsed_ms: Optional[float] = None,
        exception: Optional[BaseException] = None,
        empty_parse: bool = False,
        missing_fields: bool = False,
        failure_category: Optional[str] = None,
        parameters: Optional[Mapping] = None,
    ) -> str:
        """
        Classify failure, optionally perform 429 backoff, store up to 5 masked samples & <=12KB DOM,
        and raise `CircuitBreakerTripped` immediately when the category threshold is reached.
        """
        now_utc = self._now_fn()
        clean_hdrs = sanitize_headers(headers)
        exc_type = type(exception).__name__ if exception is not None else ""
        exc_msg = mask_sensitive_text(str(exception or ""))[:240]
        body_for_classify = str(body_excerpt or raw_html or "")

        with self._lock:
            tcp_hint = self.consecutive_tcp_timeouts
            category, fixable, short_reason = classify_failure(
                url=url,
                http_status=http_status,
                final_url=final_url,
                headers=clean_hdrs,
                body_excerpt=body_for_classify[:4000],
                exception=exception,
                now_utc=now_utc,
                empty_parse=empty_parse,
                missing_fields=missing_fields,
                consecutive_tcp_timeouts=tcp_hint,
                maintenance_window_jst=self.maintenance_window_jst,
                failure_category=failure_category,
                target_id=self.target_id,
            )

            self.attempted += 1
            self.failed += 1
            self.consecutive_failures += 1
            if "connecttimeout" in f"{exc_type} {exc_msg}".lower() or "tcp timeout" in exc_msg.lower():
                self.consecutive_tcp_timeouts += 1
            else:
                self.consecutive_tcp_timeouts = 0

            self.category_counts[category] = self.category_counts.get(category, 0) + 1
            prev_cat_streak = self.consecutive_by_category.get(category, 0)
            self.consecutive_by_category = {category: prev_cat_streak + 1}

            self.last_category = category
            self.last_reason = short_reason
            self.auto_fix_eligible = fixable

            eff_ct = content_type or clean_hdrs.get("content-type", "")
            is_coverage_failure = failure_category in COMPLETENESS_FAILURES
            if is_coverage_failure or len(self.samples) < MAX_FAILURE_SAMPLES:
                raw_snippet = mask_sensitive_text(body_for_classify).strip().replace("\r", " ").replace("\n", " ")
                if is_coverage_failure and len(self.samples) >= MAX_FAILURE_SAMPLES:
                    self.samples.pop()
                self.samples.append(
                    {
                        "url": sanitize_url_for_log(url),
                        "method": str(method or "GET").upper(),
                        "http_status": http_status,
                        "final_url": sanitize_url_for_log(final_url or url),
                        "content_type": str(eff_ct)[:80],
                        "elapsed_ms": round(float(elapsed_ms), 1) if elapsed_ms is not None else None,
                        "exception_type": exc_type,
                        "exception_msg": exc_msg,
                        "category": category,
                        "body_excerpt_200": raw_snippet[:200],
                        "parameters": sanitize_list_parameters(parameters),
                    }
                )

            # Save <=12KB stripped DOM on completeness bottlenecks or first DOM/session error
            if category in (UNDER_CRAWL_THRESHOLD, PARTIAL_TIME_BUDGET, SLOW_CRAWL_BOTTLENECK) and raw_html:
                self.failed_dom_path = save_step_failed_dom(
                    self.target_id, "LIST", raw_html, failed_dom_dir=self.failed_dom_dir,
                )
            elif (
                self.failed_dom_path is None
                and category in (FAIL_DOM_OR_PARSER_ZERO, FAIL_SESSION_OR_AUTH_EXPIRED)
            ):
                dom_source = raw_html or body_excerpt
                if dom_source and dom_source.strip():
                    self.failed_dom_path = save_step_failed_dom(
                        self.target_id,
                        self.step,
                        dom_source,
                        failed_dom_dir=self.failed_dom_dir,
                    )

            cat_streak = self.consecutive_by_category[category]
            should_trip = False
            trip_reason = ""
            if category in (FAIL_NIGHT_MAINTENANCE, FAIL_GEO_OR_WAF_BLOCKED):
                if cat_streak >= 8:
                    should_trip = True
                    trip_reason = f"consecutive_{category}_{cat_streak}>=8"
            elif category == FAIL_RATE_LIMIT_429:
                if cat_streak >= 15:
                    should_trip = True
                    trip_reason = f"consecutive_429_{cat_streak}>=15"
            else:
                if self.consecutive_failures >= 30:
                    should_trip = True
                    trip_reason = f"consecutive_failures_{self.consecutive_failures}>=30"
                elif self.attempted >= 60 and (self.succeeded / max(1, self.attempted)) < 0.05:
                    ratio_pct = round((self.succeeded / self.attempted) * 100.0, 2)
                    should_trip = True
                    trip_reason = f"low_success_ratio_{ratio_pct}%_at_{self.attempted}"

            sleep_sec: Optional[float] = None
            if (
                not should_trip
                and category == FAIL_RATE_LIMIT_429
                and self.enable_429_backoff
                and self._sleep_fn is not None
                and self.backoff_attempts_429 < 2
            ):
                ra = _parse_retry_after_seconds(clean_hdrs)
                sleep_sec = ra if ra is not None else (5.0 if self.backoff_attempts_429 == 0 else 15.0)
                self.backoff_attempts_429 += 1
                self._cooldown_until = max(self._cooldown_until, time.monotonic() + float(sleep_sec))

            if should_trip:
                self.tripped = True
                self.trip_reason = trip_reason or short_reason
                report = self._build_entry_unlocked(now_utc=now_utc)
                line = (
                    f"[CIRCUIT_BREAKER] target={self.target_id} step={self.step} "
                    f"category={category} fixable={str(fixable).lower()} "
                    f"ok={self.succeeded} fail={self.failed} reason={self.trip_reason}"
                )
                print(line, flush=True)
                raise CircuitBreakerTripped(
                    target_id=self.target_id,
                    step=self.step,
                    category=category,
                    auto_fix_eligible=fixable,
                    attempted=self.attempted,
                    succeeded=self.succeeded,
                    failed=self.failed,
                    reason=self.trip_reason,
                    report=report,
                )

        if sleep_sec and sleep_sec > 0 and self._sleep_fn is not None:
            self._sleep_fn(sleep_sec)

        return category

    def record_detail_code(self, code: str) -> None:
        """Thread-safe registration of a valid detail-enriched course code."""
        cleaned = str(code or "").strip()
        if not cleaned:
            return
        with self._lock:
            self.detail_codes.add(cleaned)

    def wait_cooldown(self) -> float:
        """Wait if another worker recently triggered a shared 429 cooldown window."""
        with self._lock:
            remaining = self._cooldown_until - time.monotonic()
        if remaining > 0 and self._sleep_fn is not None:
            capped = min(remaining, 30.0)
            self._sleep_fn(capped)
            return capped
        return 0.0

    def _build_entry_unlocked(self, *, now_utc: Optional[datetime] = None) -> Dict[str, Any]:
        ref_jst = (now_utc or self._now_fn()).astimezone(JST)
        cat = self.last_category or (
            max(self.category_counts, key=lambda k: self.category_counts[k])
            if self.category_counts
            else FAIL_RUNTIME_CODE_ERROR
        )
        fixable = AUTO_FIX_ELIGIBLE_MAP.get(cat, False)
        return {
            "target_id": self.target_id,
            "crawler_file": self.crawler_file,
            "step": self.step,
            "category": cat,
            "auto_fix_eligible": fixable,
            "tripped": self.tripped,
            "trip_reason": self.trip_reason or self.last_reason,
            "counts": {
                "attempted": self.attempted,
                "succeeded": self.succeeded,
                "failed": self.failed,
            },
            "jst_time": ref_jst.isoformat(timespec="seconds"),
            "failed_dom_path": self.failed_dom_path,
            "repro_cmd": f"python scripts/komanavi_launcher.py --univ {self.target_id} --dry-run --max-pages 1",
            "samples": list(self.samples[:MAX_FAILURE_SAMPLES]),
        }

    def to_diagnostic_entry(self) -> Dict[str, Any]:
        with self._lock:
            return self._build_entry_unlocked()


# ---------------------------------------------------------------------------
# Thread-Local Active Guard Binding (automatic DETAIL capture across crawlers)
# ---------------------------------------------------------------------------
_ACTIVE_GUARD_LOCAL = threading.local()


def set_active_failure_guard(guard: Optional[FailureGuard]) -> None:
    _ACTIVE_GUARD_LOCAL.guard = guard


def get_active_failure_guard() -> Optional[FailureGuard]:
    return getattr(_ACTIVE_GUARD_LOCAL, "guard", None)


def sanitize_list_parameters(params: Optional[Mapping]) -> Dict[str, str]:
    safe = re.compile(
        r"(?:value\()?(?:year|nendo|crclm|faculty|term|semester|page|pagesize|shownum|"
        r"weekday|period|opening|department|kamokukbn)\)?", re.IGNORECASE,
    )
    output = {}
    for key, value in list((params or {}).items())[:40]:
        name, val = mask_sensitive_text(str(key))[:80], str(value)
        output[name] = val if safe.fullmatch(name) and re.fullmatch(r"[A-Za-z0-9_,.-]{1,32}", val) else "[REDACTED]"
    return output


# ---------------------------------------------------------------------------
# ANTIGRAVITY AUTO-FIX PAYLOAD Builder & Emitters
# ---------------------------------------------------------------------------
def build_autofix_payload(
    entries: Sequence[Dict[str, Any]],
    *,
    shard_or_run: str = "run",
    now_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Assemble ultra-compact, masked diagnostic payload ready to paste into Antigravity."""
    ref_jst = (now_utc or datetime.now(timezone.utc)).astimezone(JST)
    sanitized_entries: List[Dict[str, Any]] = []
    fixable_count = 0
    env_count = 0

    for raw in entries:
        if not isinstance(raw, dict):
            continue
        tid = str(raw.get("target_id") or raw.get("university_id") or "unknown").strip()
        cat = str(raw.get("category") or FAIL_RUNTIME_CODE_ERROR).strip()
        fixable = bool(raw.get("auto_fix_eligible", AUTO_FIX_ELIGIBLE_MAP.get(cat, False)))
        if fixable:
            fixable_count += 1
        else:
            env_count += 1
        counts = raw.get("counts") if isinstance(raw.get("counts"), dict) else {}
        coverage_in = raw.get("coverage") if isinstance(raw.get("coverage"), dict) else {}
        coverage = {
            key: coverage_in[key] for key in (
                "discovered", "crawled", "detail_completed", "site_reported_total", "min_expected_courses",
                "detail_completion_ratio", "max_reported_partition_total", "detail_elapsed_sec",
                "per_detail_sec", "estimated_full_min",
            ) if key in coverage_in and (coverage_in[key] is None or isinstance(coverage_in[key], (int, float)))
        }
        if isinstance(coverage_in.get("failure_categories"), (list, tuple)):
            coverage["failure_categories"] = [cat for cat in coverage_in["failure_categories"]
                                              if isinstance(cat, str) and cat in COMPLETENESS_FAILURES]
        samples_in = raw.get("samples") if isinstance(raw.get("samples"), list) else []
        clean_samples: List[Dict[str, Any]] = []
        for s in samples_in[:MAX_FAILURE_SAMPLES]:
            if not isinstance(s, dict):
                continue
            clean_samples.append(
                {
                    "url": sanitize_url_for_log(s.get("url")),
                    "method": str(s.get("method") or "GET").upper(),
                    "http_status": s.get("http_status"),
                    "final_url": sanitize_url_for_log(s.get("final_url")),
                    "content_type": mask_sensitive_text(str(s.get("content_type") or ""))[:80],
                    "elapsed_ms": s.get("elapsed_ms"),
                    "exception_type": str(s.get("exception_type") or ""),
                    "exception_msg": mask_sensitive_text(str(s.get("exception_msg") or ""))[:240],
                    "category": str(s.get("category") or cat),
                    "body_excerpt_200": mask_sensitive_text(str(s.get("body_excerpt_200") or ""))[:200],
                    "parameters": sanitize_list_parameters(
                        s.get("parameters") if isinstance(s.get("parameters"), dict) else None
                    ),
                }
            )
        sanitized_entries.append(
            {
                "target_id": tid,
                "crawler_file": str(raw.get("crawler_file") or resolve_crawler_file(tid)),
                "step": str(raw.get("step") or "DETAIL").upper(),
                "category": cat,
                "auto_fix_eligible": fixable,
                "counts": {
                    "attempted": int(counts.get("attempted") or 0),
                    "succeeded": int(counts.get("succeeded") or 0),
                    "failed": int(counts.get("failed") or 0),
                },
                "jst_time": str(raw.get("jst_time") or ref_jst.isoformat(timespec="seconds")),
                "failed_dom_path": raw.get("failed_dom_path"),
                "repro_cmd": str(
                    raw.get("repro_cmd")
                    or f"python scripts/komanavi_launcher.py --univ {tid} --dry-run --max-pages 1"
                ),
                "samples": clean_samples,
                **({"coverage": coverage} if coverage else {}),
            }
        )

    return {
        "schema_version": "autofix_payload_v1",
        "shard_or_run": str(shard_or_run or "run"),
        "generated_at_jst": ref_jst.isoformat(timespec="seconds"),
        "total_issues": len(sanitized_entries),
        "auto_fix_eligible_count": fixable_count,
        "external_env_count": env_count,
        "targets": sanitized_entries,
    }


def render_github_step_summary(payload: Mapping[str, Any]) -> str:
    """Render Markdown summary table + collapsible `<details>` JSON block for `$GITHUB_STEP_SUMMARY`."""
    targets = payload.get("targets") if isinstance(payload.get("targets"), list) else []
    run_lbl = payload.get("shard_or_run") or "run"
    lines: List[str] = [
        f"### KomaNavi SRE Failure & Circuit Breaker Report (`{run_lbl}`)",
        "",
        "| 대상 | 단계 | 원인분류 | 코드수정필요 | 성공/실패 | 권장조치 |",
        "|---|---|---|:---:|:---:|---|",
    ]
    for item in targets:
        if not isinstance(item, dict):
            continue
        cnt = item.get("counts") or {}
        ok_n = int(cnt.get("succeeded") or 0)
        fail_n = int(cnt.get("failed") or 0)
        cat = str(item.get("category") or FAIL_RUNTIME_CODE_ERROR)
        fixable = bool(item.get("auto_fix_eligible", False))
        fix_lbl = "YES (`auto_fix`)" if fixable else "NO (환경/외부)"
        action = RECOMMENDED_ACTIONS.get(cat, "로그 및 샘플 URL 확인")
        lines.append(
            f"| `{item.get('target_id')}` | `{item.get('step')}` | `{cat}` | {fix_lbl} | {ok_n} / {fail_n} | {action} |"
        )
    json_str = json.dumps(payload, ensure_ascii=False, indent=2)
    lines.extend(
        [
            "",
            "> **Antigravity 자동 수리:** 아래 `ANTIGRAVITY AUTO-FIX PAYLOAD` JSON을 Antigravity에 그대로 붙여넣으면 워크스페이스 스킬(`.agents/skills/crawler-autofix/SKILL.md`)이 사전 필터링(`auto_fix_eligible`) → 근본 수정 → `repro_cmd` 스모크 검증 → 5열 보고 표까지 자동 실행합니다.",
            "",
            "<details>",
            "<summary>ANTIGRAVITY AUTO-FIX PAYLOAD (클릭해 복사)</summary>",
            "",
            "```json",
            json_str,
            "```",
            "",
            "</details>",
            "",
        ]
    )
    return "\n".join(lines)


def emit_autofix_outputs(
    entries: Sequence[Dict[str, Any]],
    *,
    shard_or_run: str = "run",
    diagnostics_dir: str = DEFAULT_DIAGNOSTICS_DIR,
    step_summary_path: Optional[str] = None,
    emit_stdout: bool = True,
    now_utc: Optional[datetime] = None,
) -> Optional[Dict[str, Any]]:
    """
    When `entries` is non-empty, build payload and emit to:
      1) stdout (`=== ANTIGRAVITY AUTO-FIX PAYLOAD START/END ===`)
      2) `data/diagnostics/autofix_payload_<shard_or_run>.json`
      3) `$GITHUB_STEP_SUMMARY` (when env/arg provided)
    """
    valid_entries = [e for e in entries if isinstance(e, dict)]
    if not valid_entries:
        return None

    payload = build_autofix_payload(valid_entries, shard_or_run=shard_or_run, now_utc=now_utc)
    json_blob = json.dumps(payload, ensure_ascii=False, indent=2)

    safe_shard = re.sub(r"[^a-zA-Z0-9_\-.]", "_", str(shard_or_run or "run").strip()) or "run"
    os.makedirs(diagnostics_dir, exist_ok=True)
    out_file = os.path.join(diagnostics_dir, f"autofix_payload_{safe_shard}.json")
    tmp_file = f"{out_file}.{os.getpid()}.{threading.get_ident()}.tmp"
    with open(tmp_file, "w", encoding="utf-8") as f:
        f.write(json_blob + "\n")
    os.replace(tmp_file, out_file)

    if emit_stdout:
        print("=== ANTIGRAVITY AUTO-FIX PAYLOAD START ===", flush=True)
        print(json_blob, flush=True)
        print("=== ANTIGRAVITY AUTO-FIX PAYLOAD END ===", flush=True)

    eff_summary = step_summary_path if step_summary_path is not None else os.environ.get("GITHUB_STEP_SUMMARY")
    if eff_summary:
        md = render_github_step_summary(payload)
        os.makedirs(os.path.dirname(os.path.abspath(eff_summary)), exist_ok=True)
        with open(eff_summary, "a", encoding="utf-8") as sf:
            sf.write(md + "\n")

    return {"payload": payload, "json_path": out_file}
