#!/bin/sh
# One backup, start to finish — Phase 2 §G3.1/§G3.2.
#
#   1. pg_dump of the whole database (plain SQL: restic compresses it and,
#      unlike a gzip file, unchanged parts are not stored again);
#   2. the object store mirrored file-by-file over its S3 API (roadmaps,
#      PDFs, rasters, question images) — only changed objects are fetched;
#   3. both into one encrypted restic snapshot in the local repository;
#   4. retention applied (7 daily, 4 weekly, 6 monthly);
#   5. if an off-site repository is configured, the new snapshots copied
#      there and the same retention applied;
#   6. the outcome recorded in the database for /sa/backups, the health check
#      and the super admin's banner, and pinged to healthchecks.io if set.
#
# Usage: backup-now.sh [nightly|manual|predeploy]

. /usr/local/bin/lib.sh
require_key

TAG="${1:-nightly}"
STARTED="$(date +%s)"
mkdir -p "$WORK" "$MIRROR" "$RESTIC_CACHE_DIR"
ping_check /start

finish() {
  ok="$1"
  shift
  error="$*"
  took=$(($(date +%s) - STARTED))
  run="$(jq -cn --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --argjson ok "$ok" --arg tag "$TAG" \
    --arg snapshot "${SNAPSHOT:-}" --argjson took "$took" --argjson dbBytes "${DB_BYTES:-0}" \
    --argjson added "${ADDED:-0}" --argjson total "${TOTAL:-0}" --arg offsite "${OFFSITE_STATE:-skipped}" \
    --arg error "$error" \
    '{at:$at, ok:$ok, tag:$tag, snapshot:$snapshot, durationS:$took, dbBytes:$dbBytes,
      addedBytes:$added, totalBytes:$total, offsite:$offsite, error:$error}')"
  setting backup.lastRun "$run" || log 'could not record the run in the database'
  if [ "$ok" = true ]; then
    setting backup.lastAt "\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"" || true
    ping_check ''
    log "done in ${took}s: snapshot $SNAPSHOT, $ADDED bytes added, off-site $OFFSITE_STATE"
  else
    ping_check /fail
    log "FAILED after ${took}s: $error"
  fi
  rm -f "$WORK/db.sql"
}

# --- the repository exists? ---------------------------------------------------
if ! restic cat config > /dev/null 2>&1; then
  log "creating the local repository at $RESTIC_REPOSITORY"
  restic init > /dev/null || {
    finish false 'could not create the local restic repository'
    exit 1
  }
fi

# --- 1. database ----------------------------------------------------------------
log 'dumping the database'
if ! pg_dump --clean --if-exists --no-owner --no-privileges -f "$WORK/db.sql"; then
  finish false 'pg_dump failed'
  exit 1
fi
DB_BYTES="$(wc -c < "$WORK/db.sql" | tr -d ' ')"

# --- 2. objects -----------------------------------------------------------------
log "mirroring bucket ${S3_BUCKET:-lms}"
if ! rclone sync "store:${S3_BUCKET:-lms}" "$MIRROR" --fast-list --checkers 4 --transfers 4 \
  --stats 0 --log-level ERROR; then
  finish false 'could not mirror the object store'
  exit 1
fi

# --- 3. snapshot ----------------------------------------------------------------
log 'writing the snapshot'
if ! restic backup "$WORK/db.sql" "$MIRROR" --host sujc-lms --tag "$TAG" --json \
  > "$WORK/summary.json" 2> "$WORK/restic.err"; then
  finish false "restic backup failed: $(tail -n 3 "$WORK/restic.err" | tr '\n' ' ')"
  exit 1
fi
SUMMARY="$(grep "\"message_type\":\"summary\"" "$WORK/summary.json" | tail -n 1 || true)"
SNAPSHOT="$(printf '%s' "$SUMMARY" | jq -r '.snapshot_id[0:8]')"
ADDED="$(printf '%s' "$SUMMARY" | jq -r '.data_added // 0')"
TOTAL="$(printf '%s' "$SUMMARY" | jq -r '.total_bytes_processed // 0')"

# --- 4. retention ---------------------------------------------------------------
# shellcheck disable=SC2086
restic forget --host sujc-lms $KEEP --prune > /dev/null 2> "$WORK/restic.err" ||
  log "retention on the local repository failed: $(tail -n 1 "$WORK/restic.err")"

# --- 5. off-site ----------------------------------------------------------------
OFFSITE_STATE=skipped
if [ -n "${RESTIC_OFFSITE_REPOSITORY:-}" ]; then
  log "copying to $RESTIC_OFFSITE_REPOSITORY"
  if ! offsite cat config > /dev/null 2>&1; then
    # Same chunker parameters as the local repository, so `copy` sends only
    # what the far side does not have.
    offsite init --copy-chunker-params > /dev/null 2> "$WORK/restic.err" ||
      log "could not create the off-site repository: $(tail -n 1 "$WORK/restic.err")"
  fi
  # shellcheck disable=SC2086
  if offsite copy > /dev/null 2> "$WORK/restic.err" &&
    offsite forget --host sujc-lms $KEEP --prune > /dev/null 2>> "$WORK/restic.err"; then
    OFFSITE_STATE=ok
  else
    OFFSITE_STATE=failed
    log "off-site copy FAILED: $(tail -n 2 "$WORK/restic.err" | tr '\n' ' ')"
  fi
fi

# --- 6. what is there now -------------------------------------------------------
restic snapshots --host sujc-lms --json 2> /dev/null |
  jq -c '[.[] | {id: .short_id, time: .time, tags: (.tags // []), files: (.summary.total_files_processed // null), bytes: (.summary.total_bytes_processed // null)}] | sort_by(.time) | reverse | .[0:30]' \
    > "$WORK/snapshots.json" &&
  setting backup.snapshots "$(cat "$WORK/snapshots.json")" ||
  log 'could not record the snapshot list'

if [ "$OFFSITE_STATE" = failed ]; then
  # The local snapshot is good; the alert is for the copy.
  finish false "the local snapshot $SNAPSHOT was written, but the off-site copy failed"
  exit 1
fi
finish true
