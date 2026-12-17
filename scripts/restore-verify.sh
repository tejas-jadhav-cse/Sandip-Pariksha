#!/usr/bin/env bash
# `pnpm restore:verify` — proves the latest backup can be restored, without
# touching the live data — Phase 2 §G3.3. See docker/backup/verify-restore.sh.
#
#   scripts/restore-verify.sh                  latest local snapshot
#   scripts/restore-verify.sh 4f9c2a1b         a particular one
#   scripts/restore-verify.sh latest offsite   the off-server copy
#
# Safe to run any time except during a live exam (it adds load). The result
# shows on /sa/backups and counts towards Launch readiness.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec "$ROOT/scripts/dc.sh" run --rm --no-deps --entrypoint verify-restore.sh backup "${1:-latest}" "${2:-local}"
