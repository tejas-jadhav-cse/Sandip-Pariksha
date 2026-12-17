#!/bin/sh
# Restores one snapshot over the live database and object store — Phase 2 §G3.3.
# Run by scripts/restore.sh, which stops the app first; never on its own.
#
# Usage: restore-snapshot.sh <snapshot id | latest> [local|offsite]

. /usr/local/bin/lib.sh
require_key

SNAP="${1:-latest}"
FROM="${2:-local}"
TARGET="/backups/restore-$(date +%Y%m%d-%H%M%S)"

if [ "$FROM" = offsite ]; then
  [ -n "${RESTIC_OFFSITE_REPOSITORY:-}" ] || {
    log 'no RESTIC_OFFSITE_REPOSITORY configured'
    exit 1
  }
  run_restic() { offsite "$@"; }
else
  run_restic() { restic "$@"; }
fi

log "restoring snapshot $SNAP from the $FROM repository into $TARGET"
run_restic restore "$SNAP" --host sujc-lms --target "$TARGET"
[ -s "$TARGET$WORK/db.sql" ] || {
  log "the snapshot has no database dump at $WORK/db.sql"
  exit 1
}

log 'loading the database (the dump drops and recreates every table)'
psql -v ON_ERROR_STOP=1 -q -f "$TARGET$WORK/db.sql" > /dev/null

log "putting the objects back into bucket ${S3_BUCKET:-lms}"
rclone mkdir "store:${S3_BUCKET:-lms}" 2> /dev/null || true
rclone sync "$TARGET$MIRROR" "store:${S3_BUCKET:-lms}" --checkers 4 --transfers 4 --stats 0 --log-level ERROR

objects="$(find "$TARGET$MIRROR" -type f | wc -l | tr -d ' ')"
log "restored: database ($(wc -c < "$TARGET$WORK/db.sql" | tr -d ' ') bytes of SQL) and $objects objects"
rm -rf "$TARGET"
