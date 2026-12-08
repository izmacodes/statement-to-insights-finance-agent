"""Journey state machine with passive step inference, conflicts, and human confirmation."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Sequence

from organ_timing.mapping import MappingResult, StepAction, map_event
from organ_timing.models import (
    Event,
    Organ,
    Step,
    StepStatus,
    build_default_steps,
    ensure_utc_datetime,
)

TOLERANCE_HOURS: float = 0.25


@dataclass(frozen=True)
class ConfirmationRecord:
    """Audit record of a human resolving a conflicted or blocked step."""

    step_id: str
    chosen_time: datetime
    confirmed_by: str


@dataclass
class Journey:
    """Tracks one organ's transplant steps from an append-only stream of machine events."""

    organ: Organ
    steps: list[Step] = field(default_factory=build_default_steps)
    applied_events: list[Event] = field(default_factory=list)
    unmapped_events: list[Event] = field(default_factory=list)
    source_completions: dict[str, dict[str, datetime]] = field(default_factory=dict)
    out_of_order_completions: dict[str, list[tuple[str, datetime]]] = field(default_factory=dict)
    blocked_by_dependency: dict[str, list[str]] = field(default_factory=dict)
    confirmations: list[ConfirmationRecord] = field(default_factory=list)
    evaluation_time: datetime | None = None
    _human_confirmed_steps: set[str] = field(default_factory=set, repr=False)

    def __post_init__(self) -> None:
        if self.evaluation_time is not None:
            self.evaluation_time = ensure_utc_datetime(self.evaluation_time, "evaluation_time")

    def get_step(self, step_id: str) -> Step:
        """Return the step with `step_id` or raise KeyError."""
        for step in self.steps:
            if step.step_id == step_id:
                return step
        raise KeyError(f"Unknown step_id: {step_id}")

    def apply(self, event: Event) -> MappingResult:
        """Apply one incoming Event using passive inference and conflict detection."""
        result = map_event(event)
        if not result.mapped or result.step_id is None or result.action is None:
            self.unmapped_events.append(event)
            return result

        self.applied_events.append(event)
        step = self.get_step(result.step_id)

        if result.action == StepAction.START:
            if step.status == StepStatus.PENDING:
                step.status = StepStatus.IN_PROGRESS
            if step.started_at is None:
                step.started_at = event.occurred_at
            return result

        # StepAction.COMPLETE
        incomplete_deps = [
            dep_id
            for dep_id in step.depends_on
            if self.get_step(dep_id).status != StepStatus.COMPLETED
        ]
        if incomplete_deps:
            self.out_of_order_completions.setdefault(step.step_id, []).append(
                (event.source, event.occurred_at)
            )
            self.blocked_by_dependency[step.step_id] = incomplete_deps
            return result

        self.blocked_by_dependency.pop(step.step_id, None)

        if step.step_id in self._human_confirmed_steps or step.status == StepStatus.CONFLICT:
            self.source_completions.setdefault(step.step_id, {})[event.source] = event.occurred_at
            return result

        reports = self.source_completions.setdefault(step.step_id, {})
        reports[event.source] = event.occurred_at

        times = list(reports.values())
        if len(times) == 1:
            step.status = StepStatus.COMPLETED
            step.completed_at = times[0]
        else:
            earliest = min(times)
            latest = max(times)
            gap_hours = (latest - earliest).total_seconds() / 3600.0
            if gap_hours > TOLERANCE_HOURS:
                step.status = StepStatus.CONFLICT
                step.completed_at = None
            else:
                step.status = StepStatus.COMPLETED
                step.completed_at = earliest

        return result

    def apply_all(self, events: Sequence[Event]) -> list[MappingResult]:
        """Apply a sequence of events in order."""
        return [self.apply(event) for event in events]

    def human_confirm(
        self,
        step_id: str,
        chosen_time: datetime,
        confirmed_by: str,
    ) -> ConfirmationRecord:
        """Explicitly resolve a conflict (or confirm completion) with human attribution."""
        if not confirmed_by or not confirmed_by.strip():
            raise ValueError("confirmed_by must be a non-empty string")
        utc_chosen = ensure_utc_datetime(chosen_time, "chosen_time")
        step = self.get_step(step_id)

        incomplete_deps = [
            dep_id
            for dep_id in step.depends_on
            if self.get_step(dep_id).status != StepStatus.COMPLETED
        ]
        if incomplete_deps:
            raise ValueError(
                f"Cannot confirm '{step_id}' while dependencies are incomplete: {incomplete_deps}"
            )

        record = ConfirmationRecord(
            step_id=step_id,
            chosen_time=utc_chosen,
            confirmed_by=confirmed_by.strip(),
        )
        self.confirmations.append(record)
        self._human_confirmed_steps.add(step_id)
        self.blocked_by_dependency.pop(step_id, None)
        step.status = StepStatus.COMPLETED
        step.completed_at = utc_chosen
        return record

    def current_time(self) -> datetime:
        """Return explicit evaluation_time, or latest applied event time, or procurement_time."""
        if self.evaluation_time is not None:
            return self.evaluation_time
        if self.applied_events:
            return max(event.occurred_at for event in self.applied_events)
        return self.organ.procurement_time
