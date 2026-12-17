#!/usr/bin/env bash
# `docker compose` for the production stack, with the right files — Phase 2 §G2.
#
#   scripts/dc.sh ps                 what is running, and is it healthy
#   scripts/dc.sh logs -f web        follow one service's log
#   scripts/dc.sh run --rm worker node_modules/.bin/tsx prisma/seed-prod.ts
#
# Everything after the script name is passed to `docker compose`. The image
# tag is the deployed release (.deploy/current), so a `run` uses the same
# code the services are running.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_TAG="${APP_TAG:-$(cat "$ROOT/.deploy/current" 2>/dev/null || echo dev)}"
export APP_TAG
exec docker compose --env-file "${ENV_FILE:-$ROOT/.env.production}" -f "$ROOT/docker/compose.prod.yml" "$@"
