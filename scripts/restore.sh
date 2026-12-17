#!/usr/bin/env bash
# Restore the database and the uploaded files from a backup — Phase 2 §G3.3.
#
#   scripts/restore.sh                    the latest local snapshot
#   scripts/restore.sh 4f9c2a1b           a particular snapshot
#   scripts/restore.sh latest --offsite   from the off-server copy (a new server)
#   add --yes to skip the typed confirmation, --force to run during a live exam
#
# On a FRESH server (the old one is gone): set up the server, put back the
# .env.production you kept offline (it holds RESTIC_PASSWORD and the off-site
# credentials), run scripts/deploy.sh <tag> once so the stack exists, then
# `scripts/restore.sh latest --offsite`.
#
# What it does: stops web, realtime, worker and the roadmap origin (Caddy keeps
# serving, so students see a short outage page rather than a broken one);
# replaces the whole database and the object store with the snapshot's; runs
# the migrations of the code that is deployed (the snapshot may be older); and
# starts everything again, waiting for each to be healthy.

set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DC="$ROOT/scripts/dc.sh"

SNAP=latest
FROM=local
YES=0
FORCE=0
for arg in "$@"; do
  case "$arg" in
    --offsite) FROM=offsite ;;
    --yes) YES=1 ;;
    --force) FORCE=1 ;;
    -h | --help)
      sed -n '2,19p' "$0"
      exit 0
      ;;
    -*) echo "unknown option $arg" >&2 && exit 1 ;;
    *) SNAP="$arg" ;;
  esac
done

say() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
started=$(date +%s)

say "Restoring snapshot '$SNAP' from the $FROM repository"
"$DC" up -d postgres redis storage > /dev/null
"$DC" run --rm --no-deps --entrypoint restic backup snapshots --host sujc-lms --compact |
  sed 's/^/    /' || true

running="$("$DC" exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tA' 2> /dev/null << 'SQL' | tr -d '[:space:]' || true
SELECT count(*) FROM "LiveExam" WHERE state IN ('LOBBY', 'LIVE', 'PAUSED');
SQL
)"
if [ -n "$running" ] && [ "$running" != 0 ] && [ "$FORCE" != 1 ]; then
  echo "    $running live exam(s) running. Restoring now would erase their answers. Add --force only if that is intended."
  exit 1
fi

if [ "$YES" != 1 ]; then
  echo
  echo '    This REPLACES the whole database and every uploaded file with the'
  echo '    snapshot. Anything written since it was taken is lost.'
  read -r -p '    Type RESTORE to continue: ' answer
  [ "$answer" = RESTORE ] || {
    echo '    Nothing was changed.'
    exit 1
  }
fi

say 'Stopping the app (Caddy keeps answering)'
"$DC" stop web realtime worker roadmaps

say 'Restoring'
"$DC" run --rm --no-deps --entrypoint restore-snapshot.sh backup "$SNAP" "$FROM"

say 'Bringing the database up to the deployed code'
"$DC" run --rm --no-deps -e SERVICE_ROLE=cli worker node_modules/.bin/prisma migrate deploy

say 'Starting everything again'
"$DC" up -d --no-build
for service in worker roadmaps realtime web; do
  for _ in $(seq 1 48); do
    state="$(docker inspect -f '{{.State.Health.Status}}' "$("$DC" ps -q "$service")" 2> /dev/null || echo starting)"
    [ "$state" = healthy ] && break
    sleep 5
  done
  printf '    %-9s %s\n' "$service" "$state"
done

say "Restored in $(($(date +%s) - started))s"
