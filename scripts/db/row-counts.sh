#!/usr/bin/env bash
# Prints the exact row count of every table in the public and drizzle schemas, one per line, as
# `schema.table<TAB>count`. Used to compare a database with a restored copy of it.
#
# Usage: DATABASE_URL='postgres://...' scripts/db/row-counts.sh
# PG_DOCKER=1 runs psql inside the local `postgres` Docker container instead of your own psql.
set -euo pipefail

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is not set." >&2
  exit 1
fi

repo_root="$(cd "$(dirname "$0")/../.." && pwd)"

# query_to_xml runs a count(*) per table, so the numbers are exact (not planner estimates).
sql="select table_schema || '.' || table_name,
       (xpath('/row/c/text()', query_to_xml(
         format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
     from information_schema.tables
     where table_schema in ('public', 'drizzle') and table_type = 'BASE TABLE'
     order by 1"

psql_args=(-X -q -v ON_ERROR_STOP=1 -At -F $'\t' --dbname "$DATABASE_URL" -c "$sql")

if [[ "${PG_DOCKER:-}" == "1" ]]; then
  docker compose -f "$repo_root/docker-compose.yml" exec -T postgres psql "${psql_args[@]}"
else
  psql "${psql_args[@]}"
fi
