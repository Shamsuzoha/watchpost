#!/usr/bin/env bash
# Pull the latest code, rebuild, restart, and check the result. If the new version does
# not come up healthy, the previous image is put back.
#
#   ./scripts/deploy.sh            deploy what is on the current branch's remote
#   ./scripts/deploy.sh --no-pull  rebuild and restart what is already on disk

set -euo pipefail
cd "$(dirname "$0")/.."

PROFILE=()
if grep -Eq '^TUNNEL_TOKEN=.+' .env 2>/dev/null; then PROFILE=(--profile tunnel); fi
compose() { docker compose "${PROFILE[@]}" "$@"; }

PORT="$(grep -E '^PORT=' .env 2>/dev/null | cut -d= -f2 || true)"
PORT="${PORT:-8080}"

if [[ "${1:-}" != "--no-pull" ]]; then
  echo "==> Pulling latest code"
  git pull --ff-only
fi

# Keep the running image under a second name so there is something to go back to.
if docker image inspect watchpost-app:latest >/dev/null 2>&1; then
  docker tag watchpost-app:latest watchpost-app:previous
fi

echo "==> Building"
compose build app

echo "==> Restarting"
# "up" itself fails when the new app container never turns healthy. That must not stop
# the script here, or the rollback below would never run.
compose up -d --remove-orphans || echo "!! docker compose up reported a failure" >&2

healthy() {
  curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1 &&
    curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/api/status" >/dev/null 2>&1
}

echo "==> Waiting for the app to answer"
for attempt in $(seq 1 30); do
  if healthy; then
    echo "==> Deployed. Status page: http://127.0.0.1:${PORT}"
    docker image prune -f >/dev/null
    exit 0
  fi
  sleep 2
done

echo "!! New version did not become healthy in 60 s. Last app logs:" >&2
compose logs --tail 40 app >&2 || true

if docker image inspect watchpost-app:previous >/dev/null 2>&1; then
  echo "==> Rolling back to the previous image" >&2
  docker tag watchpost-app:previous watchpost-app:latest
  compose up -d --no-build
else
  echo "!! No previous image to roll back to." >&2
fi
exit 1
