#!/usr/bin/env bash
# Creates the backup encryption key — Phase 2 §G3.1. Run once, on the server.
#
# Writes RESTIC_PASSWORD into .env.production and prints it ONE time. Every
# backup, local and off-site, is encrypted with it. Without it no backup can
# ever be read again — by anyone, including you. Store it offline (a password
# manager, and a printed copy in the principal's safe).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT/.env.production}"
[ -f "$ENV_FILE" ] || {
  echo "$ENV_FILE does not exist yet (docs/deploy/server-setup.md step 8)." >&2
  exit 1
}
current="$(grep -E '^RESTIC_PASSWORD=' "$ENV_FILE" | tail -n1 | cut -d= -f2- || true)"
if [ -n "$current" ] && [ "$current" != change-me ]; then
  echo 'RESTIC_PASSWORD is already set. It is not printed again; changing it would'
  echo 'make every existing backup unreadable. Nothing was changed.'
  exit 0
fi
key="$(openssl rand -base64 48 | tr -d '/+=\n' | cut -c1-40)"
if grep -qE '^RESTIC_PASSWORD=' "$ENV_FILE"; then
  sed -i "s/^RESTIC_PASSWORD=.*/RESTIC_PASSWORD=$key/" "$ENV_FILE"
else
  printf '\nRESTIC_PASSWORD=%s\n' "$key" >> "$ENV_FILE"
fi
printf '\n  Backup encryption key (shown once):\n\n      %s\n\n' "$key"
printf '  Write it down and store it OFFLINE now. Every backup is encrypted with it.\n'
printf '  If this server is lost, restoring needs this key and .env.production.\n'
printf '  Then clear the screen:  clear\n\n'
