"""Unit tests for Journey passive inference, conflict detection, and human confirmation."""

from datetime import datetime, timedelta, timezone

import pytest

from organ_timing.alerts import evaluate_alerts
from organ_timing.journey import Journey
from organ_timing.models import Event, Organ, OrganType, StepStatus

UTC = timezone.utc


def _make_organ() -> Organ:
    return Organ(
        organ_id="ORG-J1",
        organ_type=OrganType.LIVER,
        procurement_time=datetime(2026, 1, 1, 8, 0, 0, tzinfo=UTC),
    )


def test_unmapped_event_is_preserved_never_dropped() -> None:
    organ = _make_organ()
    journey = Journey(organ=organ)
    unknown = Event(
        event_id="EVT-UNK-1",
        organ_id=organ.organ_id,
        source="freezer_sensor",
        source_event_type="door_opened",
        occurred_at=organ.procurement_time + timedelta(minutes=10),
        payload={"synthetic": True},
    )

    result = journey.apply(unknown)
    assert result.mapped is False
    assert journey.unmapped_events == [unknown]
    assert journey.applied_events == []


def test_start_sets_in_progress_and_preserves_first_started_at() -> None:
    organ = _make_organ()
    journey = Journey(organ=organ)
    t1 = organ.procurement_time + timedelta(minutes=15)
    t2 = organ.procurement_time + timedelta(minutes=30)

    journey.apply(
        Event(
            event_id="E1",
            organ_id=organ.organ_id,
            source="lab_analyser",
            source_event_type="crossmatch_started",
            occurred_at=t1,
            payload={},
        )
    )
    journey.apply(
        Event(
            event_id="E2",
            organ_id=organ.organ_id,
            source="lab_analyser",
            source_event_type="crossmatch_started",
            occurred_at=t2,
            payload={},
        )
    )

    step = journey.get_step("compatibility_testing")
    assert step.status == StepStatus.IN_PROGRESS
    assert step.started_at == t1
    assert len(journey.applied_events) == 2


def test_two_sources_within_tolerance_complete_at_earliest_time() -> None:
    organ = _make_organ()
    journey = Journey(organ=organ)
    t_early = organ.procurement_time + timedelta(hours=1, minutes=0)
    t_late = organ.procurement_time + timedelta(hours=1, minutes=10)  # 0.167h <= 0.25h

    journey.apply(
        Event(
            event_id="E1",
            organ_id=organ.organ_id,
            source="hospital_records",
            source_event_type="crossmatch_verified",
            occurred_at=t_late,
            payload={},
        )
    )
    journey.apply(
        Event(
            event_id="E2",
            organ_id=organ.organ_id,
            source="lab_analyser",
            source_event_type="crossmatch_completed",
            occurred_at=t_early,
            payload={},
        )
    )

    step = journey.get_step("compatibility_testing")
    assert step.status == StepStatus.COMPLETED
    assert step.completed_at == t_early


def test_conflict_requires_explicit_human_confirmation() -> None:
    organ = _make_organ()
    journey = Journey(organ=organ)
    t1 = organ.procurement_time + timedelta(hours=1, minutes=0)
    t2 = organ.procurement_time + timedelta(hours=1, minutes=30)  # 0.50h > 0.25h

    journey.apply(
        Event(
            event_id="E1",
            organ_id=organ.organ_id,
            source="theatre_schedule",
            source_event_type="slot_confirmed",
            occurred_at=t1,
            payload={},
        )
    )
    journey.apply(
        Event(
            event_id="E2",
            organ_id=organ.organ_id,
            source="hospital_records",
            source_event_type="theatre_slot_logged",
            occurred_at=t2,
            payload={},
        )
    )

    step = journey.get_step("theatre_booking")
    assert step.status == StepStatus.CONFLICT
    assert step.completed_at is None

    # Applying another matching event must never auto-resolve a conflict.
    journey.apply(
        Event(
            event_id="E3",
            organ_id=organ.organ_id,
            source="theatre_schedule",
            source_event_type="slot_confirmed",
            occurred_at=t1,
            payload={},
        )
    )
    assert step.status == StepStatus.CONFLICT

    record = journey.human_confirm(
        step_id="theatre_booking",
        chosen_time=t1,
        confirmed_by="coordinator.asha",
    )
    assert step.status == StepStatus.COMPLETED
    assert step.completed_at == t1
    assert record.confirmed_by == "coordinator.asha"
    assert journey.confirmations == [record]


def test_out_of_order_completion_is_stored_and_flagged_blocked() -> None:
    organ = _make_organ()
    journey = Journey(organ=organ)
    now = organ.procurement_time + timedelta(hours=1)

    # transport depends on compatibility_testing, which is still pending.
    journey.apply(
        Event(
            event_id="E-OOO",
            organ_id=organ.organ_id,
            source="courier_gps",
            source_event_type="arrived_at_hospital_gate",
            occurred_at=now,
            payload={},
        )
    )

    transport = journey.get_step("transport")
    assert transport.status == StepStatus.PENDING
    assert transport.completed_at is None
    assert "transport" in journey.out_of_order_completions

    alerts = evaluate_alerts(journey, now)
    blocked = [a for a in alerts if a.rule_id == "BLOCKED_BY_DEPENDENCY"]
    assert len(blocked) == 1
    assert "transport" in blocked[0].affected_steps
    assert "compatibility_testing" in blocked[0].affected_steps
