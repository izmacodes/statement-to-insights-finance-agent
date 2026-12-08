"""Seeded synthetic event stream simulator for organ transplant journeys."""

from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone

from organ_timing.models import Event, ensure_utc_datetime

DEFAULT_SIMULATION_START = datetime(2026, 1, 1, 8, 0, 0, tzinfo=timezone.utc)


def generate(
    organ_id: str,
    seed: int,
    transport_delay_hours: float = 0.0,
    compat_delay_hours: float = 0.0,
    start_time: datetime = DEFAULT_SIMULATION_START,
) -> list[Event]:
    """Generate a deterministic, time-sorted synthetic Event list for one organ."""
    if not organ_id or not organ_id.strip():
        raise ValueError("organ_id must be a non-empty string")
    if transport_delay_hours < 0:
        raise ValueError("transport_delay_hours must be non-negative")
    if compat_delay_hours < 0:
        raise ValueError("compat_delay_hours must be non-negative")

    t0 = ensure_utc_datetime(start_time, "start_time")
    rng = random.Random(seed)

    def _second_source_lag() -> float:
        # Rare >0.25h conflict lag (~3%) when no delay is injected; otherwise small lag.
        if rng.random() < 0.03:
            return rng.uniform(0.28, 0.40)
        return rng.uniform(0.02, 0.12)

    # 1. Compatibility testing
    compat_start = t0 + timedelta(hours=rng.uniform(0.05, 0.20))
    compat_duration = max(0.3, 1.3 + rng.uniform(-0.15, 0.15) + compat_delay_hours)
    compat_end = compat_start + timedelta(hours=compat_duration)
    compat_verify = compat_end + timedelta(hours=_second_source_lag())

    # 2. Theatre booking (parallel with compatibility testing / transport)
    theatre_start = t0 + timedelta(hours=rng.uniform(0.05, 0.25))
    theatre_duration = max(0.3, 0.9 + rng.uniform(-0.15, 0.15))
    theatre_end = theatre_start + timedelta(hours=theatre_duration)
    theatre_log = theatre_end + timedelta(hours=_second_source_lag())

    # 3. Transport (after compatibility testing completes)
    transport_start = compat_end + timedelta(hours=rng.uniform(0.03, 0.10))
    transport_duration = max(0.3, 1.8 + rng.uniform(-0.20, 0.20) + transport_delay_hours)
    transport_end = transport_start + timedelta(hours=transport_duration)
    transport_log = transport_end + timedelta(hours=_second_source_lag())

    # 4. Hospital arrival (after transport completes)
    arrival_start = transport_end + timedelta(hours=rng.uniform(0.02, 0.08))
    arrival_duration = max(0.1, 0.4 + rng.uniform(-0.08, 0.08))
    arrival_end = arrival_start + timedelta(hours=arrival_duration)
    arrival_signed = arrival_end + timedelta(hours=_second_source_lag())

    # 5. Surgery (waits for both hospital arrival and theatre booking)
    surgery_start = max(arrival_end, theatre_end) + timedelta(hours=rng.uniform(0.05, 0.15))
    surgery_duration = max(0.5, 1.8 + rng.uniform(-0.20, 0.20))
    surgery_end = surgery_start + timedelta(hours=surgery_duration)
    surgery_log = surgery_end + timedelta(hours=_second_source_lag())

    raw_specs = [
        ("lab_analyser", "crossmatch_started", compat_start, {"step": "compatibility_testing"}),
        ("lab_analyser", "crossmatch_completed", compat_end, {"step": "compatibility_testing"}),
        ("hospital_records", "crossmatch_verified", compat_verify, {"step": "compatibility_testing"}),
        ("theatre_schedule", "slot_requested", theatre_start, {"step": "theatre_booking"}),
        ("theatre_schedule", "slot_confirmed", theatre_end, {"step": "theatre_booking"}),
        ("hospital_records", "theatre_slot_logged", theatre_log, {"step": "theatre_booking"}),
        ("courier_gps", "pickup_departed", transport_start, {"step": "transport"}),
        ("courier_gps", "arrived_at_hospital_gate", transport_end, {"step": "transport"}),
        ("hospital_records", "courier_handover_logged", transport_log, {"step": "transport"}),
        ("hospital_records", "organ_intake_started", arrival_start, {"step": "hospital_arrival"}),
        ("hospital_records", "organ_received", arrival_end, {"step": "hospital_arrival"}),
        ("courier_gps", "delivery_signed", arrival_signed, {"step": "hospital_arrival"}),
        ("theatre_schedule", "incision_started", surgery_start, {"step": "surgery"}),
        ("theatre_schedule", "transplant_completed", surgery_end, {"step": "surgery"}),
        ("hospital_records", "surgery_logged", surgery_log, {"step": "surgery"}),
    ]

    events = [
        Event(
            event_id=f"SIM-{organ_id}-{seed}-{idx:03d}",
            organ_id=organ_id,
            source=source,
            source_event_type=event_type,
            occurred_at=occurred_at,
            payload={"synthetic": True, "seed": seed, **extra},
        )
        for idx, (source, event_type, occurred_at, extra) in enumerate(raw_specs, start=1)
    ]

    events.sort(key=lambda event: (event.occurred_at, event.event_id))
    return events
