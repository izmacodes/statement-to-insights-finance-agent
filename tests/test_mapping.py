"""Unit tests for mapping external source events to transplant steps."""

from datetime import datetime, timezone

from organ_timing.mapping import StepAction, map_event
from organ_timing.models import Event


UTC = timezone.utc


def test_known_source_event_pair_maps_correctly() -> None:
    event = Event(
        event_id="EVT-101",
        organ_id="ORG-KIDNEY-1",
        source="lab_analyser",
        source_event_type="crossmatch_completed",
        occurred_at=datetime(2026, 12, 7, 11, 0, 0, tzinfo=UTC),
        payload={"synthetic": True, "result": "compatible"},
    )

    result = map_event(event)
    assert result.mapped is True
    assert result.step_id == "compatibility_testing"
    assert result.action == StepAction.COMPLETE
    assert result.event == event


def test_unknown_source_event_pair_is_returned_as_unmapped() -> None:
    event = Event(
        event_id="EVT-999",
        organ_id="ORG-KIDNEY-1",
        source="courier_gps",
        source_event_type="temperature_sensor_ping",
        occurred_at=datetime(2026, 12, 7, 11, 15, 0, tzinfo=UTC),
        payload={"synthetic": True, "temp_c": 4.0},
    )

    result = map_event(event)
    assert result.mapped is False
    assert result.step_id is None
    assert result.action is None
    assert result.event == event
