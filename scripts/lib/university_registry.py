"""Supported university policy shared by the crawler entry points."""

import json
from functools import lru_cache
from pathlib import Path


REGISTRY_PATH = Path(__file__).resolve().parents[1] / "komanavi_verified_urls_50.json"
MASTER_MANIFEST_PATH = REGISTRY_PATH.parent.parent / "data" / "univ_v2_55_manifest.json"
PENDING_ENGINE = "pending_phase_3"
PUBLIC_CATALOG_ENGINES = {
    "gakushuin": "campusmate_public",
    "meijo": "campusmate_public",
    "seikei": "campusmate_public",
    "chukyo": "manabo_public",
    "shibaura": "sit_static_public",
    "kagoshima": "kagoshima_public",
    "kokugakuin": "unipa_guest_public",
    "tohokugakuin": "unipa_guest_public",
}


@lru_cache(maxsize=1)
def load_registry():
    path = MASTER_MANIFEST_PATH if MASTER_MANIFEST_PATH.is_file() else REGISTRY_PATH
    return json.loads(path.read_text(encoding="utf-8"))


def permanently_excluded_ids():
    return frozenset(load_registry()["permanently_excluded_univs"])


def registered_universities():
    blocked = permanently_excluded_ids()
    return [
        row
        for row in load_registry()["universities"]
        if row["id"] not in blocked and row["db_id"] not in blocked
    ]


def is_permanently_excluded(university_id):
    return university_id.strip().lower() in permanently_excluded_ids()
