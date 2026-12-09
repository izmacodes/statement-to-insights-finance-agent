#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
kill -9 $(lsof -ti :8000) $(lsof -ti :5173) 2>/dev/null || true
pkill -f "organ_timing.api" 2>/dev/null || true
source .venv/bin/activate
export PYTHONPATH="$PWD/src:$PWD"
export MINIZ_PHASE3_DB="$PWD/miniz_phase3.db"
python -m uvicorn organ_timing.api:phase3_app --host 127.0.0.1 --port 8000 &
BACKEND_PID=$!
trap "kill $BACKEND_PID 2>/dev/null || true" EXIT
cd ui
arch -arm64 node ./node_modules/.bin/vite --host localhost --port 5173 --strictPort
