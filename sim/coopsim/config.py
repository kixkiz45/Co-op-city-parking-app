"""Scenario config loading. Overrides are shallow-merged per top-level key (dicts merge one level)."""

from __future__ import annotations

import copy
import json
from pathlib import Path

from .canonical import canonical_json
from .paths import CONFIG_DIR

import hashlib


def hhmm_to_s(value: str) -> int:
    h, m = value.split(":")
    return int(h) * 3600 + int(m) * 60


def load_raw(path: Path | None = None) -> dict:
    return json.loads((path or CONFIG_DIR / "scenarios.json").read_text())


def merge(base: dict, overrides: dict) -> dict:
    out = copy.deepcopy(base)
    for key, value in overrides.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = {**out[key], **copy.deepcopy(value)}
        else:
            out[key] = copy.deepcopy(value)
    return out


def scenario_config(scenario_id: str, raw: dict | None = None) -> tuple[dict, dict]:
    raw = raw or load_raw()
    spec = next(s for s in raw["scenarios"] if s["scenario_id"] == scenario_id)
    return spec, merge(raw["base"], spec.get("overrides", {}))


def config_digest(cfg: dict) -> str:
    return "sha256:" + hashlib.sha256(canonical_json(cfg).encode()).hexdigest()
