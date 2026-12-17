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
  python scripts/generate_campus_poi_bundles.py --univ ritsumei --upload-r2
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
CAMPUS_CATALOG_PATH = REPO_ROOT / "src" / "data" / "universityCampusCatalog.json"
DEFAULT_OUT_DIR = REPO_ROOT / "data" / "poi_bundles"
DEFAULT_RADIUS_METERS = 1500
OVERPASS_ENDPOINT = "https://overpass-api.de/api/interpreter"
USER_AGENT = "KomaNavi-POI-Bundler/1.0 (+https://komanavi.app)"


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


def fetch_overpass_campus_pois(lat: float, lng: float, radius_meters: int, endpoint: str = OVERPASS_ENDPOINT) -> list[dict[str, Any]]:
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
    with urllib.request.urlopen(req, timeout=30) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    elements = payload.get("elements")
    if not isinstance(elements, list):
        return []
    return parse_overpass_elements(elements)


def build_seed_fallback_pois(campus: dict[str, Any]) -> list[dict[str, Any]]:
    """Minimal deterministic seed POI list (main campus + nearby stations) used for --dry-run schema validation."""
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


def upload_bundle_to_r2(univ_id: str, payload_bytes: bytes) -> None:
    import boto3  # type: ignore

    account_id = os.environ.get("R2_ACCOUNT_ID", "").strip()
    access_key = os.environ.get("R2_ACCESS_KEY_ID", "").strip()
    secret_key = os.environ.get("R2_SECRET_ACCESS_KEY", "").strip()
    bucket = os.environ.get("R2_BUCKET_CATALOG", "komanavi-catalog").strip() or "komanavi-catalog"
    if not (account_id and access_key and secret_key):
        raise RuntimeError("Missing R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY for --upload-r2")

    client = boto3.client(
        "s3",
        endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name="auto",
    )
    key = f"poi/{univ_id}.json"
    client.put_object(
        Bucket=bucket,
        Key=key,
        Body=payload_bytes,
        ContentType="application/json; charset=utf-8",
        CacheControl="public, max-age=86400, stale-while-revalidate=604800",
    )


def load_campus_catalog(catalog_path: pathlib.Path = CAMPUS_CATALOG_PATH) -> dict[str, list[dict[str, Any]]]:
    with catalog_path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict):
        raise ValueError(f"Expected object at root of {catalog_path}")
    return data


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Pre-generate static R2 campus POI JSON bundles for KomaNavi.")
    parser.add_argument("--dry-run", action="store_true", help="Validate all 55 universities/campuses without calling Overpass or uploading.")
    parser.add_argument("--univ", type=str, default="", help="Comma-separated subset of university IDs (default: all).")
    parser.add_argument("--radius", type=int, default=DEFAULT_RADIUS_METERS, help="Search radius in meters (default: 1500).")
    parser.add_argument("--sleep-sec", type=float, default=2.5, help="Polite delay between Overpass requests (default: 2.5s).")
    parser.add_argument("--out-dir", type=str, default=str(DEFAULT_OUT_DIR), help="Local directory to write poi/{univ_id}.json files.")
    parser.add_argument("--upload-r2", action="store_true", help="Upload generated bundles to Cloudflare R2 catalog bucket.")
    parser.add_argument("--endpoint", type=str, default=OVERPASS_ENDPOINT, help="Overpass API endpoint URL.")
    args = parser.parse_args(argv)

    catalog = load_campus_catalog()
    requested = [u.strip().lower() for u in args.univ.split(",") if u.strip()]
    target_ids = requested if requested else sorted(catalog.keys())

    missing = [uid for uid in target_ids if uid not in catalog]
    if missing:
        print(f"[ERROR] Unknown university IDs: {', '.join(missing)}", file=sys.stderr)
        return 1

    out_dir = pathlib.Path(args.out_dir)
    if not args.dry_run:
        out_dir.mkdir(parents=True, exist_ok=True)

    total_campuses = 0
    total_pois = 0
    generated_at = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")

    for univ_id in target_ids:
        campuses = catalog[univ_id]
        if not isinstance(campuses, list) or not campuses:
            print(f"[ERROR] University {univ_id} has no campuses in catalog", file=sys.stderr)
            return 1

        campus_map: dict[str, dict[str, Any]] = {}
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
                try:
                    pois = fetch_overpass_campus_pois(lat, lng, args.radius, endpoint=args.endpoint)
                except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
                    print(f"[WARN] Overpass failed for {univ_id}/{code}: {exc}", file=sys.stderr)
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
            target_file = out_dir / f"{univ_id}.json"
            target_file.write_bytes(encoded)
            if args.upload_r2:
                upload_bundle_to_r2(univ_id, encoded)

    mode_label = "DRY-RUN" if args.dry_run else ("R2-UPLOAD" if args.upload_r2 else "LOCAL-BUILD")
    print(
        f"[{mode_label}] OK: {len(target_ids)} universities, {total_campuses} campuses, "
        f"{total_pois} POIs (schemaVersion=1, target=poi/{{univ_id}}.json)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
