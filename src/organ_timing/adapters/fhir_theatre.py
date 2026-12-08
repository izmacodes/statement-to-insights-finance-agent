"""FHIR Slot JSON adapter for operating theatre bookings."""

from __future__ import annotations

import json
from collections.abc import Iterable, Sequence
from datetime import datetime
from typing import Any

from organ_timing.adapters.base import Adapter
from organ_timing.models import Event, ensure_utc_datetime

_FHIR_STATUS_TO_EVENT_TYPE: dict[str, str] = {
    "free": "slot_requested",
    "busy-unavailable": "slot_confirmed",
}


def parse_fhir_slot(raw_slot: dict[str, Any] | str) -> Event:
    """Parse a FHIR Slot JSON dict or string into a theatre_schedule Event."""
    if isinstance(raw_slot, str):
        try:
            data = json.loads(raw_slot)
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON for FHIR Slot: {exc}") from exc
    elif isinstance(raw_slot, dict):
        data = raw_slot
    else:
        raise ValueError("FHIR Slot payload must be a JSON object or string")

    if not isinstance(data, dict):
        raise ValueError("FHIR Slot JSON must decode to an object")

    if data.get("resourceType") != "Slot":
        raise ValueError(
            f"Unsupported FHIR resourceType {data.get('resourceType')!r}; expected 'Slot'"
        )

    slot_id = data.get("id")
    if not isinstance(slot_id, str) or not slot_id.strip():
        raise ValueError("FHIR Slot missing non-empty string 'id'")

    organ_id = data.get("organ_id")
    if not isinstance(organ_id, str) or not organ_id.strip():
        raise ValueError("FHIR Slot missing non-empty string 'organ_id'")

    status = data.get("status")
    if not isinstance(status, str) or status not in _FHIR_STATUS_TO_EVENT_TYPE:
        raise ValueError(
            f"Unsupported FHIR Slot status {status!r}; expected 'busy-unavailable' or 'free'"
        )

    start_raw = data.get("start")
    if not isinstance(start_raw, str) or not start_raw.strip():
        raise ValueError("FHIR Slot missing ISO-8601 'start' timestamp")
    try:
        parsed_start = datetime.fromisoformat(start_raw)
    except ValueError as exc:
        raise ValueError(f"Invalid FHIR Slot 'start' timestamp: {start_raw!r}") from exc
    occurred_at = ensure_utc_datetime(parsed_start, "start")

    return Event(
        event_id=f"FHIR-{slot_id.strip()}",
        organ_id=organ_id.strip(),
        source="theatre_schedule",
        source_event_type=_FHIR_STATUS_TO_EVENT_TYPE[status],
        occurred_at=occurred_at,
        payload={
            "resourceType": "Slot",
            "slot_id": slot_id.strip(),
            "status": status,
        },
    )


class FHIRTheatreAdapter(Adapter):
    """Adapter that maps FHIR Slot resources into theatre_schedule Events."""

    def __init__(self, slots: Sequence[dict[str, Any] | str] | dict[str, Any] | str) -> None:
        if isinstance(slots, (dict, str)):
            self._slots = [slots]
        else:
            self._slots = list(slots)

    def poll(self) -> Iterable[Event]:
        return [parse_fhir_slot(slot) for slot in self._slots]
