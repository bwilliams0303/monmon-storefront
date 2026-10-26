#!/usr/bin/env bash
# Writes a custom-format pg_dump of one database to a file. The same kind of dump the nightly
# Backup workflow uploads to S3, so restore-backup.sh can restore either. Use it for manual
# backups (for example right before a risky change) and for restore rehearsals.
#
# Usage (from the repo root):
#   DATABASE_URL='postgres://...' scripts/db/backup-local.sh [output-file]
#
# The output file defaults to ./db-<UTC timestamp>.dump. The connection string is read from the
# environment and never printed. Prefix the command with a space to keep it out of shell history.
#
# PG_DOCKER=1 runs pg_dump inside the local `postgres` Docker container (docker-compose.yml) so
# the pg_dump version matches the server (17). Use it for the local database. Without it, the
# pg_dump on your PATH is used: version 18 or newer for Neon (which runs 18).
set -euo pipefail

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is not set (the connection string of the database to back up)." >&2
  exit 1
fi

out="${1:-db-$(date -u +%Y%m%dT%H%M%SZ).dump}"
if [[ -e "$out" ]]; then
  echo "Refusing to overwrite $out." >&2
  exit 1
fi

repo_root="$(cd "$(dirname "$0")/../.." && pwd)"

# --no-owner / --no-privileges: a dump that restores into any database, whatever its roles.
dump_args=(--format=custom --no-owner --no-privileges --dbname "$DATABASE_URL")

tmp="$out.partial"
trap 'rm -f -- "$tmp"' EXIT

if [[ "${PG_DOCKER:-}" == "1" ]]; then
  docker compose -f "$repo_root/docker-compose.yml" exec -T postgres pg_dump "${dump_args[@]}" >"$tmp"
else
  pg_dump "${dump_args[@]}" >"$tmp"
fi

mv -- "$tmp" "$out"
trap - EXIT
echo "Wrote $out ($(wc -c <"$out" | tr -d ' ') bytes)."
