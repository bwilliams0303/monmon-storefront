#!/usr/bin/env bash
# Runs a k6 load test against the local site or STAGING (never production).
#
#   scripts/load-test.sh <smoke|launch|viral> [local|staging] [extra k6 args...]
#   npm run load:smoke -- staging
#
# local   = http://localhost:3100 (start it with `npm run build` then `npx next start -p 3100`)
# staging = https://staging.wearmonmon.com, needs STAGING_PASSWORD in the gitignored .env.loadtest
#
# The script load-tests/journey.js also refuses any host except staging, localhost and 127.0.0.1.
# Full guide: docs/LOAD_TESTING.md

set -u

cd "$(dirname "$0")/.." 2>/dev/null || exit 1

profile="${1:-}"
target="${2:-local}"
[ "$#" -ge 2 ] && shift 2 || shift "$#"

case "$profile" in
  smoke | launch | viral) ;;
  *)
    echo "Usage: scripts/load-test.sh <smoke|launch|viral> [local|staging]" >&2
    exit 1
    ;;
esac

if ! command -v k6 >/dev/null 2>&1; then
  echo "k6 is not installed. Install it with:  brew install k6" >&2
  echo "Then run this again. Steps: docs/LOAD_TESTING.md" >&2
  exit 1
fi

case "$target" in
  local)
    url="http://localhost:3100"
    if ! curl -fsS -o /dev/null --max-time 5 "$url/"; then
      echo "Nothing is answering at $url." >&2
      echo "Start a production build there first:  npm run build && npx next start -p 3100" >&2
      exit 1
    fi
    ;;
  staging)
    url="https://staging.wearmonmon.com"
    if [ ! -f .env.loadtest ]; then
      echo "Missing .env.loadtest in the repo root. Create it with one line:" >&2
      echo "  STAGING_PASSWORD=<the staging password>" >&2
      echo "Type the password into the file yourself. See docs/LOAD_TESTING.md." >&2
      exit 1
    fi
    # Read the value without sourcing the file, and never print it.
    STAGING_PASSWORD=$(sed -n 's/^STAGING_PASSWORD=//p' .env.loadtest | tail -n 1)
    STAGING_PASSWORD=${STAGING_PASSWORD%\"}
    STAGING_PASSWORD=${STAGING_PASSWORD#\"}
    STAGING_PASSWORD=${STAGING_PASSWORD%\'}
    STAGING_PASSWORD=${STAGING_PASSWORD#\'}
    if [ -z "$STAGING_PASSWORD" ]; then
      echo ".env.loadtest has no STAGING_PASSWORD value. Add the line:" >&2
      echo "  STAGING_PASSWORD=<the staging password>" >&2
      exit 1
    fi
    export STAGING_PASSWORD

    if [ "$profile" = "launch" ] || [ "$profile" = "viral" ]; then
      echo "About to run the '$profile' load test against STAGING ($url)."
      if [ "$profile" = "launch" ]; then
        echo "It takes about 18 minutes, with up to 300 simulated shoppers at once."
      else
        echo "It takes about 17 minutes, with up to 1,000 simulated shoppers at once."
        echo "It is meant to push the site until it struggles."
      fi
      echo "Staging runs need the owner's go-ahead. Production is never tested."
      printf "Type yes to start: "
      read -r answer
      if [ "$answer" != "yes" ]; then
        echo "Not started."
        exit 1
      fi
    fi
    ;;
  *)
    echo "Target must be 'local' or 'staging'." >&2
    exit 1
    ;;
esac

mkdir -p load-test-results
echo "Running the '$profile' profile against $url"
TARGET_URL="$url" PROFILE="$profile" exec k6 run "$@" load-tests/journey.js
