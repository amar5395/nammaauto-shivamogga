#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"
VENV_DIR="$BACKEND_DIR/.venv"
HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-8000}"

echo "============================================================"
echo "  NammaAuto Shivamogga — Prepaid Auto & Safety Portal"
echo "  Shivamogga Traffic Police (PS 6 Hackathon Prototype)"
echo "============================================================"

# 1. Verify backend virtual environment
if [[ ! -x "$VENV_DIR/bin/python" ]]; then
  echo "[ERROR] Backend virtualenv not found at $VENV_DIR"
  echo "        Create it with: uv venv $VENV_DIR && uv pip install -p $VENV_DIR/bin/python fastapi 'uvicorn[standard]' python-multipart pydantic 'qrcode[pil]' pillow reportlab pytest httpx"
  exit 1
fi

# 2. Build frontend SPA if dist/ is missing or --rebuild flag is passed
if [[ "${1:-}" == "--rebuild" ]] || [[ ! -f "$FRONTEND_DIR/dist/index.html" ]]; then
  if command -v npm >/dev/null 2>&1; then
    echo "[INFO] Building frontend production bundle..."
    cd "$FRONTEND_DIR"
    if [[ ! -d "$FRONTEND_DIR/node_modules" ]]; then
      npm install
    fi
    npm run build
  else
    echo "[WARN] npm not found; skipping frontend build. Backend API will still start."
  fi
else
  echo "[INFO] Using existing frontend build at frontend/dist/ (pass --rebuild to rebuild)"
fi

# 3. Activate venv and launch FastAPI server (serves API + WebSocket + built SPA)
echo "[INFO] Activating backend virtualenv..."
# shellcheck source=/dev/null
source "$VENV_DIR/bin/activate"
cd "$BACKEND_DIR"

echo "[INFO] Starting NammaAuto Shivamogga at http://${HOST}:${PORT}"
echo "[INFO] API Docs (Swagger): http://${HOST}:${PORT}/docs"
echo "[INFO] Demo Login Password: Demo@1234"
echo "------------------------------------------------------------"

exec uvicorn app.main:app --host "$HOST" --port "$PORT"
