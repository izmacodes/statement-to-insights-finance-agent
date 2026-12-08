"""Core domain models for organ transplant step timing."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import Any


class OrganType(str, Enum):
    """Supported donated organ types."""

    HEART = "heart"
    LUNGS = "lungs"
    LIVER = "liver"
    KIDNEY = "kidney"


class StepStatus(str, Enum):
    """Lifecycle status for a transplant preparation step."""

    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    CONFLICT = "conflict"


# Illustrative, NOT clinical: published viability ranges in hours from procurement / cross-clamp time.
ILLUSTRATIVE_VIABILITY_RANGES_HOURS: dict[OrganType, tuple[float, float]] = {
    OrganType.HEART: (4.0, 6.0),
    OrganType.LUNGS: (4.0, 6.0),
    OrganType.LIVER: (8.0, 12.0),
    OrganType.KIDNEY: (24.0, 36.0),
}

# Illustrative, NOT clinical: default (soft_limit, hard_limit) pairs in hours from procurement time.
# The conservative lower bound of each range above is used as the hard_limit for projections,
# and soft_limit is an earlier warning threshold (75% of hard_limit) ordered strictly before hard_limit.
DEFAULT_VIABILITY_HOURS: dict[OrganType, tuple[float, float]] = {
    OrganType.HEART: (3.0, ILLUSTRATIVE_VIABILITY_RANGES_HOURS[OrganType.HEART][0]),
    OrganType.LUNGS: (3.0, ILLUSTRATIVE_VIABILITY_RANGES_HOURS[OrganType.LUNGS][0]),
    OrganType.LIVER: (6.0, ILLUSTRATIVE_VIABILITY_RANGES_HOURS[OrganType.LIVER][0]),
    OrganType.KIDNEY: (18.0, ILLUSTRATIVE_VIABILITY_RANGES_HOURS[OrganType.KIDNEY][0]),
}

STEP_IDS: tuple[str, ...] = (
    "compatibility_testing",
    "theatre_booking",
    "transport",
    "hospital_arrival",
    "surgery",
)

# Illustrative, NOT clinical: default step definitions and dependency DAG.
DEFAULT_STEP_SPECS: tuple[dict[str, Any], ...] = (
    {
        "step_id": "compatibility_testing",
        "name": "Compatibility Testing",
        "expected_duration_hours": 1.5,
        "depends_on": [],
    },
    {
        "step_id": "theatre_booking",
        "name": "Theatre Booking",
        "expected_duration_hours": 1.0,
        "depends_on": [],
    },
    {
        "step_id": "transport",
        "name": "Transport",
        "expected_duration_hours": 2.0,
        "depends_on": ["compatibility_testing"],
    },
    {
        "step_id": "hospital_arrival",
        "name": "Hospital Arrival",
        "expected_duration_hours": 0.5,
        "depends_on": ["transport"],
    },
    {
        "step_id": "surgery",
        "name": "Surgery",
        "expected_duration_hours": 2.0,
        "depends_on": [
            "compatibility_testing",
            "theatre_booking",
            "transport",
            "hospital_arrival",
        ],
    },
)


def ensure_utc_datetime(value: datetime, field_name: str) -> datetime:
    """Validate that a datetime is timezone-aware and normalize it to UTC."""
    if not isinstance(value, datetime):
        raise TypeError(f"{field_name} must be a datetime instance")
    if value.tzinfo is None or value.tzinfo.utcoffset(value) is None:
        raise ValueError(f"{field_name} must be a timezone-aware UTC datetime, got naive datetime")
    return value.astimezone(timezone.utc)


@dataclass
class Organ:
    """Represents a single donated organ being tracked toward transplantation."""

    organ_id: str
    organ_type: OrganType | str
    procurement_time: datetime
    viability_hours: tuple[float, float] | None = None

    def __post_init__(self) -> None:
        if not self.organ_id or not self.organ_id.strip():
            raise ValueError("organ_id must be a non-empty string")

        self.organ_type = OrganType(self.organ_type)
        self.procurement_time = ensure_utc_datetime(self.procurement_time, "procurement_time")

        if self.viability_hours is None:
            self.viability_hours = DEFAULT_VIABILITY_HOURS[self.organ_type]
        else:
            if len(self.viability_hours) != 2:
                raise ValueError("viability_hours must be a (soft_limit, hard_limit) pair")
            soft_limit, hard_limit = self.viability_hours
            self.viability_hours = (float(soft_limit), float(hard_limit))

        soft_limit, hard_limit = self.viability_hours
        if soft_limit <= 0 or hard_limit <= 0:
            raise ValueError("viability_hours limits must both be positive")
        if soft_limit > hard_limit:
            raise ValueError(
                f"viability_hours soft_limit ({soft_limit}) must not exceed hard_limit ({hard_limit})"
            )

    @property
    def soft_limit_hours(self) -> float:
        """Hours from procurement_time until the soft warning limit."""
        assert self.viability_hours is not None
        return self.viability_hours[0]

    @property
    def hard_limit_hours(self) -> float:
        """Hours from procurement_time until the conservative hard deadline."""
        assert self.viability_hours is not None
        return self.viability_hours[1]

    @property
    def soft_deadline(self) -> datetime:
        """UTC timestamp for the soft warning limit."""
        return self.procurement_time + timedelta(hours=self.soft_limit_hours)

    @property
    def hard_deadline(self) -> datetime:
        """UTC timestamp for the conservative hard viability deadline."""
        return self.procurement_time + timedelta(hours=self.hard_limit_hours)


@dataclass
class Step:
    """Represents one ordered or parallel step in an organ's transplant journey."""

    step_id: str
    name: str
    expected_duration_hours: float
    depends_on: list[str] = field(default_factory=list)
    status: StepStatus | str = StepStatus.PENDING
    started_at: datetime | None = None
    completed_at: datetime | None = None

    def __post_init__(self) -> None:
        if not self.step_id or not self.step_id.strip():
            raise ValueError("step_id must be a non-empty string")
        if not self.name or not self.name.strip():
            raise ValueError("name must be a non-empty string")
        self.expected_duration_hours = float(self.expected_duration_hours)
        if self.expected_duration_hours < 0:
            raise ValueError("expected_duration_hours must be non-negative")
        self.depends_on = list(self.depends_on)
        self.status = StepStatus(self.status)
        if self.started_at is not None:
            self.started_at = ensure_utc_datetime(self.started_at, "started_at")
        if self.completed_at is not None:
            self.completed_at = ensure_utc_datetime(self.completed_at, "completed_at")


