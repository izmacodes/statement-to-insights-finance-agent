"""Unit tests for HL7 LIS, FHIR Theatre, and GPS Webhook adapters."""

from datetime import datetime, timezone

import pytest

from organ_timing.adapters import (
    FHIRTheatreAdapter,
    GPSWebhookAdapter,
    HL7LISAdapter,
)
from organ_timing.mapping import map_event
from organ_timing.simulator import generate

UTC = timezone.utc


def _sim_step_action(step_id: str, action_value: str) -> tuple[str, str]:
    sim_events = generate("ORG-REF", seed=1)
    for event in sim_events:
        mapped = map_event(event)
        if mapped.step_id == step_id and mapped.action is not None and mapped.action.value == action_value:
            return mapped.step_id, mapped.action.value
    raise AssertionError(f"Missing simulator event for {step_id}:{action_value}")


def test_hl7_lis_adapter_matches_simulator_and_rejects_malformed() -> None:
    started_msg = (
        "MSH|^~\\&|LIS|HOSP|ORGAN_TIMING|COORD|20261207083000+0000||ORU^R01|MSG001|P|2.5\r"
        "PID|1||ORG-100^^^HOSP^MR||DOE^JANE\r"
        "OBR|1|ORD1|FIL1|CROSSMATCH_STARTED^Crossmatch Started^L|||20261207083000+0000\r"
        "OBX|1|ST|XMATCH^Crossmatch||PENDING\r"
    )
    final_msg = (
        "MSH|^~\\&|LIS|HOSP|ORGAN_TIMING|COORD|20261207100000+0000||ORU^R01|MSG002|P|2.5\r"
        "PID|1||ORG-100^^^HOSP^MR||DOE^JANE\r"
        "OBR|1|ORD1|FIL1|CROSSMATCH_FINAL^Crossmatch Final^L|||20261207100000+0000\r"
        "OBX|1|ST|XMATCH^Crossmatch||COMPATIBLE\r"
    )

    events = list(HL7LISAdapter([started_msg, final_msg]).poll())
    assert len(events) == 2

    m0 = map_event(events[0])
    m1 = map_event(events[1])
    assert (m0.step_id, m0.action.value) == _sim_step_action("compatibility_testing", "start")
    assert (m1.step_id, m1.action.value) == _sim_step_action("compatibility_testing", "complete")
    assert events[1].occurred_at == datetime(2026, 12, 7, 10, 0, 0, tzinfo=UTC)

    # Missing OBX segment
    with pytest.raises(ValueError):
        list(
            HL7LISAdapter(
                "MSH|^~\\&|LIS|HOSP|OT|C|20261207100000+0000||ORU^R01|M1|P|2.5\r"
                "PID|1||ORG-1\r"
                "OBR|1|O1|F1|CROSSMATCH_FINAL|||20261207100000+0000\r"
            ).poll()
        )

    # Unknown OBR identifier
    with pytest.raises(ValueError):
        list(
            HL7LISAdapter(
                "MSH|^~\\&|LIS|HOSP|OT|C|20261207100000+0000||ORU^R01|M2|P|2.5\r"
                "PID|1||ORG-1\r"
                "OBR|1|O1|F1|UNKNOWN_TEST|||20261207100000+0000\r"
                "OBX|1|ST|X||OK\r"
            ).poll()
        )

    # Naive HL7 timestamp (no timezone)
    with pytest.raises(ValueError):
        list(
            HL7LISAdapter(
                "MSH|^~\\&|LIS|HOSP|OT|C|20261207100000||ORU^R01|M3|P|2.5\r"
                "PID|1||ORG-1\r"
                "OBR|1|O1|F1|CROSSMATCH_FINAL|||20261207100000\r"
                "OBX|1|ST|X||OK\r"
            ).poll()
        )


def test_fhir_theatre_adapter_matches_simulator_and_rejects_other_input() -> None:
    free_slot = {
        "resourceType": "Slot",
        "id": "slot-1",
        "organ_id": "ORG-200",
        "status": "free",
        "start": "2026-12-07T08:15:00+00:00",
    }
    booked_slot = {
        "resourceType": "Slot",
        "id": "slot-2",
        "organ_id": "ORG-200",
        "status": "busy-unavailable",
        "start": "2026-12-07T09:00:00+00:00",
    }

    events = list(FHIRTheatreAdapter([free_slot, booked_slot]).poll())
    m0 = map_event(events[0])
    m1 = map_event(events[1])

    assert (m0.step_id, m0.action.value) == _sim_step_action("theatre_booking", "start")
    assert (m1.step_id, m1.action.value) == _sim_step_action("theatre_booking", "complete")

    with pytest.raises(ValueError):
        list(
            FHIRTheatreAdapter(
                {
                    "resourceType": "Slot",
                    "id": "slot-bad",
                    "organ_id": "ORG-200",
                    "status": "entered-in-error",
                    "start": "2026-12-07T09:00:00+00:00",
                }
            ).poll()
        )

    with pytest.raises(ValueError):
        list(
            FHIRTheatreAdapter(
                {
                    "resourceType": "Appointment",
                    "id": "appt-1",
                    "organ_id": "ORG-200",
                    "status": "free",
                    "start": "2026-12-07T09:00:00+00:00",
                }
            ).poll()
        )


def test_gps_webhook_adapter_matches_simulator_and_rejects_invalid_payloads() -> None:
    departed = {
        "organ_id": "ORG-300",
        "event": "pickup_departed",
        "timestamp": "2026-12-07T09:30:00+00:00",
    }
    arrived = {
        "organ_id": "ORG-300",
        "event": "arrived_at_hospital_gate",
        "timestamp": "2026-12-07T11:30:00+00:00",
    }

    events = list(GPSWebhookAdapter([departed, arrived]).poll())
    m0 = map_event(events[0])
    m1 = map_event(events[1])

    assert (m0.step_id, m0.action.value) == _sim_step_action("transport", "start")
    assert (m1.step_id, m1.action.value) == _sim_step_action("transport", "complete")

    # Missing timestamp
    with pytest.raises(ValueError):
        list(GPSWebhookAdapter({"organ_id": "ORG-300", "event": "pickup_departed"}).poll())

    # Naive timestamp without timezone
    with pytest.raises(ValueError):
        list(
            GPSWebhookAdapter(
                {
                    "organ_id": "ORG-300",
                    "event": "pickup_departed",
                    "timestamp": "2026-12-07T09:30:00",
                }
            ).poll()
        )

    # Unknown event name
    with pytest.raises(ValueError):
        list(
            GPSWebhookAdapter(
                {
                    "organ_id": "ORG-300",
                    "event": "route_rerouted",
                    "timestamp": "2026-12-07T09:30:00+00:00",
                }
            ).poll()
        )
