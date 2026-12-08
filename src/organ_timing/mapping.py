"""Mapping from external source event pairs to transplant step actions."""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Mapping

from organ_timing.models import Event


class StepAction(str, Enum):
    """Step transition action triggered by a mapped machine event."""

    START = "start"
    COMPLETE = "complete"


# Mapping from (source, source_event_type) to (step_id, action).
EVENT_STEP_MAPPING: dict[tuple[str, str], tuple[str, StepAction]] = {
    ("lab_analyser", "crossmatch_started"): ("compatibility_testing", StepAction.START),
    ("lab_analyser", "crossmatch_completed"): ("compatibility_testing", StepAction.COMPLETE),
    ("hospital_records", "crossmatch_verified"): ("compatibility_testing", StepAction.COMPLETE),
    ("theatre_schedule", "slot_requested"): ("theatre_booking", StepAction.START),
    ("theatre_schedule", "slot_confirmed"): ("theatre_booking", StepAction.COMPLETE),
    ("hospital_records", "theatre_slot_logged"): ("theatre_booking", StepAction.COMPLETE),
    ("courier_gps", "pickup_departed"): ("transport", StepAction.START),
    ("courier_gps", "arrived_at_hospital_gate"): ("transport", StepAction.COMPLETE),
    ("hospital_records", "courier_handover_logged"): ("transport", StepAction.COMPLETE),
    ("hospital_records", "organ_intake_started"): ("hospital_arrival", StepAction.START),
    ("hospital_records", "organ_received"): ("hospital_arrival", StepAction.COMPLETE),
    ("courier_gps", "delivery_signed"): ("hospital_arrival", StepAction.COMPLETE),
    ("theatre_schedule", "incision_started"): ("surgery", StepAction.START),
    ("theatre_schedule", "transplant_completed"): ("surgery", StepAction.COMPLETE),
    ("hospital_records", "surgery_logged"): ("surgery", StepAction.COMPLETE),
}


@dataclass(frozen=True)
class MappingResult:
    """Result of mapping an incoming Event; unmapped events are retained for review."""

    mapped: bool
    event: Event
    step_id: str | None = None
    action: StepAction | None = None


def map_event(
    event: Event,
    mapping: Mapping[tuple[str, str], tuple[str, StepAction]] = EVENT_STEP_MAPPING,
) -> MappingResult:
    """Map an Event to a (step_id, action) update or return it as unmapped for review."""
    key = (event.source, event.source_event_type)
    target = mapping.get(key)
    if target is None:
        return MappingResult(mapped=False, event=event)

    step_id, action = target
    return MappingResult(
        mapped=True,
        event=event,
        step_id=step_id,
        action=StepAction(action),
    )
