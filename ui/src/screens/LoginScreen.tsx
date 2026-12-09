import React, { useState } from "react";
import { motion } from "framer-motion";

interface LoginScreenProps {
  onLogin: (username: string, password: string) => Promise<void>;
  error?: string | null;
  loading?: boolean;
}

const ROLE_PRESETS = [
  {
    role: "Transplant Coordinator",
    badge: "Full Operations",
    username: "coord.arya",
    password: "MinizCoord@2026",
    person: "Dr. Arya Menon",
    summary: "End-to-end workflow tracking, case intake, viability thresholds, alerts & conflict sign-off.",
    accent: "#0f766e",
    bg: "#f0fdfa",
  },
  {
    role: "Clinical & Theatre Staff",
    badge: "Perioperative & Lab",
    username: "clin.rohan",
    password: "MinizClin@2026",
    person: "Rohan Kulkarni, RN",
    summary: "Live stage telemetry, feed status updates & alert acknowledgement.",
    accent: "#0284c7",
    bg: "#f0f9ff",
  },
  {
    role: "Quality & Audit Reviewer",
    badge: "Governance & Triage",
    username: "rev.meera",
    password: "MinizRev@2026",
    person: "Dr. Meera Nair",
    summary: "Read-only timeline inspection, discrepancy resolution, unmapped event triage & audit logs.",
    accent: "#4f46e5",
    bg: "#eef2ff",
  },
];

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLogin, error, loading = false }) => {
  const [username, setUsername] = useState("coord.arya");
  const [password, setPassword] = useState("MinizCoord@2026");
  const [selectedRole, setSelectedRole] = useState("coord.arya");
  const [submitting, setSubmitting] = useState(false);

  const isBusy = loading || submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim() || isBusy) return;
    setSubmitting(true);
    try {
      await onLogin(username.trim(), password);
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickRole = async (acct: typeof ROLE_PRESETS[number], autoLaunch: boolean) => {
    setSelectedRole(acct.username);
    setUsername(acct.username);
    setPassword(acct.password);
    if (autoLaunch && !isBusy) {
      setSubmitting(true);
      try {
        await onLogin(acct.username, acct.password);
      } finally {
        setSubmitting(false);
      }
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "32px 20px",
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        style={{
          width: "100%",
          maxWidth: "1060px",
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
          gap: "28px",
          alignItems: "stretch",
        }}
      >
        {/* Left Panel: Sign-In Form */}
        <div
          style={{
            background: "#ffffff",
            borderRadius: "22px",
            padding: "36px",
            border: "1px solid #e2e8f0",
            boxShadow: "0 18px 40px rgba(15, 23, 42, 0.06)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "20px" }}>
              <motion.div
                animate={{ scale: [1, 1.06, 1] }}
                transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
                style={{
                  width: "44px",
                  height: "44px",
                  borderRadius: "14px",
                  background: "linear-gradient(135deg, #0f766e 0%, #0284c7 100%)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#ffffff",
                  fontWeight: 800,
                  fontSize: "18px",
                  boxShadow: "0 8px 20px rgba(15, 118, 110, 0.25)",
                }}
              >
                VF
              </motion.div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontWeight: 700, fontSize: "17px", color: "#0f172a" }}>ViraFlow</span>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      fontSize: "11px",
                      fontWeight: 600,
                      color: "#0f766e",
                      background: "#f0fdfa",
                      border: "1px solid #99f6e4",
                      padding: "2px 9px",
                      borderRadius: "999px",
                    }}
                  >
                    <span className="vf-live-dot" /> LIVE MONITOR
                  </span>
                </div>
                <div style={{ fontSize: "12.5px", color: "#64748b", marginTop: "2px" }}>
                  Hospital Transplant Operations & Viability Telemetry
                </div>
              </div>
            </div>

            <h1 style={{ fontSize: "26px", fontWeight: 750, color: "#0f172a", margin: "0 0 8px 0", letterSpacing: "-0.02em" }}>
              Authorized Clinical Sign-In
            </h1>
            <p style={{ fontSize: "14px", color: "#475569", lineHeight: 1.55, margin: "0 0 24px 0" }}>
              Centralized cold-ischemia countdown tracking, multi-stage workflow coordination, discrepancy verification, and immutable audit history.
            </p>

            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              <div>
                <label
                  htmlFor="vf-username"
                  style={{ display: "block", fontSize: "12.5px", fontWeight: 600, color: "#334155", marginBottom: "6px" }}
                >
                  Staff Username
                </label>
                <input
                  id="vf-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. coord.arya"
                  autoComplete="username"
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "12px 14px",
                    borderRadius: "12px",
                    border: "1px solid #cbd5e1",
                    background: "#f8fafc",
                    fontSize: "14px",
                    color: "#0f172a",
                    outline: "none",
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="vf-password"
                  style={{ display: "block", fontSize: "12.5px", fontWeight: 600, color: "#334155", marginBottom: "6px" }}
                >
                  Password
                </label>
                <input
                  id="vf-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter staff password"
                  autoComplete="current-password"
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "12px 14px",
                    borderRadius: "12px",
                    border: "1px solid #cbd5e1",
                    background: "#f8fafc",
                    fontSize: "14px",
                    color: "#0f172a",
                    outline: "none",
                  }}
                />
              </div>

              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  style={{
                    padding: "10px 14px",
                    borderRadius: "10px",
                    background: "#fef2f2",
                    border: "1px solid #fecaca",
                    color: "#b91c1c",
                    fontSize: "13px",
                    fontWeight: 500,
                  }}
                >
                  {error}
                </motion.div>
              )}

              <motion.button
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.99 }}
                type="submit"
                disabled={isBusy}
                className="vf-btn-primary"
                style={{
                  padding: "13px 18px",
                  fontSize: "14.5px",
                  marginTop: "4px",
                }}
              >
                {isBusy ? "Authenticating Session..." : "Sign In to Transplant Operations →"}
              </motion.button>
            </form>
          </div>

          <div
            style={{
              marginTop: "24px",
              padding: "12px 14px",
              borderRadius: "12px",
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              fontSize: "12px",
              color: "#475569",
              lineHeight: 1.5,
            }}
          >
            <strong style={{ color: "#0f172a" }}>Clinical Governance Boundary:</strong> Operational decision-support and workflow monitoring only. This system never allocates organs, determines compatibility, authorizes surgery, or overrides clinicians and statutory authorities.
          </div>
        </div>

        {/* Right Panel: Interactive Role Selector Cards */}
        <div
          style={{
            background: "rgba(255, 255, 255, 0.85)",
            backdropFilter: "blur(12px)",
            borderRadius: "22px",
            padding: "32px",
            border: "1px solid #e2e8f0",
            boxShadow: "0 18px 40px rgba(15, 23, 42, 0.05)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <span
                style={{
                  fontSize: "11px",
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: "#0f766e",
                  background: "#ccfbf1",
                  padding: "4px 10px",
                  borderRadius: "999px",
                }}
              >
                Role-Based Access
              </span>
              <span style={{ fontSize: "12px", color: "#64748b" }}>Click any role to launch</span>
            </div>

            <h2 style={{ fontSize: "20px", fontWeight: 700, color: "#0f172a", margin: "8px 0 4px 0" }}>
              Hospital Operations Workspace
            </h2>
            <p style={{ fontSize: "13.5px", color: "#64748b", margin: "0 0 20px 0" }}>
              Choose your clinical workstation profile to inspect live organ viability timelines and team alerts.
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {ROLE_PRESETS.map((acct, index) => {
                const active = selectedRole === acct.username;
                return (
                  <motion.div
                    key={acct.username}
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.08 * index, duration: 0.35 }}
                    whileHover={{ y: -2 }}
                    onClick={() => handleQuickRole(acct, false)}
                    style={{
                      padding: "16px 18px",
                      borderRadius: "16px",
                      background: active ? acct.bg : "#ffffff",
                      border: active ? `1.5px solid ${acct.accent}` : "1px solid #e2e8f0",
                      boxShadow: active ? "0 8px 22px rgba(15, 118, 110, 0.1)" : "0 2px 6px rgba(15, 23, 42, 0.03)",
                      cursor: "pointer",
                      transition: "all 0.2s ease",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: "15px", color: "#0f172a" }}>{acct.role}</div>
                        <div style={{ fontSize: "12.5px", color: acct.accent, fontWeight: 600, marginTop: "2px" }}>
                          {acct.person} · <span style={{ fontFamily: "monospace" }}>{acct.username}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQuickRole(acct, true);
                        }}
                        style={{
                          padding: "7px 13px",
                          borderRadius: "10px",
                          border: `1px solid ${acct.accent}`,
                          background: active ? acct.accent : "#ffffff",
                          color: active ? "#ffffff" : acct.accent,
                          fontSize: "12.5px",
                          fontWeight: 600,
                          cursor: "pointer",
                          whiteSpace: "nowrap",
                        }}
                      >
                        Launch →
                      </button>
                    </div>
                    <p style={{ fontSize: "12.5px", color: "#475569", margin: "8px 0 0 0", lineHeight: 1.45 }}>
                      {acct.summary}
                    </p>
                  </motion.div>
                );
              })}
            </div>
          </div>

          <div
            style={{
              marginTop: "20px",
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: "10px",
              paddingTop: "16px",
              borderTop: "1px solid #e2e8f0",
              textAlign: "center",
            }}
          >
            <div>
              <div style={{ fontSize: "16px", fontWeight: 750, color: "#0f766e" }}>5 Stages</div>
              <div style={{ fontSize: "11.5px", color: "#64748b" }}>End-to-End Tracking</div>
            </div>
            <div>
              <div style={{ fontSize: "16px", fontWeight: 750, color: "#0284c7" }}>Real-Time</div>
              <div style={{ fontSize: "11.5px", color: "#64748b" }}>SSE Viability Stream</div>
            </div>
            <div>
              <div style={{ fontSize: "16px", fontWeight: 750, color: "#4f46e5" }}>Verified</div>
              <div style={{ fontSize: "11.5px", color: "#64748b" }}>Human Conflict Audit</div>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default LoginScreen;
