#!/usr/bin/env bash
# CPU, memory and database connections during a load test — Phase 2 §G5.1.
#
# Run on the server, in /srv/sujc-lms, while the generator runs elsewhere:
#
#   scripts/load/server-stats.sh                     # every 5 s until Ctrl+C
#   scripts/load/server-stats.sh --seconds 900 --out ~/load-stats.csv
#
# Every sample goes to a CSV (one row per container, plus one for the host
# and one for Postgres). On Ctrl+C or at --seconds it prints the peaks that
# docs/runbook/load-test-report.md asks for.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
every=5
seconds=0
out="$HOME/load-stats-$(date +%Y%m%d-%H%M).csv"
while [ $# -gt 0 ]; do
  case "$1" in
    --every) every="${2:?}"; shift 2 ;;
    --seconds) seconds="${2:?}"; shift 2 ;;
    --out) out="${2:?}"; shift 2 ;;
    -h | --help) sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

echo 'time,what,cpu_percent,memory_mb,detail' > "$out"
echo "Sampling every ${every}s into $out (Ctrl+C to stop)…"

# Docker reports "512MiB / 1.5GiB"; the first figure, in MB.
to_mb() {
  awk -v v="$1" 'BEGIN {
    n = v + 0; u = v; sub(/^[0-9.]+/, "", u)
    if (u ~ /^GiB|^GB/) n *= 1024; else if (u ~ /^KiB|^kB/) n /= 1024; else if (u ~ /^B/) n /= 1048576
    printf "%.0f", n }'
}

sample() {
  local now
  now="$(date -Iseconds)"
  docker stats --no-stream --format '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}' |
    while IFS='|' read -r name cpu mem; do
      printf '%s,%s,%s,%s,\n' "$now" "$name" "${cpu%\%}" "$(to_mb "${mem%% *}")" >> "$out"
    done
  # The host: CPU busy over one second from /proc/stat, memory used (not cache).
  local a b
  read -r -a a < /proc/stat; sleep 1; read -r -a b < /proc/stat
  local idle=$(( (b[4] + b[5]) - (a[4] + a[5]) )) total=0 i
  for i in 1 2 3 4 5 6 7 8; do total=$(( total + b[i] - a[i] )); done
  local busy=$(( total > 0 ? 100 * (total - idle) / total : 0 ))
  local used
  used="$(free -m | awk '/^Mem:/ {print $3}')"
  printf '%s,host,%s,%s,load %s\n' "$now" "$busy" "$used" "$(cut -d' ' -f1 /proc/loadavg)" >> "$out"
  # Postgres connections, by state.
  local conns
  local sql="SELECT count(*) || ' (' || count(*) FILTER (WHERE state = 'active') || ' active)' FROM pg_stat_activity WHERE datname = current_database()"
  conns="$("$ROOT/scripts/dc.sh" exec -T -e Q="$sql" postgres \
    sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "$Q"' 2> /dev/null | tr -d '\r' || echo '?')"
  printf '%s,postgres-connections,,,%s\n' "$now" "$conns" >> "$out"
}

peaks() {
  echo
  echo "Peaks during the run ($out):"
  awk -F, 'NR > 1 && $2 != "postgres-connections" {
      if ($3 + 0 > cpu[$2]) cpu[$2] = $3 + 0
      if ($4 + 0 > mem[$2]) mem[$2] = $4 + 0
    }
    NR > 1 && $2 == "postgres-connections" { split($5, c, " "); if (c[1] + 0 > conns) conns = c[1] + 0 }
    END {
      printf "  %-28s %9s %11s\n", "", "CPU %", "memory MB"
      for (n in cpu) printf "  %-28s %9.1f %11d\n", n, cpu[n], mem[n]
      printf "  %-28s %9s %11d\n", "postgres connections (max)", "", conns
    }' "$out"
}

trap 'peaks; exit 0' INT TERM
started="$(date +%s)"
while true; do
  sample
  if [ "$seconds" -gt 0 ] && [ $(( $(date +%s) - started )) -ge "$seconds" ]; then break; fi
  sleep "$every"
done
peaks
