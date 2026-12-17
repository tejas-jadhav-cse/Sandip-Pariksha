#!/bin/sh
# `pnpm restore:verify` — restores a snapshot into a TEMPORARY database and
# checks it, without touching the live data — Phase 2 §G3.3.
#
#   1. restic restore the snapshot into a scratch directory;
#   2. load its dump into a new database, lms_verify_<time>;
#   3. check: the migrations table, row counts of the main tables against the
#      live database, one submitted attempt with its answers, and one roadmap
#      file present and non-empty in the restored objects;
#   4. drop the temporary database and directory;
#   5. record the outcome as `backup.lastVerify` (Launch readiness, G6).
#
# Usage: verify-restore.sh [snapshot id | latest] [local|offsite]

. /usr/local/bin/lib.sh
require_key

SNAP="${1:-latest}"
FROM="${2:-local}"
STAMP="$(date +%Y%m%d%H%M%S)"
TARGET="/backups/verify-$STAMP"
VDB="lms_verify_$STAMP"
STARTED="$(date +%s)"
CHECKS=''
FAILED=0

check() {
  # check <name> <ok:true|false> <detail>
  CHECKS="$CHECKS$(jq -cn --arg n "$1" --argjson ok "$2" --arg d "$3" '{name:$n, ok:$ok, detail:$d}'),"
  if [ "$2" = true ]; then printf '  ok    %-22s %s\n' "$1" "$3"; else
    printf '  FAIL  %-22s %s\n' "$1" "$3"
    FAILED=1
  fi
}

vsql() { psql -d "$VDB" -v ON_ERROR_STOP=1 -qtAX -c "$1"; }

cleanup() {
  psql -qtAX -c "DROP DATABASE IF EXISTS \"$VDB\";" > /dev/null 2>&1 || true
  rm -rf "$TARGET"
}
trap cleanup EXIT

if [ "$FROM" = offsite ]; then run_restic() { offsite "$@"; }; else run_restic() { restic "$@"; }; fi

echo "Verifying snapshot $SNAP from the $FROM repository"
SNAP_ID="$(run_restic snapshots "$SNAP" --host sujc-lms --json 2> /dev/null | jq -r '.[-1].short_id // empty')"
SNAP_TIME="$(run_restic snapshots "$SNAP" --host sujc-lms --json 2> /dev/null | jq -r '.[-1].time // empty')"
if [ -z "$SNAP_ID" ]; then
  check snapshot false "no snapshot '$SNAP' in the $FROM repository"
else
  check snapshot true "$SNAP_ID taken $SNAP_TIME"
  if run_restic restore "$SNAP_ID" --host sujc-lms --target "$TARGET" > /dev/null 2>&1; then
    check 'restic restore' true "$(du -sh "$TARGET" | cut -f1) restored"
  else
    check 'restic restore' false 'restic could not restore it (wrong key, or a damaged repository)'
  fi
fi

if [ "$FAILED" = 0 ]; then
  psql -qtAX -c "CREATE DATABASE \"$VDB\";" > /dev/null
  if psql -d "$VDB" -v ON_ERROR_STOP=1 -q -f "$TARGET$WORK/db.sql" > /dev/null 2> /tmp/load.err; then
    check 'database load' true "into $VDB"
  else
    check 'database load' false "$(tail -n 1 /tmp/load.err)"
  fi
fi

if [ "$FAILED" = 0 ]; then
  migrations="$(vsql 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;')"
  [ "$migrations" -gt 0 ] && check migrations true "$migrations applied" ||
    check migrations false 'no finished migrations in the dump'

  for table in User StudentProfile Question Paper Attempt RoadmapAsset AuditLog; do
    restored="$(vsql "SELECT count(*) FROM \"$table\";")"
    live="$(sql "SELECT count(*) FROM \"$table\";")"
    # The live database has moved on since the snapshot; an empty table that is
    # not empty now is the thing that means "this backup is missing data".
    if [ "$live" -gt 0 ] && [ "$restored" -eq 0 ]; then
      check "rows: $table" false "0 in the backup, $live live"
    else
      check "rows: $table" true "$restored in the backup, $live live"
    fi
  done

  # A submitted paper WITH answers (a blank submission proves nothing). The
  # backup fails this check only if it has no answered paper at all while the
  # live database has some.
  answered="SELECT count(*) FROM \"Attempt\" a WHERE a.status = 'SUBMITTED' AND (a.answers IS NOT NULL
      OR EXISTS (SELECT 1 FROM \"Response\" r WHERE r.\"attemptId\" = a.id));"
  backup_answered="$(vsql "$answered")"
  live_answered="$(sql "$answered")"
  attempt="$(vsql "SELECT a.id || ' ' || coalesce(jsonb_typeof(a.answers::jsonb), 'rows') || ' ' ||
      (SELECT count(*) FROM \"Response\" r WHERE r.\"attemptId\" = a.id)
    FROM \"Attempt\" a WHERE a.status = 'SUBMITTED' AND (a.answers IS NOT NULL
      OR EXISTS (SELECT 1 FROM \"Response\" r WHERE r.\"attemptId\" = a.id))
    ORDER BY a.\"submittedAt\" DESC NULLS LAST LIMIT 1;")"
  if [ -z "$attempt" ]; then
    [ "$live_answered" -eq 0 ] && check 'sample attempt' true 'no answered papers yet (none live either)' ||
      check 'sample attempt' false "no answered papers in the backup, $live_answered live"
  else
    set -- $attempt
    check 'sample attempt' true "$1 with its answers (packed: $2, rows: $3); $backup_answered answered papers in the backup, $live_answered live"
  fi

  # A LIVE roadmap: a failed upload's row names files that were never stored.
  key="$(vsql "SELECT coalesce(\"pdfKey\", \"thumbKey\", \"sourceKey\") FROM \"RoadmapAsset\"
    WHERE status = 'LIVE' AND coalesce(\"pdfKey\", \"thumbKey\", \"sourceKey\") IS NOT NULL
    ORDER BY \"updatedAt\" DESC LIMIT 1;" 2> /dev/null || true)"
  if [ -z "$key" ]; then
    check 'sample roadmap file' true 'no live roadmaps yet'
  elif [ -s "$TARGET$MIRROR/$key" ]; then
    check 'sample roadmap file' true "$key ($(wc -c < "$TARGET$MIRROR/$key" | tr -d ' ') bytes)"
  else
    check 'sample roadmap file' false "$key is missing from the restored objects"
  fi
fi

took=$(($(date +%s) - STARTED))
ok=true
[ "$FAILED" = 0 ] || ok=false
result="$(jq -cn --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --argjson ok "$ok" --arg snapshot "${SNAP_ID:-}" \
  --arg from "$FROM" --argjson took "$took" --argjson checks "[${CHECKS%,}]" \
  '{at:$at, ok:$ok, snapshot:$snapshot, from:$from, durationS:$took, checks:$checks}')"
setting backup.lastVerify "$result" || echo '  (could not record the result in the database)'

if [ "$ok" = true ]; then echo "VERIFIED in ${took}s"; else
  echo "VERIFY FAILED after ${took}s"
  exit 1
fi
