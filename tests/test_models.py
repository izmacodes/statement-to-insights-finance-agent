"""Unit tests for Organ, Step, and Event models."""

from datetime import datetime, timedelta, timezone

import pytest

from organ_timing.models import (
    DEFAULT_VIABILITY_HOURS,
    ILLUSTRATIVE_VIABILITY_RANGES_HOURS,
    STEP_IDS,
    Event,
    Organ,
    OrganType,
    Step,
    StepStatus,
    build_default_steps,
)


UTC = timezone.utc


def test_naive_datetimes_are_rejected() -> None:
    naive = datetime(2026, 12, 7, 10, 0, 0)

    with pytest.raises(ValueError, match="timezone-aware"):
        Organ(
            organ_id="ORG-001",
            organ_type=OrganType.HEART,
            procurement_time=naive,
        )

    with pytest.raises(ValueError, match="timezone-aware"):
        Event(
            event_id="EVT-001",
            organ_id="ORG-001",
            source="lab_analyser",
            source_event_type="crossmatch_started",
            occurred_at=naive,
            payload={},
        )

    with pytest.raises(ValueError, match="timezone-aware"):
        Step(
            step_id="compatibility_testing",
            name="Compatibility Testing",
            expected_duration_hours=1.5,
            started_at=naive,
        )


def test_aware_non_utc_datetime_normalized_to_utc() -> None:
    ist = timezone(timedelta(hours=5, minutes=30))
    local_time = datetime(2026, 12, 7, 15, 30, 0, tzinfo=ist)

    organ = Organ(
        organ_id="ORG-002",
        organ_type="liver",
        procurement_time=local_time,
    )
    assert organ.procurement_time == datetime(2026, 12, 7, 10, 0, 0, tzinfo=UTC)
    assert organ.procurement_time.tzinfo == UTC


def test_soft_and_hard_limits_ordered_correctly() -> None:
    t0 = datetime(2026, 12, 7, 10, 0, 0, tzinfo=UTC)

    for organ_type in OrganType:
        soft, hard = DEFAULT_VIABILITY_HOURS[organ_type]
        low, high = ILLUSTRATIVE_VIABILITY_RANGES_HOURS[organ_type]
        assert 0 < soft <= hard
        assert hard == low
        assert low < high

        organ = Organ(organ_id=f"ORG-{organ_type.value}", organ_type=organ_type, procurement_time=t0)
        assert organ.soft_limit_hours <= organ.hard_limit_hours
        assert organ.soft_deadline <= organ.hard_deadline

    with pytest.raises(ValueError, match="soft_limit"):
        Organ(
            organ_id="ORG-BAD",
            organ_type=OrganType.KIDNEY,
            procurement_time=t0,
            viability_hours=(25.0, 24.0),
        )


def test_default_steps_match_required_five_steps() -> None:
    steps = build_default_steps()
    assert [step.step_id for step in steps] == list(STEP_IDS)
    assert STEP_IDS == (
        "compatibility_testing",
        "theatre_booking",
        "transport",
        "hospital_arrival",
        "surgery",
    )
    assert all(step.status == StepStatus.PENDING for step in steps)
