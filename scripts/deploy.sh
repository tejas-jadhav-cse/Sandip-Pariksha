#!/usr/bin/env bash
# Deploy a tagged release on the server — Phase 2 §G2.6.
#
#   scripts/deploy.sh v1.0.0            deploy that tag
#   scripts/deploy.sh v1.0.0 --force    ...even while a live exam is running
#   scripts/deploy.sh --rollback        go back to the previous release
#
# Run from the repository checkout on the server, as a user in the `docker`
# group. What it does, in order — and it stops at the first thing that fails:
#
#   1. checks .env.production has no placeholder left in it;
#   2. fetches tags and checks out the tag (tags only: never a branch);
#   3. refuses if a live exam is in its lobby, running or paused;
#   4. builds the three images, tagged with the release;
#   5. dumps the database to DEPLOY_BACKUP_DIR (before anything changes);
#   6. applies the database migrations;
#   7. restarts worker, roadmaps, realtime, web and caddy ONE AT A TIME,
#      waiting for each to report healthy;
#   8. if any of them does not, rolls every service back to the previous
#      release's images and says what happened;
#   9. keeps the last 3 releases' images and removes older ones.
#
# A log of every run is kept in .deploy/.

set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT/.env.production}"
COMPOSE_FILE="$ROOT/docker/compose.prod.yml"
STATE_DIR="$ROOT/.deploy"
SERVICES=(worker roadmaps realtime web landing caddy backup)
IMAGES=(sujc-lms/web sujc-lms/landing sujc-lms/node sujc-lms/worker sujc-lms/backup)
KEEP=3
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-240}"

mkdir -p "$STATE_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
LOG="$STATE_DIR/deploy-$STAMP.log"
exec > >(tee -a "$LOG") 2>&1

say() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
ok() { printf '    ok: %s\n' "$*"; }
fail() {
  printf '\n\033[31mDEPLOY STOPPED: %s\033[0m\n' "$*"
  printf 'Log: %s\n' "$LOG"
  exit 1
}

dc() { docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"; }
env_value() { grep -E "^$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2-; }

# --- arguments ------------------------------------------------------------------
TAG=''
FORCE=0
ROLLBACK=0
for arg in "$@"; do
  case "$arg" in
    --force) FORCE=1 ;;
    --rollback) ROLLBACK=1 ;;
    -h | --help)
      sed -n '2,24p' "$0"
      exit 0
      ;;
    -*) fail "unknown option $arg" ;;
    *) TAG="$arg" ;;
  esac
done

CURRENT="$(cat "$STATE_DIR/current" 2>/dev/null || true)"
PREVIOUS="$(cat "$STATE_DIR/previous" 2>/dev/null || true)"

# --- helpers --------------------------------------------------------------------

# healthy | unhealthy | starting | exited | missing
state_of() {
  local id
  id="$(dc ps -q "$1" 2>/dev/null || true)"
  [ -n "$id" ] || {
    echo missing
    return
  }
  docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null ||
    echo missing
}

wait_healthy() {
  local service="$1" waited=0 state
  while [ "$waited" -lt "$HEALTH_TIMEOUT" ]; do
    state="$(state_of "$service")"
    case "$state" in
      healthy) return 0 ;;
      unhealthy | exited | dead | missing)
        [ "$waited" -ge 20 ] && return 1
        ;;
    esac
    sleep 5
    waited=$((waited + 5))
  done
  return 1
}

live_exams_running() {
  # 0 when Postgres is not up yet (a first deploy): nothing can be running.
  [ "$(state_of postgres)" = healthy ] || {
    echo 0
    return
  }
  local count
  count="$(dc exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tA' 2> /dev/null << 'SQL' || true
SELECT count(*) FROM "LiveExam" WHERE state IN ('LOBBY', 'LIVE', 'PAUSED');
SQL
)"
  count="$(printf '%s' "$count" | tr -d '[:space:]')"
  # No table yet (a database before its first migration) reads as none.
  case "$count" in
    '' | *[!0-9]*) echo 0 ;;
    *) echo "$count" ;;
  esac
}

