#!/usr/bin/env python3
"""
Offline Campus POI Static Bundle Generator (OSM Overpass -> R2 static JSON).

Eliminates client-side Nominatim/Overpass parallel storms by pre-building one static
JSON file per university (`poi/{univ_id}.json`) matching `CampusStaticPoiBundleV1`
in `src/lib/campusPlaceSearch.ts`.

Usage:
  # Validate all 55 universities & campus specs without external network calls
  python scripts/generate_campus_poi_bundles.py --dry-run

  # Build static POI bundles locally for specific universities (polite >= 2.5s delay)
  python scripts/generate_campus_poi_bundles.py --univ ritsumei,doshisha --out-dir data/poi_bundles

  # Build and upload to Cloudflare R2 public catalog bucket (`komanavi-catalog/poi/{univ_id}.json`)
  # Supports automatic multi-mirror Overpass fallback, .env R2 credential discovery, and --resume
  python scripts/generate_campus_poi_bundles.py --upload-r2
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import pathlib
import re
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Sequence

try:
    import tomllib  # Python 3.11+
except ImportError:  # pragma: no cover
    tomllib = None  # type: ignore

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
CAMPUS_CATALOG_PATH = REPO_ROOT / "src" / "data" / "universityCampusCatalog.json"
DEFAULT_OUT_DIR = REPO_ROOT / "data" / "poi_bundles"
DEFAULT_RADIUS_METERS = 1500
DEFAULT_R2_BUCKET_CATALOG = "komanavi-catalog"

OVERPASS_ENDPOINT = "https://overpass-api.de/api/interpreter"
OVERPASS_FALLBACK_ENDPOINTS: tuple[str, ...] = (
    OVERPASS_ENDPOINT,
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.openstreetmap.ru/api/interpreter",
)
USER_AGENT = "KomaNavi-POI-Bundler/1.0 (+https://komanavi.app)"

ENV_SEARCH_ORDER: tuple[str, ...] = (
    ".env.local",
    ".env.production",
    ".env.development",
    ".env",
)
WRANGLER_TOML_PATH = REPO_ROOT / "workers" / "media-api" / "wrangler.toml"
_ENV_LINE_RE = re.compile(r"^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$")
_TOML_KV_RE = re.compile(r'^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"([^"\r\n]*)"')

_R2_S3_CLIENT_CACHE: dict[tuple[str, str, str], Any] = {}


def _strip_env_value(raw: str) -> str:
    s = raw.strip()
    if len(s) >= 2 and s[0] == s[-1] and s[0] in ('"', "'"):
        return s[1:-1].strip()
    if " #" in s:
        s = s.split(" #", 1)[0].rstrip()
    return s


def _parse_dotenv_file(path: pathlib.Path) -> dict[str, str]:
    parsed: dict[str, str] = {}
    if not path.is_file():
        return parsed
    try:
        text = path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return parsed
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        match = _ENV_LINE_RE.match(stripped)
        if not match:
            continue
        key, raw_val = match.group(1), match.group(2)
        val = _strip_env_value(raw_val)
        if val:
            parsed[key] = val
    return parsed


def _parse_wrangler_vars(path: pathlib.Path = WRANGLER_TOML_PATH) -> dict[str, str]:
    """Read non-secret `[vars]` and bucket hints from wrangler.toml without touching files."""
    out: dict[str, str] = {}
    if not path.is_file():
        return out
    try:
        raw_bytes = path.read_bytes()
    except OSError:
        return out

    if tomllib is not None:
        try:
            doc = tomllib.loads(raw_bytes.decode("utf-8", errors="ignore"))
            if isinstance(doc, dict):
                top_acct = doc.get("account_id")
                if isinstance(top_acct, str) and top_acct.strip():
                    out.setdefault("R2_ACCOUNT_ID", top_acct.strip())
                vars_block = doc.get("vars")
                if isinstance(vars_block, dict):
                    for k, v in vars_block.items():
                        if isinstance(k, str) and isinstance(v, str) and v.strip():
                            out.setdefault(k.strip(), v.strip())
        except Exception:
            pass

    for line in raw_bytes.decode("utf-8", errors="ignore").splitlines():
        m = _TOML_KV_RE.match(line.strip())
        if m:
            k, v = m.group(1).strip(), m.group(2).strip()
            if k in ("account_id", "R2_ACCOUNT_ID", "R2_BUCKET_CATALOG", "R2_BUCKET_MEDIA") and v:
                mapped_key = "R2_ACCOUNT_ID" if k == "account_id" else k
                out.setdefault(mapped_key, v)
    return out


def hydrate_r2_env_from_repo_files(repo_root: pathlib.Path = REPO_ROOT) -> list[str]:
    """
    Populate missing R2 environment variables in `os.environ` (in-memory only)
    by scanning `.env.local`, `.env.production`, `.env.development`, `.env`,
    and `workers/media-api/wrangler.toml` in priority order. Never writes files
    or prints secret values.
    """
    loaded_sources: list[str] = []
    target_keys = (
        "R2_ACCOUNT_ID",
        "R2_ACCESS_KEY_ID",
        "R2_SECRET_ACCESS_KEY",
        "R2_BUCKET_CATALOG",
    )
    alias_map: dict[str, tuple[str, ...]] = {
        "R2_ACCOUNT_ID": ("R2_ACCOUNT_ID", "CLOUDFLARE_ACCOUNT_ID", "CF_ACCOUNT_ID"),
        "R2_ACCESS_KEY_ID": ("R2_ACCESS_KEY_ID",),
        "R2_SECRET_ACCESS_KEY": ("R2_SECRET_ACCESS_KEY",),
        "R2_BUCKET_CATALOG": ("R2_BUCKET_CATALOG",),
    }

    def need_any() -> bool:
        return any(not (os.environ.get(k) or "").strip() for k in target_keys)

    if not need_any():
        return loaded_sources

    for rel_name in ENV_SEARCH_ORDER:
        env_path = repo_root / rel_name
        parsed = _parse_dotenv_file(env_path)
        if not parsed:
            continue
        used_this_file = False
        for canonical_key in target_keys:
            if (os.environ.get(canonical_key) or "").strip():
                continue
            for alias in alias_map[canonical_key]:
                candidate = (parsed.get(alias) or "").strip()
                if candidate:
                    os.environ[canonical_key] = candidate
                    used_this_file = True
                    break
        if used_this_file:
            loaded_sources.append(rel_name)
        if not need_any():
            return loaded_sources

    wrangler_path = repo_root / "workers" / "media-api" / "wrangler.toml"
    wrangler_hints = _parse_wrangler_vars(wrangler_path)
    if wrangler_hints:
        used_wrangler = False
        for canonical_key in ("R2_ACCOUNT_ID", "R2_BUCKET_CATALOG"):
            if not (os.environ.get(canonical_key) or "").strip():
                candidate = (wrangler_hints.get(canonical_key) or "").strip()
                if candidate:
                    os.environ[canonical_key] = candidate
                    used_wrangler = True
        if used_wrangler:
            loaded_sources.append("workers/media-api/wrangler.toml")

    return loaded_sources


def resolve_r2_credentials(repo_root: pathlib.Path = REPO_ROOT) -> tuple[str, str, str, str, list[str]]:
    sources = hydrate_r2_env_from_repo_files(repo_root=repo_root)
    account_id = (os.environ.get("R2_ACCOUNT_ID") or "").strip()
    access_key = (os.environ.get("R2_ACCESS_KEY_ID") or "").strip()
    secret_key = (os.environ.get("R2_SECRET_ACCESS_KEY") or "").strip()
    bucket = (os.environ.get("R2_BUCKET_CATALOG") or DEFAULT_R2_BUCKET_CATALOG).strip() or DEFAULT_R2_BUCKET_CATALOG
    if not (account_id and access_key and secret_key):
        missing = [
            name
            for name, val in (
                ("R2_ACCOUNT_ID", account_id),
                ("R2_ACCESS_KEY_ID", access_key),
                ("R2_SECRET_ACCESS_KEY", secret_key),
            )
            if not val
        ]
        raise RuntimeError(
            f"Missing {' / '.join(missing)} for --upload-r2 "
            f"(searched os.environ, {', '.join(ENV_SEARCH_ORDER)}, and wrangler.toml)"
        )
    return account_id, access_key, secret_key, bucket, sources


def classify_osm_poi_tags(tags: dict[str, Any] | None) -> tuple[str, int] | None:
    if not tags:
        return None
    amenity = str(tags.get("amenity") or "").lower()
    building = str(tags.get("building") or "").lower()
    shop = str(tags.get("shop") or "").lower()
    railway = str(tags.get("railway") or "").lower()
    highway = str(tags.get("highway") or "").lower()
    leisure = str(tags.get("leisure") or "").lower()
    tourism = str(tags.get("tourism") or "").lower()
    historic = str(tags.get("historic") or "").lower()
    public_transport = str(tags.get("public_transport") or "").lower()

    if railway in ("station", "halt") or public_transport == "station":
        return ("駅", 95)
    if amenity == "library":
        return ("図書館", 92)
    if amenity in ("cafe", "restaurant", "fast_food", "food_court", "canteen"):
        return ("食堂・カフェ", 88)
    if shop == "convenience":
        return ("コンビニ", 90)
    if shop in ("books", "stationery"):
        return ("書店・生協", 86)
    if shop:
        return ("ショップ", 82)
    if building and building != "no":
        if building in ("university", "college", "school"):
            return ("校舎・建物", 90)
        if building == "dormitory":
            return ("寮・建物", 84)
        return ("建物", 85)
    if amenity in ("college", "faculty", "research_institute"):
        return ("学部・施設", 84)
    if amenity in ("hospital", "clinic", "pharmacy"):
        return ("医療・薬局", 80)
    if amenity in ("bank", "atm", "post_office"):
        return ("施設", 78)
    if leisure in ("sports_centre", "stadium", "pitch", "fitness_centre"):
        return ("体育施設", 82)
    if leisure in ("park", "garden"):
        return ("公園・広場", 68)
    if amenity == "place_of_worship" or historic:
        return ("名所・寺社", 90)
    if tourism in ("museum", "gallery", "attraction", "viewpoint"):
        return ("名所・施設", 88)
    if highway == "bus_stop" or public_transport in ("platform", "stop_position"):
        return ("バス停", 72)
    if amenity == "university":
        return ("キャンパス", 20)
    if amenity:
        return ("施設", 74)
    return None


def parse_overpass_elements(elements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    dedup: dict[str, dict[str, Any]] = {}
    for el in elements:
        tags = el.get("tags")
        if not isinstance(tags, dict):
            continue
        raw_name = str(
            tags.get("name:ja")
            or tags.get("name")
            or tags.get("short_name")
            or tags.get("official_name")
            or ""
        ).strip()
        if not raw_name or len(raw_name) > 60:
            continue

        classified = classify_osm_poi_tags(tags)
        if not classified:
            continue
        category_label, priority = classified

        lat = el.get("lat")
        lng = el.get("lon")
        if lat is None or lng is None:
            center = el.get("center") or {}
            lat = center.get("lat")
            lng = center.get("lon")
        if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
            continue
        if not (math.isfinite(lat) and math.isfinite(lng)):
            continue

        clean_bounds = None
        bounds = el.get("bounds")
        if isinstance(bounds, dict):
            try:
                minlat = float(bounds["minlat"])
                minlon = float(bounds["minlon"])
                maxlat = float(bounds["maxlat"])
                maxlon = float(bounds["maxlon"])
                if abs(maxlat - minlat) * 111_320 <= 350 and abs(maxlon - minlon) * 111_320 <= 350:
                    clean_bounds = {
                        "south": round(minlat, 6),
                        "west": round(minlon, 6),
                        "north": round(maxlat, 6),
                        "east": round(maxlon, 6),
                    }
            except (KeyError, TypeError, ValueError):
                clean_bounds = None

        key = f"{raw_name}_{lat:.4f}_{lng:.4f}"
        next_poi: dict[str, Any] = {
            "id": f"{el.get('type', 'osm')}_{el.get('id', key)}",
            "name": raw_name[:48],
            "categoryLabel": category_label,
            "priority": priority,
            "lat": round(float(lat), 6),
            "lng": round(float(lng), 6),
        }
        if clean_bounds:
            next_poi["bounds"] = clean_bounds

        existing = dedup.get(key)
        if not existing or priority > existing["priority"] or (clean_bounds and "bounds" not in existing):
            dedup[key] = next_poi

    return sorted(dedup.values(), key=lambda p: (-p["priority"], p["name"]))


def build_overpass_query(lat: float, lng: float, radius_meters: int) -> str:
    lat_str = f"{lat:.5f}"
    lng_str = f"{lng:.5f}"
    return (
        f"[out:json][timeout:25];("
        f'way["building"]["name"](around:{radius_meters},{lat_str},{lng_str});'
        f'relation["building"]["name"](around:{radius_meters},{lat_str},{lng_str});'
        f'nwr["amenity"]["name"](around:{radius_meters},{lat_str},{lng_str});'
        f'nwr["shop"]["name"](around:{radius_meters},{lat_str},{lng_str});'
        f'nwr["tourism"]["name"](around:{radius_meters},{lat_str},{lng_str});'
        f'nwr["historic"]["name"](around:{radius_meters},{lat_str},{lng_str});'
        f'node["railway"="station"]["name"](around:{radius_meters},{lat_str},{lng_str});'
        f'node["highway"="bus_stop"]["name"](around:{radius_meters},{lat_str},{lng_str});'
        f'way["leisure"]["name"](around:{radius_meters},{lat_str},{lng_str});'
        f");out bb center 450;"
    )


def resolve_overpass_endpoints(primary_endpoint: str | None = None) -> list[str]:
    ordered: list[str] = []
    for candidate in (primary_endpoint, *OVERPASS_FALLBACK_ENDPOINTS):
        clean = (candidate or "").strip()
        if clean and clean not in ordered:
            ordered.append(clean)
    return ordered


def fetch_overpass_campus_pois(
    lat: float,
    lng: float,
    radius_meters: int,
    endpoint: str = OVERPASS_ENDPOINT,
    timeout_sec: float = 35.0,
) -> list[dict[str, Any]]:
    ql = build_overpass_query(lat, lng, radius_meters)
    data = urllib.parse.urlencode({"data": ql}).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=data,
        headers={
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    elements = payload.get("elements")
    if not isinstance(elements, list):
        return []
    return parse_overpass_elements(elements)


def fetch_overpass_with_fallback(
    lat: float,
    lng: float,
    radius_meters: int,
    *,
    endpoints: Sequence[str] = OVERPASS_FALLBACK_ENDPOINTS,
    max_retries: int = 2,
    base_backoff_sec: float = 1.5,
    timeout_sec: float = 35.0,
    univ_id: str = "",
    campus_code: str = "",
) -> tuple[list[dict[str, Any]], bool]:
    """
    Query Overpass mirrors sequentially with short exponential backoff retries (max_retries rounds).
    Returns `(pois, overpass_succeeded)` so callers know whether real Overpass data was retrieved.
    """
    endpoint_list = list(dict.fromkeys([e.strip() for e in endpoints if e and e.strip()]))
    if not endpoint_list:
        endpoint_list = list(OVERPASS_FALLBACK_ENDPOINTS)

    total_rounds = 1 + max(0, max_retries)
    last_exc: Exception | None = None
    label = f"{univ_id}/{campus_code}".strip("/") or "campus"

    for round_idx in range(total_rounds):
        for ep_idx, endpoint in enumerate(endpoint_list):
            try:
                pois = fetch_overpass_campus_pois(
                    lat,
                    lng,
                    radius_meters,
                    endpoint=endpoint,
                    timeout_sec=timeout_sec,
                )
                return pois, True
            except (
                urllib.error.HTTPError,
                urllib.error.URLError,
                TimeoutError,
                socket.timeout,
                OSError,
                json.JSONDecodeError,
            ) as exc:
                last_exc = exc
                host = urllib.parse.urlsplit(endpoint).netloc or endpoint
                print(
                    f"[WARN] Overpass timeout/error on {host} for {label} "
                    f"(round {round_idx + 1}/{total_rounds}, mirror {ep_idx + 1}/{len(endpoint_list)}): {exc}",
                    file=sys.stderr,
                )
        if round_idx + 1 < total_rounds:
            delay = base_backoff_sec * (2**round_idx)
            time.sleep(delay)

    if last_exc is not None:
        print(
            f"[WARN] All Overpass mirrors failed for {label} after {total_rounds} rounds; "
            f"falling back to deterministic campus seed POIs.",
            file=sys.stderr,
        )
    return [], False


def build_seed_fallback_pois(campus: dict[str, Any]) -> list[dict[str, Any]]:
    """Minimal deterministic seed POI list (main campus + nearby stations) used for --dry-run or offline fallback."""
    lat = float(campus["lat"])
    lng = float(campus["lng"])
    name = str(campus.get("name") or campus.get("code") or "キャンパス").strip()
    pois = [
        {
            "id": f"seed_campus_{campus.get('code', 'main')}",
            "name": name[:48],
            "categoryLabel": "校舎・建物",
            "priority": 90,
            "lat": round(lat, 6),
            "lng": round(lng, 6),
        }
    ]
    station = str(campus.get("station") or "").strip()
    if station:
        pois.append(
            {
                "id": f"seed_station_{campus.get('code', 'main')}",
                "name": station[:48],
                "categoryLabel": "駅",
                "priority": 95,
                "lat": round(lat + 0.001, 6),
                "lng": round(lng + 0.001, 6),
            }
        )
    return pois


def _get_r2_s3_client(account_id: str, access_key: str, secret_key: str) -> Any:
    import boto3  # type: ignore

    cache_key = (account_id, access_key, secret_key)
    cached = _R2_S3_CLIENT_CACHE.get(cache_key)
    if cached is not None:
        return cached
    client = boto3.client(
        "s3",
        endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name="auto",
    )
    _R2_S3_CLIENT_CACHE[cache_key] = client
    return client


def read_existing_r2_poi_count(univ_id: str) -> int | None:
    """Return total POI count of an existing `poi/{univ_id}.json` in R2, or None if absent/unreadable."""
    account_id, access_key, secret_key, bucket, _ = resolve_r2_credentials()
    object_key = f"poi/{univ_id}.json"
    raw_bytes: bytes | None = None
    try:
        client = _get_r2_s3_client(account_id, access_key, secret_key)
        resp = client.get_object(Bucket=bucket, Key=object_key)
        body = resp.get("Body")
        if body is not None:
            raw_bytes = body.read()
    except ImportError:
        try:
            scripts_dir = str(pathlib.Path(__file__).resolve().parent)
            if scripts_dir not in sys.path:
                sys.path.insert(0, scripts_dir)
            from lib.r2_raw_archive import R2Config, R2S3Client  # type: ignore

            cfg = R2Config(
                account_id=account_id,
                access_key_id=access_key,
                secret_access_key=secret_key,
                bucket_catalog=bucket,
            )
            raw_bytes = R2S3Client(cfg).get_object(bucket, object_key)
        except Exception:
            return None
    except Exception:
        return None

    if not raw_bytes:
        return None
    try:
        parsed = json.loads(raw_bytes.decode("utf-8"))
        if not isinstance(parsed, dict) or not isinstance(parsed.get("campuses"), dict):
            return None
        return sum(
            len(entry.get("pois") or [])
            for entry in parsed["campuses"].values()
            if isinstance(entry, dict)
        )
    except Exception:
        return None


def upload_bundle_to_r2(univ_id: str, payload_bytes: bytes) -> str:
    account_id, access_key, secret_key, bucket, _ = resolve_r2_credentials()
    object_key = f"poi/{univ_id}.json"

    try:
        client = _get_r2_s3_client(account_id, access_key, secret_key)
        client.put_object(
            Bucket=bucket,
            Key=object_key,
            Body=payload_bytes,
            ContentType="application/json; charset=utf-8",
            CacheControl="public, max-age=86400, stale-while-revalidate=604800",
        )
        return bucket
    except ImportError:
        # Pure-stdlib R2 client fallback when boto3 is unavailable
        scripts_dir = str(pathlib.Path(__file__).resolve().parent)
        if scripts_dir not in sys.path:
            sys.path.insert(0, scripts_dir)
        from lib.r2_raw_archive import R2Config, R2S3Client  # type: ignore

        cfg = R2Config(
            account_id=account_id,
            access_key_id=access_key,
            secret_access_key=secret_key,
            bucket_catalog=bucket,
        )
        R2S3Client(cfg).put_object(
            bucket,
            object_key,
            payload_bytes,
            content_type="application/json; charset=utf-8",
        )
        return bucket


def load_campus_catalog(catalog_path: pathlib.Path = CAMPUS_CATALOG_PATH) -> dict[str, list[dict[str, Any]]]:
    with catalog_path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict):
        raise ValueError(f"Expected object at root of {catalog_path}")
    return data


def _load_resume_checkpoint(checkpoint_path: pathlib.Path) -> dict[str, Any]:
    if not checkpoint_path.is_file():
        return {"completedLocal": {}, "uploadedR2": {}}
    try:
        raw = json.loads(checkpoint_path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            return {
                "completedLocal": dict(raw.get("completedLocal") or {}),
                "uploadedR2": dict(raw.get("uploadedR2") or {}),
            }
    except (OSError, json.JSONDecodeError):
        pass
    return {"completedLocal": {}, "uploadedR2": {}}


def _save_resume_checkpoint(checkpoint_path: pathlib.Path, state: dict[str, Any]) -> None:
    tmp = checkpoint_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(checkpoint_path)


def _read_valid_existing_bundle(
    target_file: pathlib.Path,
    expected_univ_id: str,
    expected_radius: int,
) -> tuple[bytes, dict[str, Any]] | None:
    if not target_file.is_file():
        return None
    try:
        raw_bytes = target_file.read_bytes()
        data = json.loads(raw_bytes.decode("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return None
    if not isinstance(data, dict) or data.get("schemaVersion") != 1:
        return None
    if data.get("universityId") != expected_univ_id:
        return None
    campuses = data.get("campuses")
    if not isinstance(campuses, dict) or not campuses:
        return None
    for entry in campuses.values():
        if not isinstance(entry, dict):
            return None
        if int(entry.get("radiusMeters") or 0) != expected_radius:
            return None
        if not isinstance(entry.get("pois"), list):
            return None
    return raw_bytes, data


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Pre-generate static R2 campus POI JSON bundles for KomaNavi.")
    parser.add_argument("--dry-run", action="store_true", help="Validate all 55 universities/campuses without calling Overpass or uploading.")
    parser.add_argument("--univ", type=str, default="", help="Comma-separated subset of university IDs (default: all).")
    parser.add_argument("--radius", type=int, default=DEFAULT_RADIUS_METERS, help="Search radius in meters (default: 1500).")
    parser.add_argument("--sleep-sec", type=float, default=2.5, help="Polite delay between Overpass requests (default: 2.5s).")
    parser.add_argument("--out-dir", type=str, default=str(DEFAULT_OUT_DIR), help="Local directory to write poi/{univ_id}.json files.")
    parser.add_argument("--upload-r2", action="store_true", help="Upload generated bundles to Cloudflare R2 catalog bucket.")
    parser.add_argument("--endpoint", type=str, default=OVERPASS_ENDPOINT, help="Primary Overpass API endpoint URL.")
    parser.add_argument(
        "--resume",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Skip universities already completed/uploaded in --out-dir checkpoint (default: enabled; pass --no-resume to rebuild all).",
    )
    args = parser.parse_args(argv)

    catalog = load_campus_catalog()
    requested = [u.strip().lower() for u in args.univ.split(",") if u.strip()]
    target_ids = requested if requested else sorted(catalog.keys())

    missing = [uid for uid in target_ids if uid not in catalog]
    if missing:
        print(f"[ERROR] Unknown university IDs: {', '.join(missing)}", file=sys.stderr)
        return 1

    r2_bucket = DEFAULT_R2_BUCKET_CATALOG
    if args.upload_r2 and not args.dry_run:
        _, _, _, r2_bucket, discovered_sources = resolve_r2_credentials()
        if discovered_sources:
            print(f"[INFO] Loaded R2 credentials in memory from: {', '.join(discovered_sources)} (bucket={r2_bucket})")

    out_dir = pathlib.Path(args.out_dir)
    checkpoint_path = out_dir / ".resume_checkpoint.json"
    checkpoint_state: dict[str, Any] = {"completedLocal": {}, "uploadedR2": {}}
    if not args.dry_run:
        out_dir.mkdir(parents=True, exist_ok=True)
        if args.resume:
            checkpoint_state = _load_resume_checkpoint(checkpoint_path)

    endpoints = resolve_overpass_endpoints(args.endpoint)
    total_campuses = 0
    total_pois = 0
    skipped_count = 0
    reused_local_count = 0
    generated_at = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")

    for univ_id in target_ids:
        campuses = catalog[univ_id]
        if not isinstance(campuses, list) or not campuses:
            print(f"[ERROR] University {univ_id} has no campuses in catalog", file=sys.stderr)
            return 1

        target_file = out_dir / f"{univ_id}.json"

        # --resume fast-path: skip universities already generated & uploaded (or local-built when --upload-r2 is False)
        if not args.dry_run and args.resume:
            existing_pair = _read_valid_existing_bundle(target_file, univ_id, args.radius)
            local_meta = checkpoint_state["completedLocal"].get(univ_id)
            r2_meta = checkpoint_state["uploadedR2"].get(univ_id)

            if args.upload_r2:
                already_uploaded = (
                    isinstance(r2_meta, dict)
                    and r2_meta.get("bucket") == r2_bucket
                    and int(r2_meta.get("radius") or 0) == args.radius
                    and existing_pair is not None
                )
                if already_uploaded and existing_pair is not None:
                    _, existing_bundle = existing_pair
                    total_campuses += len(existing_bundle["campuses"])
                    total_pois += sum(len(c.get("pois") or []) for c in existing_bundle["campuses"].values())
                    skipped_count += 1
                    print(f"[RESUME-SKIP] {univ_id}: already built and uploaded to {r2_bucket}/poi/{univ_id}.json")
                    continue

                can_reuse_local_for_upload = (
                    existing_pair is not None
                    and isinstance(local_meta, dict)
                    and int(local_meta.get("radius") or 0) == args.radius
                    and bool(local_meta.get("overpassAllOk", True))
                )
                if can_reuse_local_for_upload and existing_pair is not None:
                    existing_bytes, existing_bundle = existing_pair
                    upload_bundle_to_r2(univ_id, existing_bytes)
                    checkpoint_state["uploadedR2"][univ_id] = {
                        "bucket": r2_bucket,
                        "radius": args.radius,
                        "uploadedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
                    }
                    _save_resume_checkpoint(checkpoint_path, checkpoint_state)
                    total_campuses += len(existing_bundle["campuses"])
                    total_pois += sum(len(c.get("pois") or []) for c in existing_bundle["campuses"].values())
                    reused_local_count += 1
                    print(f"[RESUME-UPLOAD] {univ_id}: uploaded cached bundle to {r2_bucket}/poi/{univ_id}.json")
                    continue
            else:
                if existing_pair is not None:
                    _, existing_bundle = existing_pair
                    total_campuses += len(existing_bundle["campuses"])
                    total_pois += sum(len(c.get("pois") or []) for c in existing_bundle["campuses"].values())
                    skipped_count += 1
                    print(f"[RESUME-SKIP] {univ_id}: valid local bundle already exists")
                    continue

        campus_map: dict[str, dict[str, Any]] = {}
        overpass_all_ok = True
        for idx, campus in enumerate(campuses):
            lat = float(campus["lat"])
            lng = float(campus["lng"])
            if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
                print(f"[ERROR] Invalid coordinates for {univ_id}/{campus.get('code')}: ({lat}, {lng})", file=sys.stderr)
                return 1
            code = str(campus.get("code") or f"campus_{idx}").strip()
            name = str(campus.get("name") or code).strip()

            if args.dry_run:
                pois = build_seed_fallback_pois(campus)
            else:
                pois, fetched_ok = fetch_overpass_with_fallback(
                    lat,
                    lng,
                    args.radius,
                    endpoints=endpoints,
                    max_retries=2,
                    univ_id=univ_id,
                    campus_code=code,
                )
                if not fetched_ok:
                    overpass_all_ok = False
                    pois = build_seed_fallback_pois(campus)
                if args.sleep_sec > 0:
                    time.sleep(max(1.5, args.sleep_sec))

            campus_map[code] = {
                "campusCode": code,
                "campusName": name,
                "center": [round(lat, 6), round(lng, 6)],
                "radiusMeters": args.radius,
                "pois": pois,
            }
            total_campuses += 1
            total_pois += len(pois)

        bundle = {
            "schemaVersion": 1,
            "universityId": univ_id,
            "generatedAt": generated_at,
            "campuses": campus_map,
        }
        encoded = json.dumps(bundle, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

        if not args.dry_run:
            target_file.write_bytes(encoded)
            checkpoint_state["completedLocal"][univ_id] = {
                "radius": args.radius,
                "overpassAllOk": overpass_all_ok,
                "updatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
            }
            new_poi_count = sum(len(c["pois"]) for c in campus_map.values())
            r2_skipped_no_clobber = False
            if args.upload_r2:
                if not overpass_all_ok:
                    existing_r2_pois = read_existing_r2_poi_count(univ_id)
                    if existing_r2_pois is not None and existing_r2_pois >= new_poi_count:
                        r2_skipped_no_clobber = True
                        print(
                            f"[R2-NO-CLOBBER] {univ_id}: keeping existing {r2_bucket}/poi/{univ_id}.json "
                            f"({existing_r2_pois} POIs >= fallback {new_poi_count} POIs)"
                        )
                if not r2_skipped_no_clobber:
                    upload_bundle_to_r2(univ_id, encoded)
                    if overpass_all_ok:
                        checkpoint_state["uploadedR2"][univ_id] = {
                            "bucket": r2_bucket,
                            "radius": args.radius,
                            "uploadedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
                        }
            _save_resume_checkpoint(checkpoint_path, checkpoint_state)
            print(
                f"[{'OK' if overpass_all_ok else 'PARTIAL-SEED'}] {univ_id}: "
                f"{len(campus_map)} campuses, {new_poi_count} POIs"
                + (
                    f" -> {r2_bucket}/poi/{univ_id}.json"
                    if args.upload_r2 and not r2_skipped_no_clobber
                    else (" (R2 preserved)" if r2_skipped_no_clobber else "")
                )
            )

    mode_label = "DRY-RUN" if args.dry_run else ("R2-UPLOAD" if args.upload_r2 else "LOCAL-BUILD")
    print(
        f"[{mode_label}] OK: {len(target_ids)} universities (skipped={skipped_count}, resumed_upload={reused_local_count}), "
        f"{total_campuses} campuses, {total_pois} POIs (schemaVersion=1, target=poi/{{univ_id}}.json)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
