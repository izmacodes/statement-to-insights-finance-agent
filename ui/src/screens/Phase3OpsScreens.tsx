import React, { useState } from "react";
import { motion } from "framer-motion";

interface Props {
  section: "alerts" | "confirmations" | "unmapped" | "audit" | "integrations";
  user: any;
  alerts: any[];
  confirmations: any[];
  unmappedEvents: any[];
  auditLog: any[];
  integrationSpec: any;
  onUpdateAlert: (alertId: string, status: string) => Promise<void>;
  onResolveConfirmation: (id: string, acceptedLabel: string, reason: string) => Promise<void>;
  onReviewUnmapped: (id: string, reviewStatus: string, stepId?: string | null, notes?: string) => Promise<void>;
  onToast?: (msg: string, kind?: "success" | "error") => void;
}

export const Phase3OpsScreens: React.FC<Props> = ({
  section,
  user,
  alerts,
  confirmations,
  unmappedEvents,
  auditLog,
  integrationSpec,
  onUpdateAlert,
  onResolveConfirmation,
  onReviewUnmapped,
  onToast,
}) => {
  const canAckAlert = user?.role === "coordinator" || user?.role === "clinical_staff" || user?.role === "reviewer";
  const canResolveQueue = user?.role === "coordinator" || user?.role === "reviewer";
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const setReasonFor = (id: string, val: string) => setReasons((prev) => ({ ...prev, [id]: val }));

  if (section === "alerts") {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        <h2 style={{ margin: 0, fontSize: "20px", color: "#0f172a" }}>Operational Alerts & Notifications</h2>
        {alerts.length === 0 ? (
          <div className="vf-surface" style={{ padding: "28px", color: "#475569" }}>No alerts recorded yet.</div>
        ) : (
          alerts.map((a: any) => (
            <div key={a.alert_id} className="vf-surface" style={{ padding: "16px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
              <div>
                <div style={{ fontWeight: 700, color: "#0f172a" }}>{a.title || a.alert_type}</div>
                <div style={{ fontSize: "13px", color: "#475569", marginTop: "4px" }}>{a.message}</div>
                <div style={{ fontSize: "12px", color: "#64748b", marginTop: "4px" }}>
                  Case: <strong>{a.case_id}</strong> · Severity: <strong>{a.severity}</strong> · Status: <strong>{a.status}</strong>
                </div>
              </div>
              {a.status === "open" && canAckAlert && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await onUpdateAlert(a.alert_id, "acknowledged");
                      onToast?.("Alert acknowledged.", "success");
                    } catch (err: any) {
                      onToast?.(err?.message || "Failed to update alert.", "error");
                    }
                  }}
                  className="vf-btn-teal"
                  style={{ padding: "8px 14px", fontSize: "12.5px" }}
                >
                  Acknowledge Alert
                </button>
              )}
            </div>
          ))
        )}
      </motion.div>
    );
  }

  if (section === "confirmations") {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        <h2 style={{ margin: 0, fontSize: "20px", color: "#0f172a" }}>Conflict Detection, Verification & Resolution</h2>
        {confirmations.length === 0 ? (
          <div className="vf-surface" style={{ padding: "28px", color: "#475569" }}>No conflict verification items in queue.</div>
        ) : (
          confirmations.map((c: any) => {
            const id = c.confirmation_id;
            const rVal = reasons[id] || "";
            return (
              <div key={id} className="vf-surface" style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ fontWeight: 700, color: "#0f172a" }}>
                  {c.reason || "Timestamp / Telemetry Discrepancy"} · Case {c.case_id}
                </div>
                <div style={{ fontSize: "12.5px", color: "#475569" }}>
                  Status: <strong>{c.status}</strong> · Step: <strong>{c.step_id || "—"}</strong>
                </div>
                {c.status === "pending" && (
                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                    <input
                      value={rVal}
                      onChange={(e) => setReasonFor(id, e.target.value)}
                      placeholder="Required human review reason..."
                      style={{ flex: "1 1 240px", padding: "8px 12px", borderRadius: "9px", border: "1px solid #cbd5e1" }}
                    />
                    <button
                      type="button"
                      disabled={!canResolveQueue || !rVal.trim()}
                      onClick={async () => {
                        try {
                          await onResolveConfirmation(id, "verified_clinical_record", rVal.trim());
                          onToast?.("Conflict resolution recorded in audit log.", "success");
                        } catch (err: any) {
                          onToast?.(err?.message || "Resolution denied or failed.", "error");
                        }
                      }}
                      className="vf-btn-teal"
                      style={{ padding: "8px 14px", fontSize: "12.5px", opacity: canResolveQueue ? 1 : 0.5 }}
                    >
                      Verify & Resolve
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </motion.div>
    );
  }

  if (section === "unmapped") {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        <h2 style={{ margin: 0, fontSize: "20px", color: "#0f172a" }}>Unmapped Event Triage</h2>
        {unmappedEvents.length === 0 ? (
          <div className="vf-surface" style={{ padding: "28px", color: "#475569" }}>No unmapped events awaiting triage.</div>
        ) : (
          unmappedEvents.map((u: any) => (
            <div key={u.unmapped_id} className="vf-surface" style={{ padding: "16px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
              <div>
                <div style={{ fontWeight: 700, color: "#0f172a" }}>
                  {u.source} · {u.source_event_type}
                </div>
                <div style={{ fontSize: "12.5px", color: "#475569", marginTop: "4px" }}>
                  Case: <strong>{u.case_id || "Unassigned"}</strong> · Status: <strong>{u.review_status}</strong>
                </div>
              </div>
              {u.review_status === "pending" && canResolveQueue && (
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await onReviewUnmapped(u.unmapped_id, "mapped", "transport", "Mapped to transport stage");
                        onToast?.("Unmapped event mapped to workflow stage.", "success");
                      } catch (err: any) {
                        onToast?.(err?.message || "Triage failed.", "error");
                      }
                    }}
                    className="vf-btn-teal"
                    style={{ padding: "8px 13px", fontSize: "12.5px" }}
                  >
                    Map to Transport
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await onReviewUnmapped(u.unmapped_id, "ignored", null, "Marked non-operational");
                        onToast?.("Unmapped event marked as ignored.", "success");
                      } catch (err: any) {
                        onToast?.(err?.message || "Triage failed.", "error");
                      }
                    }}
                    style={{ padding: "8px 13px", borderRadius: "10px", border: "1px solid #cbd5e1", background: "#fff", cursor: "pointer" }}
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </motion.div>
    );
  }

  if (section === "integrations") {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="vf-surface" style={{ padding: "22px" }}>
        <h2 style={{ margin: "0 0 10px 0", fontSize: "20px", color: "#0f172a" }}>Feed Connections & Integration Contract</h2>
        <p style={{ fontSize: "13.5px", color: "#475569", marginTop: 0 }}>
          Decision-support telemetry only. External LIS, operating theatre, and courier feeds normalize into workflow events without overriding clinical authority.
        </p>
        <pre style={{ background: "#f8fafc", padding: "14px", borderRadius: "12px", border: "1px solid #e2e8f0", overflowX: "auto", fontSize: "12px" }}>
          {JSON.stringify(integrationSpec || { status: "active_contract", boundary: "decision_support_only" }, null, 2)}
        </pre>
      </motion.div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <h2 style={{ margin: 0, fontSize: "20px", color: "#0f172a" }}>Operational Audit History</h2>
      {auditLog.length === 0 ? (
        <div className="vf-surface" style={{ padding: "28px", color: "#475569" }}>No audit entries recorded yet.</div>
      ) : (
        <div className="vf-surface" style={{ padding: "12px 18px", overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#475569" }}>
                <th style={{ padding: "10px 8px" }}>Time (UTC)</th>
                <th style={{ padding: "10px 8px" }}>Actor</th>
                <th style={{ padding: "10px 8px" }}>Role</th>
                <th style={{ padding: "10px 8px" }}>Action</th>
                <th style={{ padding: "10px 8px" }}>Target</th>
              </tr>
            </thead>
            <tbody>
              {auditLog.map((entry: any, i: number) => (
                <tr key={entry.audit_id || i} style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <td style={{ padding: "10px 8px", color: "#64748b", whiteSpace: "nowrap" }}>{entry.created_at_utc || entry.timestamp_utc || "—"}</td>
                  <td style={{ padding: "10px 8px", fontWeight: 600 }}>{entry.actor_username || entry.actor || "—"}</td>
                  <td style={{ padding: "10px 8px" }}>{entry.actor_role || entry.role || "—"}</td>
                  <td style={{ padding: "10px 8px", color: "#0f766e", fontWeight: 600 }}>{entry.action || "—"}</td>
                  <td style={{ padding: "10px 8px" }}>{entry.target_id || entry.case_id || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </motion.div>
  );
};

export default Phase3OpsScreens;

export const Phase3AlertCentre: React.FC<Omit<Props, "section">> = (props) => (
  <Phase3OpsScreens {...props} section="alerts" />
);

export const Phase3ConfirmationCentre: React.FC<Omit<Props, "section">> = (props) => (
  <Phase3OpsScreens {...props} section="confirmations" />
);

export const Phase3UnmappedQueue: React.FC<Omit<Props, "section">> = (props) => (
  <Phase3OpsScreens {...props} section="unmapped" />
);

export const Phase3AuditView: React.FC<Omit<Props, "section">> = (props) => (
  <Phase3OpsScreens {...props} section="audit" />
);

export const Phase3ConnectionsView: React.FC<Omit<Props, "section">> = (props) => (
  <Phase3OpsScreens {...props} section="integrations" />
);

export const Phase3TimelineView: React.FC<{ cases?: any[]; auditLog?: any[]; onSelectCase?: (caseId: string) => void }> = ({
  cases = [],
  auditLog = [],
  onSelectCase,
}) => (
  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
    <h2 style={{ margin: 0, fontSize: "20px", color: "#0f172a" }}>Live Event & Stage Timeline</h2>
    {cases.length === 0 && auditLog.length === 0 ? (
      <div className="vf-surface" style={{ padding: "28px", color: "#475569" }}>
        No workflow events recorded yet.
      </div>
    ) : (
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {cases.map((c: any) => (
          <div
            key={c.case_id}
            onClick={() => onSelectCase?.(c.case_id)}
            className="vf-surface"
            style={{ padding: "16px 20px", cursor: onSelectCase ? "pointer" : "default", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}
          >
            <div>
              <div style={{ fontWeight: 700, color: "#0f172a" }}>
                {c.case_id} · {c.organ_id} ({String(c.organ_type || "").toUpperCase()})
              </div>
              <div style={{ fontSize: "12.5px", color: "#475569", marginTop: "4px" }}>
                Completed: {(c.timing?.completed_steps || []).length} · Active: {(c.timing?.active_steps || []).length} · Delayed: {(c.timing?.delayed_steps || []).length}
              </div>
            </div>
            <span style={{ fontSize: "12.5px", fontWeight: 600, color: "#0f766e" }}>Inspect Case →</span>
          </div>
        ))}
      </div>
    )}
  </motion.div>
);
