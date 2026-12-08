"""HL7 v2 ORU^R01 Lab Information System (LIS) adapter."""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence
from datetime import datetime, timedelta, timezone

from organ_timing.adapters.base import Adapter
from organ_timing.models import Event

_HL7_OBR_TO_EVENT_TYPE: dict[str, str] = {
    "CROSSMATCH_STARTED": "crossmatch_started",
    "CROSSMATCH_FINAL": "crossmatch_completed",
}

_HL7_TS_RE = re.compile(
    r"^(?P<year>\d{4})(?P<month>\d{2})(?P<day>\d{2})"
    r"(?P<hour>\d{2})(?P<minute>\d{2})(?P<second>\d{2})"
    r"(?P<tz>Z|[+-]\d{4})$"
)


def _parse_hl7_timestamp(raw_ts: str, field_name: str) -> datetime:
    match = _HL7_TS_RE.match(raw_ts.strip())
    if not match:
        raise ValueError(
            f"Malformed or timezone-less HL7 timestamp in {field_name}: {raw_ts!r}"
        )

    tz_raw = match.group("tz")
    if tz_raw == "Z":
        tz = timezone.utc
    else:
        sign = 1 if tz_raw[0] == "+" else -1
        hours = int(tz_raw[1:3])
        minutes = int(tz_raw[3:5])
        if hours > 23 or minutes > 59:
            raise ValueError(f"Invalid timezone offset in {field_name}: {raw_ts!r}")
        tz = timezone(sign * timedelta(hours=hours, minutes=minutes))

    dt = datetime(
        year=int(match.group("year")),
        month=int(match.group("month")),
        day=int(match.group("day")),
        hour=int(match.group("hour")),
        minute=int(match.group("minute")),
        second=int(match.group("second")),
        tzinfo=tz,
    )
    return dt.astimezone(timezone.utc)


def parse_hl7_oru(message: str) -> Event:
    """Parse an HL7 v2 ORU^R01 string into a normalized Event or raise ValueError."""
    if not isinstance(message, str) or not message.strip():
        raise ValueError("HL7 message must be a non-empty string")

    raw_lines = [line.strip() for line in re.split(r"\r\n|\r|\n", message) if line.strip()]
    if not raw_lines:
        raise ValueError("HL7 message contains no segments")

    segments: dict[str, list[list[str]]] = {}
    for line in raw_lines:
        fields = line.split("|")
        seg_name = fields[0]
        if not seg_name:
            raise ValueError(f"Malformed HL7 segment: {line!r}")
        segments.setdefault(seg_name, []).append(fields)

    if raw_lines[0].split("|")[0] != "MSH":
        raise ValueError("HL7 message must start with an MSH segment")

    for required in ("MSH", "PID", "OBR", "OBX"):
        if required not in segments:
            raise ValueError(f"HL7 ORU^R01 message missing required {required} segment")

    msh = segments["MSH"][0]
    if len(msh) < 10:
        raise ValueError("Malformed MSH segment: expected at least 10 fields")

    msg_type = msh[8].strip()
    if not msg_type.startswith("ORU^R01"):
        raise ValueError(f"Unsupported HL7 message type {msg_type!r}; expected ORU^R01")

    msg_control_id = msh[9].strip()
    if not msg_control_id:
        raise ValueError("MSH-10 message control ID is required")

    pid = segments["PID"][0]
    if len(pid) < 4:
        raise ValueError("Malformed PID segment: missing PID-3 identifier")
    organ_id = pid[3].split("^")[0].strip()
    if not organ_id:
        raise ValueError("PID-3 organ identifier must not be empty")

    obr = segments["OBR"][0]
    if len(obr) < 8:
        raise ValueError("Malformed OBR segment: expected at least 8 fields")
    obr_identifier = obr[4].split("^")[0].strip()
    mapped_event_type = _HL7_OBR_TO_EVENT_TYPE.get(obr_identifier)
    if mapped_event_type is None:
        raise ValueError(
            f"Unsupported OBR-4 result identifier {obr_identifier!r}; "
            f"expected one of {sorted(_HL7_OBR_TO_EVENT_TYPE)}"
        )

    obs_ts_raw = obr[7].strip() or msh[6].strip()
    if not obs_ts_raw:
        raise ValueError("HL7 message missing observation timestamp in OBR-7 / MSH-7")
    occurred_at = _parse_hl7_timestamp(obs_ts_raw, "OBR-7/MSH-7")

    obx = segments["OBX"][0]
    if len(obx) < 6 or not obx[3].strip() or not obx[5].strip():
        raise ValueError("Malformed OBX segment: OBX-3 identifier and OBX-5 value are required")

    return Event(
        event_id=f"HL7-{msg_control_id}",
        organ_id=organ_id,
        source="lab_analyser",
        source_event_type=mapped_event_type,
        occurred_at=occurred_at,
        payload={
            "hl7_message_type": msg_type,
            "obr_identifier": obr_identifier,
            "obx_identifier": obx[3].strip(),
            "obx_value": obx[5].strip(),
        },
    )


class HL7LISAdapter(Adapter):
    """Adapter that parses buffered HL7 v2 ORU^R01 lab messages into Events."""

    def __init__(self, messages: Sequence[str] | str) -> None:
        if isinstance(messages, str):
            self._messages = [messages]
        else:
            self._messages = list(messages)

    def poll(self) -> Iterable[Event]:
        return [parse_hl7_oru(msg) for msg in self._messages]
