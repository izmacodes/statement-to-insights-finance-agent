"""Unit tests for the append-only SQLite EventStore."""

from datetime import datetime, timedelta, timezone

from organ_timing.models import Event
from organ_timing.store import EventStore

UTC = timezone.utc


def test_event_store_appends_and_reads_ordered_by_time_then_id() -> None:
    t0 = datetime(2026, 1, 1, 8, 0, 0, tzinfo=UTC)

    e_late = Event("E-LATE", "ORG-1", "courier_gps", "pickup_departed", t0 + timedelta(hours=2), {"n": 3})
    e_same_1 = Event("E-SAME-1", "ORG-1", "lab_analyser", "crossmatch_started", t0 + timedelta(hours=1), {"n": 1})
    e_same_2 = Event("E-SAME-2", "ORG-1", "theatre_schedule", "slot_requested", t0 + timedelta(hours=1), {"n": 2})
    e_other = Event("E-OTHER", "ORG-2", "lab_analyser", "crossmatch_started", t0, {"n": 99})

    with EventStore(":memory:") as store:
        store.append(e_late)
        store.append(e_same_1)
        store.append(e_same_2)
        store.append(e_other)

        org1_events = store.read_for_organ("ORG-1")
        org2_events = store.read_for_organ("ORG-2")

    assert [e.event_id for e in org1_events] == ["E-SAME-1", "E-SAME-2", "E-LATE"]
    assert [e.event_id for e in org2_events] == ["E-OTHER"]
    assert org1_events[0].payload == {"n": 1}


def test_event_store_has_no_update_or_delete_methods() -> None:
    public_methods = {name for name in dir(EventStore) if not name.startswith("_")}
    assert not any("update" in name.lower() or "delete" in name.lower() for name in public_methods)
