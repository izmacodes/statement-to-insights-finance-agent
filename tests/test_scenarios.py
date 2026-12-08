"""Unit tests for the four scripted synthetic scenarios."""

from organ_timing.alerts import AlertSeverity, evaluate_alerts
from organ_timing.scenarios import (
    S1_on_time,
    S2_late_crossmatch,
    S3_transport_delay,
    S4_theatre_clash,
)


def test_s1_on_time_produces_no_critical_alerts() -> None:
    journey, _ = S1_on_time()
    alerts = evaluate_alerts(journey, journey.current_time())
    assert not any(a.severity == AlertSeverity.CRITICAL for a in alerts)


def test_s2_late_crossmatch_produces_r2_overrun_on_compatibility_testing() -> None:
    journey, _ = S2_late_crossmatch()
    alerts = evaluate_alerts(journey, journey.current_time())
    r2_compat = [
        a for a in alerts if a.rule_id == "R2_OVERRUN" and "compatibility_testing" in a.affected_steps
    ]
    assert len(r2_compat) == 1


def test_s3_transport_delay_produces_r1_and_projected_breach() -> None:
    journey, _ = S3_transport_delay()
    alerts = evaluate_alerts(journey, journey.current_time())
    rule_ids = {a.rule_id for a in alerts}
    assert "R1_DOWNSTREAM_IMPACT" in rule_ids
    assert "PROJECTED_BREACH" in rule_ids


def test_s4_theatre_clash_produces_r1_or_r3_on_theatre_booking() -> None:
    journey, _ = S4_theatre_clash()
    alerts = evaluate_alerts(journey, journey.current_time())
    matching = [
        a
        for a in alerts
        if a.rule_id in {"R1_DOWNSTREAM_IMPACT", "R3_CONFLICT"}
        and "theatre_booking" in a.affected_steps
    ]
    assert len(matching) >= 1
