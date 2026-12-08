"""Deterministic timing and critical-path calculations for organ transplant steps."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Sequence

from organ_timing.models import Organ, Step, StepStatus, ensure_utc_datetime


def time_remaining(organ: Organ, now: datetime) -> float:
    """Return hours from `now` until the organ's conservative hard deadline (may be negative)."""
    utc_now = ensure_utc_datetime(now, "now")
    return (organ.hard_deadline - utc_now).total_seconds() / 3600.0


def step_remaining_hours(step: Step, now: datetime) -> float:
    """Return remaining expected hours for a single step at `now`, floored at zero."""
    utc_now = ensure_utc_datetime(now, "now")

    if step.status == StepStatus.COMPLETED:
        return 0.0

    if step.status == StepStatus.IN_PROGRESS:
        if step.started_at is None:
            return step.expected_duration_hours
        elapsed_hours = max(0.0, (utc_now - step.started_at).total_seconds() / 3600.0)
        return max(0.0, step.expected_duration_hours - elapsed_hours)

    return step.expected_duration_hours


def _compute_critical_path(
    steps: Sequence[Step],
    now: datetime,
) -> tuple[float, list[str]]:
    """Compute critical-path duration (hours) and step_id sequence from `depends_on`."""
    utc_now = ensure_utc_datetime(now, "now")
    if not steps:
        return 0.0, []

    by_id: dict[str, Step] = {}
    for step in steps:
        if step.step_id in by_id:
            raise ValueError(f"Duplicate step_id in steps: {step.step_id}")
        by_id[step.step_id] = step

    for step in steps:
        for dep_id in step.depends_on:
            if dep_id not in by_id:
                raise ValueError(
                    f"Step '{step.step_id}' depends on unknown step_id '{dep_id}'"
                )

    visit_state: dict[str, int] = {}
    memo: dict[str, tuple[float, list[str]]] = {}

    def dfs(step_id: str) -> tuple[float, list[str]]:
        state = visit_state.get(step_id, 0)
        if state == 1:
            raise ValueError(f"Dependency cycle detected involving step '{step_id}'")
        if state == 2:
            return memo[step_id]

        visit_state[step_id] = 1
        step = by_id[step_id]

        best_dep_hours = 0.0
        best_dep_path: list[str] = []
        for dep_id in step.depends_on:
            dep_hours, dep_path = dfs(dep_id)
            if dep_hours > best_dep_hours or not best_dep_path:
                best_dep_hours = dep_hours
                best_dep_path = dep_path

        total_hours = best_dep_hours + step_remaining_hours(step, utc_now)
        result = (total_hours, [*best_dep_path, step_id])
        visit_state[step_id] = 2
        memo[step_id] = result
        return result

    best_total = -1.0
    best_path: list[str] = []
    for step in steps:
        total_hours, path = dfs(step.step_id)
        if total_hours > best_total:
            best_total = total_hours
            best_path = path

    return max(0.0, best_total), best_path


def critical_path(steps: Sequence[Step], now: datetime) -> list[str]:
    """Return the critical-path sequence of step_ids determined from `depends_on`."""
    _, path = _compute_critical_path(steps, now)
    return path


def critical_path_hours(steps: Sequence[Step], now: datetime) -> float:
    """Return total remaining critical-path hours across `steps` at `now`."""
    hours, _ = _compute_critical_path(steps, now)
    return hours


def projected_finish(steps: Sequence[Step], now: datetime) -> datetime:
    """Return projected UTC completion timestamp from `now` along the critical path."""
    utc_now = ensure_utc_datetime(now, "now")
    remaining_hours = critical_path_hours(steps, utc_now)
    return utc_now + timedelta(hours=remaining_hours)
