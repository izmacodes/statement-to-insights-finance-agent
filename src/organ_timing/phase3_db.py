"""Phase 3 persistent SQLite storage, authentication, RBAC, and audit logging."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from organ_timing.models import (
    DEFAULT_STEP_SPECS,
    DEFAULT_VIABILITY_HOURS,
    Event,
    OrganType,
    ensure_utc_datetime,
)

DEFAULT_DB_PATH = os.environ.get("MINIZ_PHASE3_DB", ":memory:")
_UTC_FMT = "%Y-%m-%dT%H:%M:%S.%f+00:00"


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def fmt_utc(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return ensure_utc_datetime(dt, "timestamp").strftime(_UTC_FMT)


def parse_utc(val: str | None) -> datetime | None:
    if not val:
        return None
    dt = datetime.fromisoformat(val)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def hash_password(password: str, salt_hex: str | None = None) -> str:
    salt = salt_hex or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        120_000,
    ).hex()
    return f"{salt}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt_hex, expected_digest = stored_hash.split("$", 1)
    except ValueError:
        return False
    computed = hash_password(password, salt_hex).split("$", 1)[1]
    return hmac.compare_digest(computed, expected_digest)


class Phase3Database:
    """Thread-safe SQLite store for MINIZ Phase 3 workflow monitoring."""

    def __init__(self, db_path: str | Path = DEFAULT_DB_PATH) -> None:
        self.db_path = Path(db_path)
        if str(self.db_path) != ":memory:":
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), timeout=30.0, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute("PRAGMA foreign_keys = ON;");
            self._conn.execute("PRAGMA busy_timeout = 30000;")
            if str(self.db_path) != ":memory:":
                self._conn.execute("PRAGMA journal_mode = WAL;")
            self._create_schema()
            self._seed_demo_users()
            self._seed_initial_cases_if_empty()
            self._conn.commit()

    def _create_schema(self) -> None:
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                full_name TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('coordinator', 'clinical_staff', 'reviewer')),
                department TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                revoked_at TEXT,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS cases (
                case_id TEXT PRIMARY KEY,
                organ_id TEXT NOT NULL UNIQUE,
                organ_type TEXT NOT NULL,
                procurement_time TEXT NOT NULL,
                soft_limit_hours REAL NOT NULL,
                hard_limit_hours REAL NOT NULL,
                connection_mode TEXT NOT NULL DEFAULT 'simulated'
                    CHECK (connection_mode IN ('simulated', 'live', 'unavailable')),
                connection_error TEXT,
                last_sync_at TEXT,
                latest_event_summary TEXT,
                status TEXT NOT NULL DEFAULT 'active',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS case_steps (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                case_id TEXT NOT NULL,
                step_id TEXT NOT NULL,
                name TEXT NOT NULL,
                step_order INTEGER NOT NULL,
                expected_duration_hours REAL NOT NULL,
                depends_on_json TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                started_at TEXT,
                completed_at TEXT,
                expected_completion_at TEXT,
                reporting_source TEXT NOT NULL DEFAULT 'MINIZ-SIM',
                delay_minutes INTEGER NOT NULL DEFAULT 0,
                notes TEXT,
                UNIQUE (case_id, step_id),
                FOREIGN KEY (case_id) REFERENCES cases (case_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_id TEXT NOT NULL UNIQUE,
                case_id TEXT NOT NULL,
                organ_id TEXT NOT NULL,
                step_id TEXT,
                department TEXT NOT NULL DEFAULT 'Transplant Ops',
                source TEXT NOT NULL,
                source_event_type TEXT NOT NULL,
                occurred_at TEXT NOT NULL,
                received_at TEXT NOT NULL,
                verification_status TEXT NOT NULL DEFAULT 'verified',
                is_simulated INTEGER NOT NULL DEFAULT 1,
                payload_json TEXT NOT NULL,
                FOREIGN KEY (case_id) REFERENCES cases (case_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS alerts (
                alert_id TEXT PRIMARY KEY,
                dedup_key TEXT NOT NULL,
                rule_id TEXT NOT NULL,
                severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
                case_id TEXT NOT NULL,
                step_id TEXT,
                reason TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open', 'acknowledged', 'resolved')),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                resolved_at TEXT,
                acknowledged_by TEXT,
                FOREIGN KEY (case_id) REFERENCES cases (case_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS confirmations (
                confirmation_id TEXT PRIMARY KEY,
                case_id TEXT NOT NULL,
                step_id TEXT,
                conflict_type TEXT NOT NULL,
                difference_summary TEXT NOT NULL,
                record_a_json TEXT NOT NULL,
                record_b_json TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'resolved')),
                accepted_record_label TEXT,
                reviewer_username TEXT,
                reviewer_role TEXT,
                review_reason TEXT,
                created_at TEXT NOT NULL,
                reviewed_at TEXT,
                FOREIGN KEY (case_id) REFERENCES cases (case_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS unmapped_events (
                unmapped_id TEXT PRIMARY KEY,
                event_id TEXT NOT NULL,
                case_id TEXT NOT NULL,
                organ_id TEXT NOT NULL,
                source TEXT NOT NULL,
                source_event_type TEXT NOT NULL,
                occurred_at TEXT NOT NULL,
                received_at TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                review_status TEXT NOT NULL DEFAULT 'pending_review'
                    CHECK (review_status IN ('pending_review', 'mapped', 'dismissed')),
                mapped_step_id TEXT,
                reviewed_by TEXT,
                review_notes TEXT,
                reviewed_at TEXT,
                FOREIGN KEY (case_id) REFERENCES cases (case_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS audit_log (
                audit_id TEXT PRIMARY KEY,
                timestamp TEXT NOT NULL,
                actor_username TEXT NOT NULL,
                actor_role TEXT NOT NULL,
                action TEXT NOT NULL,
                case_id TEXT,
                entity_type TEXT NOT NULL,
                entity_id TEXT,
                details_json TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_events_case_time ON events (case_id, occurred_at ASC, id ASC);
            CREATE INDEX IF NOT EXISTS idx_alerts_case_status ON alerts (case_id, status);
            CREATE INDEX IF NOT EXISTS idx_confirmations_status ON confirmations (status, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log (timestamp DESC);
            """
        )

    def _seed_demo_users(self) -> None:
        now_str = fmt_utc(utc_now()) or ""
        demo_users = [
            (
                "coord.arya",
                "Dr. Arya Nair (Chief Transplant Coordinator)",
                "coordinator",
                "Organ Transplant Coordination",
                hash_password("MinizCoord@2026"),
                1,
                now_str,
            ),
            (
                "clin.rohan",
                "Rohan Kulkarni, RN (Clinical & Theatre Liaison)",
                "clinical_staff",
                "Perioperative & Lab Liaison",
                hash_password("MinizClin@2026"),
                1,
                now_str,
            ),
            (
                "rev.meera",
                "Dr. Meera Deshmukh (Quality & Conflict Reviewer)",
                "reviewer",
                "Clinical Governance & Audit",
                hash_password("MinizRev@2026"),
                1,
                now_str,
            ),
        ]
        for user in demo_users:
            self._conn.execute(
                """
                INSERT OR IGNORE INTO users
                    (username, full_name, role, department, password_hash, is_active, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                user,
            )

    def _seed_initial_cases_if_empty(self) -> None:
        count = self._conn.execute("SELECT COUNT(*) AS c FROM cases").fetchone()["c"]
        if count > 0:
            return
        base = utc_now() - timedelta(minutes=85)
        self.create_case(
            case_id="MNZ-2026-101",
            organ_id="ORG-HRT-101",
            organ_type=OrganType.HEART,
            procurement_time=base,
            soft_limit_hours=3.0,
            hard_limit_hours=4.0,
            connection_mode="simulated",
            actor_username="system.seed",
            actor_role="coordinator",
        )
        self.create_case(
            case_id="MNZ-2026-102",
            organ_id="ORG-KID-102",
            organ_type=OrganType.KIDNEY,
            procurement_time=base - timedelta(minutes=35),
            soft_limit_hours=18.0,
            hard_limit_hours=24.0,
            connection_mode="simulated",
            actor_username="system.seed",
            actor_role="coordinator",
        )
        self.create_case(
            case_id="MNZ-2026-103",
            organ_id="ORG-LIV-103",
            organ_type=OrganType.LIVER,
            procurement_time=base - timedelta(minutes=20),
            soft_limit_hours=6.0,
            hard_limit_hours=8.0,
            connection_mode="unavailable",
            actor_username="system.seed",
            actor_role="coordinator",
        )
        self.set_connection_mode(
            case_id="MNZ-2026-103",
            mode="unavailable",
            error_msg="LIS & Courier telemetry gateway timeout (504) — manual fallback active",
            actor_username="system.seed",
            actor_role="coordinator",
        )

    def authenticate_user(self, username: str, password: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM users WHERE username = ? AND is_active = 1",
                (username.strip(),),
            ).fetchone()
            if not row or not verify_password(password, row["password_hash"]):
                return None
            token = secrets.token_urlsafe(32)
            now = utc_now()
            expires = now + timedelta(hours=12)
            self._conn.execute(
                """
                INSERT INTO sessions (token, user_id, created_at, expires_at, revoked_at)
                VALUES (?, ?, ?, ?, NULL)
                """,
                (token, row["id"], fmt_utc(now), fmt_utc(expires)),
            )
            self._write_audit_locked(
                actor_username=row["username"],
                actor_role=row["role"],
                action="USER_LOGIN",
                entity_type="session",
                entity_id=token[:12],
                details={"department": row["department"]},
            )
            self._conn.commit()
            return {
                "token": token,
                "expires_at": fmt_utc(expires),
                "user": {
                    "id": row["id"],
                    "username": row["username"],
                    "full_name": row["full_name"],
                    "role": row["role"],
                    "department": row["department"],
                },
            }

    def get_session_user(self, token: str | None) -> dict[str, Any] | None:
        if not token:
            return None
        with self._lock:
            row = self._conn.execute(
                """
                SELECT s.token, s.expires_at, s.revoked_at,
                       u.id, u.username, u.full_name, u.role, u.department, u.is_active
                FROM sessions s
                JOIN users u ON s.user_id = u.id
                WHERE s.token = ?
                """,
                (token,),
            ).fetchone()
            if not row or row["revoked_at"] is not None or not row["is_active"]:
                return None
            exp = parse_utc(row["expires_at"])
            if exp is None or exp <= utc_now():
                return None
            return {
                "token": row["token"],
                "username": row["username"],
                "full_name": row["full_name"],
                "role": row["role"],
                "department": row["department"],
            }

    def revoke_session(self, token: str | None, actor: dict[str, Any] | None = None) -> None:
        if not token:
            return
        with self._lock:
            self._conn.execute(
                "UPDATE sessions SET revoked_at = ? WHERE token = ? AND revoked_at IS NULL",
                (fmt_utc(utc_now()), token),
            )
            if actor:
                self._write_audit_locked(
                    actor_username=actor["username"],
                    actor_role=actor["role"],
                    action="USER_LOGOUT",
                    entity_type="session",
                    entity_id=token[:12],
                    details={},
                )
            self._conn.commit()

    def list_demo_accounts(self) -> list[dict[str, str]]:
        return [
            {
                "username": "coord.arya",
                "password": os.environ.get("MINIZ_DEMO_COORD_PW", "MinizCoord@2026"),
                "role": "coordinator",
                "label": "Transplant Coordinator",
            },
            {
                "username": "clin.rohan",
                "password": os.environ.get("MINIZ_DEMO_CLIN_PW", "MinizClin@2026"),
                "role": "clinical_staff",
                "label": "Clinical Staff",
            },
            {
                "username": "rev.meera",
                "password": os.environ.get("MINIZ_DEMO_REV_PW", "MinizRev@2026"),
                "role": "reviewer",
                "label": "Conflict & Quality Reviewer",
            },
        ]

    def _write_audit_locked(
        self,
        actor_username: str,
        actor_role: str,
        action: str,
        entity_type: str,
        entity_id: str | None = None,
        case_id: str | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        audit_id = f"AUD-{secrets.token_hex(4).upper()}"
        self._conn.execute(
            """
            INSERT INTO audit_log
                (audit_id, timestamp, actor_username, actor_role, action, case_id, entity_type, entity_id, details_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                audit_id,
                fmt_utc(utc_now()),
                actor_username,
                actor_role,
                action,
                case_id,
                entity_type,
                entity_id,
                json.dumps(details or {}, sort_keys=True),
            ),
        )

    def record_audit(
        self,
        actor_username: str,
        actor_role: str,
        action: str,
        entity_type: str,
        entity_id: str | None = None,
        case_id: str | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        with self._lock:
            self._write_audit_locked(
                actor_username=actor_username,
                actor_role=actor_role,
                action=action,
                entity_type=entity_type,
                entity_id=entity_id,
                case_id=case_id,
                details=details,
            )
            self._conn.commit()

    def get_audit_log(self, case_id: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
        with self._lock:
            if case_id:
                rows = self._conn.execute(
                    "SELECT * FROM audit_log WHERE case_id = ? ORDER BY timestamp DESC LIMIT ?",
                    (case_id, limit),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM audit_log ORDER BY timestamp DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            return [
                {
                    "audit_id": r["audit_id"],
                    "timestamp": r["timestamp"],
                    "actor_username": r["actor_username"],
                    "actor_role": r["actor_role"],
                    "action": r["action"],
                    "case_id": r["case_id"],
                    "entity_type": r["entity_type"],
                    "entity_id": r["entity_id"],
                    "details": json.loads(r["details_json"]),
                }
                for r in rows
            ]

    def create_case(
        self,
        case_id: str,
        organ_id: str,
        organ_type: OrganType | str,
        procurement_time: datetime,
        soft_limit_hours: float | None = None,
        hard_limit_hours: float | None = None,
        connection_mode: str = "simulated",
        durations_hours: dict[str, float] | None = None,
        actor_username: str = "coord.arya",
        actor_role: str = "coordinator",
    ) -> dict[str, Any]:
        organ_enum = OrganType(organ_type)
        proc_utc = ensure_utc_datetime(procurement_time, "procurement_time")
        default_soft, default_hard = DEFAULT_VIABILITY_HOURS[organ_enum]
        soft = float(soft_limit_hours if soft_limit_hours is not None else default_soft)
        hard = float(hard_limit_hours if hard_limit_hours is not None else default_hard)
        if soft <= 0 or hard <= 0 or soft > hard:
            raise ValueError("Invalid soft/hard viability hours")
        if connection_mode not in ("simulated", "live", "unavailable"):
            raise ValueError("Invalid connection_mode")

        now_str = fmt_utc(utc_now()) or ""
        proc_str = fmt_utc(proc_utc) or ""
        durations = durations_hours or {}

        with self._lock:
            self._conn.execute(
                """
                INSERT INTO cases (
                    case_id, organ_id, organ_type, procurement_time,
                    soft_limit_hours, hard_limit_hours, connection_mode,
                    connection_error, last_sync_at, latest_event_summary,
                    status, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 'active', ?, ?)
                """,
                (
                    case_id.strip(),
                    organ_id.strip(),
                    organ_enum.value,
                    proc_str,
                    soft,
                    hard,
                    connection_mode,
                    now_str,
                    f"Case initialized ({organ_enum.value.upper()})",
                    now_str,
                    now_str,
                ),
            )
            exp_finish: dict[str, datetime] = {}
            for idx, spec in enumerate(DEFAULT_STEP_SPECS):
                sid = spec["step_id"]
                exp_dur = float(durations.get(sid, spec["expected_duration_hours"]))
                if exp_dur < 0:
                    raise ValueError(f"Expected duration for {sid} must be non-negative")
                dep_times = [exp_finish[d] for d in spec["depends_on"] if d in exp_finish]
                earliest_start = max([proc_utc, *dep_times])
                exp_done = earliest_start + timedelta(hours=exp_dur)
                exp_finish[sid] = exp_done
                self._conn.execute(
                    """
                    INSERT INTO case_steps (
                        case_id, step_id, name, step_order, expected_duration_hours,
                        depends_on_json, status, started_at, completed_at,
                        expected_completion_at, reporting_source, delay_minutes, notes
                    ) VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, ?, 'MINIZ-SIM', 0, NULL)
                    """,
                    (
                        case_id.strip(),
                        sid,
                        spec["name"],
                        idx + 1,
                        exp_dur,
                        json.dumps(list(spec["depends_on"])),
                        fmt_utc(exp_done),
                    ),
                )
            self._write_audit_locked(
                actor_username=actor_username,
                actor_role=actor_role,
                action="CASE_CREATED",
                case_id=case_id.strip(),
                entity_type="case",
                entity_id=case_id.strip(),
                details={
                    "organ_id": organ_id.strip(),
                    "organ_type": organ_enum.value,
                    "soft_limit_hours": soft,
                    "hard_limit_hours": hard,
                    "connection_mode": connection_mode,
                },
            )
            self._conn.commit()
        return self.get_case_row(case_id.strip())

    def get_case_row(self, case_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute("SELECT * FROM cases WHERE case_id = ?", (case_id,)).fetchone()
            if not row:
                raise KeyError(f"Unknown case_id: {case_id}")
            return dict(row)

    def get_case_by_organ_id(self, organ_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM cases WHERE organ_id = ?", (organ_id,)).fetchone()
            return dict(row) if row else None

    def get_event_by_id(self, event_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM events WHERE event_id = ?", (event_id,)).fetchone()
            return dict(row) if row else None

    def update_case_timing_config(
        self,
        case_id: str,
        soft_limit_hours: float | None,
        hard_limit_hours: float | None,
        durations_hours: dict[str, float] | None,
        actor_username: str,
        actor_role: str,
    ) -> dict[str, Any]:
        with self._lock:
            case_row = self.get_case_row(case_id)
            soft = float(soft_limit_hours if soft_limit_hours is not None else case_row["soft_limit_hours"])
            hard = float(hard_limit_hours if hard_limit_hours is not None else case_row["hard_limit_hours"])
            if soft <= 0 or hard <= 0 or soft > hard:
                raise ValueError("Invalid soft/hard viability hours")
            now_str = fmt_utc(utc_now())
            self._conn.execute(
                """
                UPDATE cases
                SET soft_limit_hours = ?, hard_limit_hours = ?, updated_at = ?
                WHERE case_id = ?
                """,
                (soft, hard, now_str, case_id),
            )
            if durations_hours:
                for step_id, dur in durations_hours.items():
                    dur_val = float(dur)
                    if dur_val < 0:
                        raise ValueError(f"Invalid negative duration for {step_id}")
                    self._conn.execute(
                        "UPDATE case_steps SET expected_duration_hours = ? WHERE case_id = ? AND step_id = ?",
                        (dur_val, case_id, step_id),
                    )
            self._write_audit_locked(
                actor_username=actor_username,
                actor_role=actor_role,
                action="TIMING_CONFIG_UPDATED",
                case_id=case_id,
                entity_type="case_timing",
                entity_id=case_id,
                details={
                    "soft_limit_hours": soft,
                    "hard_limit_hours": hard,
                    "durations_hours": durations_hours or {},
                },
            )
            self._conn.commit()
        return self.get_case_row(case_id)

    def list_case_rows(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM cases ORDER BY created_at DESC, case_id ASC").fetchall()
            return [dict(r) for r in rows]

    def get_steps_for_case(self, case_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM case_steps WHERE case_id = ? ORDER BY step_order ASC",
                (case_id,),
            ).fetchall()
            result: list[dict[str, Any]] = []
            for r in rows:
                d = dict(r)
                d["depends_on"] = json.loads(d.pop("depends_on_json"))
                result.append(d)
            return result

    def set_connection_mode(
        self,
        case_id: str,
        mode: str,
        error_msg: str | None,
        actor_username: str,
        actor_role: str,
    ) -> dict[str, Any]:
        if mode not in ("simulated", "live", "unavailable"):
            raise ValueError("Invalid connection mode")
        now_str = fmt_utc(utc_now())
        with self._lock:
            self._conn.execute(
                """
                UPDATE cases
                SET connection_mode = ?, connection_error = ?, last_sync_at = ?, updated_at = ?
                WHERE case_id = ?
                """,
                (mode, error_msg, now_str, now_str, case_id),
            )
            self._write_audit_locked(
                actor_username=actor_username,
                actor_role=actor_role,
                action="CONNECTION_MODE_UPDATED",
                case_id=case_id,
                entity_type="case_connection",
                entity_id=case_id,
                details={"connection_mode": mode, "connection_error": error_msg},
            )
            self._conn.commit()
        return self.get_case_row(case_id)

    def append_event_record(
        self,
        event: Event,
        case_id: str,
        step_id: str | None,
        department: str,
        verification_status: str,
        is_simulated: bool,
    ) -> bool:
        now_str = fmt_utc(utc_now())
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT OR IGNORE INTO events (
                    event_id, case_id, organ_id, step_id, department,
                    source, source_event_type, occurred_at, received_at,
                    verification_status, is_simulated, payload_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event.event_id,
                    case_id,
                    event.organ_id,
                    step_id,
                    department,
                    event.source,
                    event.source_event_type,
                    fmt_utc(event.occurred_at),
                    now_str,
                    verification_status,
                    1 if is_simulated else 0,
                    json.dumps(event.payload, sort_keys=True),
                ),
            )
            inserted = cur.rowcount > 0
            if inserted:
                self._conn.execute(
                    """
                    UPDATE cases
                    SET latest_event_summary = ?, last_sync_at = ?, updated_at = ?
                    WHERE case_id = ?
                    """,
                    (
                        f"{event.source_event_type} ({event.source})",
                        now_str,
                        now_str,
                        case_id,
                    ),
                )
            self._conn.commit()
            return inserted

    def list_events(
        self,
        case_id: str | None = None,
        step_id: str | None = None,
        event_type: str | None = None,
        verification_status: str | None = None,
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if case_id:
            clauses.append("case_id = ?")
            params.append(case_id)
        if step_id:
            clauses.append("step_id = ?")
            params.append(step_id)
        if event_type:
            clauses.append("source_event_type = ?")
            params.append(event_type)
        if verification_status:
            clauses.append("verification_status = ?")
            params.append(verification_status)
        where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM events {where_sql} ORDER BY occurred_at DESC, id DESC",
                params,
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "event_id": r["event_id"],
                    "case_id": r["case_id"],
                    "organ_id": r["organ_id"],
                    "step_id": r["step_id"],
                    "department": r["department"],
                    "source": r["source"],
                    "source_event_type": r["source_event_type"],
                    "occurred_at": r["occurred_at"],
                    "received_at": r["received_at"],
                    "verification_status": r["verification_status"],
                    "is_simulated": bool(r["is_simulated"]),
                    "payload": json.loads(r["payload_json"]),
                }
                for r in rows
            ]

    def close(self) -> None:
        with self._lock:
            self._conn.close()
