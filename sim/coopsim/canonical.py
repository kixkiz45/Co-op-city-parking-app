"""Canonical JSON and event digest. Must match web/src/domain/digest.ts byte for byte."""

import hashlib
import json
from typing import Any


def canonical_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def event_digest(events: list[dict]) -> str:
    for event in events:
        for key, field in event.items():
            if isinstance(field, float):
                raise TypeError(f"event field {key!r} is a float; events must be integer/string only")
    return "sha256:" + hashlib.sha256(canonical_json(events).encode("utf-8")).hexdigest()
