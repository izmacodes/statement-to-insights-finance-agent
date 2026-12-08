"""Unit tests for R1-R4 and PROJECTED_BREACH alert rules."""

from datetime import datetime, timedelta, timezone

from organ_timing.alerts import AlertSeverity, evaluate_alerts
from organ_timing.journey import Journey
from organ_timing.models import Event, Organ, OrganType

UTC = timezone.utc


def test_r1_r2_r4_and_projected_breach_alerts() -> None:
    t0 = datetime(2026, 1, 1, 8, 0, 0, tzinfo=UTC)
    organ = Organ(organ_id="ORG-A1", organ_type=OrganType.HEART, procurement_time=t0)
    journey = Journey(organ=organ)

    journey.apply_all(
        [
            Event("1", organ.organ_id, "lab_analyser", "crossmatch_completed", t0 + timedelta(hours=1.0), {}),
            Event("2", organ.organ_id, "theatre_schedule", "slot_confirmed", t0 + timedelta(hours=1.0), {}),
            Event("3", organ.organ_id, "courier_gps", "pickup_departed", t0 + timedelta(hours=1.25), {}),
        ]
    )

    # At +4.75h: transport (expected 2.0h) has run 3.5h -> 1.5h over; organ is 0.75h past 4.0h hard limit.
    now = t0 + timedelta(hours=4.75)
    alerts = evaluate_alerts(journey, now)
    by_rule = {alert.rule_id: alert for alert in alerts}

    assert "R1_DOWNSTREAM_IMPACT" in by_rule
    r1 = by_rule["R1_DOWNSTREAM_IMPACT"]
    assert r1.affected_steps == ["transport", "hospital_arrival", "surgery"]
    assert "hospital_arrival" in r1.message and "surgery" in r1.message
    assert "7.2" in r1.message or "7.3" in r1.message
    assert "4.0h" in r1.message

    assert "R2_OVERRUN" in by_rule
    r2 = by_rule["R2_OVERRUN"]
    assert r2.affected_steps == ["transport"]
    assert "1.50h" in r2.message

    assert "R4_LOW_TIME" in by_rule
    r4 = by_rule["R4_LOW_TIME"]
    assert r4.severity == AlertSeverity.CRITICAL
    assert "-0.75h" in r4.message

    assert "PROJECTED_BREACH" in by_rule
    breach = by_rule["PROJECTED_BREACH"]
    assert breach.severity == AlertSeverity.CRITICAL
    assert "4.0h" in breach.message


def test_r3_conflict_names_sources_gap_and_human_confirmation() -> None:
    t0 = datetime(2026, 1, 1, 8, 0, 0, tzinfo=UTC)
    organ = Organ(organ_id="ORG-A2", organ_type=OrganType.LIVER, procurement_time=t0)
    journey = Journey(organ=organ)

    journey.apply_all(
        [
            Event("1", organ.organ_id, "theatre_schedule", "slot_confirmed", t0 + timedelta(hours=1.0), {}),
            Event("2", organ.organ_id, "hospital_records", "theatre_slot_logged", t0 + timedelta(hours=1.75), {}),
        ]
    )

    alerts = evaluate_alerts(journey, t0 + timedelta(hours=2.0))
    r3 = [a for a in alerts if a.rule_id == "R3_CONFLICT"]
    assert len(r3) == 1
    assert r3[0].affected_steps == ["theatre_booking"]
    assert "theatre_schedule" in r3[0].message
    assert "hospital_records" in r3[0].message
    assert "0.75h" in r3[0].message
    assert "human" in r3[0].message.lower()


def test_r4_warning_before_hard_limit_and_suppressed_when_completed() -> None:
    t0 = datetime(2026, 1, 1, 8, 0, 0, tzinfo=UTC)
    organ = Organ(organ_id="ORG-A3", organ_type=OrganType.HEART, procurement_time=t0)
    journey = Journey(organ=organ)

    # 0.5h left (< 1.0h, >= 0.0h) -> R4 warning
    alerts_before = evaluate_alerts(journey, t0 + timedelta(hours=3.5))
    r4_before = [a for a in alerts_before if a.rule_id == "R4_LOW_TIME"]
    assert len(r4_before) == 1
    assert r4_before[0].severity == AlertSeverity.WARNING
    assert "0.50h" in r4_before[0].message

    # Complete all 5 steps -> R4 should not fire even if now is close to hard limit
    journey.apply_all(
        [
            Event("1", organ.organ_id, "lab_analyser", "crossmatch_completed", t0 + timedelta(hours=1.0), {}),
            Event("2", organ.organ_id, "theatre_schedule", "slot_confirmed", t0 + timedelta(hours=1.0), {}),
            Event("3", organ.organ_id, "courier_gps", "arrived_at_hospital_gate", t0 + timedelta(hours=2.0), {}),
            Event("4", organ.organ_id, "hospital_records", "organ_received", t0 + timedelta(hours=2.2), {}),
            Event("5", organ.organ_id, "theatre_schedule", "transplant_completed", t0 + timedelta(hours=3.4), {}),
        ]
    )
    alerts_done = evaluate_alerts(journey, t0 + timedelta(hours=3.5))
    assert alerts_done == []
