#!/usr/bin/env bash
# scripts/dev.sh — AllOTP one-command dev: docker stack + worker + next dev.
#
# The worker lifecycle is COUPLED to this script (owner request 2026-12-29):
# it starts with `pnpm dev:all` and dies with it (Ctrl+C stops both, and if
# either process dies the other is stopped too — no orphan workers).
#
# An always-on variant exists if you ever want it:
#   ~/Library/LaunchAgents/com.allotp.worker.plist
#   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.allotp.worker.plist
# (Do NOT run both at once — two workers double-poll.)
#
# Usage: pnpm dev:all
set -u
cd "$(dirname "$0")/.."

# Job control: each background job gets its own process group so Ctrl+C /
# cleanup can kill the WHOLE tree (pnpm → next → next-server), not just the
# wrapper PID.
set -m

# 0. Port guard — never fight an already-running dev server.
if lsof -ti:3000 >/dev/null 2>&1; then
  echo "✗ Port 3000 is already in use — stop the existing dev server first." >&2
  exit 1
fi

# 1. Docker services (db / mailpit / 5 provider mocks).
echo "→ docker compose up -d"
docker compose up -d --quiet-pull || { echo "✗ docker compose failed" >&2; exit 1; }

# 2. Rebuild the worker bundle (esbuild, ~2s) so it always runs latest code.
echo "→ building worker bundle"
(cd apps/worker && pnpm run build) || { echo "✗ worker build failed" >&2; exit 1; }

# 3. Worker (loads .env.local via --env-file).
node --env-file=.env.local apps/worker/dist/main.js &
WORKER_PID=$!
echo "→ worker started (pid $WORKER_PID)"

# 4. Dev server.
pnpm dev &
DEV_PID=$!
echo "→ dev server starting (pid $DEV_PID)"

# 5. Teardown: Ctrl+C, or whichever process dies first.
cleanup() {
  trap - EXIT INT TERM
  echo ""
  echo "→ stopping worker + dev server…"
  kill -- -$WORKER_PID 2>/dev/null
  kill -- -$DEV_PID 2>/dev/null
  sleep 1
  echo "→ stopped. (docker services left running — stop them with: docker compose down)"
  exit 0
}
trap cleanup EXIT INT TERM

while kill -0 $WORKER_PID 2>/dev/null && kill -0 $DEV_PID 2>/dev/null; do
  sleep 2
done
cleanup