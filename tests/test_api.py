"""Tests for the read-only FastAPI and SSE API."""

import json

from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from organ_timing.api import create_app


def test_list_scenarios_and_read_only_routes() -> None:
    app = create_app(stream_delay_seconds=0.0)
    client = TestClient(app)

    resp = client.get("/scenarios")
    assert resp.status_code == 200
    assert resp.json()["scenarios"] == [
        "S1_on_time",
        "S2_late_crossmatch",
        "S3_transport_delay",
        "S4_theatre_clash",
    ]

    for route in app.routes:
        if isinstance(route, APIRoute) and not route.path.startswith("/api/v3/"):
            assert route.methods <= {"GET", "HEAD"}


def test_unknown_scenario_returns_404() -> None:
    client = TestClient(create_app(stream_delay_seconds=0.0))
    assert client.get("/journey/does_not_exist").status_code == 404
    assert client.get("/stream/does_not_exist").status_code == 404


def test_journey_endpoint_returns_required_keys_and_breach_alert() -> None:
    client = TestClient(create_app(stream_delay_seconds=0.0))
    resp = client.get("/journey/S3_transport_delay")
    assert resp.status_code == 200
    body = resp.json()

    for key in (
        "organ",
        "steps",
        "time_remaining_hours",
        "projected_finish_hours",
        "alerts",
    ):
        assert key in body

    rule_ids = {alert["rule_id"] for alert in body["alerts"]}
    assert "PROJECTED_BREACH" in rule_ids


def test_stream_endpoint_emits_sse_events_in_order() -> None:
    client = TestClient(create_app(stream_delay_seconds=0.0))

    with client.stream("GET", "/stream/S1_on_time") as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        lines = [line for line in response.iter_lines() if line.startswith("data: ")]

    assert len(lines) >= 1
    payloads = [json.loads(line.removeprefix("data: ")) for line in lines]
    assert [p["event_index"] for p in payloads] == list(range(1, len(payloads) + 1))
