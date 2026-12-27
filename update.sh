#!/usr/bin/env bash
# Check GitHub for new updates, pull them, and restart the app.
#   ./update.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

PORT="${PORT:-4050}"
HOST="${HOST:-127.0.0.1}"
DATA_DIR="${DATA_DIR:-$ROOT/data}"
REMOTE="${DEPLOY_REMOTE:-origin}"
BRANCH="${DEPLOY_BRANCH:-main}"
PID_FILE="$DATA_DIR/server.pid"
LOG_FILE="$DATA_DIR/server.log"
NODE_BIN="${NODE_BIN:-node}"

need() { command -v "$1" >/dev/null 2>&1 || { echo "This script needs $1."; exit 1; }; }
need git
need "$NODE_BIN"

if ! "$NODE_BIN" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
  echo "Needs Node 24 or newer. This computer has $("$NODE_BIN" -v)."
  exit 1
fi

mkdir -p "$DATA_DIR"

our_server() {
  local pid="$1" cmd
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || return 1
  cmd="$(ps -p "$pid" -o args= 2>/dev/null || true)"
  [[ "$cmd" == *node* && "$cmd" == *server.js* ]]
}

listen_pids() {
  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null || true
  elif command -v fuser >/dev/null 2>&1; then
    fuser "${PORT}/tcp" 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+$' || true
  elif command -v ss >/dev/null 2>&1; then
    ss -lptn "sport = :$PORT" 2>/dev/null | sed -n 's/.*pid=\([0-9][0-9]*\).*/\1/p' || true
  fi
}

stop_app() {
  local pid pids
  pids=""
  if [ -f "$PID_FILE" ]; then
    pid="$(tr -d '[:space:]' < "$PID_FILE" || true)"
    our_server "$pid" && pids="$pid"
  fi
  for pid in $(listen_pids); do
    our_server "$pid" && pids="$pids $pid"
  done
  pids="$(echo "$pids" | xargs -n1 2>/dev/null | sort -u | xargs || true)"
  if [ -z "$pids" ]; then
    rm -f "$PID_FILE"
    return
  fi
  echo "Stopping the app..."
  kill $pids 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    local still=""
    for pid in $pids; do kill -0 "$pid" 2>/dev/null && still=1; done
    [ -z "$still" ] && break
    sleep 0.2
  done
  for pid in $pids; do kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null || true; done
  rm -f "$PID_FILE"
}

app_up() {
  "$NODE_BIN" -e "fetch('http://127.0.0.1:${PORT}/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
}

start_app() {
  echo "Starting the app..."
  PORT="$PORT" HOST="$HOST" DATA_DIR="$DATA_DIR" nohup "$NODE_BIN" server.js >> "$LOG_FILE" 2>&1 &
  echo $! > "$PID_FILE"
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    if app_up; then
      echo "App is running at http://localhost:${PORT}/"
      echo "Host page: http://localhost:${PORT}/admin"
      return
    fi
    sleep 0.2
  done
  echo "The app did not start. Check $LOG_FILE"
  exit 1
}

restart_app() {
  stop_app
  start_app
}

if [ "${1:-}" = "--restart" ]; then
  restart_app
  exit 0
fi

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "This folder is not a git copy of the app."
  exit 1
fi

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "There are local edits in this folder. Save or undo them before updating."
  exit 1
fi

echo "Checking GitHub for updates..."
if ! git fetch "$REMOTE" "$BRANCH"; then
  echo "Could not reach GitHub. Check the internet connection and try again."
  exit 1
fi

LOCAL="$(git rev-parse HEAD)"
REMOTE_SHA="$(git rev-parse "$REMOTE/$BRANCH")"

if [ "$LOCAL" = "$REMOTE_SHA" ]; then
  echo "No new updates on GitHub."
  exit 0
fi

if git merge-base --is-ancestor "$REMOTE_SHA" "$LOCAL"; then
  echo "This copy is already ahead of GitHub. Nothing to pull."
  exit 0
fi

if ! git merge-base --is-ancestor "$LOCAL" "$REMOTE_SHA"; then
  echo "This copy and GitHub have different changes. Sort that out before updating."
  exit 1
fi

echo "New updates found. Pulling..."
git pull --ff-only "$REMOTE" "$BRANCH"
echo "Updated to $(git rev-parse --short HEAD)."
exec "$ROOT/update.sh" --restart
