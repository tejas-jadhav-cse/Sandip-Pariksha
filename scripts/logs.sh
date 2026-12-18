#!/usr/bin/env bash
# Follow the production logs — Phase 2 §G4.4. Reading them: docs/runbook/logs.md.
#
#   scripts/logs.sh web                       follow the web app
#   scripts/logs.sh all                       follow every service
#   scripts/logs.sh worker --since 2h         the last two hours, then follow
#   scripts/logs.sh web --errors              warnings and errors only
#   scripts/logs.sh all --request 5f0c…       every line about one request
#   scripts/logs.sh caddy --no-follow --since 30m
#   scripts/logs.sh web --pretty              one readable line per entry (needs jq)
#
# Services: web realtime roadmaps worker backup caddy postgres redis storage, or all.
# The app services write one JSON object per line (lib/logger.ts); Caddy writes
# JSON access logs with request_id. Docker keeps 5 × 10 MB per service.
set -euo pipefail

usage() {
  sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'
  exit "${1:-0}"
}

[ $# -ge 1 ] || usage 1
service="$1"
shift

case "$service" in
  web | realtime | roadmaps | worker | backup | caddy | postgres | redis | storage) ;;
  all) service='' ;;
  -h | --help) usage 0 ;;
  *)
    echo "Unknown service: $service" >&2
    usage 1
    ;;
esac

since='15m'
follow='--follow'
errors=0
request=''
pretty=0
while [ $# -gt 0 ]; do
  case "$1" in
    --since)
      since="${2:?--since needs a value, e.g. 30m, 2h, 2026-12-18T09:00}"
      shift 2
      ;;
    --no-follow)
      follow=''
      shift
      ;;
    --errors)
      errors=1
      shift
      ;;
    --request)
      request="${2:?--request needs the ID from the System page or the X-Request-Id header}"
      shift 2
      ;;
    --pretty)
      pretty=1
      shift
      ;;
    -h | --help) usage 0 ;;
    *)
      echo "Unknown option: $1" >&2
      usage 1
      ;;
  esac
done

# A request ID is a UUID or similar; anything else is refused rather than
# passed to grep as a pattern.
if [ -n "$request" ] && ! [[ "$request" =~ ^[A-Za-z0-9._-]{8,64}$ ]]; then
  echo "That does not look like a request ID: $request" >&2
  exit 1
fi

if { [ "$errors" = 1 ] || [ "$pretty" = 1 ]; } && ! command -v jq > /dev/null; then
  echo '--errors and --pretty need jq: sudo apt-get install -y jq' >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
prefix='--no-log-prefix'
[ -z "$service" ] && prefix=''

# shellcheck disable=SC2086 # $follow and $prefix are empty or one flag
stream() { "$ROOT/scripts/dc.sh" logs $follow $prefix --since "$since" $service; }

# Each filter passes lines that are not JSON straight through (start-up
# banners, Postgres's own log), so nothing is hidden by accident.
by_request() {
  # awk, not grep: a literal match, flushed line by line, on GNU and BusyBox
  # alike, and no failing exit code when nothing matches yet.
  if [ -n "$request" ]; then awk -v id="$request" 'index($0, id) { print; fflush() }'; else cat; fi
}

by_level() {
  if [ "$errors" = 1 ]; then
    # Caddy logs every request at info; a 5xx answer counts as an error here.
    jq -rR --unbuffered '. as $line | (try fromjson catch null) as $j |
      if $j == null or ($j | type) != "object" then $line
      elif (($j.level // "") | tostring | ascii_downcase | test("warn|error|fatal"))
        or (($j.status // 0) >= 500) then $line
      else empty end'
  else
    cat
  fi
}

prettify() {
  if [ "$pretty" = 1 ]; then
    jq -rR --unbuffered '. as $line | (try fromjson catch null) as $j |
      if $j == null or ($j | type) != "object" then $line
      else [($j.at // (if ($j.ts | type) == "number" then ($j.ts | floor | todate) else "" end)), ($j.level // ""), ($j.service // $j.logger // ""),
            ($j.message // $j.msg // ""), (if $j.requestId then "req=\($j.requestId)" else "" end),
            (if $j.request_id then "req=\($j.request_id)" else "" end),
            (if $j.status then "status=\($j.status) \($j.request.method // "") \($j.request.uri // "")" else "" end),
            (if $j.error then "error=\($j.error)" else "" end)]
           | map(tostring) | map(select(. != "")) | join("  ") end'
  else
    cat
  fi
}

stream 2>&1 | by_request | by_level | prettify
