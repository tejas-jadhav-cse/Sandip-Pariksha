#!/bin/sh
# Shared by every backup script (Phase 2 §G3). POSIX sh: the image is Alpine.
#
# Environment (docker/compose.prod.yml):
#   PGHOST PGUSER PGPASSWORD PGDATABASE      the live database
#   RESTIC_PASSWORD                          the encryption key (never in Git)
#   RESTIC_REPOSITORY                        the local repository
#   RESTIC_OFFSITE_REPOSITORY                optional off-server repository
#   OFFSITE_AWS_ACCESS_KEY_ID / _SECRET      for an s3: off-site repository
#   RCLONE_CONFIG_STORE_*                    the object store, as rclone sees it
#   S3_BUCKET                                the bucket to mirror
#   BACKUP_PING_URL                          optional healthchecks.io check URL

set -eu

# shellcheck disable=SC2034 # WORK and MIRROR are used by the scripts that source this file
WORK=/backups/work
# shellcheck disable=SC2034
MIRROR=/backups/mirror
export RESTIC_CACHE_DIR=/backups/cache
export RESTIC_COMPRESSION=auto

# No rclone.conf mounted (no Google Drive target): an empty one, so rclone
# does not warn on every run. The object store itself is configured by env.
if [ ! -f "${RCLONE_CONFIG:-/nonexistent}" ]; then
  export RCLONE_CONFIG=/tmp/rclone-empty.conf
  : > "$RCLONE_CONFIG"
fi

log() { printf '%s backup: %s\n' "$(date -Iseconds)" "$*"; }

# One SQL statement against the live database, quietly.
sql() { psql -v ON_ERROR_STOP=1 -qtAX -c "$1"; }

# Writes a JSON value into the Setting table: setting <key> <json>.
setting() {
  value="$(printf '%s' "$2" | sed "s/'/''/g")"
  sql "INSERT INTO \"Setting\" (key, value) VALUES ('$1', '$value'::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;" > /dev/null
}

# restic against the off-site repository. The credentials for an s3: target
# are mapped to the names restic reads, only for this call.
# Oracle Object Storage (and most S3 look-alikes) want path-style addresses
# and a region; both are harmless for real S3.
offsite() {
  case "$RESTIC_OFFSITE_REPOSITORY" in
    s3:*) set -- -o s3.bucket-lookup=path "$@" ;;
  esac
  AWS_ACCESS_KEY_ID="${OFFSITE_AWS_ACCESS_KEY_ID:-}" \
    AWS_SECRET_ACCESS_KEY="${OFFSITE_AWS_SECRET_ACCESS_KEY:-}" \
    AWS_DEFAULT_REGION="${OFFSITE_AWS_REGION:-us-east-1}" \
    RESTIC_FROM_REPOSITORY="$RESTIC_REPOSITORY" \
    RESTIC_FROM_PASSWORD="$RESTIC_PASSWORD" \
    restic -r "$RESTIC_OFFSITE_REPOSITORY" "$@"
}

# Retention (Phase 2 §G3.2): 7 daily, 4 weekly, 6 monthly.
# shellcheck disable=SC2034
KEEP="--keep-daily 7 --keep-weekly 4 --keep-monthly 6"

ping_check() {
  [ -n "${BACKUP_PING_URL:-}" ] || return 0
  curl -fsS -m 10 --retry 3 -o /dev/null "$BACKUP_PING_URL$1" || log "could not ping $BACKUP_PING_URL$1"
}

require_key() {
  if [ -z "${RESTIC_PASSWORD:-}" ]; then
    log 'RESTIC_PASSWORD is not set; run scripts/backup-key.sh on the server'
    exit 2
  fi
}