@dataclass(frozen=True)
class Event:
    """Normalized machine event emitted by a source system or simulator."""

    event_id: str
    organ_id: str
    source: str
    source_event_type: str
    occurred_at: datetime
    payload: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        if not self.event_id or not self.event_id.strip():
            raise ValueError("event_id must be a non-empty string")
        if not self.organ_id or not self.organ_id.strip():
            raise ValueError("organ_id must be a non-empty string")
        if not self.source or not self.source.strip():
            raise ValueError("source must be a non-empty string")
        if not self.source_event_type or not self.source_event_type.strip():
            raise ValueError("source_event_type must be a non-empty string")
        object.__setattr__(
            self,
            "occurred_at",
            ensure_utc_datetime(self.occurred_at, "occurred_at"),
        )
        object.__setattr__(self, "payload", dict(self.payload))


def build_default_steps(
    durations_hours: dict[str, float] | None = None,
) -> list[Step]:
    """Create the five standard transplant steps with explicit dependency links."""
    durations = durations_hours or {}
    return [
        Step(
            step_id=spec["step_id"],
            name=spec["name"],
            expected_duration_hours=durations.get(
                spec["step_id"], spec["expected_duration_hours"]
            ),
            depends_on=list(spec["depends_on"]),
        )
        for spec in DEFAULT_STEP_SPECS
    ]
