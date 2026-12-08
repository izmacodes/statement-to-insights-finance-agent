"""Read-only FastAPI and Server-Sent Events API for organ transplant step timing."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime
from typing import Any, AsyncIterator

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from organ_timing.alerts import Alert, evaluate_alerts
from organ_timing.journey import Journey
from organ_timing.models import build_default_steps
from organ_timing.scenarios import SCENARIOS
from organ_timing.timing import critical_path_hours, projected_finish, time_remaining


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


def create_app(stream_delay_seconds: float = 0.02) -> FastAPI:
    """Create the read-only FastAPI application for scenario inspection and SSE streaming."""
    api = FastAPI(
        title="Organ Timing Decision-Support Prototype",
        description=(
            "Synthetic-data decision-support prototype tracking organ transplant step timing. "
            "Does not allocate organs, predict outcomes, or act on hospital systems."
        ),
        version="0.1.0",
    )

    api.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173"],
        allow_methods=["GET"],
        allow_headers=["*"],
    )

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

    return api


app = create_app()
