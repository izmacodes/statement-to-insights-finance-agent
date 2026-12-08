# Organ Timing Dashboard (Phase 2 UI)

React + Vite + Framer Motion decision-support dashboard that reads the Phase 1 read-only FastAPI backend.

> **Decision Support Only:** This UI does **not** allocate organs, predict outcomes, or send decisions to hospital systems. All data is synthetic. No browser storage (`localStorage` / `sessionStorage`) and no write endpoints are used.

## What Is Synthetic

- All organ IDs, procurement timestamps, step durations, and events come from Phase 1's synthetic scenarios (`S1_on_time`, `S2_late_crossmatch`, `S3_transport_delay`, `S4_theatre_clash`) via `GET /scenarios`, `GET /journey/{scenario}`, and `GET /stream/{scenario}`.
- Local conflict confirmation in the **Confirmation Queue** (`"Demo only: not sent to backend"`) updates React state only for demonstration purposes.

## Configuration

- `VITE_API_BASE` — Backend URL (defaults to `http://127.0.0.1:8000`).

## Running Both Servers

1. Start the Phase 1 read-only FastAPI backend (from `/Users/afeefaizma/miniz`):

```bash
.venv/bin/uvicorn organ_timing.api:app --host 127.0.0.1 --port 8000
```

2. Start the Phase 2 Vite dev server (from `/Users/afeefaizma/miniz/ui`):

```bash
npm run dev
```

Open `http://localhost:5173`.

## Running Tests

- **Vitest unit tests** (WCAG AA contrast tokens, status labels/icons, `prefers-reduced-motion` switches, strict API parser):

```bash
npm test
```

- **Playwright E2E tests** (real `uvicorn` backend, scenario switching, playback, stream error retry, `1440x900` & `1920x1080` overlap checks & screenshots in `ui/screenshots/`, reduced-motion assertion, and end-to-end `S3_transport_delay` demo video in `ui/demo/demo_s3_transport_delay.webm`):

```bash
npm run test:e2e
```
