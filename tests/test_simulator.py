"""Unit tests for the seeded synthetic event simulator."""

from datetime import datetime, timezone

from organ_timing.mapping import EVENT_STEP_MAPPING, map_event
from organ_timing.simulator import generate

UTC = timezone.utc


def test_simulator_is_deterministic_for_same_seed_and_varies_across_seeds() -> None:
    t0 = datetime(2026, 1, 1, 8, 0, 0, tzinfo=UTC)
    run_a = generate("ORG-SIM-1", seed=42, start_time=t0)
    run_b = generate("ORG-SIM-1", seed=42, start_time=t0)
    run_c = generate("ORG-SIM-1", seed=99, start_time=t0)

    assert run_a == run_b
    assert run_a != run_c


def test_simulator_output_is_sorted_and_all_events_map() -> None:
    events = generate("ORG-SIM-2", seed=7)
    timestamps = [event.occurred_at for event in events]
    assert timestamps == sorted(timestamps)

    for event in events:
        assert (event.source, event.source_event_type) in EVENT_STEP_MAPPING
        assert map_event(event).mapped is True


def test_simulator_transport_delay_shifts_arrival_by_about_4_hours() -> None:
    baseline = generate("ORG-SIM-3", seed=123, transport_delay_hours=0.0)
    delayed = generate("ORG-SIM-3", seed=123, transport_delay_hours=4.0)

    base_arrival = next(e for e in baseline if e.source_event_type == "organ_received")
    delayed_arrival = next(e for e in delayed if e.source_event_type == "organ_received")

    shift_hours = (delayed_arrival.occurred_at - base_arrival.occurred_at).total_seconds() / 3600.0
    assert 3.99 <= shift_hours <= 4.01
