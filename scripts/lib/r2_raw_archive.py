#!/usr/bin/env python3
"""
KomaNavi Data Pipeline — Cloudflare R2 Private Raw Syllabus Archive (`scripts/lib/r2_raw_archive.py`)
=====================================================================================================
Zero-dependency AWS Signature V4 S3-compatible client for Cloudflare R2:
  - Private bucket `komanavi-raw-syllabi` (NO public URLs ever exposed or attached)
  - Canonical object key: `raw_syllabi/{academic_year}/{univ_id}/{course_id}.json.gz`
  - Deterministic gzip JSON (`sort_keys=True`, `mtime=0`) + SHA-256 `raw_content_hash`
  - Supports `put_object`, `get_object`, `head_object`, `list_objects` with injectable
    transport for offline testing and strict secret redaction on all logs/errors.

Usage:
  python scripts/lib/r2_raw_archive.py --self-test
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import hmac
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

try:
    import requests as _requests
    from requests.adapters import HTTPAdapter as _HTTPAdapter
except ImportError:  # pragma: no cover
    _requests = None  # type: ignore
    _HTTPAdapter = None  # type: ignore

_R2_TLS = threading.local()

SCRIPT_LIB_DIR = Path(__file__).resolve().parent
SCRIPTS_DIR = SCRIPT_LIB_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from lib.db_skip_helper import load_env  # noqa: E402

DEFAULT_R2_BUCKET_RAW = "komanavi-raw-syllabi"
DEFAULT_R2_BUCKET_CATALOG = "komanavi-catalog"
R2_REGION = "auto"
R2_SERVICE = "s3"

_SAFE_KEY_SEG_RE = re.compile(r"[^A-Za-z0-9._\-]+")


def mask_r2_secrets(text: str, extra_secrets: Sequence[str] = ()) -> str:
    """Scrub R2/AWS credentials and env secrets from logs and error strings."""
    out = str(text or "")
    candidates = list(extra_secrets)
    for k in ("R2_SECRET_ACCESS_KEY", "R2_ACCESS_KEY_ID", "SUPABASE_SERVICE_ROLE_KEY", "GEMINI_API_KEY"):
        val = (os.environ.get(k) or "").strip()
        if len(val) >= 8:
            candidates.append(val)
    for sec in candidates:
        if sec and len(sec) >= 8 and sec in out:
            out = out.replace(sec, "[REDACTED_SECRET]")
    out = re.sub(r"(Credential=)[^/,\s]+", r"\1[REDACTED_KEY]", out)
    out = re.sub(r"(Signature=)[0-9a-fA-F]{16,}", r"\1[REDACTED_SIG]", out)
    return out


def _sanitize_key_segment(value: str, fallback: str = "unknown") -> str:
    cleaned = _SAFE_KEY_SEG_RE.sub("_", str(value or "").strip()).strip("._")
    return cleaned[:120] if cleaned else fallback


def build_raw_syllabus_key(academic_year: Any, univ_id: str, course_id: str) -> str:
    """Return canonical Private R2 key: `raw_syllabi/{academic_year}/{univ_id}/{course_id}.json.gz`."""
    yr = _sanitize_key_segment(str(academic_year), "2026")
    uid = _sanitize_key_segment(univ_id, "unknown_univ")
    cid = _sanitize_key_segment(course_id, "unknown_course")
    return f"raw_syllabi/{yr}/{uid}/{cid}.json.gz"


def compute_raw_content_hash(payload: Any) -> str:
    """Compute deterministic SHA-256 hex digest of a syllabus payload or string."""
    if isinstance(payload, bytes):
        raw_bytes = payload
    elif isinstance(payload, str):
        raw_bytes = payload.encode("utf-8", errors="replace")
    else:
        raw_bytes = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode(
            "utf-8", errors="replace"
        )
    return hashlib.sha256(raw_bytes).hexdigest()


def pack_raw_syllabus_gz(course: Dict[str, Any]) -> Tuple[bytes, str]:
    """
    Serialize full raw syllabus record into deterministic gzip JSON (`mtime=0`)
    and return `(gz_bytes, raw_content_hash)`.
    """
    payload = {
        "university_id": str(course.get("university_id") or ""),
        "academic_year": str(course.get("academic_year") or ""),
        "course_code": str(course.get("course_code") or course.get("code") or ""),
        "title": str(course.get("title") or ""),
        "professor_name": course.get("professor_name") or course.get("professor"),
        "faculty_name": course.get("faculty_name") or course.get("faculty"),
        "semester": course.get("semester") or course.get("term"),
        "day": course.get("day"),
        "period": course.get("period"),
        "credits": course.get("credits"),
        "room": course.get("room"),
        "eval_breakdown": course.get("eval_breakdown"),
        "exam_info": course.get("exam_info"),
        "attendance_policy": course.get("attendance_policy"),
        "syllabus_url": course.get("syllabus_url"),
        "raw_syllabus_text": str(course.get("raw_syllabus_text") or ""),
    }
    canonical_json = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode(
        "utf-8", errors="replace"
    )
    content_hash = hashlib.sha256(canonical_json).hexdigest()
    gz_bytes = gzip.compress(canonical_json, compresslevel=9, mtime=0)
    return gz_bytes, content_hash


def unpack_raw_syllabus_gz(gz_bytes: bytes) -> Dict[str, Any]:
    """Decompress gzip JSON object retrieved from `komanavi-raw-syllabi` (also tolerates pre-decompressed JSON)."""
    raw = gzip.decompress(gz_bytes) if gz_bytes[:2] == b"\x1f\x8b" else gz_bytes
    data = json.loads(raw.decode("utf-8"))
    if not isinstance(data, dict):
        raise ValueError("Raw syllabus archive payload must be a JSON object")
    return data


@dataclass(frozen=True)
class R2Config:
    account_id: str
    access_key_id: str
    secret_access_key: str
    bucket_raw: str = DEFAULT_R2_BUCKET_RAW
    bucket_catalog: str = DEFAULT_R2_BUCKET_CATALOG

    @property
    def endpoint_host(self) -> str:
        return f"{self.account_id}.r2.cloudflarestorage.com"

    @property
    def endpoint_url(self) -> str:
        return f"https://{self.endpoint_host}"

    def __repr__(self) -> str:
        return (
            f"R2Config(account_id={self.account_id!r}, access_key_id='***', "
            f"secret_access_key='***', bucket_raw={self.bucket_raw!r}, bucket_catalog={self.bucket_catalog!r})"
        )

    @classmethod
    def from_env(cls, *, load_dotenv: bool = True) -> "R2Config":
        if load_dotenv:
            load_env()
        account_id = (os.environ.get("R2_ACCOUNT_ID") or "").strip()
        access_key = (os.environ.get("R2_ACCESS_KEY_ID") or "").strip()
        secret_key = (os.environ.get("R2_SECRET_ACCESS_KEY") or "").strip()
        bucket_raw = (os.environ.get("R2_BUCKET_RAW") or DEFAULT_R2_BUCKET_RAW).strip() or DEFAULT_R2_BUCKET_RAW
        bucket_catalog = (os.environ.get("R2_BUCKET_CATALOG") or DEFAULT_R2_BUCKET_CATALOG).strip() or DEFAULT_R2_BUCKET_CATALOG
        if not account_id or not access_key or not secret_key:
            raise RuntimeError("Missing R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, or R2_SECRET_ACCESS_KEY in environment")
        return cls(
            account_id=account_id,
            access_key_id=access_key,
            secret_access_key=secret_key,
            bucket_raw=bucket_raw,
            bucket_catalog=bucket_catalog,
        )


def _hmac_sha256(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def _signing_key(secret_key: str, date_stamp: str, region: str = R2_REGION, service: str = R2_SERVICE) -> bytes:
    k_date = _hmac_sha256(("AWS4" + secret_key).encode("utf-8"), date_stamp)
    k_region = _hmac_sha256(k_date, region)
    k_service = _hmac_sha256(k_region, service)
    return _hmac_sha256(k_service, "aws4_request")


def sign_s3_v4_request(
    config: R2Config,
    method: str,
    bucket: str,
    key: str = "",
    *,
    query_params: Optional[Dict[str, str]] = None,
    payload: bytes = b"",
    extra_headers: Optional[Dict[str, str]] = None,
    now_utc: Optional[datetime] = None,
) -> Tuple[str, Dict[str, str]]:
    """Build full URL and AWS Signature V4 headers for Cloudflare R2 path-style S3 requests."""
    ref_now = now_utc or datetime.now(timezone.utc)
    amz_date = ref_now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = ref_now.strftime("%Y%m%d")

    encoded_bucket = urllib.parse.quote(bucket.strip("/"), safe="")
    encoded_key = "/".join(urllib.parse.quote(seg, safe="-_.~") for seg in key.lstrip("/").split("/") if seg)
    canonical_uri = f"/{encoded_bucket}/{encoded_key}" if encoded_key else f"/{encoded_bucket}"

    sorted_q = sorted((str(k), str(v)) for k, v in (query_params or {}).items())
    canonical_querystring = "&".join(
        f"{urllib.parse.quote(k, safe='-_.~')}={urllib.parse.quote(v, safe='-_.~')}" for k, v in sorted_q
    )

    payload_hash = hashlib.sha256(payload).hexdigest()
    headers_lower: Dict[str, str] = {
        "host": config.endpoint_host,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    for hk, hv in (extra_headers or {}).items():
        if hv is not None and str(hv).strip():
            headers_lower[hk.strip().lower()] = str(hv).strip()

    sorted_hdrs = sorted(headers_lower.items())
    canonical_headers = "".join(f"{k}:{v}\n" for k, v in sorted_hdrs)
    signed_headers = ";".join(k for k, _ in sorted_hdrs)

    canonical_request = "\n".join(
        [
            method.upper(),
            canonical_uri,
            canonical_querystring,
            canonical_headers,
            signed_headers,
            payload_hash,
        ]
    )

    credential_scope = f"{date_stamp}/{R2_REGION}/{R2_SERVICE}/aws4_request"
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )
    signature = hmac.new(
        _signing_key(config.secret_access_key, date_stamp),
        string_to_sign.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    auth_header = (
        f"AWS4-HMAC-SHA256 Credential={config.access_key_id}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )

    out_headers = dict(headers_lower)
    out_headers["Authorization"] = auth_header
    full_url = f"{config.endpoint_url}{canonical_uri}"
    if canonical_querystring:
        full_url = f"{full_url}?{canonical_querystring}"
    return full_url, out_headers


TransportFn = Callable[[str, str, Dict[str, str], bytes, float], Tuple[int, Dict[str, str], bytes]]


def _get_keepalive_session() -> Any:
    if _requests is None:
        return None
    sess = getattr(_R2_TLS, "session", None)
    if sess is None:
        sess = _requests.Session()
        if _HTTPAdapter is not None:
            adapter = _HTTPAdapter(pool_connections=16, pool_maxsize=16)
            sess.mount("https://", adapter)
            sess.mount("http://", adapter)
        _R2_TLS.session = sess
    return sess


def _default_urllib_transport(
    method: str,
    url: str,
    headers: Dict[str, str],
    body: bytes,
    timeout: float,
) -> Tuple[int, Dict[str, str], bytes]:
    sess = _get_keepalive_session()
    if sess is not None:
        # Read raw wire bytes (`decode_content=False`) so `.json.gz` objects stored with
        # `Content-Encoding: gzip` are NOT silently auto-decompressed before callers inspect them,
        # while still releasing the socket cleanly back to the Keep-Alive pool.
        with sess.request(
            method=method.upper(),
            url=url,
            headers=headers,
            data=body if method.upper() in ("PUT", "POST") else None,
            timeout=timeout,
            allow_redirects=False,
            stream=True,
        ) as resp:
            raw_bytes = resp.raw.read(decode_content=False)
            return resp.status_code, dict(resp.headers.items()), raw_bytes
    req = urllib.request.Request(
        url,
        data=body if method.upper() in ("PUT", "POST") else None,
        headers=headers,
        method=method.upper(),
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, dict(resp.headers.items()), resp.read()
    except urllib.error.HTTPError as exc:
        err_body = exc.read()
        return exc.code, dict(exc.headers.items()), err_body


class R2ObjectNotFoundError(RuntimeError):
    """The requested object was absent from R2."""


class R2SigV4Client:
    """Minimal S3-compatible R2 client supporting Private raw archive and Static catalog uploads."""

    def __init__(
        self,
        config: R2Config,
        *,
        transport_fn: Optional[TransportFn] = None,
        timeout_sec: float = 30.0,
    ) -> None:
        self.config = config
        self._transport = transport_fn or _default_urllib_transport
        self.timeout_sec = float(timeout_sec)

    def put_object(
        self,
        bucket: str,
        key: str,
        body: bytes,
        *,
        content_type: str = "application/octet-stream",
        cache_control: Optional[str] = None,
        content_encoding: Optional[str] = None,
        metadata: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        extra: Dict[str, str] = {"content-type": content_type}
        if cache_control:
            extra["cache-control"] = cache_control
        if content_encoding:
            extra["content-encoding"] = content_encoding
        for mk, mv in (metadata or {}).items():
            extra[f"x-amz-meta-{_sanitize_key_segment(mk).lower()}"] = str(mv)

        status, resp_headers, resp_body = 0, {}, b""
        for attempt in range(2):
            url, headers = sign_s3_v4_request(self.config, "PUT", bucket, key, payload=body, extra_headers=extra)
            try:
                status, resp_headers, resp_body = self._transport("PUT", url, headers, body, self.timeout_sec)
                if status not in (500, 502, 503, 504):
                    break
            except OSError:
                if attempt == 1:
                    raise
            if attempt == 0:
                time.sleep(0.6)
        if status not in (200, 201, 204):
            detail = mask_r2_secrets(resp_body.decode("utf-8", errors="replace")[:300], [self.config.secret_access_key])
            raise RuntimeError(f"R2 PUT {bucket}/{key} failed (HTTP {status}): {detail}")
        return {
            "bucket": bucket,
            "key": key,
            "bytes": len(body),
            "etag": (resp_headers.get("ETag") or resp_headers.get("etag") or "").strip('"'),
        }

    def get_object(self, bucket: str, key: str) -> bytes:
        status, resp_body = 0, b""
        for attempt in range(2):
            url, headers = sign_s3_v4_request(self.config, "GET", bucket, key)
            try:
                status, _, resp_body = self._transport("GET", url, headers, b"", self.timeout_sec)
                if status not in (500, 502, 503, 504):
                    break
            except OSError:
                if attempt == 1:
                    raise
            if attempt == 0:
                time.sleep(0.6)
        if status == 404:
            raise R2ObjectNotFoundError(f"R2 GET {bucket}/{key} failed (HTTP 404)")
        if status != 200:
            detail = mask_r2_secrets(resp_body.decode("utf-8", errors="replace")[:300], [self.config.secret_access_key])
            raise RuntimeError(f"R2 GET {bucket}/{key} failed (HTTP {status}): {detail}")
        return resp_body

    def head_object(self, bucket: str, key: str) -> Optional[Dict[str, str]]:
        url, headers = sign_s3_v4_request(self.config, "HEAD", bucket, key)
        status, resp_headers, _ = self._transport("HEAD", url, headers, b"", self.timeout_sec)
        if status == 404:
            return None
        if status != 200:
            raise RuntimeError(f"R2 HEAD {bucket}/{key} failed (HTTP {status})")
        return resp_headers

    def delete_object(self, bucket: str, key: str) -> bool:
        """Delete an object key from R2 (`204`/`200`/`404` treated as idempotent success)."""
        url, headers = sign_s3_v4_request(self.config, "DELETE", bucket, key)
        status, _, resp_body = self._transport("DELETE", url, headers, b"", self.timeout_sec)
        if status in (200, 204, 404):
            return True
        detail = mask_r2_secrets(resp_body.decode("utf-8", errors="replace")[:300], [self.config.secret_access_key])
        raise RuntimeError(f"R2 DELETE {bucket}/{key} failed (HTTP {status}): {detail}")

    def list_objects(self, bucket: str, prefix: str = "", *, max_keys: int = 1000) -> List[Dict[str, Any]]:
        """List object keys under `prefix` using S3 ListObjectsV2 pagination."""
        keys: List[Dict[str, Any]] = []
        continuation_token: Optional[str] = None
        while True:
            q: Dict[str, str] = {"list-type": "2", "max-keys": str(min(1000, max(1, int(max_keys))))}
            if prefix:
                q["prefix"] = prefix
            if continuation_token:
                q["continuation-token"] = continuation_token
            url, headers = sign_s3_v4_request(self.config, "GET", bucket, "", query_params=q)
            status, _, resp_body = self._transport("GET", url, headers, b"", self.timeout_sec)
            if status != 200:
                detail = mask_r2_secrets(resp_body.decode("utf-8", errors="replace")[:300], [self.config.secret_access_key])
                raise RuntimeError(f"R2 LIST {bucket} failed (HTTP {status}): {detail}")

            root = ET.fromstring(resp_body.decode("utf-8", errors="replace"))
            ns = ""
            if root.tag.startswith("{"):
                ns = root.tag.split("}", 1)[0] + "}"
            for item in root.findall(f"{ns}Contents"):
                k_el = item.find(f"{ns}Key")
                s_el = item.find(f"{ns}Size")
                e_el = item.find(f"{ns}ETag")
                if k_el is not None and k_el.text:
                    keys.append(
                        {
                            "key": k_el.text,
                            "size": int(s_el.text) if (s_el is not None and (s_el.text or "").isdigit()) else 0,
                            "etag": (e_el.text or "").strip('"') if e_el is not None else "",
                        }
                    )
            trunc_el = root.find(f"{ns}IsTruncated")
            next_el = root.find(f"{ns}NextContinuationToken")
            if trunc_el is not None and (trunc_el.text or "").lower() == "true" and next_el is not None and next_el.text:
                continuation_token = next_el.text
            else:
                break
        return keys


def archive_course_raw_to_r2(
    course: Dict[str, Any],
    academic_year: Any,
    univ_id: str,
    *,
    client: Optional[R2SigV4Client] = None,
) -> Dict[str, Any]:
    """
    Archive one course's full syllabus text as gzip JSON into Private bucket `komanavi-raw-syllabi`.
    Returns `{raw_r2_key, raw_content_hash, bytes}` (never returns any public URL).
    """
    r2 = client or R2SigV4Client(R2Config.from_env())
    cid = str(course.get("id") or course.get("course_code") or course.get("code") or "").strip()
    if not cid:
        raise ValueError("Course record must contain `id` or `course_code` for R2 raw archival")
    key = build_raw_syllabus_key(academic_year, univ_id, cid)
    gz_bytes, content_hash = pack_raw_syllabus_gz(course)
    put_res = r2.put_object(
        r2.config.bucket_raw,
        key,
        gz_bytes,
        content_type="application/gzip",
        metadata={"content-sha256": content_hash},
    )
    return {
        "raw_r2_key": key,
        "raw_content_hash": content_hash,
        "bytes": put_res["bytes"],
        "bucket": r2.config.bucket_raw,
    }


def archive_courses_batch_to_r2(
    courses: Sequence[Dict[str, Any]],
    academic_year: Any,
    univ_id: str,
    *,
    client: Optional[R2SigV4Client] = None,
    existing_hashes: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """
    Archive changed/new courses into `komanavi-raw-syllabi` and annotate each course dict with
    `raw_r2_key` and `raw_content_hash` in place.
    """
    r2 = client or R2SigV4Client(R2Config.from_env())
    known = existing_hashes or {}
    uploaded = 0
    skipped = 0
    total_bytes = 0

    for c in courses:
        cid = str(c.get("id") or c.get("course_code") or c.get("code") or "").strip()
        if not cid:
            continue
        key = build_raw_syllabus_key(academic_year, univ_id, cid)
        gz_bytes, content_hash = pack_raw_syllabus_gz(c)
        c["raw_r2_key"] = key
        c["raw_content_hash"] = content_hash
        if known.get(cid) == content_hash:
            skipped += 1
            continue
        r2.put_object(
            r2.config.bucket_raw,
            key,
            gz_bytes,
            content_type="application/gzip",
            metadata={"content-sha256": content_hash},
        )
        uploaded += 1
        total_bytes += len(gz_bytes)

    return {"uploaded": uploaded, "skipped_unchanged": skipped, "bytes": total_bytes}


def fetch_course_raw_from_r2(
    raw_r2_key: str,
    *,
    client: Optional[R2SigV4Client] = None,
) -> Dict[str, Any]:
    """Download and decompress a raw syllabus JSON record from Private bucket `komanavi-raw-syllabi`."""
    r2 = client or R2SigV4Client(R2Config.from_env())
    gz_bytes = r2.get_object(r2.config.bucket_raw, raw_r2_key)
    return unpack_raw_syllabus_gz(gz_bytes)


def run_self_test() -> None:
    """Verify SigV4 signing, Private key format, gzip round-trip, hash determinism, and secret masking."""
    cfg = R2Config(
        account_id="acc1234567890",
        access_key_id="AKIA_TEST_ACCESS_KEY",
        secret_access_key="SUPER_SECRET_R2_KEY_VALUE_9999",
    )
    assert "SUPER_SECRET_R2_KEY_VALUE_9999" not in repr(cfg)

    store: Dict[Tuple[str, str], bytes] = {}

    def fake_transport(method: str, url: str, headers: Dict[str, str], body: bytes, _timeout: float) -> Tuple[int, Dict[str, str], bytes]:
        assert "Authorization" in headers and headers["Authorization"].startswith("AWS4-HMAC-SHA256 ")
        parsed = urllib.parse.urlparse(url)
        parts = parsed.path.lstrip("/").split("/", 1)
        bucket = parts[0]
        key = parts[1] if len(parts) > 1 else ""
        if method == "PUT":
            store[(bucket, key)] = body
            return 200, {"ETag": f'"{hashlib.md5(body).hexdigest()}"'}, b""
        if method == "GET" and parsed.query and "list-type=2" in parsed.query:
            qs = urllib.parse.parse_qs(parsed.query)
            pref = (qs.get("prefix") or [""])[0]
            items = [
                f"<Contents><Key>{k}</Key><Size>{len(v)}</Size><ETag>\"abc\"</ETag></Contents>"
                for (b, k), v in sorted(store.items())
                if b == bucket and k.startswith(pref)
            ]
            xml_body = f"<ListBucketResult><IsTruncated>false</IsTruncated>{''.join(items)}</ListBucketResult>".encode("utf-8")
            return 200, {}, xml_body
        if method == "GET":
            if (bucket, key) not in store:
                return 404, {}, b"NoSuchKey"
            return 200, {}, store[(bucket, key)]
        if method == "HEAD":
            return (200, {"Content-Length": str(len(store[(bucket, key)]))}, b"") if (bucket, key) in store else (404, {}, b"")
        return 405, {}, b""

    client = R2SigV4Client(cfg, transport_fn=fake_transport)
    sample = {
        "university_id": "ritsumei",
        "academic_year": "2026",
        "course_code": "11849",
        "title": "専門演習Ⅰ",
        "professor_name": "立命館 太郎",
        "raw_syllabus_text": "定期試験70%、レポート30%。出席重視。" * 30,
    }
    res = archive_course_raw_to_r2(sample, 2026, "ritsumei", client=client)
    assert res["raw_r2_key"] == "raw_syllabi/2026/ritsumei/11849.json.gz"
    assert len(res["raw_content_hash"]) == 64 and res["bucket"] == DEFAULT_R2_BUCKET_RAW

    restored = fetch_course_raw_from_r2(res["raw_r2_key"], client=client)
    assert restored["course_code"] == "11849" and restored["title"] == "専門演習Ⅰ"

    # Batch skip test on identical hash
    batch_res = archive_courses_batch_to_r2(
        [dict(sample)],
        2026,
        "ritsumei",
        client=client,
        existing_hashes={"11849": res["raw_content_hash"]},
    )
    assert batch_res["uploaded"] == 0 and batch_res["skipped_unchanged"] == 1

    listed = client.list_objects(DEFAULT_R2_BUCKET_RAW, prefix="raw_syllabi/2026/ritsumei/")
    assert len(listed) == 1 and listed[0]["key"] == res["raw_r2_key"]

    masked = mask_r2_secrets(
        "Credential=AKIA_TEST_ACCESS_KEY/20261203 Signature=abcdef0123456789abcdef secret=SUPER_SECRET_R2_KEY_VALUE_9999",
        [cfg.secret_access_key],
    )
    assert "SUPER_SECRET_R2_KEY_VALUE_9999" not in masked and "[REDACTED_KEY]" in masked and "[REDACTED_SIG]" in masked

    print(
        "[SELF-TEST PASSED] r2_raw_archive.py verified "
        "(SigV4=OK, PrivateKey=OK, GzipRoundTrip=OK, HashSkip=OK, ListObjectsV2=OK, SecretMask=OK)."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi R2 Private Raw Syllabus Archive Utility")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
