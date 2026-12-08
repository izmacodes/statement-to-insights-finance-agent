"""Unit tests for deterministic organ timing and critical-path calculations."""

from datetime import datetime, timedelta, timezone

import pytest

from organ_timing.models import Organ, OrganType, Step, StepStatus, build_default_steps
from organ_timing.timing import critical_path, projected_finish, time_remaining


UTC = timezone.utc


def test_time_remaining_before_at_and_after_hard_limit() -> None:
    t0 = datetime(2026, 12, 7, 8, 0, 0, tzinfo=UTC)
    # Heart illustrative range is 4 to 6h; conservative lower bound (4.0h) is the hard deadline.
    heart = Organ(organ_id="ORG-HEART-1", organ_type=OrganType.HEART, procurement_time=t0)

    before = t0 + timedelta(hours=2, minutes=30)
    at_limit = t0 + timedelta(hours=4)
    after = t0 + timedelta(hours=5, minutes=15)

    assert time_remaining(heart, before) == pytest.approx(1.5)
    assert time_remaining(heart, at_limit) == pytest.approx(0.0)
    assert time_remaining(heart, after) == pytest.approx(-1.25)


def test_time_remaining_rejects_naive_now() -> None:
    t0 = datetime(2026, 12, 7, 8, 0, 0, tzinfo=UTC)
    liver = Organ(organ_id="ORG-LIVER-1", organ_type=OrganType.LIVER, procurement_time=t0)

    with pytest.raises(ValueError, match="timezone-aware"):
        time_remaining(liver, datetime(2026, 12, 7, 9, 0, 0))


def test_projected_finish_nothing_started() -> None:
    now = datetime(2026, 12, 7, 8, 0, 0, tzinfo=UTC)
    steps = build_default_steps(
        {
            "compatibility_testing": 1.5,
            "theatre_booking": 1.0,
            "transport": 2.0,
            "hospital_arrival": 0.5,
            "surgery": 2.0,
        }
    )
    # Critical path: compatibility_testing (1.5) -> transport (2.0) -> hospital_arrival (0.5) -> surgery (2.0) = 6.0h.
    # Parallel theatre_booking (1.0h) does not add to total duration.
    assert projected_finish(steps, now) == now + timedelta(hours=6.0)


def test_projected_finish_partly_done() -> None:
    now = datetime(2026, 12, 7, 10, 30, 0, tzinfo=UTC)
    steps = build_default_steps(
        {
            "compatibility_testing": 1.5,
            "theatre_booking": 1.0,
            "transport": 2.0,
            "hospital_arrival": 0.5,
            "surgery": 2.0,
        }
    )
    by_id = {step.step_id: step for step in steps}
    by_id["compatibility_testing"].status = StepStatus.COMPLETED
    by_id["theatre_booking"].status = StepStatus.COMPLETED
    by_id["transport"].status = StepStatus.IN_PROGRESS
    by_id["transport"].started_at = now - timedelta(minutes=45)  # 0.75h elapsed of 2.0h -> 1.25h left

    # Remaining critical path: 1.25 (transport) + 0.5 (hospital_arrival) + 2.0 (surgery) = 3.75h
    assert projected_finish(steps, now) == now + timedelta(hours=3.75)


def test_projected_finish_fully_done() -> None:
    now = datetime(2026, 12, 7, 14, 0, 0, tzinfo=UTC)
    steps = build_default_steps()
    for step in steps:
        step.status = StepStatus.COMPLETED

    assert projected_finish(steps, now) == now


def test_in_progress_step_floored_at_zero_when_overrun() -> None:
    now = datetime(2026, 12, 7, 12, 0, 0, tzinfo=UTC)
    steps = build_default_steps(
        {
            "compatibility_testing": 1.5,
            "theatre_booking": 1.0,
            "transport": 2.0,
            "hospital_arrival": 0.5,
            "surgery": 2.0,
        }
    )
    by_id = {step.step_id: step for step in steps}
    by_id["compatibility_testing"].status = StepStatus.COMPLETED
    by_id["theatre_booking"].status = StepStatus.COMPLETED
    by_id["transport"].status = StepStatus.IN_PROGRESS
    # Expected 2.0h, started 3.5h ago -> remaining time must floor at 0.0h, never negative.
    by_id["transport"].started_at = now - timedelta(hours=3, minutes=30)

    # Remaining path: 0.0 (transport) + 0.5 (hospital_arrival) + 2.0 (surgery) = 2.5h
    assert projected_finish(steps, now) == now + timedelta(hours=2.5)


def test_critical_path_with_parallel_steps_uses_depends_on() -> None:
    now = datetime(2026, 12, 7, 9, 0, 0, tzinfo=UTC)
    # Deliberately pass steps out of chronological order and make parallel theatre_booking
    # longer (5.0h) than compatibility_testing + transport + hospital_arrival (4.0h).
    steps = [
        Step(
            step_id="surgery",
            name="Surgery",
            expected_duration_hours=2.0,
            depends_on=["compatibility_testing", "theatre_booking", "transport", "hospital_arrival"],
        ),
        Step(
            step_id="theatre_booking",
            name="Theatre Booking",
            expected_duration_hours=5.0,
            depends_on=[],
        ),
        Step(
            step_id="hospital_arrival",
            name="Hospital Arrival",
            expected_duration_hours=0.5,
            depends_on=["transport"],
        ),
        Step(
            step_id="transport",
            name="Transport",
            expected_duration_hours=2.0,
            depends_on=["compatibility_testing"],
        ),
        Step(
            step_id="compatibility_testing",
            name="Compatibility Testing",
            expected_duration_hours=1.5,
            depends_on=[],
        ),
    ]

    assert critical_path(steps, now) == ["theatre_booking", "surgery"]
    assert projected_finish(steps, now) == now + timedelta(hours=7.0)
