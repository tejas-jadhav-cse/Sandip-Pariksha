#!/usr/bin/env bash
# Failure drills — Phase 2 §G5.2. The procedure and the expected results are in
# docs/runbook/failure-drills.md; run each one during a TEST exam (the load
# test's qqq-test-run, or a dry run with a few lab PCs), never a real one.
#
#   scripts/load/drill.sh status          services, health, the test exam
#   scripts/load/drill.sh worker-stop     drill 1: stop the worker
#   scripts/load/drill.sh worker-start    … and bring it back
#   scripts/load/drill.sh redis-restart   drill 2: restart Redis
#   scripts/load/drill.sh app-restart     drill 3: restart the web app and the live exam server
#   scripts/load/drill.sh disk-fill [91]  drill 5: fill the disk to 91 % (at most 93)
#   scripts/load/drill.sh disk-clear      … and give the space back
#
# Drill 4 (one student offline for 60 s) needs no command here: pull a lab
# PC's cable, or run the generator with --cut 60.
#
# Every command refuses while a real live exam is in its lobby, running or
# paused.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DC="$ROOT/scripts/dc.sh"
FILL_NAME='sujc-drill-fill'
TEST_CODE='qqq-test-run'

usage() {
  sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'
  exit "${1:-0}"
}

sql() {
  "$DC" exec -T -e Q="$1" postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "$Q"' | tr -d '\r'
}

refuse_if_real_exam() {
  local busy
  busy="$(sql "SELECT count(*) FROM \"LiveExam\" WHERE state IN ('LOBBY','LIVE','PAUSED') AND code <> '$TEST_CODE'")"
  if [ "${busy:-0}" != 0 ]; then
    echo "A real live exam is open ($busy). Drills wait until it has ended." >&2
    exit 3
  fi
}

health() {
  "$DC" exec -T web node -e \
    "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(b=>{console.log('web health: '+b.status);for(const[k,v]of Object.entries(b.checks))console.log('  '+k.padEnd(9)+(v.ok?'ok':'NOT OK')+(v.freePercent!=null?' ('+v.freePercent+' % free)':''))}).catch(e=>console.log('web health: unreachable ('+e.message+')'))" ||
    echo 'web health: the web container is not running'
}

status() {
  "$DC" ps --format 'table {{.Service}}\t{{.Status}}'
  echo
  health
  echo
  echo "Test exam $TEST_CODE: $(sql "SELECT state FROM \"LiveExam\" WHERE code = '$TEST_CODE'" || echo '?')"
  sql "SELECT '  ' || a.status || ': ' || count(*) FROM \"Attempt\" a JOIN \"LiveExam\" e ON e.id = a.\"liveExamId\" WHERE e.code = '$TEST_CODE' GROUP BY a.status" || true
  local fill
  fill="$(fill_path)"
  [ -f "$fill" ] && echo "Drill fill file present: $fill ($(du -h "$fill" | cut -f1)) — run disk-clear"
  return 0
}

# Where the fill file goes: on the filesystem that holds Docker's data, which
# is where the database, the files and the backups are.
fill_path() {
  local root mount
  root="$(docker info -f '{{.DockerRootDir}}' 2> /dev/null || echo /var/lib/docker)"
  mount="$(df --output=target "$root" | tail -1)"
  if [ -w /var/tmp ] && [ "$(df --output=target /var/tmp | tail -1)" = "$mount" ]; then
    echo "/var/tmp/$FILL_NAME"
  else
    echo "$mount/$FILL_NAME"
  fi
}

disk_fill() {
  local target="${1:-91}" path root size used avail want need
  if ! [[ "$target" =~ ^[0-9]+$ ]] || [ "$target" -lt 50 ] || [ "$target" -gt 93 ]; then
    echo 'The target is a whole percentage from 50 to 93.' >&2
    exit 1
  fi
  path="$(fill_path)"
  root="$(docker info -f '{{.DockerRootDir}}' 2> /dev/null || echo /var/lib/docker)"
  read -r size used avail < <(df -B1 --output=size,used,avail "$root" | tail -1)
  # df's percentage: used / (used + available).
  want=$(( (used + avail) * target / 100 ))
  need=$(( want - used ))
  if [ "$need" -le 0 ]; then
    echo "The disk is already at $(( 100 * used / (used + avail) )) %, at or above $target %."
    exit 0
  fi
  echo "Disk $(( 100 * used / (used + avail) )) % used of $(( size / 1073741824 )) GB; writing $(( need / 1048576 )) MB to $path to reach $target %."
  if ! fallocate -l "$need" "$path" 2> /dev/null; then
    sudo fallocate -l "$need" "$path"
  fi
  echo "Now $(df --output=pcent "$root" | tail -1 | tr -d ' ') used."
  echo
  echo 'What should happen (docs/runbook/failure-drills.md, drill 5):'
  echo '  - /sa/system shows a red "The disk is … full" banner at once (it measures on each view);'
  echo '  - /api/health?strict=1 answers 503, so UptimeRobot e-mails within 5 minutes;'
  echo "  - the worker's next resource watch (within 15 min; restart the worker for one in 30 s)"
  echo '    is relayed to healthchecks.io as /fail within 5 minutes after that.'
  echo
  echo 'GIVE THE SPACE BACK when done:  scripts/load/drill.sh disk-clear'
}

disk_clear() {
  local path
  path="$(fill_path)"
  if [ -f "$path" ]; then
    rm -f "$path" 2> /dev/null || sudo rm -f "$path"
    echo "Removed $path."
  else
    echo 'No fill file; nothing to clear.'
  fi
  df -h "$(docker info -f '{{.DockerRootDir}}' 2> /dev/null || echo /)" | tail -1
}

[ $# -ge 1 ] || usage 1
case "$1" in
  -h | --help) usage 0 ;;
  status) status ;;
  worker-stop) refuse_if_real_exam; "$DC" stop worker; echo 'Worker stopped. Bring it back with: scripts/load/drill.sh worker-start' ;;
  worker-start) "$DC" start worker; status ;;
  redis-restart) refuse_if_real_exam; "$DC" restart redis; sleep 5; status ;;
  app-restart) refuse_if_real_exam; "$DC" restart web realtime; sleep 10; status ;;
  disk-fill) refuse_if_real_exam; disk_fill "${2:-91}" ;;
  disk-clear) disk_clear ;;
  *) echo "Unknown drill: $1" >&2; usage 1 ;;
esac
