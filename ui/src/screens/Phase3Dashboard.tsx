import React, { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

interface Props {
  cases: any[];
  user: any;
  loading?: boolean;
  onSelectCase: (caseId: string) => void;
  onCreateCase: (payload: {
    case_id: string;
    organ_id: string;
    organ_type: string;
    soft_limit_hours: number;
    hard_limit_hours: number;
    connection_mode: string;
  }) => Promise<void>;
  onNavigateTab: (tab: string) => void;
  onToast?: (msg: string, kind?: "success" | "error") => void;
}

export const Phase3Dashboard: React.FC<Props> = ({
  cases,
  user,
  loading = false,
  onSelectCase,
  onCreateCase,
  onNavigateTab,
  onToast,
}) => {
  const [search, setSearch] = useState("");
  const [organFilter, setOrganFilter] = useState("all");
  const [showCreate, setShowCreate] = useState(false);
  const [caseId, setCaseId] = useState("");
  const [organId, setOrganId] = useState("");
  const [organType, setOrganType] = useState("heart");
  const [softLimit, setSoftLimit] = useState("3.0");
  const [hardLimit, setHardLimit] = useState("4.0");
  const [connMode, setConnMode] = useState("simulated");
  const [creating, setCreating] = useState(false);

  const canCreate = user?.role === "coordinator";

  const filtered = useMemo(() => {
    return cases.filter((c) => {
      const matchesOrgan = organFilter === "all" || String(c.organ_type || "").toLowerCase() === organFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        String(c.case_id || "").toLowerCase().includes(q) ||
        String(c.organ_id || "").toLowerCase().includes(q) ||
        String(c.organ_type || "").toLowerCase().includes(q);
      return matchesOrgan && matchesSearch;
    });
  }, [cases, search, organFilter]);

  const metrics = useMemo(() => {
    let overrunCount = 0;
    let openAlerts = 0;
    let pendingConfs = 0;
    for (const c of cases) {
      const t = c.timing || {};
      if (t.soft_limit_exceeded || t.hard_limit_exceeded) overrunCount += 1;
      openAlerts += (c.alerts || []).filter((a: any) => a.status === "open").length;
      pendingConfs += (c.pending_confirmations || []).length;
    }
    return { activeCases: cases.length, overrunCount, openAlerts, pendingConfs };
  }, [cases]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) {
      onToast?.("Only Transplant Coordinators can create new cases.", "error");
      return;
    }
    if (!caseId.trim() || !organId.trim()) {
      onToast?.("Case ID and Organ ID are required.", "error");
      return;
    }
    setCreating(true);
    try {
      await onCreateCase({
        case_id: caseId.trim(),
        organ_id: organId.trim(),
        organ_type: organType,
        soft_limit_hours: Number(softLimit) || 4,
        hard_limit_hours: Number(hardLimit) || 6,
        connection_mode: connMode,
      });
      setCaseId("");
      setOrganId("");
      setShowCreate(false);
      onToast?.("Transplant workflow case created and persisted.", "success");
    } catch (err: any) {
      onToast?.(err?.message || "Failed to create case.", "error");
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="vf-skeleton" style={{ height: "118px" }} />
        ))}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
      {/* KPI Summary Row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "16px" }}>
        {[
          { label: "Active Cases", value: metrics.activeCases, accent: "#0f766e", note: "Tracked across 5 stages" },
          { label: "Viability Threshold Watch", value: metrics.overrunCount, accent: "#b45309", note: "Soft/hard limit variance" },
          { label: "Open Clinical Alerts", value: metrics.openAlerts, accent: "#be123c", note: "Click to inspect queue", tab: "alerts" },
          { label: "Pending Verifications", value: metrics.pendingConfs, accent: "#0f172a", note: "Discrepancy & triage queue", tab: "confirmations" },
        ].map((kpi, idx) => (
          <motion.div
            key={kpi.label}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.05 }}
            onClick={() => kpi.tab && onNavigateTab(kpi.tab)}
            className="vf-surface"
            style={{ padding: "18px 20px", cursor: kpi.tab ? "pointer" : "default" }}
          >
            <div style={{ fontSize: "12px", fontWeight: 600, color: "#475569", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              {kpi.label}
            </div>
            <div style={{ fontSize: "30px", fontWeight: 800, color: kpi.accent, marginTop: "6px" }}>{kpi.value}</div>
            <div style={{ fontSize: "12px", color: "#64748b", marginTop: "4px" }}>{kpi.note}</div>
          </motion.div>
        ))}
      </div>

      {/* Filter & Actions Bar */}
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "16px",
          padding: "16px 20px",
          display: "flex",
          flexWrap: "wrap",
          gap: "12px",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", flex: "1 1 320px" }}>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Case ID, Organ ID, or organ type..."
            style={{
              minWidth: "240px",
              flex: "1 1 240px",
              padding: "10px 14px",
              borderRadius: "10px",
              border: "1px solid #cbd5e1",
              background: "#f8fafc",
              color: "#0f172a",
              fontSize: "13.5px",
            }}
          />
          <select
            value={organFilter}
            onChange={(e) => setOrganFilter(e.target.value)}
            style={{
              padding: "10px 12px",
              borderRadius: "10px",
              border: "1px solid #cbd5e1",
              background: "#ffffff",
              color: "#0f172a",
              fontSize: "13.5px",
            }}
          >
            <option value="all">All Organ Types</option>
            <option value="heart">Heart</option>
            <option value="liver">Liver</option>
            <option value="kidney">Kidney</option>
            <option value="lung">Lung</option>
          </select>
        </div>

        <button
          type="button"
          disabled={!canCreate}
          onClick={() => setShowCreate((v) => !v)}
          className="vf-btn-teal"
          style={{
            padding: "10px 16px",
            fontSize: "13px",
            opacity: canCreate ? 1 : 0.5,
            cursor: canCreate ? "pointer" : "not-allowed",
          }}
        >
          {showCreate ? "Close Case Intake" : "+ New Transplant Case"}
        </button>
      </div>

      {/* Create Case Drawer/Panel */}
      <AnimatePresence>
        {showCreate && canCreate && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={handleCreate}
            style={{
              background: "#ffffff",
              border: "1px solid #99f6e4",
              borderRadius: "16px",
              padding: "20px",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: "14px",
              overflow: "hidden",
            }}
          >
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "5px" }}>Case ID</label>
              <input value={caseId} onChange={(e) => setCaseId(e.target.value)} placeholder="e.g. VF-2026-301" style={{ width: "100%", padding: "9px 12px", borderRadius: "9px", border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "5px" }}>Organ ID</label>
              <input value={organId} onChange={(e) => setOrganId(e.target.value)} placeholder="e.g. ORG-HRT-301" style={{ width: "100%", padding: "9px 12px", borderRadius: "9px", border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "5px" }}>Organ Type</label>
              <select value={organType} onChange={(e) => setOrganType(e.target.value)} style={{ width: "100%", padding: "9px 12px", borderRadius: "9px", border: "1px solid #cbd5e1" }}>
                <option value="heart">Heart</option>
                <option value="liver">Liver</option>
                <option value="kidney">Kidney</option>
                <option value="lung">Lung</option>
              </select>
            </div>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "5px" }}>Soft Limit (hrs)</label>
              <input type="number" step="0.5" value={softLimit} onChange={(e) => setSoftLimit(e.target.value)} style={{ width: "100%", padding: "9px 12px", borderRadius: "9px", border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "5px" }}>Hard Limit (hrs)</label>
              <input type="number" step="0.5" value={hardLimit} onChange={(e) => setHardLimit(e.target.value)} style={{ width: "100%", padding: "9px 12px", borderRadius: "9px", border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "5px" }}>Feed Mode</label>
              <select value={connMode} onChange={(e) => setConnMode(e.target.value)} style={{ width: "100%", padding: "9px 12px", borderRadius: "9px", border: "1px solid #cbd5e1" }}>
                <option value="simulated">Simulated Feed</option>
                <option value="live">Live Connected</option>
                <option value="unavailable">Unavailable</option>
              </select>
            </div>
            <div style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button type="button" onClick={() => setShowCreate(false)} style={{ padding: "9px 14px", borderRadius: "9px", border: "1px solid #cbd5e1", background: "#fff", cursor: "pointer" }}>
                Cancel
              </button>
              <button type="submit" disabled={creating} className="vf-btn-teal" style={{ padding: "9px 18px" }}>
                {creating ? "Creating..." : "Create & Save Case"}
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Cases Grid */}
      {filtered.length === 0 ? (
        <div className="vf-surface" style={{ padding: "36px", textAlign: "center", color: "#475569" }}>
          No matching transplant cases found for the current filter.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "18px" }}>
          {filtered.map((c) => {
            const t = c.timing || {};
            const remHrs = typeof t.remaining_to_hard_seconds === "number" ? (t.remaining_to_hard_seconds / 3600).toFixed(1) : "—";
            const flagged = Boolean(t.soft_limit_exceeded || t.hard_limit_exceeded);
            return (
              <motion.div
                key={c.case_id}
                whileHover={{ y: -3 }}
                onClick={() => onSelectCase(c.case_id)}
                className="vf-surface"
                style={{ padding: "20px", cursor: "pointer", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "14px" }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                    <span style={{ fontSize: "16px", fontWeight: 750, color: "#0f172a" }}>{c.case_id}</span>
                    <span
                      style={{
                        fontSize: "11.5px",
                        fontWeight: 700,
                        padding: "3px 10px",
                        borderRadius: "999px",
                        background: flagged ? "#fff1f2" : "#f0fdfa",
                        color: flagged ? "#be123c" : "#0f766e",
                        border: `1px solid ${flagged ? "#fecdd3" : "#99f6e4"}`,
                      }}
                    >
                      {flagged ? "Threshold Alert" : "Within Window"}
                    </span>
                  </div>
                  <div style={{ fontSize: "13px", color: "#475569", marginTop: "6px" }}>
                    Organ: <strong style={{ color: "#0f172a" }}>{c.organ_id}</strong> ({String(c.organ_type || "").toUpperCase()})
                  </div>
                  <div style={{ fontSize: "12px", color: "#64748b", marginTop: "4px" }}>
                    Connection: <strong>{c.connection_mode || "simulated"}</strong> · Soft {t.soft_limit_hours ?? "—"}h / Hard {t.hard_limit_hours ?? "—"}h
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "12px", borderTop: "1px solid #f1f5f9" }}>
                  <div>
                    <div style={{ fontSize: "11px", color: "#64748b" }}>Remaining to Hard Limit</div>
                    <div style={{ fontSize: "16px", fontWeight: 750, color: "#0f172a" }}>{remHrs} hrs</div>
                  </div>
                  <span style={{ fontSize: "13px", fontWeight: 600, color: "#0f766e" }}>Open Monitor →</span>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default Phase3Dashboard;
