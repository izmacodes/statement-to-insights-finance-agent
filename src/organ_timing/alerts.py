"""Alert rules evaluating downstream impact, overruns, conflicts, and low time."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from enum import Enum

from organ_timing.journey import TOLERANCE_HOURS, Journey
from organ_timing.models import Step, StepStatus, ensure_utc_datetime
from organ_timing.timing import critical_path, projected_finish, time_remaining


class AlertSeverity(str, Enum):
    """Severity levels for decision-support alerts."""

    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"


@dataclass(frozen=True)
class Alert:
    """Plain-language decision-support alert with quantitative details."""

    rule_id: str
    severity: AlertSeverity
    message: str
    affected_steps: list[str]


def _transitive_dependents(steps: list[Step]) -> dict[str, list[str]]:
    """Compute ordered transitive downstream steps blocked by each step from `depends_on`."""
    order = [step.step_id for step in steps]
    direct: dict[str, set[str]] = {step_id: set() for step_id in order}
    for step in steps:
        for dep_id in step.depends_on:
            if dep_id in direct:
                direct[dep_id].add(step.step_id)

    transitive: dict[str, list[str]] = {}
    for step_id in order:
        visited: set[str] = set()
        stack = list(direct[step_id])
        while stack:
            nxt = stack.pop()
            if nxt not in visited:
                visited.add(nxt)
                stack.extend(direct[nxt])
        transitive[step_id] = [sid for sid in order if sid in visited]
    return transitive


def evaluate_alerts(journey: Journey, now: datetime) -> list[Alert]:
    """Evaluate all alert rules against `journey` at explicit UTC timestamp `now`."""
    utc_now = ensure_utc_datetime(now, "now")
    alerts: list[Alert] = []

    steps = journey.steps
    organ = journey.organ
    all_completed = all(step.status == StepStatus.COMPLETED for step in steps)
    remaining_hours = time_remaining(organ, utc_now)
    proj_finish_dt = projected_finish(steps, utc_now)
    proj_hours_total = (proj_finish_dt - organ.procurement_time).total_seconds() / 3600.0
    hard_limit = organ.hard_limit_hours
    downstream_map = _transitive_dependents(steps)
    crit_path_steps = critical_path(steps, utc_now)

    # Out-of-order completion dependency blocks (from Part A).
    for step_id, missing_deps in journey.blocked_by_dependency.items():
        stored_count = len(journey.out_of_order_completions.get(step_id, []))
        alerts.append(
            Alert(
                rule_id="BLOCKED_BY_DEPENDENCY",
                severity=AlertSeverity.WARNING,
                message=(
                    f"{step_id} received {stored_count} completion event(s) while "
                    f"prerequisite step(s) {', '.join(missing_deps)} remain incomplete."
                ),
                affected_steps=[step_id, *missing_deps],
            )
        )

    # R1 DOWNSTREAM_IMPACT & R2 OVERRUN & R3 CONFLICT.
    for step in steps:
        over_hours: float | None = None
        elapsed_hours: float | None = None
        if step.status == StepStatus.IN_PROGRESS and step.started_at is not None:
            elapsed_hours = max(0.0, (utc_now - step.started_at).total_seconds() / 3600.0)
            if elapsed_hours > step.expected_duration_hours:
                over_hours = elapsed_hours - step.expected_duration_hours

        is_at_risk = (
            over_hours is not None
            or step.status == StepStatus.CONFLICT
            or step.step_id in journey.blocked_by_dependency
        )
        downstream = downstream_map.get(step.step_id, [])

        # R1 DOWNSTREAM_IMPACT
        if is_at_risk and downstream:
            r1_severity = (
                AlertSeverity.CRITICAL
                if proj_finish_dt > organ.hard_deadline
                else AlertSeverity.WARNING
            )
            if over_hours is not None:
                cause = f"{step.step_id} is {over_hours:.1f}h over expected"
            elif step.status == StepStatus.CONFLICT:
                cause = f"{step.step_id} has a source conflict (tolerance {TOLERANCE_HOURS:.2f}h)"
            else:
                cause = f"{step.step_id} is blocked by incomplete dependencies"
            alerts.append(
                Alert(
                    rule_id="R1_DOWNSTREAM_IMPACT",
                    severity=r1_severity,
                    message=(
                        f"{cause}; this delays {' and '.join(downstream)}; "
                        f"projected finish {proj_hours_total:.1f}h vs hard limit {hard_limit:.1f}h."
                    ),
                    affected_steps=[step.step_id, *downstream],
                )
            )

        # R2 OVERRUN
        if over_hours is not None and elapsed_hours is not None:
            alerts.append(
                Alert(
                    rule_id="R2_OVERRUN",
                    severity=AlertSeverity.WARNING,
                    message=(
                        f"{step.step_id} is {over_hours:.2f}h over expected "
                        f"({elapsed_hours:.2f}h elapsed vs {step.expected_duration_hours:.2f}h expected)."
                    ),
                    affected_steps=[step.step_id],
                )
            )

        # R3 CONFLICT
        if step.status == StepStatus.CONFLICT:
            reports = journey.source_completions.get(step.step_id, {})
            ordered_reports = sorted(reports.items(), key=lambda item: (item[1], item[0]))
            if len(ordered_reports) >= 2:
                earliest_src, earliest_dt = ordered_reports[0]
                latest_src, latest_dt = ordered_reports[-1]
                gap_hours = (latest_dt - earliest_dt).total_seconds() / 3600.0
                sources_desc = f"{earliest_src} and {latest_src}"
            else:
                gap_hours = 0.0
                sources_desc = "multiple sources"

            alerts.append(
                Alert(
                    rule_id="R3_CONFLICT",
                    severity=AlertSeverity.WARNING,
                    message=(
                        f"{step.step_id} has conflicting completion times from {sources_desc} "
                        f"(gap {gap_hours:.2f}h > {TOLERANCE_HOURS:.2f}h tolerance); "
                        f"a human must confirm."
                    ),
                    affected_steps=[step.step_id],
                )
            )

    # R4 LOW_TIME
    if not all_completed and remaining_hours < 1.0:
        incomplete_steps = [s.step_id for s in steps if s.status != StepStatus.COMPLETED]
        r4_severity = (
            AlertSeverity.CRITICAL if remaining_hours < 0.0 else AlertSeverity.WARNING
        )
        if remaining_hours < 0.0:
            msg = (
                f"Organ {organ.organ_id} has {remaining_hours:.2f}h remaining "
                f"({abs(remaining_hours):.2f}h past the {hard_limit:.1f}h hard limit)."
            )
        else:
            msg = (
                f"Organ {organ.organ_id} has {remaining_hours:.2f}h remaining "
                f"before the {hard_limit:.1f}h hard limit."
            )
        alerts.append(
            Alert(
                rule_id="R4_LOW_TIME",
                severity=r4_severity,
                message=msg,
                affected_steps=incomplete_steps,
            )
        )

    # Separate PROJECTED_BREACH alert so each message has one cause.
    if not all_completed and proj_finish_dt > organ.hard_deadline:
        breach_hours = (proj_finish_dt - organ.hard_deadline).total_seconds() / 3600.0
        alerts.append(
            Alert(
                rule_id="PROJECTED_BREACH",
                severity=AlertSeverity.CRITICAL,
                message=(
                    f"Projected finish {proj_hours_total:.1f}h exceeds hard limit "
                    f"{hard_limit:.1f}h by {breach_hours:.1f}h."
                ),
                affected_steps=crit_path_steps,
            )
        )

    return alerts
