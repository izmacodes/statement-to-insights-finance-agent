#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
kill -9 $(lsof -ti :8000) $(lsof -ti :5173) 2>/dev/null || true
pkill -f "organ_timing.api" 2>/dev/null || true
source .venv/bin/activate
export MINIZ_PHASE3_DB="$PWD/miniz_phase3.db"
uvicorn organ_timing.api:phase3_app --host 0.0.0.0 --port 8000 &
BACKEND_PID=$!
trap "kill $BACKEND_PID 2>/dev/null || true" EXIT
cd ui
npm run dev -- --host localhost --port 5173 --strictPort
