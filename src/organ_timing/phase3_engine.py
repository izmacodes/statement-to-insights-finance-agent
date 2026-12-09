"""Phase 3 workflow, timing projection, alert deduplication, and verification engine."""

from __future__ import annotations

import hashlib
import json
import secrets
from datetime import datetime, timedelta
from typing import Any

from organ_timing.mapping import StepAction, map_event
from organ_timing.models import Event
from organ_timing.phase3_db import (
    Phase3Database,
    fmt_utc,
    parse_utc,
    utc_now,
)

STEP_DEPARTMENTS: dict[str, str] = {
    "compatibility_testing": "HLA & Crossmatch Laboratory",
    "theatre_booking": "Operating Theatre Scheduling",
    "transport": "Organ Logistics & Courier",
    "hospital_arrival": "Transplant Receiving & Triage",
    "surgery": "Cardiothoracic / Transplant Surgery",
}


class Phase3Engine:
    """Coordinates event ingestion, workflow state, timing math, alerts, and confirmations."""

    def __init__(self, db: Phase3Database) -> None:
        self.db = db
        self._seed_demo_workflows_if_empty()

    def _seed_demo_workflows_if_empty(self) -> None:
        with self.db._lock:
            ev_count = self.db._conn.execute("SELECT COUNT(*) AS c FROM events").fetchone()["c"]
            case_ids = {r["case_id"] for r in self.db._conn.execute("SELECT case_id FROM cases").fetchall()}
        if ev_count > 0 or not {"MNZ-2026-101", "MNZ-2026-102", "MNZ-2026-103"}.issubset(case_ids):
            return

        c1 = self.db.get_case_row("MNZ-2026-101")
        p1 = parse_utc(c1["procurement_time"]) or utc_now()
        seed_events = [
            ("MNZ-2026-101", Event("SEED-101-1", "ORG-HRT-101", "lab_analyser", "crossmatch_started", p1 + timedelta(minutes=8), {"department": "HLA_LAB"})),
            ("MNZ-2026-101", Event("SEED-101-2", "ORG-HRT-101", "theatre_schedule", "slot_requested", p1 + timedelta(minutes=12), {"theatre_room": "OT-02"})),
            ("MNZ-2026-101", Event("SEED-101-3", "ORG-HRT-101", "lab_analyser", "crossmatch_completed", p1 + timedelta(minutes=42), {"crossmatch_status": "negative_virtual"})),
            ("MNZ-2026-101", Event("SEED-101-4", "ORG-HRT-101", "theatre_schedule", "slot_confirmed", p1 + timedelta(minutes=50), {"theatre_room": "OT-02", "ready": True})),
            ("MNZ-2026-101", Event("SEED-101-5", "ORG-HRT-101", "courier_gps", "pickup_departed", p1 + timedelta(minutes=58), {"delay_minutes": 45, "reason": "Highway corridor congestion"})),
            ("MNZ-2026-102", Event("SEED-102-1", "ORG-KID-102", "lab_analyser", "crossmatch_started", p1 - timedelta(minutes=25), {"department": "HLA_LAB"})),
            ("MNZ-2026-102", Event("SEED-102-2", "ORG-KID-102", "lab_analyser", "crossmatch_completed", p1 + timedelta(minutes=15), {"crossmatch_status": "negative_virtual"})),
            ("MNZ-2026-102", Event("SEED-102-3", "ORG-KID-102", "theatre_schedule", "slot_confirmed", p1 + timedelta(minutes=20), {"theatre_room": "OT-05"})),
            ("MNZ-2026-102", Event("SEED-102-4", "ORG-KID-102", "hospital_records", "theatre_slot_logged", p1 + timedelta(minutes=34), {"theatre_room": "OT-05", "note": "Manual ward sheet entry"})),
            ("MNZ-2026-102", Event("SEED-102-5", "ORG-KID-102", "external_courier_api", "cooler_sensor_ping", p1 + timedelta(minutes=38), {"cooler_temp_c": 4.1, "unmapped_note": "New telemetry vendor code"})),
        ]
        for cid, ev in seed_events:
            self.ingest_event(ev, case_id=cid, is_simulated=True, actor_username="system.seed", actor_role="coordinator")
        self.evaluate_case_alerts("MNZ-2026-103")

    def compute_timing_snapshot(
        self,
        case_row: dict[str, Any],
        steps: list[dict[str, Any]],
        now_dt: datetime | None = None,
    ) -> dict[str, Any]:
        now = now_dt or utc_now()
        proc_dt = parse_utc(case_row["procurement_time"]) or now
        soft_hours = float(case_row["soft_limit_hours"])
        hard_hours = float(case_row["hard_limit_hours"])
        soft_deadline = proc_dt + timedelta(hours=soft_hours)
        hard_deadline = proc_dt + timedelta(hours=hard_hours)

        step_by_id = {s["step_id"]: dict(s) for s in steps}
        est_finish: dict[str, datetime] = {}
        active_steps: list[str] = []
        delayed_steps: list[str] = []
        completed_steps: list[str] = []
        pending_steps: list[str] = []
        conflict_steps: list[str] = []

        for s in sorted(steps, key=lambda x: int(x["step_order"])):
            sid = s["step_id"]
            status = s["status"]
            exp_dur_h = float(s["expected_duration_hours"])
            delay_min = int(s.get("delay_minutes") or 0)
            started_dt = parse_utc(s.get("started_at"))
            completed_dt = parse_utc(s.get("completed_at"))

            if status == "completed":
                completed_steps.append(sid)
            elif status == "conflict":
                conflict_steps.append(sid)
            elif status in ("in_progress", "delayed"):
                active_steps.append(sid)
                if status == "delayed" or delay_min > 0:
                    delayed_steps.append(sid)
            else:
                pending_steps.append(sid)

            dep_times = [est_finish[d] for d in s.get("depends_on", []) if d in est_finish]
            earliest_start = max([proc_dt, *dep_times])

            if completed_dt is not None:
                finish_dt = completed_dt
            elif status in ("in_progress", "delayed", "conflict"):
                anchor_start = started_dt or earliest_start
                planned_end = anchor_start + timedelta(hours=exp_dur_h, minutes=delay_min)
                finish_dt = max(planned_end, now + timedelta(minutes=max(5, int(exp_dur_h * 15))))
            else:
                finish_dt = earliest_start + timedelta(hours=exp_dur_h, minutes=delay_min)

            est_finish[sid] = finish_dt

        is_case_completed = len(completed_steps) == len(steps) and len(steps) > 0
        projected_completion = max(est_finish.values()) if est_finish else (proc_dt + timedelta(hours=soft_hours))
        remaining_to_hard_sec = int((hard_deadline - now).total_seconds())
        remaining_to_projected_sec = 0 if is_case_completed else int((projected_completion - now).total_seconds())
        deviation_from_hard_sec = int((projected_completion - hard_deadline).total_seconds())
        deviation_from_soft_sec = int((projected_completion - soft_deadline).total_seconds())

        if is_case_completed:
            soft_exceeded = projected_completion > soft_deadline
            hard_exceeded = projected_completion > hard_deadline
            remaining_work_hours = 0.0
        else:
            soft_exceeded = projected_completion > soft_deadline or now > soft_deadline
            hard_exceeded = projected_completion > hard_deadline or now > hard_deadline
            remaining_work_hours = round(max(0.0, (projected_completion - now).total_seconds() / 3600.0), 2)

        elapsed_hours = round(max(0.0, (now - proc_dt).total_seconds() / 3600.0), 2)

        return {
            "server_time_utc": fmt_utc(now),
            "procurement_time_utc": fmt_utc(proc_dt),
            "soft_limit_hours": soft_hours,
            "hard_limit_hours": hard_hours,
            "soft_deadline_utc": fmt_utc(soft_deadline),
            "hard_deadline_utc": fmt_utc(hard_deadline),
            "projected_completion_utc": fmt_utc(projected_completion),
            "remaining_to_hard_seconds": remaining_to_hard_sec,
            "remaining_to_projected_seconds": remaining_to_projected_sec,
            "deviation_from_soft_seconds": deviation_from_soft_sec,
            "deviation_from_hard_seconds": deviation_from_hard_sec,
            "elapsed_hours": elapsed_hours,
            "remaining_work_hours": remaining_work_hours,
            "is_case_completed": is_case_completed,
            "soft_limit_exceeded": soft_exceeded,
            "hard_limit_exceeded": hard_exceeded,
            "completed_steps": completed_steps,
            "active_steps": active_steps,
            "delayed_steps": delayed_steps,
            "pending_steps": pending_steps,
            "conflict_steps": conflict_steps,
            "step_projected_completion_utc": {k: fmt_utc(v) for k, v in est_finish.items()},
        }

    def ingest_event(
        self,
        event: Event,
        case_id: str | None = None,
        is_simulated: bool = True,
        actor_username: str = "coord.arya",
        actor_role: str = "coordinator",
    ) -> dict[str, Any]:
        existing_ev = self.db.get_event_by_id(event.event_id)
        if existing_ev is not None:
            return {
                "status": "duplicate_ignored",
                "inserted": False,
                "case_id": existing_ev["case_id"],
                "step_id": existing_ev["step_id"],
            }

        case_row = (
            self.db.get_case_row(case_id)
            if case_id
            else self.db.get_case_by_organ_id(event.organ_id)
        )
        if not case_row:
            raise KeyError(f"No case found for case_id={case_id} or organ_id={event.organ_id}")

        resolved_case_id = case_row["case_id"]
        mapped = map_event(event)
        now = utc_now()

        if not mapped.mapped or not mapped.step_id:
            unmapped_id = f"UNM-{secrets.token_hex(4).upper()}"
            with self.db._lock:
                self.db._conn.execute(
                    """
                    INSERT INTO unmapped_events (
                        unmapped_id, event_id, case_id, organ_id, source,
                        source_event_type, occurred_at, received_at, payload_json,
                        review_status
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review')
                    """,
                    (
                        unmapped_id,
                        event.event_id,
                        resolved_case_id,
                        event.organ_id,
                        event.source,
                        event.source_event_type,
                        fmt_utc(event.occurred_at),
                        fmt_utc(now),
                        json.dumps(event.payload, sort_keys=True),
                    ),
                )
                self.db._write_audit_locked(
                    actor_username=actor_username,
                    actor_role=actor_role,
                    action="UNMAPPED_EVENT_PRESERVED",
                    case_id=resolved_case_id,
                    entity_type="unmapped_event",
                    entity_id=unmapped_id,
                    details={
                        "event_id": event.event_id,
                        "source": event.source,
                        "source_event_type": event.source_event_type,
                    },
                )
                self.db._conn.commit()

            self.db.append_event_record(
                event=event,
                case_id=resolved_case_id,
                step_id=None,
                department="Unmapped / Triage Queue",
                verification_status="unmapped_pending_review",
                is_simulated=is_simulated,
            )
            self._upsert_alert(
                rule_id="RULE-UNMAPPED-01",
                severity="warning",
                case_id=resolved_case_id,
                step_id=None,
                reason=f"Unmapped event '{event.source_event_type}' from {event.source} preserved for human review ({unmapped_id}).",
            )
            return {
                "status": "unmapped_preserved",
                "case_id": resolved_case_id,
                "unmapped_id": unmapped_id,
            }

        transition_target = "completed" if mapped.action == StepAction.COMPLETE else "in_progress"
        step_id = mapped.step_id
        department = STEP_DEPARTMENTS.get(step_id, "Transplant Operations")
        steps = self.db.get_steps_for_case(resolved_case_id)
        step_map = {s["step_id"]: s for s in steps}
        target_step = step_map[step_id]

        # Check unmet upstream dependencies
        unmet_deps = [
            d for d in target_step["depends_on"]
            if step_map.get(d, {}).get("status") != "completed"
        ]
        if unmet_deps and transition_target == "completed":
            conflict_id = f"CNF-{secrets.token_hex(4).upper()}"
            record_a = {
                "source": event.source,
                "event_id": event.event_id,
                "proposed_status": "completed",
                "occurred_at": fmt_utc(event.occurred_at),
                "payload": event.payload,
            }
            record_b = {
                "source": "MINIZ-DEPENDENCY-ENGINE",
                "unmet_dependencies": unmet_deps,
                "current_step_status": target_step["status"],
            }
            with self.db._lock:
                self.db._conn.execute(
                    """
                    INSERT INTO confirmations (
                        confirmation_id, case_id, step_id, conflict_type,
                        difference_summary, record_a_json, record_b_json,
                        status, created_at
                    ) VALUES (?, ?, ?, 'dependency_order_conflict', ?, ?, ?, 'pending', ?)
                    """,
                    (
                        conflict_id,
                        resolved_case_id,
                        step_id,
                        f"Completion reported for {step_id} while dependencies {unmet_deps} are incomplete.",
                        json.dumps(record_a, sort_keys=True),
                        json.dumps(record_b, sort_keys=True),
                        fmt_utc(now),
                    ),
                )
                self.db._conn.execute(
                    "UPDATE case_steps SET status = 'conflict', reporting_source = ? WHERE case_id = ? AND step_id = ?",
                    (event.source, resolved_case_id, step_id),
                )
                self.db._write_audit_locked(
                    actor_username=actor_username,
                    actor_role=actor_role,
                    action="CONFLICT_QUEUED",
                    case_id=resolved_case_id,
                    entity_type="confirmation",
                    entity_id=conflict_id,
                    details={"step_id": step_id, "unmet_dependencies": unmet_deps},
                )
                self.db._conn.commit()

            self.db.append_event_record(
                event=event,
                case_id=resolved_case_id,
                step_id=step_id,
                department=department,
                verification_status="conflict_pending_review",
                is_simulated=is_simulated,
            )
            self._upsert_alert(
                rule_id="RULE-CONFLICT-01",
                severity="critical",
                case_id=resolved_case_id,
                step_id=step_id,
                reason=f"Dependency conflict on {step_id}: awaiting human verification ({conflict_id}).",
            )
            return {
                "status": "conflict_queued",
                "case_id": resolved_case_id,
                "confirmation_id": conflict_id,
            }

        # Check conflicting timestamps when a step already has a timestamp from another source
        existing_completed = parse_utc(target_step.get("completed_at"))
        if (
            transition_target == "completed"
            and existing_completed is not None
            and abs((event.occurred_at - existing_completed).total_seconds()) > 60
            and target_step.get("reporting_source") != event.source
        ):
            conflict_id = f"CNF-{secrets.token_hex(4).upper()}"
            record_a = {
                "source": target_step.get("reporting_source"),
                "completed_at": fmt_utc(existing_completed),
            }
            record_b = {
                "source": event.source,
                "event_id": event.event_id,
                "completed_at": fmt_utc(event.occurred_at),
                "payload": event.payload,
            }
            with self.db._lock:
                self.db._conn.execute(
                    """
                    INSERT INTO confirmations (
                        confirmation_id, case_id, step_id, conflict_type,
                        difference_summary, record_a_json, record_b_json,
                        status, created_at
                    ) VALUES (?, ?, ?, 'conflicting_timestamps', ?, ?, ?, 'pending', ?)
                    """,
                    (
                        conflict_id,
                        resolved_case_id,
                        step_id,
                        f"Conflicting completion timestamps between {record_a['source']} ({record_a['completed_at']}) and {event.source} ({record_b['completed_at']}).",
                        json.dumps(record_a, sort_keys=True),
                        json.dumps(record_b, sort_keys=True),
                        fmt_utc(now),
                    ),
                )
                self.db._conn.execute(
                    "UPDATE case_steps SET status = 'conflict' WHERE case_id = ? AND step_id = ?",
                    (resolved_case_id, step_id),
                )
                self.db._write_audit_locked(
                    actor_username=actor_username,
                    actor_role=actor_role,
                    action="TIMESTAMP_CONFLICT_QUEUED",
                    case_id=resolved_case_id,
                    entity_type="confirmation",
                    entity_id=conflict_id,
                    details={"step_id": step_id, "sources": [record_a["source"], event.source]},
                )
                self.db._conn.commit()

            self.db.append_event_record(
                event=event,
                case_id=resolved_case_id,
                step_id=step_id,
                department=department,
                verification_status="conflict_pending_review",
                is_simulated=is_simulated,
            )
            self._upsert_alert(
                rule_id="RULE-CONFLICT-TS",
                severity="critical",
                case_id=resolved_case_id,
                step_id=step_id,
                reason=f"Conflicting timestamps on {step_id} between {record_a['source']} and {event.source} ({conflict_id}).",
            )
            return {
                "status": "conflict_queued",
                "case_id": resolved_case_id,
                "confirmation_id": conflict_id,
            }

        # Apply standard state update without resetting unrelated stages
        delay_min = int(event.payload.get("delay_minutes") or 0)
        new_status = "delayed" if (delay_min > 0 and transition_target != "completed") else transition_target

        with self.db._lock:
            if new_status == "in_progress":
                started_str = fmt_utc(parse_utc(target_step.get("started_at")) or event.occurred_at)
                self.db._conn.execute(
                    """
                    UPDATE case_steps
                    SET status = ?, started_at = ?, reporting_source = ?, delay_minutes = ?
                    WHERE case_id = ? AND step_id = ?
                    """,
                    (new_status, started_str, event.source, delay_min, resolved_case_id, step_id),
                )
            elif new_status == "delayed":
                started_str = fmt_utc(parse_utc(target_step.get("started_at")) or event.occurred_at)
                self.db._conn.execute(
                    """
                    UPDATE case_steps
                    SET status = 'delayed', started_at = ?, reporting_source = ?, delay_minutes = ?
                    WHERE case_id = ? AND step_id = ?
                    """,
                    (started_str, event.source, max(delay_min, 15), resolved_case_id, step_id),
                )
            elif new_status == "completed":
                started_str = fmt_utc(parse_utc(target_step.get("started_at")) or event.occurred_at)
                completed_str = fmt_utc(event.occurred_at)
                self.db._conn.execute(
                    """
                    UPDATE case_steps
                    SET status = 'completed', started_at = ?, completed_at = ?,
                        reporting_source = ?, delay_minutes = ?
                    WHERE case_id = ? AND step_id = ?
                    """,
                    (started_str, completed_str, event.source, delay_min, resolved_case_id, step_id),
                )
            self.db._write_audit_locked(
                actor_username=actor_username,
                actor_role=actor_role,
                action="EVENT_INGESTED",
                case_id=resolved_case_id,
                entity_type="event",
                entity_id=event.event_id,
                details={
                    "step_id": step_id,
                    "new_status": new_status,
                    "source": event.source,
                    "delay_minutes": delay_min,
                },
            )
            self.db._conn.commit()

        inserted = self.db.append_event_record(
            event=event,
            case_id=resolved_case_id,
            step_id=step_id,
            department=department,
            verification_status="verified",
            is_simulated=is_simulated,
        )

        self.evaluate_case_alerts(resolved_case_id)
        return {
            "status": "processed",
            "inserted": inserted,
            "case_id": resolved_case_id,
            "step_id": step_id,
            "step_status": new_status,
        }

    def evaluate_case_alerts(self, case_id: str) -> list[dict[str, Any]]:
        case_row = self.db.get_case_row(case_id)
        steps = self.db.get_steps_for_case(case_id)
        timing = self.compute_timing_snapshot(case_row, steps)

        if case_row["connection_mode"] == "unavailable":
            self._upsert_alert(
                rule_id="RULE-CONN-01",
                severity="critical",
                case_id=case_id,
                step_id=None,
                reason=case_row.get("connection_error") or "Hospital telemetry feed is unavailable.",
            )
        else:
            self._resolve_alert_if_present(case_id, "RULE-CONN-01", None)

        if timing["hard_limit_exceeded"]:
            self._upsert_alert(
                rule_id="RULE-HARD-LIMIT",
                severity="critical",
                case_id=case_id,
                step_id="surgery",
                reason=f"Projected completion ({timing['projected_completion_utc']}) exceeds hard viability limit ({timing['hard_deadline_utc']}).",
            )
        elif timing["soft_limit_exceeded"]:
            self._upsert_alert(
                rule_id="RULE-SOFT-LIMIT",
                severity="warning",
                case_id=case_id,
                step_id="surgery",
                reason=f"Projected completion ({timing['projected_completion_utc']}) exceeds soft warning limit ({timing['soft_deadline_utc']}).",
            )
        else:
            self._resolve_alert_if_present(case_id, "RULE-SOFT-LIMIT", "surgery")
            self._resolve_alert_if_present(case_id, "RULE-HARD-LIMIT", "surgery")

        for s in steps:
            sid = s["step_id"]
            if s["status"] == "conflict" and sid == "theatre_booking":
                self._upsert_alert(
                    rule_id="RULE-THEATRE-CONFLICT",
                    severity="critical",
                    case_id=case_id,
                    step_id=sid,
                    reason=f"Operating theatre scheduling conflict detected on '{s['name']}' (source: {s['reporting_source']}).",
                )
            elif s["status"] != "conflict" and sid == "theatre_booking":
                self._resolve_alert_if_present(case_id, "RULE-THEATRE-CONFLICT", sid)

            if s["status"] == "delayed" or int(s.get("delay_minutes") or 0) > 0:
                if sid == "transport":
                    rule_id = "RULE-TRANSPORT-DELAY"
                    sev = "critical"
                elif sid == "compatibility_testing":
                    rule_id = "RULE-LAB-DELAY"
                    sev = "warning"
                else:
                    rule_id = "RULE-STAGE-DELAY"
                    sev = "warning"
                self._upsert_alert(
                    rule_id=rule_id,
                    severity=sev,
                    case_id=case_id,
                    step_id=sid,
                    reason=f"Stage '{s['name']}' reports delay of {s.get('delay_minutes', 0)} min (source: {s['reporting_source']}).",
                )
            elif s["status"] == "completed":
                self._resolve_alert_if_present(case_id, "RULE-LAB-DELAY", sid)
                self._resolve_alert_if_present(case_id, "RULE-STAGE-DELAY", sid)
                self._resolve_alert_if_present(case_id, "RULE-TRANSPORT-DELAY", sid)

            exp_comp = parse_utc(s.get("expected_completion_at"))
            now_dt = utc_now()
            if (
                s["status"] in ("pending", "in_progress")
                and exp_comp is not None
                and now_dt > exp_comp + timedelta(minutes=10)
            ):
                overdue_min = int((now_dt - exp_comp).total_seconds() // 60)
                self._upsert_alert(
                    rule_id="RULE-MISSING-EVENT",
                    severity="warning",
                    case_id=case_id,
                    step_id=sid,
                    reason=f"Missing expected completion update for '{s['name']}' ({overdue_min} min past expected completion).",
                )
            elif s["status"] in ("completed", "conflict"):
                self._resolve_alert_if_present(case_id, "RULE-MISSING-EVENT", sid)

        return self.list_alerts(case_id=case_id)

    def _upsert_alert(
        self,
        rule_id: str,
        severity: str,
        case_id: str,
        step_id: str | None,
        reason: str,
    ) -> None:
        dedup_key = hashlib.sha256(f"{case_id}:{rule_id}:{step_id or 'case'}".encode()).hexdigest()[:16]
        now_str = fmt_utc(utc_now()) or ""
        with self.db._lock:
            existing = self.db._conn.execute(
                "SELECT alert_id, status FROM alerts WHERE dedup_key = ? AND status IN ('open', 'acknowledged')",
                (dedup_key,),
            ).fetchone()
            if existing:
                self.db._conn.execute(
                    "UPDATE alerts SET severity = ?, reason = ?, updated_at = ? WHERE alert_id = ?",
                    (severity, reason, now_str, existing["alert_id"]),
                )
            else:
                alert_id = f"ALT-{secrets.token_hex(4).upper()}"
                self.db._conn.execute(
                    """
                    INSERT INTO alerts (
                        alert_id, dedup_key, rule_id, severity, case_id, step_id,
                        reason, status, created_at, updated_at, resolved_at, acknowledged_by
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, NULL, NULL)
                    """,
                    (
                        alert_id,
                        dedup_key,
                        rule_id,
                        severity,
                        case_id,
                        step_id,
                        reason,
                        now_str,
                        now_str,
                    ),
                )
            self.db._conn.commit()

    def _resolve_alert_if_present(self, case_id: str, rule_id: str, step_id: str | None) -> None:
        dedup_key = hashlib.sha256(f"{case_id}:{rule_id}:{step_id or 'case'}".encode()).hexdigest()[:16]
        now_str = fmt_utc(utc_now())
        with self.db._lock:
            self.db._conn.execute(
                """
                UPDATE alerts
                SET status = 'resolved', resolved_at = ?, updated_at = ?
                WHERE dedup_key = ? AND status IN ('open', 'acknowledged')
                """,
                (now_str, now_str, dedup_key),
            )
            self.db._conn.commit()

    def list_alerts(self, case_id: str | None = None, status: str | None = None) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if case_id:
            clauses.append("case_id = ?")
            params.append(case_id)
        if status:
            clauses.append("status = ?")
            params.append(status)
        where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        with self.db._lock:
            rows = self.db._conn.execute(
                f"SELECT * FROM alerts {where_sql} ORDER BY updated_at DESC",
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    def update_alert_status(
        self,
        alert_id: str,
        new_status: str,
        actor_username: str,
        actor_role: str,
    ) -> dict[str, Any]:
        if new_status not in ("open", "acknowledged", "resolved"):
            raise ValueError("Invalid alert status")
        now_str = fmt_utc(utc_now())
        with self.db._lock:
            row = self.db._conn.execute("SELECT * FROM alerts WHERE alert_id = ?", (alert_id,)).fetchone()
            if not row:
                raise KeyError(f"Unknown alert_id: {alert_id}")
            resolved_at = now_str if new_status == "resolved" else None
            ack_by = actor_username if new_status == "acknowledged" else row["acknowledged_by"]
            self.db._conn.execute(
                """
                UPDATE alerts
                SET status = ?, updated_at = ?, resolved_at = ?, acknowledged_by = ?
                WHERE alert_id = ?
                """,
                (new_status, now_str, resolved_at, ack_by, alert_id),
            )
            self.db._write_audit_locked(
                actor_username=actor_username,
                actor_role=actor_role,
                action=f"ALERT_{new_status.upper()}",
                case_id=row["case_id"],
                entity_type="alert",
                entity_id=alert_id,
                details={"previous_status": row["status"], "new_status": new_status},
            )
            self.db._conn.commit()
            updated = self.db._conn.execute("SELECT * FROM alerts WHERE alert_id = ?", (alert_id,)).fetchone()
            return dict(updated)

    def list_confirmations(self, status: str | None = None) -> list[dict[str, Any]]:
        with self.db._lock:
            if status:
                rows = self.db._conn.execute(
                    "SELECT * FROM confirmations WHERE status = ? ORDER BY created_at DESC",
                    (status,),
                ).fetchall()
            else:
                rows = self.db._conn.execute("SELECT * FROM confirmations ORDER BY created_at DESC").fetchall()
            out: list[dict[str, Any]] = []
            for r in rows:
                d = dict(r)
                d["record_a"] = json.loads(d.pop("record_a_json"))
                d["record_b"] = json.loads(d.pop("record_b_json"))
                out.append(d)
            return out

    def resolve_confirmation(
        self,
        confirmation_id: str,
        accepted_record_label: str,
        review_reason: str,
        reviewer_username: str,
        reviewer_role: str,
    ) -> dict[str, Any]:
        if not review_reason.strip():
            raise ValueError("review_reason is required for human confirmation")
        if accepted_record_label not in ("record_a", "record_b"):
            raise ValueError("accepted_record_label must be 'record_a' or 'record_b'")

        now_str = fmt_utc(utc_now())
        with self.db._lock:
            row = self.db._conn.execute(
                "SELECT * FROM confirmations WHERE confirmation_id = ?",
                (confirmation_id,),
            ).fetchone()
            if not row:
                raise KeyError(f"Unknown confirmation_id: {confirmation_id}")
            if row["status"] == "resolved":
                raise ValueError(f"Confirmation {confirmation_id} is already resolved")

            rec_a = json.loads(row["record_a_json"])
            rec_b = json.loads(row["record_b_json"])
            chosen = rec_a if accepted_record_label == "record_a" else rec_b

            self.db._conn.execute(
                """
                UPDATE confirmations
                SET status = 'resolved', accepted_record_label = ?, reviewer_username = ?,
                    reviewer_role = ?, review_reason = ?, reviewed_at = ?
                WHERE confirmation_id = ?
                """,
                (
                    accepted_record_label,
                    reviewer_username,
                    reviewer_role,
                    review_reason.strip(),
                    now_str,
                    confirmation_id,
                ),
            )
            if row["step_id"]:
                if "current_step_status" in chosen and chosen.get("source") == "MINIZ-DEPENDENCY-ENGINE":
                    restored_status = str(chosen["current_step_status"])
                    self.db._conn.execute(
                        """
                        UPDATE case_steps
                        SET status = ?, reporting_source = ?
                        WHERE case_id = ? AND step_id = ?
                        """,
                        (restored_status, chosen["source"], row["case_id"], row["step_id"]),
                    )
                else:
                    chosen_ts = chosen.get("completed_at") or chosen.get("occurred_at") or now_str
                    chosen_src = chosen.get("source") or f"VERIFIED-{reviewer_username}"
                    self.db._conn.execute(
                        """
                        UPDATE case_steps
                        SET status = 'completed',
                            started_at = COALESCE(started_at, ?),
                            completed_at = ?,
                            reporting_source = ?
                        WHERE case_id = ? AND step_id = ?
                        """,
                        (chosen_ts, chosen_ts, chosen_src, row["case_id"], row["step_id"]),
                    )
            self.db._write_audit_locked(
                actor_username=reviewer_username,
                actor_role=reviewer_role,
                action="CONFIRMATION_RESOLVED",
                case_id=row["case_id"],
                entity_type="confirmation",
                entity_id=confirmation_id,
                details={
                    "accepted_record_label": accepted_record_label,
                    "review_reason": review_reason.strip(),
                },
            )
            self.db._conn.commit()

        self._resolve_alert_if_present(row["case_id"], "RULE-CONFLICT-01", row["step_id"])
        self._resolve_alert_if_present(row["case_id"], "RULE-CONFLICT-TS", row["step_id"])
        self._resolve_alert_if_present(row["case_id"], "RULE-THEATRE-CONFLICT", row["step_id"])
        self.evaluate_case_alerts(row["case_id"])
        return next(c for c in self.list_confirmations() if c["confirmation_id"] == confirmation_id)

    def list_unmapped_events(self) -> list[dict[str, Any]]:
        with self.db._lock:
            rows = self.db._conn.execute(
                "SELECT * FROM unmapped_events ORDER BY received_at DESC"
            ).fetchall()
            out: list[dict[str, Any]] = []
            for r in rows:
                d = dict(r)
                d["payload"] = json.loads(d.pop("payload_json"))
                out.append(d)
            return out

    def review_unmapped_event(
        self,
        unmapped_id: str,
        review_status: str,
        mapped_step_id: str | None,
        review_notes: str,
        reviewer_username: str,
        reviewer_role: str,
    ) -> dict[str, Any]:
        if review_status not in ("mapped", "dismissed"):
            raise ValueError("review_status must be 'mapped' or 'dismissed'")
        now_str = fmt_utc(utc_now())
        with self.db._lock:
            row = self.db._conn.execute(
                "SELECT * FROM unmapped_events WHERE unmapped_id = ?",
                (unmapped_id,),
            ).fetchone()
            if not row:
                raise KeyError(f"Unknown unmapped_id: {unmapped_id}")
            self.db._conn.execute(
                """
                UPDATE unmapped_events
                SET review_status = ?, mapped_step_id = ?, reviewed_by = ?,
                    review_notes = ?, reviewed_at = ?
                WHERE unmapped_id = ?
                """,
                (
                    review_status,
                    mapped_step_id,
                    reviewer_username,
                    review_notes.strip(),
                    now_str,
                    unmapped_id,
                ),
            )
            if mapped_step_id:
                self.db._conn.execute(
                    "UPDATE events SET step_id = ?, verification_status = ? WHERE event_id = ?",
                    (mapped_step_id, f"reviewed_{review_status}", row["event_id"]),
                )
            self.db._write_audit_locked(
                actor_username=reviewer_username,
                actor_role=reviewer_role,
                action="UNMAPPED_EVENT_REVIEWED",
                case_id=row["case_id"],
                entity_type="unmapped_event",
                entity_id=unmapped_id,
                details={
                    "review_status": review_status,
                    "mapped_step_id": mapped_step_id,
                    "review_notes": review_notes.strip(),
                },
            )
            pending_remaining = self.db._conn.execute(
                "SELECT COUNT(*) AS c FROM unmapped_events WHERE case_id = ? AND review_status = 'pending_review'",
                (row["case_id"],),
            ).fetchone()["c"]
            self.db._conn.commit()
        if pending_remaining == 0:
            self._resolve_alert_if_present(row["case_id"], "RULE-UNMAPPED-01", None)
        return next(u for u in self.list_unmapped_events() if u["unmapped_id"] == unmapped_id)
