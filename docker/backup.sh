#!/bin/sh
# Nightly backup for the college VM (spec §16 Backups, §19).
#
#   - pg_dump of the whole database, gzipped
#   - a tar of the uploads volume (notes, mind maps, images)
#   - both kept 30 days, older ones removed
#
# Runs as its own container on a loop rather than a host cron, so a VM that
# is rebuilt does not quietly lose its backups along with its crontab.
#
# It also watches for an on-demand request from /sa/backups: the web app
# writes `backup.requestedAt` into Setting and this picks it up within a
# minute. One program stays responsible for taking backups.
#
# Env: PGHOST PGUSER PGPASSWORD PGDATABASE BACKUP_DIR BACKUP_AT RETENTION_DAYS

set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
UPLOADS_DIR="${UPLOADS_DIR:-/uploads}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
# Local time, 24h. The default is the quietest hour for a college in IST.
BACKUP_AT="${BACKUP_AT:-02:00}"

mkdir -p "$BACKUP_DIR"

log() {
  printf '%s backup: %s\n' "$(date -Iseconds)" "$1"
}

psql_quiet() {
  PGPASSWORD="$PGPASSWORD" psql -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" \
    -v ON_ERROR_STOP=1 -qtAX -c "$1"
}

take_backup() {
  stamp="$(date +%Y%m%d-%H%M%S)"
  dump="$BACKUP_DIR/db-$stamp.sql.gz"
  uploads="$BACKUP_DIR/uploads-$stamp.tar.gz"

  log "starting $stamp"

  # --clean --if-exists so the dump restores over an existing database
  # without a manual drop; see README "Restoring a backup".
  if ! PGPASSWORD="$PGPASSWORD" pg_dump -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" \
    --clean --if-exists --no-owner | gzip -9 > "$dump.part"; then
    log "pg_dump FAILED"
    rm -f "$dump.part"
    return 1
  fi
  # Renamed only once it is complete, so a half-written file can never be
  # mistaken for a backup on the worst possible day.
  mv "$dump.part" "$dump"
  log "database -> $(basename "$dump")"

  if [ -d "$UPLOADS_DIR" ]; then
    if tar -czf "$uploads.part" -C "$UPLOADS_DIR" .; then
      mv "$uploads.part" "$uploads"
      log "uploads -> $(basename "$uploads")"
    else
      log "uploads tar FAILED"
      rm -f "$uploads.part"
    fi
  else
    log "no uploads volume at $UPLOADS_DIR, skipping"
  fi

  find "$BACKUP_DIR" -name 'db-*.sql.gz' -mtime "+$RETENTION_DAYS" -delete 2>/dev/null || true
  find "$BACKUP_DIR" -name 'uploads-*.tar.gz' -mtime "+$RETENTION_DAYS" -delete 2>/dev/null || true

  # Tell /sa/backups it happened. A failure to record is logged and ignored:
  # the backup on disk is the thing that matters.
  psql_quiet "INSERT INTO \"Setting\" (key, value) VALUES ('backup.lastAt', to_jsonb(now()::text))
              ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;" > /dev/null 2>&1 ||
    log "could not record backup.lastAt"

  log "done"
}

# An on-demand request from /sa/backups, taken once and then cleared.
requested() {
  value="$(psql_quiet "SELECT value #>> '{}' FROM \"Setting\" WHERE key = 'backup.requestedAt';" 2>/dev/null || true)"
  [ -n "$value" ] || return 1
  psql_quiet "DELETE FROM \"Setting\" WHERE key = 'backup.requestedAt';" > /dev/null 2>&1 || true
  return 0
}

log "watching; nightly at $BACKUP_AT, keeping $RETENTION_DAYS days in $BACKUP_DIR"

last_run_day=''

while true; do
  now="$(date +%H:%M)"
  today="$(date +%Y-%m-%d)"

  if [ "$now" = "$BACKUP_AT" ] && [ "$today" != "$last_run_day" ]; then
    last_run_day="$today"
    take_backup || log "nightly backup failed"
  elif requested; then
    log "on-demand request from /sa/backups"
    take_backup || log "on-demand backup failed"
  fi

  sleep 55
done
