#!/bin/sh
# The backup container's main loop — Phase 2 §G3.1.
#
# Nightly at BACKUP_AT (local time, default 02:30 IST), and on demand when
# /sa/backups sets `backup.requestedAt`. A container on a loop rather than the
# host's cron: a rebuilt VM should not quietly lose its backups with its
# crontab. One program is responsible for every backup this system has.

. /usr/local/bin/lib.sh

BACKUP_AT="${BACKUP_AT:-02:30}"
log "watching: nightly at $BACKUP_AT ($(date +%Z)), on-demand from /sa/backups"
[ -n "${RESTIC_OFFSITE_REPOSITORY:-}" ] && log "off-site copy: $RESTIC_OFFSITE_REPOSITORY" ||
  log 'off-site copy: not configured (see docs/deploy/backups.md)'
touch /tmp/alive

requested() {
  value="$(sql "SELECT value #>> '{}' FROM \"Setting\" WHERE key = 'backup.requestedAt';" 2> /dev/null || true)"
  [ -n "$value" ] || return 1
  sql "DELETE FROM \"Setting\" WHERE key = 'backup.requestedAt';" > /dev/null 2>&1 || true
  return 0
}

last_run_day=''
while true; do
  touch /tmp/alive
  now="$(date +%H:%M)"
  today="$(date +%Y-%m-%d)"
  if [ "$now" = "$BACKUP_AT" ] && [ "$today" != "$last_run_day" ]; then
    last_run_day="$today"
    /usr/local/bin/backup-now.sh nightly || true
  elif requested; then
    log 'on-demand request from /sa/backups'
    /usr/local/bin/backup-now.sh manual || true
  fi
  sleep 30
done
