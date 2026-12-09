import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";

interface DemoAccount {
  username: string;
  password?: string;
  role: "coordinator" | "clinical_staff" | "reviewer";
  display_name: string;
  title: string;
  capabilities?: string[];
}

interface LoginScreenProps {
  onLogin: (username: string, password: string) => Promise<void>;
  error?: string | null;
  loading?: boolean;
}

const FALLBACK_ACCOUNTS: DemoAccount[] = [
  {
    username: "coord.arya",
    password: "MinizCoord@2026",
    role: "coordinator",
    display_name: "Dr. Arya Menon",
    title: "Transplant Coordinator · Full Control",
  },
  {
    username: "clin.rohan",
    password: "MinizClin@2026",
    role: "clinical_staff",
    display_name: "Rohan Kulkarni, RN",
    title: "Clinical Staff · Monitoring & Event Ingestion",
  },
  {
    username: "rev.meera",
    password: "MinizRev@2026",
    role: "reviewer",
    display_name: "Dr. Meera Nair",
    title: "Conflict & Quality Reviewer · Audit & Triage",
  },
];

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLogin, error, loading = false }) => {
  const [accounts, setAccounts] = useState<DemoAccount[]>(FALLBACK_ACCOUNTS);
  const [username, setUsername] = useState("coord.arya");
  const [password, setPassword] = useState("MinizCoord@2026");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/v3/auth/demo-accounts")
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (active && Array.isArray(res?.accounts) && res.accounts.length > 0) {
          setAccounts(res.accounts);
        }
      })
      .catch(() => {
        // Keep fallback accounts if backend is starting up
      });
    return () => {
      active = false;
    };
  }, []);

  const isBusy = loading || submitting;

  const performLogin = async (u: string, p: string) => {
    if (!u.trim()) {
      setFormError("Please enter your staff username.");
      return;
    }
    if (!p) {
      setFormError("Please enter your password.");
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      await onLogin(u.trim(), p);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isBusy) {
      await performLogin(username, password);
    }
  };

  const selectAccount = (acct: DemoAccount) => {
    setUsername(acct.username);
    if (acct.password) {
      setPassword(acct.password);
    }
    setFormError(null);
  };

  const displayError = formError || error;

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "linear-gradient(145deg, #f8fafc 0%, #edf6f5 52%, #f8fafc 100%)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "28px 18px",
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
        style={{
          width: "100%",
          maxWidth: "1020px",
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
          borderRadius: "24px",
          overflow: "hidden",
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          boxShadow: "0 24px 60px rgba(15, 23, 42, 0.08)",
        }}
      >
        {/* Left: Deep Navy + Teal Clinical Overview */}
        <div
          style={{
            background: "linear-gradient(160deg, #0f172a 0%, #115e59 100%)",
            color: "#ffffff",
            padding: "36px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "28px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "11px" }}>
                <motion.div
                  animate={{ scale: [1, 1.05, 1] }}
                  transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
                  style={{
                    width: "42px",
                    height: "42px",
                    borderRadius: "12px",
                    background: "rgba(255,255,255,0.14)",
                    border: "1px solid rgba(255,255,255,0.25)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 800,
                    fontSize: "16px",
                  }}
                >
                  MZ
                </motion.div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: "16px" }}>MINIZ</div>
                  <div style={{ fontSize: "12px", color: "#99f6e4" }}>Hospital Transplant Operations</div>
                </div>
              </div>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "11px",
                  fontWeight: 600,
                  background: "rgba(255,255,255,0.12)",
                  padding: "4px 10px",
                  borderRadius: "999px",
                }}
              >
                <span className="vf-pulse-dot" /> LIVE
              </span>
            </div>

            <h2 style={{ fontSize: "27px", fontWeight: 750, lineHeight: 1.2, margin: "0 0 12px 0" }}>
              Real-Time Workflow & Viability Coordination
            </h2>
            <p style={{ fontSize: "14px", color: "#cbd5e1", lineHeight: 1.6, margin: "0 0 24px 0" }}>
              Track Compatibility Testing, Theatre Booking, Transportation, Hospital Arrival, and Surgery with live viability countdowns, conflict verification, and audit logging.
            </p>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "10px" }}>
              {[
                { val: "5", label: "Workflow Stages" },
                { val: "RBAC", label: "Role Enforced" },
                { val: "SSE", label: "Live Telemetry" },
              ].map((s) => (
                <div
                  key={s.label}
                  style={{
                    padding: "12px",
                    borderRadius: "12px",
                    background: "rgba(255,255,255,0.08)",
                    border: "1px solid rgba(255,255,255,0.12)",
                  }}
                >
                  <div style={{ fontSize: "16px", fontWeight: 750, color: "#99f6e4" }}>{s.val}</div>
                  <div style={{ fontSize: "11.5px", color: "#e2e8f0", marginTop: "2px" }}>{s.label}</div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ marginTop: "24px", fontSize: "12px", color: "#99f6e4", lineHeight: 1.5 }}>
            Decision-support and workflow monitoring only. MINIZ never allocates organs, determines compatibility, authorizes surgery, or overrides clinicians or statutory authorities.
          </div>
        </div>

        {/* Right: Sign-In Form + Role Autofill */}
        <div style={{ padding: "36px", display: "flex", flexDirection: "column", justifyContent: "center" }}>
          <h1 style={{ fontSize: "23px", fontWeight: 750, color: "#0f172a", margin: "0 0 6px 0" }}>
            Authorized Staff Sign-In
          </h1>
          <p style={{ fontSize: "13.5px", color: "#475569", margin: "0 0 20px 0" }}>
            Select a hospital role to autofill credentials or enter your staff login details.
          </p>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "18px" }}>
            {accounts.map((acct) => {
              const active = username === acct.username;
              return (
                <button
                  key={acct.username}
                  type="button"
                  onClick={() => selectAccount(acct)}
                  style={{
                    padding: "7px 11px",
                    borderRadius: "10px",
                    border: active ? "1.5px solid #0f766e" : "1px solid #cbd5e1",
                    background: active ? "#f0fdfa" : "#f8fafc",
                    color: "#0f172a",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {acct.display_name} ({acct.role.replace("_", " ")})
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "15px" }}>
            <div>
              <label htmlFor="staff-username" style={{ display: "block", fontSize: "12.5px", fontWeight: 600, color: "#0f172a", marginBottom: "6px" }}>
                Staff Username
              </label>
              <input
                id="staff-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. coord.arya"
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "11px 14px",
                  borderRadius: "11px",
                  border: "1px solid #cbd5e1",
                  background: "#f8fafc",
                  color: "#0f172a",
                  fontSize: "14px",
                }}
              />
            </div>

            <div>
              <label htmlFor="staff-password" style={{ display: "block", fontSize: "12.5px", fontWeight: 600, color: "#0f172a", marginBottom: "6px" }}>
                Password
              </label>
              <div style={{ position: "relative" }}>
                <input
                  id="staff-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter staff password"
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "11px 64px 11px 14px",
                    borderRadius: "11px",
                    border: "1px solid #cbd5e1",
                    background: "#f8fafc",
                    color: "#0f172a",
                    fontSize: "14px",
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  style={{
                    position: "absolute",
                    right: "10px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    background: "transparent",
                    border: "none",
                    color: "#0f766e",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            {displayError && (
              <div
                role="alert"
                style={{
                  padding: "10px 13px",
                  borderRadius: "10px",
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#b91c1c",
                  fontSize: "13px",
                  fontWeight: 500,
                }}
              >
                {displayError}
              </div>
            )}

            <button
              type="submit"
              disabled={isBusy}
              className="vf-btn-teal"
              style={{ padding: "12.5px 16px", fontSize: "14px" }}
            >
              {isBusy ? "Signing In..." : "Sign In to Operations"}
            </button>
          </form>
        </div>
      </motion.div>
    </div>
  );
};

export default LoginScreen;
