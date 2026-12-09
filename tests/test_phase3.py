"""Comprehensive end-to-end tests for MINIZ Phase 3 backend, DB, timing, alerts, RBAC, and API."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from organ_timing.api import create_app
from organ_timing.models import Event, OrganType
from organ_timing.phase3_db import Phase3Database
from organ_timing.phase3_engine import Phase3Engine


def _login(client: TestClient, username: str, password: str) -> str:
    resp = client.post(
        "/api/v3/auth/login",
        json={"username": username, "password": password},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["token"]


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_authentication_rbac_and_protected_endpoints(tmp_path: Path) -> None:
    db = Phase3Database(tmp_path / "rbac.db")
    app = create_app(stream_delay_seconds=0.0, db=db)
    client = TestClient(app)

    # All protected v3 endpoints must reject unauthenticated callers
    for path in (
        "/api/v3/auth/me",
        "/api/v3/cases",
        "/api/v3/events",
        "/api/v3/alerts",
        "/api/v3/confirmations",
        "/api/v3/unmapped",
        "/api/v3/audit",
        "/api/v3/integrations/spec",
        "/api/v3/stream",
    ):
        assert client.get(path).status_code == 401

    # Invalid password rejected
    bad = client.post(
        "/api/v3/auth/login",
        json={"username": "coord.arya", "password": "wrong-password"},
    )
    assert bad.status_code == 401

    coord_token = _login(client, "coord.arya", "MinizCoord@2026")
    clin_token = _login(client, "clin.rohan", "MinizClin@2026")
    rev_token = _login(client, "rev.meera", "MinizRev@2026")

    assert client.get("/api/v3/auth/me", headers=_auth_headers(coord_token)).json()["user"]["role"] == "coordinator"

    # Reviewer cannot create cases or ingest events
    rev_create = client.post(
        "/api/v3/cases",
        headers=_auth_headers(rev_token),
        json={
            "case_id": "MNZ-RBAC-1",
            "organ_id": "ORG-RBAC-1",
            "organ_type": "heart",
        },
    )
    assert rev_create.status_code == 403

    rev_ingest = client.post(
        "/api/v3/events/ingest",
        headers=_auth_headers(rev_token),
        json={
            "event_id": "EV-RBAC-1",
            "organ_id": "ORG-HRT-101",
            "source": "lab_analyser",
            "source_event_type": "crossmatch_started",
        },
    )
    assert rev_ingest.status_code == 403

    # Clinical staff cannot alter timing thresholds
    clin_cfg = client.post(
        "/api/v3/cases/MNZ-2026-101/timing-config",
        headers=_auth_headers(clin_token),
        json={"soft_limit_hours": 2.5, "hard_limit_hours": 3.5},
    )
    assert clin_cfg.status_code == 403

    # Logout revokes session
    out = client.post("/api/v3/auth/logout", headers=_auth_headers(clin_token))
    assert out.status_code == 200
    assert client.get("/api/v3/auth/me", headers=_auth_headers(clin_token)).status_code == 401

    audit = client.get("/api/v3/audit", headers=_auth_headers(coord_token)).json()["audit_log"]
    actions = {entry["action"] for entry in audit}
    assert {"USER_LOGIN", "USER_LOGOUT"}.issubset(actions)


def test_full_five_stage_workflow_timing_delays_and_persistence(tmp_path: Path) -> None:
    db_file = tmp_path / "workflow.db"
    db = Phase3Database(db_file)
    app = create_app(stream_delay_seconds=0.0, db=db)
    client = TestClient(app)

    coord_token = _login(client, "coord.arya", "MinizCoord@2026")
    headers = _auth_headers(coord_token)

    base = datetime.now(timezone.utc) - timedelta(hours=1)
    create_resp = client.post(
        "/api/v3/cases",
        headers=headers,
        json={
            "case_id": "MNZ-TEST-500",
            "organ_id": "ORG-HRT-500",
            "organ_type": "heart",
            "procurement_time": base.isoformat(),
            "soft_limit_hours": 3.0,
            "hard_limit_hours": 4.0,
            "connection_mode": "simulated",
        },
    )
    assert create_resp.status_code == 201
    initial = create_resp.json()
    assert initial["data_source_label"] == "SIMULATED DATA"
    hard_deadline_before = initial["timing"]["hard_deadline_utc"]

    # Parallel steps compatibility_testing and theatre_booking both derive expected completion from procurement
    steps_by_id = {s["step_id"]: s for s in initial["steps"]}
    assert steps_by_id["compatibility_testing"]["depends_on"] == []
    assert steps_by_id["theatre_booking"]["depends_on"] == []
    assert steps_by_id["theatre_booking"]["expected_completion_at"] < steps_by_id["transport"]["expected_completion_at"]

    # Progress all 5 stages with a transport delay -> triggers RULE-TRANSPORT-DELAY
    events = [
        ("EV-500-1", "lab_analyser", "crossmatch_started", base + timedelta(minutes=5), {"delay_minutes": 15}),
        ("EV-500-2", "theatre_schedule", "slot_confirmed", base + timedelta(minutes=20), {}),
        ("EV-500-3", "lab_analyser", "crossmatch_completed", base + timedelta(minutes=30), {}),
        ("EV-500-4", "courier_gps", "pickup_departed", base + timedelta(minutes=35), {"delay_minutes": 90}),
    ]
    for eid, src, etype, occ, payload in events:
        r = client.post(
            "/api/v3/events/ingest",
            headers=headers,
            json={
                "event_id": eid,
                "case_id": "MNZ-TEST-500",
                "organ_id": "ORG-HRT-500",
                "source": src,
                "source_event_type": etype,
                "occurred_at": occ.isoformat(),
                "payload": payload,
                "is_simulated": True,
            },
        )
        assert r.status_code == 200, r.text

    # Duplicate event_id is ignored idempotently without mutating state
    dup = client.post(
        "/api/v3/events/ingest",
        headers=headers,
        json={
            "event_id": "EV-500-4",
            "case_id": "MNZ-TEST-500",
            "organ_id": "ORG-HRT-500",
            "source": "courier_gps",
            "source_event_type": "pickup_departed",
            "occurred_at": (base + timedelta(minutes=35)).isoformat(),
            "payload": {"delay_minutes": 90},
        },
    )
    assert dup.status_code == 200
    assert dup.json()["result"]["status"] == "duplicate_ignored"

    detail = client.get("/api/v3/cases/MNZ-TEST-500", headers=headers).json()
    # Hard deadline never resets when events arrive
    assert detail["timing"]["hard_deadline_utc"] == hard_deadline_before
    rule_ids = {a["rule_id"] for a in detail["alerts"] if a["status"] == "open"}
    assert "RULE-TRANSPORT-DELAY" in rule_ids

    # Alert deduplication check: re-evaluating does not duplicate open alerts
    engine: Phase3Engine = app.state.phase3_engine
    engine.evaluate_case_alerts("MNZ-TEST-500")
    open_transport_alerts = [
        a for a in engine.list_alerts(case_id="MNZ-TEST-500", status="open")
        if a["rule_id"] == "RULE-TRANSPORT-DELAY"
    ]
    assert len(open_transport_alerts) == 1

    # Complete transport, hospital_arrival, and surgery within hard limit
    finish_events = [
        ("EV-500-5", "courier_gps", "arrived_at_hospital_gate", base + timedelta(minutes=110)),
        ("EV-500-6", "hospital_records", "organ_received", base + timedelta(minutes=120)),
        ("EV-500-7", "theatre_schedule", "transplant_completed", base + timedelta(minutes=165)),
    ]
    for eid, src, etype, occ in finish_events:
        r = client.post(
            "/api/v3/events/ingest",
            headers=headers,
            json={
                "event_id": eid,
                "case_id": "MNZ-TEST-500",
                "organ_id": "ORG-HRT-500",
                "source": src,
                "source_event_type": etype,
                "occurred_at": occ.isoformat(),
                "is_simulated": True,
            },
        )
        assert r.status_code == 200

    final_detail = client.get("/api/v3/cases/MNZ-TEST-500", headers=headers).json()
    assert final_detail["timing"]["is_case_completed"] is True
    assert final_detail["timing"]["remaining_work_hours"] == 0.0
    assert final_detail["timing"]["hard_limit_exceeded"] is False
    # Transport delay alert resolved automatically on completion while history preserved
    transport_alerts = [
        a for a in final_detail["alerts"] if a["rule_id"] == "RULE-TRANSPORT-DELAY"
    ]
    assert transport_alerts and transport_alerts[0]["status"] == "resolved"

    # Re-open SQLite DB from disk to confirm persistence
    db.close()
    reopened = Phase3Database(db_file)
    reopened_case = reopened.get_case_row("MNZ-TEST-500")
    assert reopened_case["organ_id"] == "ORG-HRT-500"
    assert len(reopened.list_events(case_id="MNZ-TEST-500")) == 7
    reopened.close()


def test_conflicts_human_confirmation_unmapped_and_adapters(tmp_path: Path) -> None:
    db = Phase3Database(tmp_path / "conflicts.db")
    app = create_app(stream_delay_seconds=0.0, db=db)
    client = TestClient(app)

    coord_token = _login(client, "coord.arya", "MinizCoord@2026")
    clin_token = _login(client, "clin.rohan", "MinizClin@2026")
    rev_token = _login(client, "rev.meera", "MinizRev@2026")

    base = datetime.now(timezone.utc) - timedelta(minutes=30)
    client.post(
        "/api/v3/cases",
        headers=_auth_headers(coord_token),
        json={
            "case_id": "MNZ-CNF-1",
            "organ_id": "ORG-CNF-1",
            "organ_type": "kidney",
            "procurement_time": base.isoformat(),
            "connection_mode": "simulated",
        },
    )

    # 1) Out-of-order completion on transport before compatibility_testing completes
    ooo = client.post(
        "/api/v3/events/ingest",
        headers=_auth_headers(clin_token),
        json={
            "event_id": "EV-OOO-1",
            "case_id": "MNZ-CNF-1",
            "organ_id": "ORG-CNF-1",
            "source": "courier_gps",
            "source_event_type": "arrived_at_hospital_gate",
            "occurred_at": (base + timedelta(minutes=15)).isoformat(),
        },
    )
    assert ooo.status_code == 200
    assert ooo.json()["result"]["status"] == "conflict_queued"
    ooo_conf_id = ooo.json()["result"]["confirmation_id"]

    # Clinical staff cannot resolve confirmation
    clin_res = client.post(
        f"/api/v3/confirmations/{ooo_conf_id}/resolve",
        headers=_auth_headers(clin_token),
        json={"accepted_record_label": "record_b", "review_reason": "Trying without role"},
    )
    assert clin_res.status_code == 403

    # Reviewer accepts record_b (dependency engine rejection) -> step restores to 'pending', not 'completed'
    rev_res = client.post(
        f"/api/v3/confirmations/{ooo_conf_id}/resolve",
        headers=_auth_headers(rev_token),
        json={
            "accepted_record_label": "record_b",
            "review_reason": "Lab crossmatch not yet signed off; reject early gate message",
        },
    )
    assert rev_res.status_code == 200
    assert rev_res.json()["confirmation"]["reviewer_username"] == "rev.meera"
    case_after_ooo = client.get("/api/v3/cases/MNZ-CNF-1", headers=_auth_headers(rev_token)).json()
    transport_step = next(s for s in case_after_ooo["steps"] if s["step_id"] == "transport")
    assert transport_step["status"] == "pending"

    # 2) Adapter ingestion: HL7 ORU^R01 + FHIR Slot + GPS Webhook + conflicting timestamp
    hl7_ts = (base + timedelta(minutes=18)).strftime("%Y%m%d%H%M%SZ")
    hl7_msg = (
        f"MSH|^~\\&|LIS|LAB|MINIZ|OPS|{hl7_ts}||ORU^R01|HL7-901|P|2.5\r"
        f"PID|1||ORG-CNF-1^^^MINIZ\r"
        f"OBR|1||ORD-1|CROSSMATCH_FINAL^Crossmatch||{hl7_ts}|{hl7_ts}\r"
        f"OBX|1|ST|XMATCH||NEGATIVE|||F"
    )
    hl7_resp = client.post(
        "/api/v3/integrations/ingest",
        headers=_auth_headers(coord_token),
        json={"format": "hl7_oru", "case_id": "MNZ-CNF-1", "payload": hl7_msg},
    )
    assert hl7_resp.status_code == 200
    assert hl7_resp.json()["normalized_event"]["source_event_type"] == "crossmatch_completed"

    # Conflicting crossmatch completion timestamp from hospital_records (>60s apart)
    ts_conflict = client.post(
        "/api/v3/events/ingest",
        headers=_auth_headers(coord_token),
        json={
            "event_id": "EV-TS-CONFLICT",
            "case_id": "MNZ-CNF-1",
            "organ_id": "ORG-CNF-1",
            "source": "hospital_records",
            "source_event_type": "crossmatch_verified",
            "occurred_at": (base + timedelta(minutes=28)).isoformat(),
        },
    )
    assert ts_conflict.json()["result"]["status"] == "conflict_queued"
    ts_conf_id = ts_conflict.json()["result"]["confirmation_id"]

    # Resolve timestamp conflict accepting record_a
    ts_res = client.post(
        f"/api/v3/confirmations/{ts_conf_id}/resolve",
        headers=_auth_headers(rev_token),
        json={
            "accepted_record_label": "record_a",
            "review_reason": "LIS analyzer timestamp is primary calibrated record",
        },
    )
    assert ts_res.status_code == 200

    # 3) Unmapped event preserved and reviewed
    unm = client.post(
        "/api/v3/events/ingest",
        headers=_auth_headers(coord_token),
        json={
            "event_id": "EV-UNM-99",
            "case_id": "MNZ-CNF-1",
            "organ_id": "ORG-CNF-1",
            "source": "custom_cooler_iot",
            "source_event_type": "lid_seal_checked",
            "occurred_at": (base + timedelta(minutes=22)).isoformat(),
            "payload": {"seal_intact": True},
        },
    )
    assert unm.status_code == 200
    assert unm.json()["result"]["status"] == "unmapped_preserved"
    unmapped_id = unm.json()["result"]["unmapped_id"]

    rev_unm = client.post(
        f"/api/v3/unmapped/{unmapped_id}/review",
        headers=_auth_headers(rev_token),
        json={
            "review_status": "mapped",
            "mapped_step_id": "transport",
            "review_notes": "Confirmed as courier cold-chain pre-departure check",
        },
    )
    assert rev_unm.status_code == 200
    assert rev_unm.json()["unmapped_event"]["review_status"] == "mapped"

    # Connection failure alert lifecycle
    conn_fail = client.post(
        "/api/v3/cases/MNZ-CNF-1/connection",
        headers=_auth_headers(coord_token),
        json={"connection_mode": "unavailable", "connection_error": "HIS VPN down"},
    )
    assert conn_fail.status_code == 200
    assert any(
        a["rule_id"] == "RULE-CONN-01" and a["status"] == "open"
        for a in client.get("/api/v3/alerts?case_id=MNZ-CNF-1", headers=_auth_headers(coord_token)).json()["alerts"]
    )
    db.close()


def test_phase3_missing_expected_event_and_timing_config(tmp_path: Path) -> None:
    db = Phase3Database(tmp_path / "missing.db")
    app = create_app(stream_delay_seconds=0.0, db=db)
    client = TestClient(app)
    coord_token = _login(client, "coord.arya", "MinizCoord@2026")
    headers = _auth_headers(coord_token)

    old_proc = datetime.now(timezone.utc) - timedelta(hours=3)
    client.post(
        "/api/v3/cases",
        headers=headers,
        json={
            "case_id": "MNZ-OVERDUE-1",
            "organ_id": "ORG-OVR-1",
            "organ_type": "heart",
            "procurement_time": old_proc.isoformat(),
        },
    )
    alerts = client.get("/api/v3/alerts?case_id=MNZ-OVERDUE-1", headers=headers).json()["alerts"]
    rules = {a["rule_id"] for a in alerts if a["status"] == "open"}
    assert "RULE-MISSING-EVENT" in rules
    assert "RULE-HARD-LIMIT" in rules

    # Coordinator can adjust timing config
    cfg = client.post(
        "/api/v3/cases/MNZ-OVERDUE-1/timing-config",
        headers=headers,
        json={"soft_limit_hours": 4.5, "hard_limit_hours": 6.0},
    )
    assert cfg.status_code == 200
    assert cfg.json()["timing"]["hard_limit_hours"] == 6.0
    db.close()
