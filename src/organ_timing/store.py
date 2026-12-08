"""Append-only SQLite event store."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from organ_timing.models import Event

_UTC_FMT = "%Y-%m-%dT%H:%M:%S.%f+00:00"


class EventStore:
    """Append-only SQLite store for normalized machine events (no updates or deletes)."""

    def __init__(self, db_path: str | Path = ":memory:") -> None:
        self._conn = sqlite3.connect(str(db_path))
        self._conn.row_factory = sqlite3.Row
        self._create_schema()

    def _create_schema(self) -> None:
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                organ_id TEXT NOT NULL,
                event_id TEXT NOT NULL,
                source TEXT NOT NULL,
                source_event_type TEXT NOT NULL,
                occurred_at TEXT NOT NULL,
                payload JSON NOT NULL
            )
            """
        )
        self._conn.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_events_organ_time
            ON events (organ_id, occurred_at, id)
            """
        )
        self._conn.commit()

    def append(self, event: Event) -> int:
        """Append one Event to the store and return its assigned row id."""
        occurred_at_str = event.occurred_at.astimezone(timezone.utc).strftime(_UTC_FMT)
        payload_json = json.dumps(event.payload, sort_keys=True)
        cursor = self._conn.execute(
            """
            INSERT INTO events (
                organ_id,
                event_id,
                source,
                source_event_type,
                occurred_at,
                payload
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                event.organ_id,
                event.event_id,
                event.source,
                event.source_event_type,
                occurred_at_str,
                payload_json,
            ),
        )
        self._conn.commit()
        assert cursor.lastrowid is not None
        return int(cursor.lastrowid)

    def read_for_organ(self, organ_id: str) -> list[Event]:
        """Read all events for `organ_id` ordered by occurred_at then id."""
        rows = self._conn.execute(
            """
            SELECT event_id, organ_id, source, source_event_type, occurred_at, payload
            FROM events
            WHERE organ_id = ?
            ORDER BY occurred_at ASC, id ASC
            """,
            (organ_id,),
        ).fetchall()

        return [
            Event(
                event_id=row["event_id"],
                organ_id=row["organ_id"],
                source=row["source"],
                source_event_type=row["source_event_type"],
                occurred_at=datetime.fromisoformat(row["occurred_at"]),
                payload=json.loads(row["payload"]),
            )
            for row in rows
        ]

    def close(self) -> None:
        """Close the underlying SQLite connection."""
        self._conn.close()

    def __enter__(self) -> EventStore:
        return self

    def __exit__(self, exc_type: object, exc_val: object, exc_tb: object) -> None:
        self.close()
