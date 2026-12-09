import React, { useState } from "react";
import { motion } from "framer-motion";

interface Props {
  caseBundle: any;
  user: any;
  onBack: () => void;
  onIngestEvent: (payload: {
    event_id: string;
    case_id: string;
    organ_id: string;
    source: string;
    source_event_type: string;
    payload: Record<string, unknown>;
    is_simulated: boolean;
  }) => Promise<void>;
  onUpdateConnection: (caseId: string, mode: string, errorText?: string | null) => Promise<void>;
  onToast?: (msg: string, kind?: "success" | "error") => void;
}

export const CaseMonitorView: React.FC<Props> = ({
  caseBundle,
  user,
  onBack,
  onIngestEvent,
  onUpdateConnection,
  onToast,
}) => {
  const caseData = caseBundle?.case || caseBundle || {};
  const timing = caseBundle?.timing || caseData.timing || {};
  const steps: any[] = caseBundle?.steps || caseData.steps || [];
  const canMutate = user?.role === "coordinator" || user?.role === "clinical_staff";

  const [source, setSource] = useState("lab_analyser");
  const [eventType, setEventType] = useState("crossmatch_completed");
  const [notes, setNotes] = useState("Verified in workflow telemetry");
  const [submittingEvent, setSubmittingEvent] = useState(false);

  const [connMode, setConnMode] = useState(caseData.connection_mode || "simulated");
  const [connErr, setConnErr] = useState(caseData.connection_error || "");
  const [savingConn, setSavingConn] = useState(false);

  const handleEventSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canMutate) {
      onToast?.("Read-only reviewers cannot ingest new telemetry events.", "error");
      return;
    }
    setSubmittingEvent(true);
    try {
      await onIngestEvent({
        event_id: `EV-${caseData.case_id}-${Date.now()}`,
        case_id: caseData.case_id,
        organ_id: caseData.organ_id,
        source,
        source_event_type: eventType,
        payload: { notes, actor: user?.username },
        is_simulated: connMode !== "live",
      });
      onToast?.("Event ingested and timing projection recalculated.", "success");
    } catch (err: any) {
      onToast?.(err?.message || "Event ingestion failed.", "error");
    } finally {
      setSubmittingEvent(false);
    }
  };

  const handleConnSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canMutate) {
      onToast?.("Read-only reviewers cannot update feed connections.", "error");
      return;
    }
    setSavingConn(true);
    try {
      await onUpdateConnection(caseData.case_id, connMode, connMode === "unavailable" ? connErr : null);
      onToast?.(`Connection updated to ${connMode}.`, "success");
    } catch (err: any) {
      onToast?.(err?.message || "Failed to update connection.", "error");
    } finally {
      setSavingConn(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      style={{ display: "flex", flexDirection: "column", gap: "20px" }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            padding: "8px 14px",
            borderRadius: "10px",
            border: "1px solid #cbd5e1",
            background: "#ffffff",
            color: "#0f172a",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          ← Back to Operations Dashboard
        </button>
        <div style={{ fontSize: "12.5px", color: "#475569" }}>
          Case: <strong style={{ color: "#0f172a" }}>{caseData.case_id}</strong> · Organ: <strong>{caseData.organ_id}</strong>
        </div>
      </div>

      {/* Timing Summary Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "14px" }}>
        <div className="vf-surface" style={{ padding: "16px" }}>
          <div style={{ fontSize: "12px", color: "#64748b" }}>Elapsed Since Procurement</div>
          <div style={{ fontSize: "24px", fontWeight: 750, color: "#0f172a", marginTop: "4px" }}>
            {timing.elapsed_hours ?? "—"} hrs
          </div>
        </div>
        <div className="vf-surface" style={{ padding: "16px" }}>
          <div style={{ fontSize: "12px", color: "#64748b" }}>Soft / Hard Viability Limits</div>
          <div style={{ fontSize: "24px", fontWeight: 750, color: "#0f766e", marginTop: "4px" }}>
            {timing.soft_limit_hours ?? "—"}h / {timing.hard_limit_hours ?? "—"}h
          </div>
        </div>
        <div className="vf-surface" style={{ padding: "16px" }}>
          <div style={{ fontSize: "12px", color: "#64748b" }}>Remaining to Hard Limit</div>
          <div style={{ fontSize: "24px", fontWeight: 750, color: "#0f172a", marginTop: "4px" }}>
            {typeof timing.remaining_to_hard_seconds === "number"
              ? `${(timing.remaining_to_hard_seconds / 3600).toFixed(1)} hrs`
              : "—"}
          </div>
        </div>
        <div className="vf-surface" style={{ padding: "16px" }}>
          <div style={{ fontSize: "12px", color: "#64748b" }}>Projected Surgery Completion</div>
          <div style={{ fontSize: "14px", fontWeight: 700, color: "#0f172a", marginTop: "8px" }}>
            {timing.projected_completion_utc || "—"}
          </div>
        </div>
      </div>

      {/* 5-Stage Workflow Progress */}
      <div className="vf-surface" style={{ padding: "20px" }}>
        <h3 style={{ margin: "0 0 14px 0", fontSize: "16px", color: "#0f172a" }}>5-Stage Transplant Workflow</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "12px" }}>
          {steps.map((s: any, idx: number) => (
            <div
              key={s.step_id || idx}
              style={{
                padding: "13px",
                borderRadius: "12px",
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
              }}
            >
              <div style={{ fontSize: "11px", color: "#0f766e", fontWeight: 700 }}>STAGE {idx + 1}</div>
              <div style={{ fontSize: "13.5px", fontWeight: 700, color: "#0f172a", marginTop: "2px" }}>
                {s.step_name || s.step_id}
              </div>
              <div style={{ fontSize: "12px", color: "#475569", marginTop: "6px" }}>
                Status: <strong>{s.status || "pending"}</strong>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Event Ingestion & Feed Connection Controls */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "18px" }}>
        <form onSubmit={handleEventSubmit} className="vf-surface" style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "12px" }}>
          <h3 style={{ margin: 0, fontSize: "16px", color: "#0f172a" }}>Ingest Workflow Telemetry Event</h3>
          <select value={source} onChange={(e) => setSource(e.target.value)} style={{ padding: "9px 12px", borderRadius: "9px", border: "1px solid #cbd5e1" }}>
            <option value="lab_analyser">Lab Analyser (LIS)</option>
            <option value="theatre_schedule">Operating Theatre</option>
            <option value="courier_gps">Transport Courier GPS</option>
            <option value="hospital_intake">Hospital Intake Desk</option>
          </select>
          <input value={eventType} onChange={(e) => setEventType(e.target.value)} placeholder="Event type (e.g. crossmatch_completed)" style={{ padding: "9px 12px", borderRadius: "9px", border: "1px solid #cbd5e1" }} />
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Telemetry note" style={{ padding: "9px 12px", borderRadius: "9px", border: "1px solid #cbd5e1" }} />
          <button type="submit" disabled={!canMutate || submittingEvent} className="vf-btn-teal" style={{ padding: "10px 14px", opacity: canMutate ? 1 : 0.5 }}>
            {submittingEvent ? "Recording..." : "Submit Telemetry Event"}
          </button>
        </form>

        <form onSubmit={handleConnSave} className="vf-surface" style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "12px" }}>
          <h3 style={{ margin: 0, fontSize: "16px", color: "#0f172a" }}>Feed Connection Status</h3>
          <select value={connMode} onChange={(e) => setConnMode(e.target.value)} style={{ padding: "9px 12px", borderRadius: "9px", border: "1px solid #cbd5e1" }}>
            <option value="simulated">Simulated</option>
            <option value="live">Live Connected</option>
            <option value="unavailable">Unavailable</option>
          </select>
          <input
            value={connErr}
            onChange={(e) => setConnErr(e.target.value)}
            placeholder="Optional connection note or error reason"
            style={{ padding: "9px 12px", borderRadius: "9px", border: "1px solid #cbd5e1" }}
          />
          <button type="submit" disabled={!canMutate || savingConn} className="vf-btn-teal" style={{ padding: "10px 14px", opacity: canMutate ? 1 : 0.5 }}>
            {savingConn ? "Saving..." : "Update Connection State"}
          </button>
        </form>
      </div>
    </motion.div>
  );
};

export default CaseMonitorView;
