"""FastAPI and Server-Sent Events API for organ transplant step timing and MINIZ Phase 3."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from typing import Any, AsyncIterator

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from organ_timing.adapters.fhir_theatre import parse_fhir_slot
from organ_timing.adapters.gps_webhook import parse_gps_webhook
from organ_timing.adapters.hl7_lis import parse_hl7_oru
from organ_timing.alerts import Alert, evaluate_alerts
from organ_timing.journey import Journey
from organ_timing.models import Event, OrganType, build_default_steps
from organ_timing.phase3_db import Phase3Database, utc_now
from organ_timing.phase3_engine import Phase3Engine
from organ_timing.scenarios import SCENARIOS
from organ_timing.timing import critical_path_hours, projected_finish, time_remaining

SAFETY_BOUNDARY_NOTE = (
    "Decision-support and workflow monitoring only. MINIZ never allocates organs, "
    "determines clinical compatibility, authorizes surgery, or overrides clinicians "
    "and statutory authorities."
)


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1)
    password: str = Field(..., min_length=1)


class CreateCaseRequest(BaseModel):
    case_id: str = Field(..., min_length=2)
    organ_id: str = Field(..., min_length=2)
    organ_type: OrganType
    procurement_time: datetime | None = None
    soft_limit_hours: float | None = Field(default=None, gt=0)
    hard_limit_hours: float | None = Field(default=None, gt=0)
    connection_mode: str = Field(default="simulated")
    durations_hours: dict[str, float] | None = None


class IngestEventRequest(BaseModel):
    event_id: str = Field(..., min_length=1)
    case_id: str | None = None
    organ_id: str = Field(..., min_length=1)
    source: str = Field(..., min_length=1)
    source_event_type: str = Field(..., min_length=1)
    occurred_at: datetime | None = None
    payload: dict[str, Any] = Field(default_factory=dict)
    is_simulated: bool = True


class ConnectionModeRequest(BaseModel):
    connection_mode: str
    connection_error: str | None = None


class AlertStatusRequest(BaseModel):
    status: str


class ResolveConfirmationRequest(BaseModel):
    accepted_record_label: str
    review_reason: str = Field(..., min_length=3)


class ReviewUnmappedRequest(BaseModel):
    review_status: str
    mapped_step_id: str | None = None
    review_notes: str = Field(default="")


class TimingConfigRequest(BaseModel):
    soft_limit_hours: float | None = Field(default=None, gt=0)
    hard_limit_hours: float | None = Field(default=None, gt=0)
    durations_hours: dict[str, float] | None = None


class AdapterIngestRequest(BaseModel):
    format: str = Field(..., pattern="^(hl7_oru|fhir_slot|gps_webhook)$")
    case_id: str | None = None
    payload: str | dict[str, Any]
    is_simulated: bool = True


def _serialize_alert(alert: Alert) -> dict[str, Any]:
    return {
        "rule_id": alert.rule_id,
        "severity": alert.severity.value,
        "message": alert.message,
        "affected_steps": list(alert.affected_steps),
    }


def serialize_journey_state(
    scenario_name: str,
    journey: Journey,
    now: datetime,
) -> dict[str, Any]:
    """Serialize a Journey snapshot and its alerts at timestamp `now`."""
    organ = journey.organ
    proj_dt = projected_finish(journey.steps, now)
    proj_hours_from_procurement = (
        proj_dt - organ.procurement_time
    ).total_seconds() / 3600.0
    alerts = evaluate_alerts(journey, now)

    return {
        "synthetic_data": True,
        "decision_support_only": True,
        "safety_boundary": SAFETY_BOUNDARY_NOTE,
        "scenario": scenario_name,
        "as_of": now.isoformat(),
        "organ": {
            "organ_id": organ.organ_id,
            "organ_type": organ.organ_type.value,
            "procurement_time": organ.procurement_time.isoformat(),
            "soft_limit_hours": organ.soft_limit_hours,
            "hard_limit_hours": organ.hard_limit_hours,
            "soft_deadline": organ.soft_deadline.isoformat(),
            "hard_deadline": organ.hard_deadline.isoformat(),
        },
        "steps": [
            {
                "step_id": step.step_id,
                "name": step.name,
                "status": step.status.value,
                "expected_duration_hours": step.expected_duration_hours,
                "depends_on": list(step.depends_on),
                "started_at": step.started_at.isoformat() if step.started_at else None,
                "completed_at": (
                    step.completed_at.isoformat() if step.completed_at else None
                ),
            }
            for step in journey.steps
        ],
        "time_remaining_hours": round(time_remaining(organ, now), 4),
        "projected_finish_hours": round(proj_hours_from_procurement, 4),
        "remaining_work_hours": round(critical_path_hours(journey.steps, now), 4),
        "projected_finish": proj_dt.isoformat(),
        "alerts": [_serialize_alert(alert) for alert in alerts],
        "unmapped_event_count": len(journey.unmapped_events),
    }


def _extract_bearer_token(
    authorization: str | None = Header(default=None),
    token_query: str | None = Query(default=None, alias="token"),
) -> str | None:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization.split(" ", 1)[1].strip()
    if token_query:
        return token_query.strip()
    return None


def create_app(
    stream_delay_seconds: float = 0.02,
    db: Phase3Database | None = None,
) -> FastAPI:
    """Create the FastAPI application for scenario inspection, SSE streaming, and Phase 3."""
    phase3_db = db or Phase3Database()
    phase3_engine = Phase3Engine(phase3_db)

    api = FastAPI(
        title="MINIZ Hospital Transplant Workflow Monitoring & Decision-Support API",
        description=(
            "Phase 3 hospital transplant workflow monitoring, timing projection, "
            "deduplicated alerting, conflict verification, and audit platform. "
            + SAFETY_BOUNDARY_NOTE
        ),
        version="3.0.0",
    )
    api.state.phase3_db = phase3_db
    api.state.phase3_engine = phase3_engine

    api.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def require_auth(token: str | None = Depends(_extract_bearer_token)) -> dict[str, Any]:
        user = phase3_db.get_session_user(token)
        if not user:
            raise HTTPException(status_code=401, detail="Authentication required")
        return user

    def require_roles(*allowed_roles: str):
        def _checker(user: dict[str, Any] = Depends(require_auth)) -> dict[str, Any]:
            if user["role"] not in allowed_roles:
                raise HTTPException(
                    status_code=403,
                    detail=f"Role '{user['role']}' is not authorized for this action",
                )
            return user

        return _checker

    @api.get("/scenarios")
    def list_scenarios() -> dict[str, list[str]]:
        return {"scenarios": list(SCENARIOS.keys())}

    @api.get("/journey/{scenario}")
    def get_journey(scenario: str) -> dict[str, Any]:
        builder = SCENARIOS.get(scenario)
        if builder is None:
            raise HTTPException(status_code=404, detail=f"Unknown scenario: {scenario}")
        journey, _ = builder()
        return serialize_journey_state(scenario, journey, journey.current_time())

    @api.get("/stream/{scenario}")
    async def stream_journey(scenario: str) -> StreamingResponse:
        builder = SCENARIOS.get(scenario)
        if builder is None:
            raise HTTPException(status_code=404, detail=f"Unknown scenario: {scenario}")

        final_journey, events = builder()
        replay = Journey(organ=final_journey.organ, steps=build_default_steps())

        async def event_generator() -> AsyncIterator[str]:
            for idx, event in enumerate(events):
                replay.apply(event)
                snapshot = serialize_journey_state(scenario, replay, event.occurred_at)
                snapshot["event_index"] = idx + 1
                snapshot["event_id"] = event.event_id
                yield f"event: journey_update\ndata: {json.dumps(snapshot)}\n\n"
                if idx < len(events) - 1 and stream_delay_seconds > 0:
                    await asyncio.sleep(stream_delay_seconds)

        return StreamingResponse(event_generator(), media_type="text/event-stream")

    @api.get("/api/v3/auth/demo-accounts")
    def demo_accounts() -> dict[str, Any]:
        return {
            "synthetic_data": True,
            "safety_boundary": SAFETY_BOUNDARY_NOTE,
            "accounts": phase3_db.list_demo_accounts(),
        }

    @api.post("/api/v3/auth/login")
    def login(payload: LoginRequest) -> dict[str, Any]:
        session = phase3_db.authenticate_user(payload.username, payload.password)
        if not session:
            raise HTTPException(status_code=401, detail="Invalid credentials")
        return {
            "synthetic_demo_auth": True,
            "safety_boundary": SAFETY_BOUNDARY_NOTE,
            **session,
        }

    @api.get("/api/v3/auth/me")
    def auth_me(user: dict[str, Any] = Depends(require_auth)) -> dict[str, Any]:
        return {"user": user, "safety_boundary": SAFETY_BOUNDARY_NOTE}

    @api.post("/api/v3/auth/logout")
    def logout(
        user: dict[str, Any] = Depends(require_auth),
        token: str | None = Depends(_extract_bearer_token),
    ) -> dict[str, Any]:
        phase3_db.revoke_session(token, actor=user)
        return {"logged_out": True}

    def _build_case_payload(case_row: dict[str, Any]) -> dict[str, Any]:
        cid = case_row["case_id"]
        steps = phase3_db.get_steps_for_case(cid)
        timing = phase3_engine.compute_timing_snapshot(case_row, steps)
        alerts = phase3_engine.list_alerts(case_id=cid, status="open")
        confirmations = [
            c for c in phase3_engine.list_confirmations(status="pending") if c["case_id"] == cid
        ]
        events = phase3_db.list_events(case_id=cid)
        return {
            "case": case_row,
            "steps": steps,
            "timing": timing,
            "active_alerts_count": len(alerts),
            "pending_confirmations_count": len(confirmations),
            "events": events[:30],
            "data_source_label": (
                "SIMULATED DATA"
                if case_row["connection_mode"] == "simulated"
                else (
                    "LIVE-CONNECTED DATA"
                    if case_row["connection_mode"] == "live"
                    else "CONNECTION UNAVAILABLE"
                )
            ),
        }

    @api.get("/api/v3/cases")
    def list_cases(user: dict[str, Any] = Depends(require_auth)) -> dict[str, Any]:
        rows = phase3_db.list_case_rows()
        cases = [_build_case_payload(r) for r in rows]
        return {
            "role": user["role"],
            "safety_boundary": SAFETY_BOUNDARY_NOTE,
            "cases": cases,
        }

    @api.post("/api/v3/cases", status_code=201)
    def create_case(
        req: CreateCaseRequest,
        user: dict[str, Any] = Depends(require_roles("coordinator", "clinical_staff")),
    ) -> dict[str, Any]:
        proc_dt = req.procurement_time or utc_now()
        if proc_dt.tzinfo is None:
            proc_dt = proc_dt.replace(tzinfo=timezone.utc)
        try:
            row = phase3_db.create_case(
                case_id=req.case_id,
                organ_id=req.organ_id,
                organ_type=req.organ_type,
                procurement_time=proc_dt,
                soft_limit_hours=req.soft_limit_hours,
                hard_limit_hours=req.hard_limit_hours,
                connection_mode=req.connection_mode,
                durations_hours=req.durations_hours,
                actor_username=user["username"],
                actor_role=user["role"],
            )
            phase3_engine.evaluate_case_alerts(row["case_id"])
            return _build_case_payload(phase3_db.get_case_row(row["case_id"]))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @api.get("/api/v3/cases/{case_id}")
    def get_case(
        case_id: str,
        user: dict[str, Any] = Depends(require_auth),
    ) -> dict[str, Any]:
        try:
            row = phase3_db.get_case_row(case_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return {
            "safety_boundary": SAFETY_BOUNDARY_NOTE,
            **_build_case_payload(row),
            "alerts": phase3_engine.list_alerts(case_id=case_id),
            "confirmations": [
                c for c in phase3_engine.list_confirmations() if c["case_id"] == case_id
            ],
            "unmapped_events": [
                u for u in phase3_engine.list_unmapped_events() if u["case_id"] == case_id
            ],
            "audit": phase3_db.get_audit_log(case_id=case_id),
        }

    @api.post("/api/v3/cases/{case_id}/connection")
    def update_connection(
        case_id: str,
        req: ConnectionModeRequest,
        user: dict[str, Any] = Depends(require_roles("coordinator", "clinical_staff")),
    ) -> dict[str, Any]:
        try:
            phase3_db.get_case_row(case_id)
            updated = phase3_db.set_connection_mode(
                case_id=case_id,
                mode=req.connection_mode,
                error_msg=req.connection_error,
                actor_username=user["username"],
                actor_role=user["role"],
            )
            phase3_engine.evaluate_case_alerts(case_id)
            return _build_case_payload(updated)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.post("/api/v3/cases/{case_id}/timing-config")
    def update_timing_config(
        case_id: str,
        req: TimingConfigRequest,
        user: dict[str, Any] = Depends(require_roles("coordinator")),
    ) -> dict[str, Any]:
        try:
            updated = phase3_db.update_case_timing_config(
                case_id=case_id,
                soft_limit_hours=req.soft_limit_hours,
                hard_limit_hours=req.hard_limit_hours,
                durations_hours=req.durations_hours,
                actor_username=user["username"],
                actor_role=user["role"],
            )
            phase3_engine.evaluate_case_alerts(case_id)
            return _build_case_payload(updated)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.post("/api/v3/events/ingest")
    def ingest_event(
        req: IngestEventRequest,
        user: dict[str, Any] = Depends(require_roles("coordinator", "clinical_staff")),
    ) -> dict[str, Any]:
        occ = req.occurred_at or utc_now()
        if occ.tzinfo is None:
            occ = occ.replace(tzinfo=timezone.utc)
        ev = Event(
            event_id=req.event_id,
            organ_id=req.organ_id,
            source=req.source,
            source_event_type=req.source_event_type,
            occurred_at=occ,
            payload=req.payload,
        )
        try:
            result = phase3_engine.ingest_event(
                event=ev,
                case_id=req.case_id,
                is_simulated=req.is_simulated,
                actor_username=user["username"],
                actor_role=user["role"],
            )
            return {
                "result": result,
                "case_detail": _build_case_payload(phase3_db.get_case_row(result["case_id"])),
            }
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.post("/api/v3/cases/{case_id}/timing-config")
    def update_timing_config(
        case_id: str,
        req: TimingConfigRequest,
        user: dict[str, Any] = Depends(require_roles("coordinator")),
    ) -> dict[str, Any]:
        try:
            updated = phase3_db.update_case_timing_config(
                case_id=case_id,
                soft_limit_hours=req.soft_limit_hours,
                hard_limit_hours=req.hard_limit_hours,
                durations_hours=req.durations_hours,
                actor_username=user["username"],
                actor_role=user["role"],
            )
            phase3_engine.evaluate_case_alerts(case_id)
            return _build_case_payload(updated)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.get("/api/v3/events")
    def get_events(
        case_id: str | None = None,
        step_id: str | None = None,
        event_type: str | None = None,
        verification_status: str | None = None,
        user: dict[str, Any] = Depends(require_auth),
    ) -> dict[str, Any]:
        return {
            "events": phase3_db.list_events(
                case_id=case_id,
                step_id=step_id,
                event_type=event_type,
                verification_status=verification_status,
            )
        }

    @api.get("/api/v3/alerts")
    def get_alerts(
        case_id: str | None = None,
        status: str | None = None,
        user: dict[str, Any] = Depends(require_auth),
    ) -> dict[str, Any]:
        return {"alerts": phase3_engine.list_alerts(case_id=case_id, status=status)}

    @api.post("/api/v3/alerts/{alert_id}/status")
    def set_alert_status(
        alert_id: str,
        req: AlertStatusRequest,
        user: dict[str, Any] = Depends(require_roles("coordinator", "clinical_staff", "reviewer")),
    ) -> dict[str, Any]:
        try:
            updated = phase3_engine.update_alert_status(
                alert_id=alert_id,
                new_status=req.status,
                actor_username=user["username"],
                actor_role=user["role"],
            )
            return {"alert": updated}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.post("/api/v3/cases/{case_id}/timing-config")
    def update_timing_config(
        case_id: str,
        req: TimingConfigRequest,
        user: dict[str, Any] = Depends(require_roles("coordinator")),
    ) -> dict[str, Any]:
        try:
            updated = phase3_db.update_case_timing_config(
                case_id=case_id,
                soft_limit_hours=req.soft_limit_hours,
                hard_limit_hours=req.hard_limit_hours,
                durations_hours=req.durations_hours,
                actor_username=user["username"],
                actor_role=user["role"],
            )
            phase3_engine.evaluate_case_alerts(case_id)
            return _build_case_payload(updated)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.get("/api/v3/confirmations")
    def get_confirmations(
        status: str | None = None,
        user: dict[str, Any] = Depends(require_auth),
    ) -> dict[str, Any]:
        return {"confirmations": phase3_engine.list_confirmations(status=status)}

    @api.post("/api/v3/confirmations/{confirmation_id}/resolve")
    def resolve_confirmation(
        confirmation_id: str,
        req: ResolveConfirmationRequest,
        user: dict[str, Any] = Depends(require_roles("coordinator", "reviewer")),
    ) -> dict[str, Any]:
        try:
            resolved = phase3_engine.resolve_confirmation(
                confirmation_id=confirmation_id,
                accepted_record_label=req.accepted_record_label,
                review_reason=req.review_reason,
                reviewer_username=user["username"],
                reviewer_role=user["role"],
            )
            return {"confirmation": resolved}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.post("/api/v3/cases/{case_id}/timing-config")
    def update_timing_config(
        case_id: str,
        req: TimingConfigRequest,
        user: dict[str, Any] = Depends(require_roles("coordinator")),
    ) -> dict[str, Any]:
        try:
            updated = phase3_db.update_case_timing_config(
                case_id=case_id,
                soft_limit_hours=req.soft_limit_hours,
                hard_limit_hours=req.hard_limit_hours,
                durations_hours=req.durations_hours,
                actor_username=user["username"],
                actor_role=user["role"],
            )
            phase3_engine.evaluate_case_alerts(case_id)
            return _build_case_payload(updated)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.get("/api/v3/unmapped")
    def get_unmapped(user: dict[str, Any] = Depends(require_auth)) -> dict[str, Any]:
        return {"unmapped_events": phase3_engine.list_unmapped_events()}

    @api.post("/api/v3/unmapped/{unmapped_id}/review")
    def review_unmapped(
        unmapped_id: str,
        req: ReviewUnmappedRequest,
        user: dict[str, Any] = Depends(require_roles("coordinator", "reviewer")),
    ) -> dict[str, Any]:
        try:
            reviewed = phase3_engine.review_unmapped_event(
                unmapped_id=unmapped_id,
                review_status=req.review_status,
                mapped_step_id=req.mapped_step_id,
                review_notes=req.review_notes,
                reviewer_username=user["username"],
                reviewer_role=user["role"],
            )
            return {"unmapped_event": reviewed}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.post("/api/v3/cases/{case_id}/timing-config")
    def update_timing_config(
        case_id: str,
        req: TimingConfigRequest,
        user: dict[str, Any] = Depends(require_roles("coordinator")),
    ) -> dict[str, Any]:
        try:
            updated = phase3_db.update_case_timing_config(
                case_id=case_id,
                soft_limit_hours=req.soft_limit_hours,
                hard_limit_hours=req.hard_limit_hours,
                durations_hours=req.durations_hours,
                actor_username=user["username"],
                actor_role=user["role"],
            )
            phase3_engine.evaluate_case_alerts(case_id)
            return _build_case_payload(updated)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.get("/api/v3/audit")
    def get_audit(
        case_id: str | None = None,
        user: dict[str, Any] = Depends(require_auth),
    ) -> dict[str, Any]:
        return {"audit_log": phase3_db.get_audit_log(case_id=case_id)}

    @api.post("/api/v3/integrations/ingest")
    def ingest_adapter_payload(
        req: AdapterIngestRequest,
        user: dict[str, Any] = Depends(require_roles("coordinator", "clinical_staff")),
    ) -> dict[str, Any]:
        try:
            if req.format == "hl7_oru":
                if not isinstance(req.payload, str):
                    raise ValueError("HL7 ORU payload must be a raw HL7 v2 string")
                ev = parse_hl7_oru(req.payload)
            elif req.format == "fhir_slot":
                ev = parse_fhir_slot(req.payload)
            else:
                ev = parse_gps_webhook(req.payload)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        try:
            result = phase3_engine.ingest_event(
                event=ev,
                case_id=req.case_id,
                is_simulated=req.is_simulated,
                actor_username=user["username"],
                actor_role=user["role"],
            )
            return {
                "result": result,
                "normalized_event": {
                    "event_id": ev.event_id,
                    "organ_id": ev.organ_id,
                    "source": ev.source,
                    "source_event_type": ev.source_event_type,
                    "occurred_at": ev.occurred_at.isoformat(),
                },
                "case_detail": _build_case_payload(phase3_db.get_case_row(result["case_id"])),
            }
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.get("/api/v3/integrations/spec")
    def integration_specs(user: dict[str, Any] = Depends(require_auth)) -> dict[str, Any]:
        return {
            "status": "documented_contracts_ready_for_hospital_approval",
            "safety_boundary": SAFETY_BOUNDARY_NOTE,
            "interfaces": [
                {
                    "system": "Laboratory Information System (LIS)",
                    "protocol": "HL7 v2.x ORU_R01 / FHIR DiagnosticReport",
                    "sample_payload": {
                        "event_id": "LIS-2026-8841",
                        "organ_id": "ORG-HRT-101",
                        "source": "lab_analyser",
                        "source_event_type": "crossmatch_completed",
                        "payload": {"crossmatch_status": "negative_virtual", "department": "HLA_LAB"},
                    },
                },
                {
                    "system": "Hospital Information System (HIS) & Theatre Scheduling",
                    "protocol": "FHIR Appointment / FHIR Encounter",
                    "sample_payload": {
                        "event_id": "OT-2026-4410",
                        "organ_id": "ORG-HRT-101",
                        "source": "theatre_schedule",
                        "source_event_type": "slot_confirmed",
                        "payload": {"theatre_room": "OT-04", "ready": True},
                    },
                },
                {
                    "system": "Courier GPS / Cold-Chain Transport",
                    "protocol": "Signed Webhook / FHIR DeviceMetric",
                    "sample_payload": {
                        "event_id": "GPS-2026-9902",
                        "organ_id": "ORG-HRT-101",
                        "source": "courier_gps",
                        "source_event_type": "arrived_at_hospital_gate",
                        "payload": {"delay_minutes": 18, "cooler_temp_c": 4.2},
                    },
                },
            ],
        }

    @api.get("/api/v3/stream")
    async def stream_phase3(
        request: Request,
        token: str | None = Query(default=None),
        header_token: str | None = Depends(_extract_bearer_token),
    ) -> StreamingResponse:
        user = phase3_db.get_session_user(header_token or token)
        if not user:
            raise HTTPException(status_code=401, detail="Authentication required")

        async def gen() -> AsyncIterator[str]:
            tick = 0
            while True:
                if await request.is_disconnected():
                    break
                tick += 1
                rows = phase3_db.list_case_rows()
                payload = {
                    "tick": tick,
                    "server_time_utc": utc_now().isoformat(),
                    "viewer": user["username"],
                    "cases": [_build_case_payload(r) for r in rows],
                }
                yield f"event: phase3_heartbeat\ndata: {json.dumps(payload)}\n\n"
                await asyncio.sleep(2.0)

        return StreamingResponse(gen(), media_type="text/event-stream")

    return api


app = create_app()


def create_phase3_app(db=None):
    import asyncio
    import json
    from datetime import datetime, timezone
    from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
    from fastapi.middleware.cors import CORSMiddleware
    from fastapi.responses import StreamingResponse
    from pydantic import BaseModel, Field
    from organ_timing.models import Event, OrganType
    from organ_timing.phase3_db import Phase3Database, utc_now
    from organ_timing.phase3_engine import Phase3Engine

    SAFETY_BOUNDARY_NOTE = (
        "Decision-support and workflow monitoring only. MINIZ never allocates organs, "
        "determines clinical compatibility, authorizes surgery, or overrides clinicians "
        "and statutory authorities."
    )

    class LoginRequest(BaseModel):
        username: str = Field(..., min_length=1)
        password: str = Field(..., min_length=1)

    class CreateCaseRequest(BaseModel):
        case_id: str = Field(..., min_length=2)
        organ_id: str = Field(..., min_length=2)
        organ_type: OrganType
        procurement_time: datetime | None = None
        soft_limit_hours: float | None = Field(default=None, gt=0)
        hard_limit_hours: float | None = Field(default=None, gt=0)
        connection_mode: str = Field(default="simulated")
        durations_hours: dict[str, float] | None = None

    class IngestEventRequest(BaseModel):
        event_id: str = Field(..., min_length=1)
        case_id: str | None = None
        organ_id: str = Field(..., min_length=1)
        source: str = Field(..., min_length=1)
        source_event_type: str = Field(..., min_length=1)
        occurred_at: datetime | None = None
        payload: dict = Field(default_factory=dict)
        is_simulated: bool = True

    class ConnectionModeRequest(BaseModel):
        connection_mode: str
        connection_error: str | None = None

    class AlertStatusRequest(BaseModel):
        status: str

    class ResolveConfirmationRequest(BaseModel):
        accepted_record_label: str
        review_reason: str = Field(..., min_length=3)

    class ReviewUnmappedRequest(BaseModel):
        review_status: str
        mapped_step_id: str | None = None
        review_notes: str = Field(default="")

    def _extract_token(
        authorization: str | None = Header(default=None),
        token_query: str | None = Query(default=None, alias="token"),
    ) -> str | None:
        if authorization and authorization.lower().startswith("bearer "):
            return authorization.split(" ", 1)[1].strip()
        if token_query:
            return token_query.strip()
        return None

    phase3_db = db or Phase3Database()
    phase3_engine = Phase3Engine(phase3_db)
    p3 = FastAPI(
        title="MINIZ Hospital Transplant Workflow Monitoring & Decision-Support API",
        version="3.0.0",
    )
    p3.state.phase3_db = phase3_db
    p3.state.phase3_engine = phase3_engine
    p3.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def require_auth(token: str | None = Depends(_extract_token)):
        user = phase3_db.get_session_user(token)
        if not user:
            raise HTTPException(status_code=401, detail="Authentication required")
        return user

    def require_roles(*roles: str):
        def _check(user=Depends(require_auth)):
            if user["role"] not in roles:
                raise HTTPException(status_code=403, detail="Insufficient role permissions")
            return user
        return _check

    def _case_bundle(row: dict) -> dict:
        cid = row["case_id"]
        steps = phase3_db.get_steps_for_case(cid)
        timing = phase3_engine.compute_timing_snapshot(row, steps)
        open_alerts = phase3_engine.list_alerts(case_id=cid, status="open")
        pending_confs = [c for c in phase3_engine.list_confirmations(status="pending") if c["case_id"] == cid]
        events = phase3_db.list_events(case_id=cid)
        return {
            "case": row,
            "steps": steps,
            "timing": timing,
            "active_alerts_count": len(open_alerts),
            "pending_confirmations_count": len(pending_confs),
            "events": events[:30],
            "data_source_label": (
                "SIMULATED DATA" if row["connection_mode"] == "simulated"
                else ("LIVE-CONNECTED DATA" if row["connection_mode"] == "live" else "CONNECTION UNAVAILABLE")
            ),
        }

    @p3.get("/api/v3/auth/demo-accounts")
    def demo_accounts():
        return {"synthetic_data": True, "safety_boundary": SAFETY_BOUNDARY_NOTE, "accounts": phase3_db.list_demo_accounts()}

    @p3.post("/api/v3/auth/login")
    def login(req: LoginRequest):
        session = phase3_db.authenticate_user(req.username, req.password)
        if not session:
            raise HTTPException(status_code=401, detail="Invalid credentials")
        return {"synthetic_demo_auth": True, "safety_boundary": SAFETY_BOUNDARY_NOTE, **session}

    @p3.get("/api/v3/auth/me")
    def auth_me(user=Depends(require_auth)):
        return {"user": user, "safety_boundary": SAFETY_BOUNDARY_NOTE}

    @p3.post("/api/v3/auth/logout")
    def logout(user=Depends(require_auth), token: str | None = Depends(_extract_token)):
        phase3_db.revoke_session(token, actor=user)
        return {"logged_out": True}

    @p3.get("/api/v3/cases")
    def list_cases(user=Depends(require_auth)):
        return {"role": user["role"], "safety_boundary": SAFETY_BOUNDARY_NOTE, "cases": [_case_bundle(r) for r in phase3_db.list_case_rows()]}

    @p3.post("/api/v3/cases", status_code=201)
    def create_case(req: CreateCaseRequest, user=Depends(require_roles("coordinator", "clinical_staff"))):
        proc = req.procurement_time or utc_now()
        if proc.tzinfo is None:
            proc = proc.replace(tzinfo=timezone.utc)
        row = phase3_db.create_case(
            case_id=req.case_id,
            organ_id=req.organ_id,
            organ_type=req.organ_type,
            procurement_time=proc,
            soft_limit_hours=req.soft_limit_hours,
            hard_limit_hours=req.hard_limit_hours,
            connection_mode=req.connection_mode,
            durations_hours=req.durations_hours,
            actor_username=user["username"],
            actor_role=user["role"],
        )
        phase3_engine.evaluate_case_alerts(row["case_id"])
        return _case_bundle(phase3_db.get_case_row(row["case_id"]))

    @p3.get("/api/v3/cases/{case_id}")
    def get_case(case_id: str, user=Depends(require_auth)):
        try:
            row = phase3_db.get_case_row(case_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return {
            "safety_boundary": SAFETY_BOUNDARY_NOTE,
            **_case_bundle(row),
            "alerts": phase3_engine.list_alerts(case_id=case_id),
            "confirmations": [c for c in phase3_engine.list_confirmations() if c["case_id"] == case_id],
            "unmapped_events": [u for u in phase3_engine.list_unmapped_events() if u["case_id"] == case_id],
            "audit": phase3_db.get_audit_log(case_id=case_id),
        }

    @p3.post("/api/v3/cases/{case_id}/connection")
    def update_connection(case_id: str, req: ConnectionModeRequest, user=Depends(require_roles("coordinator", "clinical_staff"))):
        try:
            phase3_db.get_case_row(case_id)
            updated = phase3_db.set_connection_mode(case_id, req.connection_mode, req.connection_error, user["username"], user["role"])
            phase3_engine.evaluate_case_alerts(case_id)
            return _case_bundle(updated)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @p3.post("/api/v3/events/ingest")
    def ingest_event(req: IngestEventRequest, user=Depends(require_roles("coordinator", "clinical_staff"))):
        occ = req.occurred_at or utc_now()
        if occ.tzinfo is None:
            occ = occ.replace(tzinfo=timezone.utc)
        ev = Event(
            event_id=req.event_id,
            organ_id=req.organ_id,
            source=req.source,
            source_event_type=req.source_event_type,
            occurred_at=occ,
            payload=req.payload,
        )
        res = phase3_engine.ingest_event(ev, case_id=req.case_id, is_simulated=req.is_simulated, actor_username=user["username"], actor_role=user["role"])
        return {"result": res, "case_detail": _case_bundle(phase3_db.get_case_row(res["case_id"]))}

    @p3.get("/api/v3/events")
    def get_events(case_id: str | None = None, step_id: str | None = None, event_type: str | None = None, verification_status: str | None = None, user=Depends(require_auth)):
        return {"events": phase3_db.list_events(case_id=case_id, step_id=step_id, event_type=event_type, verification_status=verification_status)}

    @p3.get("/api/v3/alerts")
    def get_alerts(case_id: str | None = None, status: str | None = None, user=Depends(require_auth)):
        return {"alerts": phase3_engine.list_alerts(case_id=case_id, status=status)}

    @p3.post("/api/v3/alerts/{alert_id}/status")
    def set_alert_status(alert_id: str, req: AlertStatusRequest, user=Depends(require_roles("coordinator", "clinical_staff", "reviewer"))):
        return {"alert": phase3_engine.update_alert_status(alert_id, req.status, user["username"], user["role"])}

    @p3.get("/api/v3/confirmations")
    def get_confirmations(status: str | None = None, user=Depends(require_auth)):
        return {"confirmations": phase3_engine.list_confirmations(status=status)}

    @p3.post("/api/v3/confirmations/{confirmation_id}/resolve")
    def resolve_confirmation(confirmation_id: str, req: ResolveConfirmationRequest, user=Depends(require_roles("coordinator", "reviewer"))):
        return {"confirmation": phase3_engine.resolve_confirmation(confirmation_id, req.accepted_record_label, req.review_reason, user["username"], user["role"])}

    @p3.get("/api/v3/unmapped")
    def get_unmapped(user=Depends(require_auth)):
        return {"unmapped_events": phase3_engine.list_unmapped_events()}

    @p3.post("/api/v3/unmapped/{unmapped_id}/review")
    def review_unmapped(unmapped_id: str, req: ReviewUnmappedRequest, user=Depends(require_roles("coordinator", "reviewer"))):
        return {"unmapped_event": phase3_engine.review_unmapped_event(unmapped_id, req.review_status, req.mapped_step_id, req.review_notes, user["username"], user["role"])}

    @p3.get("/api/v3/audit")
    def get_audit(case_id: str | None = None, user=Depends(require_auth)):
        return {"audit_log": phase3_db.get_audit_log(case_id=case_id)}

    @p3.get("/api/v3/integrations/spec")
    def integration_specs(user=Depends(require_auth)):
        return {
            "status": "documented_contracts_ready_for_hospital_approval",
            "safety_boundary": SAFETY_BOUNDARY_NOTE,
            "interfaces": [
                {"system": "LIS", "protocol": "HL7 v2.x ORU_R01 / FHIR DiagnosticReport"},
                {"system": "HIS & Theatre", "protocol": "FHIR Appointment / Encounter"},
                {"system": "Courier GPS", "protocol": "Signed Webhook / FHIR DeviceMetric"},
            ],
        }

    @p3.get("/api/v3/stream")
    async def stream_phase3(request: Request, user=Depends(require_auth)):
        async def gen():
            tick = 0
            while True:
                if await request.is_disconnected():
                    break
                tick += 1
                payload = {
                    "tick": tick,
                    "server_time_utc": utc_now().isoformat(),
                    "viewer": user["username"],
                    "cases": [_case_bundle(r) for r in phase3_db.list_case_rows()],
                }
                yield f"event: phase3_heartbeat\ndata: {json.dumps(payload)}\n\n"
                await asyncio.sleep(2.0)
        return StreamingResponse(gen(), media_type="text/event-stream")

    return p3

phase3_app = create_phase3_app()