switch_services() {
  # Bring each service up on the given release, one at a time.
  local tag="$1" service
  for service in "${SERVICES[@]}"; do
    printf '    %-9s -> %s ... ' "$service" "$tag"
    APP_TAG="$tag" dc up -d --no-deps --no-build "$service" > /dev/null 2>&1 || {
      echo 'could not start'
      FAILED_SERVICE="$service"
      return 1
    }
    if [ "$service" = caddy ]; then
      dc exec -T caddy caddy reload --config /etc/caddy/Caddyfile > /dev/null 2>&1 || true
    fi
    if wait_healthy "$service"; then
      echo healthy
    else
      echo "NOT healthy ($(state_of "$service"))"
      FAILED_SERVICE="$service"
      return 1
    fi
  done
}

rollback_to() {
  local tag="$1"
  say "Rolling back to $tag"
  git -C "$ROOT" checkout --quiet --detach "refs/tags/$tag" ||
    echo '    (could not check out the old tag; using the current compose file)'
  FAILED_SERVICE=''
  if switch_services "$tag"; then
    echo "$tag" > "$STATE_DIR/current"
    return 0
  fi
  return 1
}

prune_images() {
  local repo tags old
  for repo in "${IMAGES[@]}"; do
    # Newest first; `dev` is a developer's local build and is left alone.
    mapfile -t tags < <(docker image ls "$repo" --format '{{.CreatedAt}}\t{{.Tag}}' |
      sort -r | cut -f2 | grep -vx 'dev' | grep -vx '<none>' || true)
    for old in "${tags[@]:$KEEP}"; do
      docker image rm "$repo:$old" > /dev/null 2>&1 && echo "    removed $repo:$old" || true
    done
  done
}

# --- 0. --rollback on its own ---------------------------------------------------
if [ "$ROLLBACK" = 1 ]; then
  [ -n "$PREVIOUS" ] || fail 'there is no previous release recorded in .deploy/previous'
  [ "$FORCE" = 1 ] || [ "$(live_exams_running)" = 0 ] ||
    fail 'a live exam is running. Wait for it to end, or add --force.'
  rollback_to "$PREVIOUS" || fail "rollback to $PREVIOUS did not come up healthy; see the log"
  echo "$CURRENT" > "$STATE_DIR/previous"
  say "Rolled back: now on $PREVIOUS"
  exit 0
fi

[ -n "$TAG" ] || fail 'usage: scripts/deploy.sh <tag> [--force]   (see --help)'

# --- 1. the environment file ----------------------------------------------------
say "Checking $ENV_FILE"
[ -f "$ENV_FILE" ] || fail "$ENV_FILE does not exist. Copy .env.production.example and fill it in."
if [ "$(stat -c %a "$ENV_FILE" 2>/dev/null || echo 600)" != 600 ]; then
  echo "    note: tightening permissions to 600"
  chmod 600 "$ENV_FILE"
fi
if grep -nE '^[A-Z_]+=.*(change-me|\[app domain\]|\[LMS ADDRESS\])' "$ENV_FILE"; then
  fail 'the lines above still hold placeholders'
fi
[ "$(env_value APP_DOMAIN)" != "$(env_value ROADMAP_DOMAIN)" ] ||
  fail 'APP_DOMAIN and ROADMAP_DOMAIN must be different hosts'
ok 'no placeholders, two different domains'

# --- 2. the release -------------------------------------------------------------
say "Fetching release $TAG"
git -C "$ROOT" fetch --tags --quiet origin 2>/dev/null || echo '    (no remote reachable; using local tags)'
git -C "$ROOT" rev-parse --verify --quiet "refs/tags/$TAG" > /dev/null ||
  fail "$TAG is not a tag. deploy.sh deploys tags only (git tag -l lists them)."
[ -z "$(git -C "$ROOT" status --porcelain --untracked-files=no)" ] ||
  fail 'the checkout has local changes; a server should not. Run git status.'
git -C "$ROOT" checkout --quiet --detach "refs/tags/$TAG"
ok "checked out $TAG ($(git -C "$ROOT" rev-parse --short HEAD))"
[ "$TAG" != "$CURRENT" ] || echo "    note: $TAG is already deployed; redeploying it"

