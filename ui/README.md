# MINIZ UI (Phase 3 Hospital Transplant Workflow Monitor)

React + Vite + TypeScript + Framer Motion frontend for the MINIZ Phase 3 FastAPI backend (and preserved Phase 2 Scenario Simulator).

## Configuration
- `VITE_API_BASE` — Backend URL (defaults to `http://127.0.0.1:8000`).

## Running Locally
1. Start the backend from `/Users/afeefaizma/miniz`:
```zsh
MINIZ_PHASE3_DB=miniz_phase3.db .venv/bin/uvicorn organ_timing.api:app --host 127.0.0.1 --port 8000
```
2. Start Vite from `/Users/afeefaizma/miniz/ui`:
```zsh
arch -arm64 node ./node_modules/.bin/vite --host localhost --port 5173 --strictPort
```
Open `http://localhost:5173` and sign in using any of the synthetic demo accounts shown on the login screen.

## Running Tests
- **Vitest unit tests**: `arch -arm64 node ./node_modules/.bin/vitest run`
- **Playwright E2E tests**: `arch -arm64 node ./node_modules/.bin/playwright test`
