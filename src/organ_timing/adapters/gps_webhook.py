"""Courier GPS webhook JSON adapter."""

from __future__ import annotations

import json
from collections.abc import Iterable, Sequence
from datetime import datetime
from typing import Any

from organ_timing.adapters.base import Adapter
from organ_timing.models import Event, ensure_utc_datetime

_GPS_EVENT_TYPES: frozenset[str] = frozenset(
    {
        "pickup_departed",
        "arrived_at_hospital_gate",
        "delivery_signed",
    }
)


def parse_gps_webhook(raw_payload: dict[str, Any] | str) -> Event:
    """Validate a courier GPS webhook JSON payload and convert it into an Event."""
    if isinstance(raw_payload, str):
        try:
            data = json.loads(raw_payload)
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON for GPS webhook: {exc}") from exc
    elif isinstance(raw_payload, dict):
        data = raw_payload
    else:
        raise ValueError("GPS webhook payload must be a JSON object or string")

    if not isinstance(data, dict):
        raise ValueError("GPS webhook JSON must decode to an object")

    for required_key in ("organ_id", "event", "timestamp"):
        if required_key not in data:
            raise ValueError(f"GPS webhook missing required key {required_key!r}")

    organ_id = data["organ_id"]
    if not isinstance(organ_id, str) or not organ_id.strip():
        raise ValueError("GPS webhook 'organ_id' must be a non-empty string")

    event_name = data["event"]
    if not isinstance(event_name, str) or event_name not in _GPS_EVENT_TYPES:
        raise ValueError(
            f"Unsupported GPS webhook event {event_name!r}; "
            f"expected one of {sorted(_GPS_EVENT_TYPES)}"
        )

    ts_raw = data["timestamp"]
    if not isinstance(ts_raw, str) or not ts_raw.strip():
        raise ValueError("GPS webhook 'timestamp' must be a non-empty ISO-8601 string")
    try:
        parsed_ts = datetime.fromisoformat(ts_raw)
    except ValueError as exc:
        raise ValueError(f"Invalid GPS webhook 'timestamp': {ts_raw!r}") from exc
    occurred_at = ensure_utc_datetime(parsed_ts, "timestamp")

    raw_event_id = data.get("event_id")
    if raw_event_id is not None:
        if not isinstance(raw_event_id, str) or not raw_event_id.strip():
            raise ValueError("GPS webhook 'event_id' must be a non-empty string if provided")
        event_id = raw_event_id.strip()
    else:
        event_id = f"GPS-{organ_id.strip()}-{event_name}-{occurred_at.isoformat()}"

    return Event(
        event_id=event_id,
        organ_id=organ_id.strip(),
        source="courier_gps",
        source_event_type=event_name,
        occurred_at=occurred_at,
        payload=dict(data),
    )


class GPSWebhookAdapter(Adapter):
    """Adapter that validates courier GPS webhook payloads into courier_gps Events."""

    def __init__(self, payloads: Sequence[dict[str, Any] | str] | dict[str, Any] | str) -> None:
        if isinstance(payloads, (dict, str)):
            self._payloads = [payloads]
        else:
            self._payloads = list(payloads)

    def poll(self) -> Iterable[Event]:
        return [parse_gps_webhook(payload) for payload in self._payloads]