# --- 3. no live exam ------------------------------------------------------------
say 'Checking for live exams'
RUNNING="$(live_exams_running)"
if [ "$RUNNING" != 0 ]; then
  [ "$FORCE" = 1 ] ||
    fail "$RUNNING live exam(s) in the lobby, running or paused. Never deploy during an exam. Wait, or add --force."
  echo "    WARNING: $RUNNING live exam(s) running; continuing because of --force"
else
  ok 'none running'
fi

# --- 4. build -------------------------------------------------------------------
say "Building images for $TAG"
APP_TAG="$TAG" dc build --pull || fail 'the build failed; nothing was changed on the server'
ok 'built'

echo '    dependency audit (advisory, does not stop the deploy):'
docker run --rm -v "$ROOT:/src:ro" -w /src node:22.21.1-alpine3.22 \
  sh -c 'npm install -g pnpm@12.26.0 --silent > /dev/null 2>&1 && pnpm audit --prod --audit-level high' 2>&1 |
  sed 's/^/      /' || echo '      audit reported problems: read them above and plan an upgrade'

# --- 5. back up first -----------------------------------------------------------
say 'Backing up the database'
dc up -d postgres redis storage > /dev/null
for service in postgres redis storage; do
  wait_healthy "$service" || fail "$service is not healthy; nothing was changed"
done
BACKUP_DIR="$(env_value DEPLOY_BACKUP_DIR)"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/sujc-lms}"
mkdir -p "$BACKUP_DIR"
DUMP="$BACKUP_DIR/predeploy-$TAG-$STAMP.dump"
dc exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$DUMP" ||
  fail "pg_dump failed; nothing was changed"
[ -s "$DUMP" ] || fail "the dump $DUMP is empty; nothing was changed"
ok "$DUMP ($(du -h "$DUMP" | cut -f1))"
# Keep the last 10 pre-deploy dumps; the nightly backups are kept separately.
ls -1t "$BACKUP_DIR"/predeploy-*.dump 2>/dev/null | tail -n +11 | xargs -r rm -f

# --- 6. migrations --------------------------------------------------------------
say 'Applying database migrations'
APP_TAG="$TAG" dc run --rm --no-deps -e SERVICE_ROLE=cli worker \
  node_modules/.bin/prisma migrate deploy ||
  fail "migrations failed. The services were not restarted. The database before this deploy is in $DUMP (restore: docs/deploy/server-setup.md, 'Restoring')."
ok 'migrations applied'

# --- 7. restart, one at a time --------------------------------------------------
say "Starting $TAG, one service at a time"
FAILED_SERVICE=''
if switch_services "$TAG"; then
  [ "$CURRENT" = "$TAG" ] || {
    [ -z "$CURRENT" ] || echo "$CURRENT" > "$STATE_DIR/previous"
    echo "$TAG" > "$STATE_DIR/current"
  }
  printf '%s %s ok\n' "$STAMP" "$TAG" >> "$STATE_DIR/history"
else
  # --- 8. roll back -------------------------------------------------------------
  printf '%s %s FAILED at %s\n' "$STAMP" "$TAG" "$FAILED_SERVICE" >> "$STATE_DIR/history"
  say "What went wrong: $FAILED_SERVICE did not become healthy on $TAG"
  dc logs --tail 40 "$FAILED_SERVICE" 2>&1 | sed 's/^/    | /'
  if [ -z "$CURRENT" ]; then
    fail "this was the first deploy, so there is nothing to roll back to. Fix the problem above and run deploy.sh again."
  fi
  if rollback_to "$CURRENT"; then
    printf '\n\033[31mDEPLOY OF %s FAILED and was rolled back to %s.\033[0m\n' "$TAG" "$CURRENT"
    cat << EOF
  - Every service is running $CURRENT again.
  - The migrations $TAG applied are still in the database. Migrations here
    only add things, so $CURRENT runs on them. If it does not, restore the
    dump taken before this deploy:
      $DUMP
  - Log: $LOG
EOF
    exit 1
  fi
  fail "the rollback to $CURRENT did not come up healthy either. Services may be mixed. Dump: $DUMP"
fi

# --- 9. tidy up -----------------------------------------------------------------
say "Keeping the last $KEEP releases' images"
prune_images
say "Deployed $TAG"
dc ps --format 'table {{.Service}}\t{{.Status}}'
echo "Log: $LOG"
