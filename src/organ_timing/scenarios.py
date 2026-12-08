"""Four scripted synthetic scenarios for testing and demonstrating Phase 1 behaviour."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Callable

from organ_timing.journey import Journey
from organ_timing.models import Event, Organ, OrganType, build_default_steps
from organ_timing.simulator import generate

_BASE_TIME = datetime(2026, 1, 1, 8, 0, 0, tzinfo=timezone.utc)


def S1_on_time() -> tuple[Journey, list[Event]]:
    """On-time liver transplant journey finishing within the 8.0h conservative hard limit.

    Expected alerts: none (no critical alerts).
    """
    organ_id = "ORG-S1-LIVER"
    organ = Organ(
        organ_id=organ_id,
        organ_type=OrganType.LIVER,
        procurement_time=_BASE_TIME,
    )
    # Seed 101 has no source-conflict lags and completes all steps well under 8.0h.
    events = generate(organ_id=organ_id, seed=101, start_time=_BASE_TIME)
    journey = Journey(
        organ=organ,
        steps=build_default_steps(),
        evaluation_time=events[-1].occurred_at,
    )
    journey.apply_all(events)
    return journey, events


def S2_late_crossmatch() -> tuple[Journey, list[Event]]:
    """Crossmatch runs 1.2h past its 1.5h expected duration while still in progress.

    Expected alerts: R2_OVERRUN on compatibility_testing and R1_DOWNSTREAM_IMPACT.
    """
    organ_id = "ORG-S2-LIVER"
    organ = Organ(
        organ_id=organ_id,
        organ_type=OrganType.LIVER,
        procurement_time=_BASE_TIME,
    )
    events = [
        Event(
            event_id="S2-001",
            organ_id=organ_id,
            source="lab_analyser",
            source_event_type="crossmatch_started",
            occurred_at=_BASE_TIME + timedelta(hours=0.1),
            payload={"synthetic": True, "scenario": "S2_late_crossmatch"},
        ),
        Event(
            event_id="S2-002",
            organ_id=organ_id,
            source="theatre_schedule",
            source_event_type="slot_requested",
            occurred_at=_BASE_TIME + timedelta(hours=0.2),
            payload={"synthetic": True, "scenario": "S2_late_crossmatch"},
        ),
        Event(
            event_id="S2-003",
            organ_id=organ_id,
            source="theatre_schedule",
            source_event_type="slot_confirmed",
            occurred_at=_BASE_TIME + timedelta(hours=1.1),
            payload={"synthetic": True, "scenario": "S2_late_crossmatch"},
        ),
    ]
    # Evaluate at +2.8h: compatibility_testing started at +0.1h -> 2.7h elapsed vs 1.5h expected (1.2h over).
    journey = Journey(
        organ=organ,
        steps=build_default_steps(),
        evaluation_time=_BASE_TIME + timedelta(hours=2.8),
    )
    journey.apply_all(events)
    return journey, events


def S3_transport_delay() -> tuple[Journey, list[Event]]:
    """Heart transport runs 1.5h over expected, pushing projected finish past the 4.0h hard limit.

    Expected alerts: R1_DOWNSTREAM_IMPACT, R2_OVERRUN on transport, R4_LOW_TIME (critical),
    and PROJECTED_BREACH (critical).
    """
    organ_id = "ORG-S3-HEART"
    organ = Organ(
        organ_id=organ_id,
        organ_type=OrganType.HEART,
        procurement_time=_BASE_TIME,
    )
    events = [
        Event(
            event_id="S3-001",
            organ_id=organ_id,
            source="lab_analyser",
            source_event_type="crossmatch_started",
            occurred_at=_BASE_TIME + timedelta(hours=0.1),
            payload={"synthetic": True, "scenario": "S3_transport_delay"},
        ),
        Event(
            event_id="S3-002",
            organ_id=organ_id,
            source="theatre_schedule",
            source_event_type="slot_requested",
            occurred_at=_BASE_TIME + timedelta(hours=0.1),
            payload={"synthetic": True, "scenario": "S3_transport_delay"},
        ),
        Event(
            event_id="S3-003",
            organ_id=organ_id,
            source="theatre_schedule",
            source_event_type="slot_confirmed",
            occurred_at=_BASE_TIME + timedelta(hours=1.0),
            payload={"synthetic": True, "scenario": "S3_transport_delay"},
        ),
        Event(
            event_id="S3-004",
            organ_id=organ_id,
            source="lab_analyser",
            source_event_type="crossmatch_completed",
            occurred_at=_BASE_TIME + timedelta(hours=1.2),
            payload={"synthetic": True, "scenario": "S3_transport_delay"},
        ),
        Event(
            event_id="S3-005",
            organ_id=organ_id,
            source="courier_gps",
            source_event_type="pickup_departed",
            occurred_at=_BASE_TIME + timedelta(hours=1.25),
            payload={"synthetic": True, "scenario": "S3_transport_delay"},
        ),
    ]
    # Evaluate at +4.75h: transport started at +1.25h -> 3.5h elapsed vs 2.0h expected (1.5h over),
    # remaining work 2.5h -> projected finish 7.25h vs hard limit 4.0h.
    journey = Journey(
        organ=organ,
        steps=build_default_steps(),
        evaluation_time=_BASE_TIME + timedelta(hours=4.75),
    )
    journey.apply_all(events)
    return journey, events


def S4_theatre_clash() -> tuple[Journey, list[Event]]:
    """Two sources disagree on theatre_booking completion by 1.0h (> 0.25h tolerance).

    Expected alerts: R3_CONFLICT on theatre_booking and R1_DOWNSTREAM_IMPACT blocking surgery.
    """
    organ_id = "ORG-S4-LIVER"
    organ = Organ(
        organ_id=organ_id,
        organ_type=OrganType.LIVER,
        procurement_time=_BASE_TIME,
    )
    events = [
        Event(
            event_id="S4-001",
            organ_id=organ_id,
            source="lab_analyser",
            source_event_type="crossmatch_started",
            occurred_at=_BASE_TIME + timedelta(hours=0.1),
            payload={"synthetic": True, "scenario": "S4_theatre_clash"},
        ),
        Event(
            event_id="S4-002",
            organ_id=organ_id,
            source="theatre_schedule",
            source_event_type="slot_requested",
            occurred_at=_BASE_TIME + timedelta(hours=0.2),
            payload={"synthetic": True, "scenario": "S4_theatre_clash"},
        ),
        Event(
            event_id="S4-003",
            organ_id=organ_id,
            source="theatre_schedule",
            source_event_type="slot_confirmed",
            occurred_at=_BASE_TIME + timedelta(hours=1.0),
            payload={"synthetic": True, "scenario": "S4_theatre_clash"},
        ),
        Event(
            event_id="S4-004",
            organ_id=organ_id,
            source="lab_analyser",
            source_event_type="crossmatch_completed",
            occurred_at=_BASE_TIME + timedelta(hours=1.5),
            payload={"synthetic": True, "scenario": "S4_theatre_clash"},
        ),
        Event(
            event_id="S4-005",
            organ_id=organ_id,
            source="hospital_records",
            source_event_type="theatre_slot_logged",
            occurred_at=_BASE_TIME + timedelta(hours=2.0),
            payload={"synthetic": True, "scenario": "S4_theatre_clash"},
        ),
    ]
    journey = Journey(
        organ=organ,
        steps=build_default_steps(),
        evaluation_time=_BASE_TIME + timedelta(hours=2.0),
    )
    journey.apply_all(events)
    return journey, events


SCENARIOS: dict[str, Callable[[], tuple[Journey, list[Event]]]] = {
    "S1_on_time": S1_on_time,
    "S2_late_crossmatch": S2_late_crossmatch,
    "S3_transport_delay": S3_transport_delay,
    "S4_theatre_clash": S4_theatre_clash,
}
