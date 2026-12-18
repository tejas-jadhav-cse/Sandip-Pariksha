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

# The worker's ping (Phase 2 §G4.2). The worker has no route to the internet
# (G2), so it cannot ping healthchecks.io itself. Its resource watch writes a
# time stamp every 15 minutes; each new one under 20 minutes old is passed on
# here, as /fail when the disk or memory is critical. If the worker stops, the
# time stamp stops, the pings stop, and healthchecks.io e-mails the owner.
relayed_at=''
relay_worker() {
  [ -n "${WORKER_PING_URL:-}" ] || return 0
  row="$(sql "SELECT value->>'at', COALESCE(value->>'level', 'ok'),
         EXTRACT(EPOCH FROM now() - (value->>'at')::timestamptz)::int
         FROM \"Setting\" WHERE key = 'system.resources';" 2> /dev/null || true)"
  [ -n "$row" ] || return 0
  at="$(printf '%s' "$row" | cut -d'|' -f1)"
  level="$(printf '%s' "$row" | cut -d'|' -f2)"
  age="$(printf '%s' "$row" | cut -d'|' -f3)"
  [ "$at" != "$relayed_at" ] || return 0
  [ "${age:-9999}" -lt 1200 ] || return 0
  relayed_at="$at"
  suffix=''
  [ "$level" = critical ] && suffix='/fail'
  curl -fsS -m 10 --retry 3 -o /dev/null "$WORKER_PING_URL$suffix" ||
    log "could not ping the worker check ($level)"
}

last_run_day=''
tick=0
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
  # Every fifth minute: the worker's ping.
  tick=$((tick + 1))
  if [ $((tick % 10)) -eq 1 ]; then relay_worker || true; fi
  sleep 30
done
