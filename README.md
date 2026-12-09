# MINIZ — Hospital Transplant Workflow Monitoring & Operational Decision-Support System (Phase 3)

MINIZ is a centralized transplant workflow monitoring and operational decision-support prototype built with **FastAPI**, **SQLite (`Phase3Database`)**, **Server-Sent Events (SSE)**, and **React + Vite + TypeScript + Framer Motion**.

> **Safety & Clinical Boundary:** MINIZ is strictly a workflow monitoring and operational decision-support tool. It **never** allocates organs, determines donor-recipient compatibility, makes clinical decisions, independently authorizes surgery, or overrides clinicians and statutory authorities.

---

## Architecture Overview

### Backend (`src/organ_timing/`)
- **Domain & Phase 1/2 Core (Preserved):**
  - `models.py` — `Organ`, `OrganType`, `Step`, `StepStatus`, `Event`, `DEFAULT_STEP_SPECS` (5-stage DAG: `compatibility_testing` + parallel `theatre_booking` -> `transport` -> `hospital_arrival` -> `surgery`), `DEFAULT_VIABILITY_HOURS`.
  - `timing.py`, `alerts.py`, `journey.py`, `mapping.py`, `scenarios.py`, `simulator.py`, `store.py` — deterministic scenario replay (`S1_on_time`, `S2_late_crossmatch`, `S3_transport_delay`, `S4_theatre_clash`) and read-only `/scenarios`, `/journey/{scenario}`, `/stream/{scenario}` endpoints.
  - `adapters/` — `hl7_lis.py` (`parse_hl7_oru`), `fhir_theatre.py` (`parse_fhir_slot`), `gps_webhook.py` (`parse_gps_webhook`).
- **Phase 3 Persistent Operations Platform:**
  - `phase3_db.py` (`Phase3Database`) — thread-safe (`RLock`) SQLite store (`MINIZ_PHASE3_DB`, defaults to `:memory:` when unset; set e.g. `MINIZ_PHASE3_DB=miniz_phase3.db` for disk persistence) with WAL mode, foreign keys, PBKDF2-HMAC-SHA256 password hashing, bearer session management, RBAC (`coordinator`, `clinical_staff`, `reviewer`), cases, 5-stage steps, events, deduplicated alerts, conflict confirmations, unmapped events, and append-only `audit_log`.
  - `phase3_engine.py` (`Phase3Engine`) — backend timing projection & continuous countdown snapshot (`compute_timing_snapshot`), idempotent event ingestion (`ingest_event`), unmapped event preservation, out-of-order dependency & timestamp conflict detection, deduplicated alert evaluation (`RULE-CONN-01`, `RULE-HARD-LIMIT`, `RULE-SOFT-LIMIT`, `RULE-LAB-DELAY`, `RULE-TRANSPORT-DELAY`, `RULE-STAGE-DELAY`, `RULE-THEATRE-CONFLICT`, `RULE-MISSING-EVENT`, `RULE-UNMAPPED-01`, `RULE-CONFLICT-01`, `RULE-CONFLICT-TS`), human confirmation resolution, and unmapped triage.
  - `api.py` — preserves all Phase 2 routes and provides authenticated `/api/v3/*` endpoints:
    - Auth: `/api/v3/auth/demo-accounts`, `/api/v3/auth/login`, `/api/v3/auth/me`, `/api/v3/auth/logout`
    - Cases & Config: `/api/v3/cases`, `/api/v3/cases/{case_id}`, `/api/v3/cases/{case_id}/connection`, `/api/v3/cases/{case_id}/timing-config`
    - Ingestion & Timeline: `/api/v3/events/ingest`, `/api/v3/integrations/ingest`, `/api/v3/events`
    - Alerts, Confirmations, Unmapped, Audit & Specs: `/api/v3/alerts`, `/api/v3/alerts/{alert_id}/status`, `/api/v3/confirmations`, `/api/v3/confirmations/{confirmation_id}/resolve`, `/api/v3/unmapped`, `/api/v3/unmapped/{unmapped_id}/review`, `/api/v3/audit`, `/api/v3/integrations/spec`
    - Real-time Stream: `/api/v3/stream` (authenticated SSE heartbeat every 2s)

### Frontend (`ui/src/`)
- `App.tsx` — authentication gate (`LoginScreen` at `/` and for any unauthenticated deep link), session validation (`/api/v3/auth/me`), role-based landing redirect, protected client routes (`/dashboard`, `/cases/:id`, `/alerts`, `/confirmations`, `/timeline`, `/connections`, `/audit`, `/scenarios`), live SSE subscription (`/api/v3/stream`), and 1-second continuous countdown ticker.
- `screens/LoginScreen.tsx` — hospital sign-in page with validation, error handling, and one-click synthetic demo credentials.
- `screens/Phase3Dashboard.tsx` — centralized multi-case operations monitor, search/source filtering, case registration form, live countdowns, stage strips, and explicit `SIMULATED DATA` / `LIVE-CONNECTED DATA` / `CONNECTION UNAVAILABLE` provenance badges.
- `screens/CaseMonitorView.tsx` — single-case monitor with 5-stage dependency cards, backend-driven timing/deviation metrics, coordinator timing threshold editor, synthetic event injector, HL7/FHIR/GPS adapter payload runner, case alerts, conflict resolution, and audit preview.
- `screens/Phase3OpsScreens.tsx` — Alert Centre, Human Confirmation & Unmapped Event Review Queue, Chronological Event Timeline (with multi-field filters), System Connections & HL7/FHIR Contracts, and Audit History.
- `screens/Phase2ScenarioSandbox.tsx` — preserved Phase 2 Scenario Replay (`JourneyView`, `AlertPanel`, `ConfirmationQueue`, `Timeline`).

---

## Synthetic Demonstration Accounts

All prototype credentials are synthetic and documented via `GET /api/v3/auth/demo-accounts` (override passwords via `MINIZ_DEMO_COORD_PW`, `MINIZ_DEMO_CLIN_PW`, `MINIZ_DEMO_REV_PW`):

| Role | Username | Password | Permissions |
| --- | --- | --- | --- |
| Transplant Coordinator | `coord.arya` | `MinizCoord@2026` | Full monitoring, case creation, timing config, synthetic/adapter ingestion, alert management, conflict & unmapped resolution |
| Clinical Staff | `clin.rohan` | `MinizClin@2026` | Case creation, monitoring, synthetic/adapter ingestion, connection toggles, alert acknowledgement (cannot resolve conflicts or alter timing limits) |
| Quality & Conflict Reviewer | `rev.meera` | `MinizRev@2026` | Read-only case monitoring, alert status updates, conflict confirmation resolution, unmapped event triage, audit inspection |

---

## Running & Testing Locally

### 1. Start the Backend API
```zsh
cd /Users/afeefaizma/miniz
MINIZ_PHASE3_DB=miniz_phase3.db .venv/bin/uvicorn organ_timing.api:app --host 127.0.0.1 --port 8000
```

### 2. Start the Frontend UI
```zsh
cd /Users/afeefaizma/miniz/ui
npm run dev
# On Apple Silicon if Node defaults to x64 Rosetta:
# arch -arm64 node ./node_modules/.bin/vite --host localhost --port 5173 --strictPort
```
Open `http://localhost:5173`.

### 3. Run Automated Tests
```zsh
# Backend unit + Phase 3 integration suite (41 tests)
cd /Users/afeefaizma/miniz
.venv/bin/pytest -v

# Frontend Vitest unit tests (10 tests)
cd /Users/afeefaizma/miniz/ui
arch -arm64 node ./node_modules/.bin/vitest run

# Frontend production build
arch -arm64 node ./node_modules/.bin/vite build

# Playwright end-to-end tests against live uvicorn + vite
arch -arm64 node ./node_modules/.bin/playwright test
```

---

## Implementation Status & Hospital Deployment Readiness

### Fully Implemented (Working End-to-End)
- Hospital login page, PBKDF2-HMAC-SHA256 credential hashing, session tokens, logout revocation, protected backend APIs (`401`/`403`), and protected frontend routing.
- SQLite persistence for cases, 5-stage workflow steps, events, deduplicated alerts, confirmations, unmapped events, sessions, and audit history.
- Backend timing engine (`compute_timing_snapshot`) supporting parallel stages (`compatibility_testing` + `theatre_booking`), dependency validation, continuous countdowns without resetting on unrelated events, soft/hard limit comparison, and completed-case bounds.
- Intelligent deduplicated alert engine covering lab delays, transport delays, stage delays, theatre conflicts, missing expected events, soft/hard limit breaches, timestamp/dependency conflicts, unmapped events, and unavailable connections.
- Human confirmation workflow preserving both conflicting records, enforcing mandatory reviewer reason, preventing auto-resolution, and preserving audited verification history.
- Unmapped event preservation and human triage queue; chronological event timeline with filtering; Phase 2 Scenario Replay preserved.

### Simulated / Prototype Components
- Seeded initial cases (`MNZ-2026-101`, `MNZ-2026-102`, `MNZ-2026-103`), synthetic demo user accounts, synthetic event injector, and simulated connection outage toggle (`unavailable`).
- HL7 v2 ORU^R01, FHIR Slot JSON, and Courier GPS parsers run against submitted payloads via `/api/v3/integrations/ingest` rather than live hospital MLLP/VPN endpoints.

### Not Yet Implemented / Requirements for Production Hospital Deployment
- Enterprise SSO / OIDC / SAML2 / hospital Active Directory integration with MFA and short-lived JWT/rotating refresh tokens.
- Live MLLP listener for HL7 v2 ORU/ADT feeds, authenticated SMART-on-FHIR / hospital HIS webhook transport over TLS/mTLS, and signed courier GPS vendor webhooks.
- Production RDBMS (e.g., PostgreSQL with HA replication, encrypted backups, and DB migration tooling such as Alembic) replacing single-node SQLite.
- Clinical safety governance, IEC 62304 / HIPAA / GDPR / local health-authority security audit, penetration testing, and formal hospital IT approval before connecting real patient or donor feeds.
