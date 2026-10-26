#!/usr/bin/env bash
# Restores a custom-format dump (from the nightly Backup workflow or backup-local.sh) into a
# database, then prints a row count for every table as a sanity check.
#
# Usage (from the repo root):
#   TARGET_DATABASE_URL='postgres://user:pass@localhost:5432/scratch' \
#     scripts/db/restore-backup.sh <dump file | s3://bucket/key> [--i-know-this-is-not-local]
#
# - The target database is created if it doesn't exist. Existing objects in it are DROPPED and
#   replaced (pg_restore --clean --if-exists), so never point this at data you want to keep.
# - Safety: the target host must be localhost, 127.0.0.1 or ::1. Restoring anywhere else (for
#   example a Neon branch) needs the explicit --i-know-this-is-not-local flag.
# - An s3:// source is downloaded first with the AWS CLI; sign in and pick the profile
#   (`aws sso login --profile monmon`, then AWS_PROFILE=monmon). Needs read access to the bucket.
# - PG_DOCKER=1 runs psql and pg_restore inside the local `postgres` Docker container, so their
#   version matches the server (17). Use it with the local Docker database. Without it, psql and
#   pg_restore must be on your PATH: version 18 or newer for a Neon dump (Neon runs 18).
# - Connection strings come from the environment and are never printed. Prefix the command with a
#   space to keep it out of shell history.
set -euo pipefail

src=""
allow_remote=0
for arg in "$@"; do
  case "$arg" in
    --i-know-this-is-not-local) allow_remote=1 ;;
    -*) echo "Unknown option: $arg" >&2; exit 1 ;;
    *)
      if [[ -n "$src" ]]; then echo "Only one dump file is allowed." >&2; exit 1; fi
      src="$arg"
      ;;
  esac
done

if [[ -z "$src" ]]; then
  echo "Usage: TARGET_DATABASE_URL=... $0 <dump file | s3://bucket/key> [--i-know-this-is-not-local]" >&2
  exit 1
fi
if [[ -z "${TARGET_DATABASE_URL:-}" ]]; then
  echo "TARGET_DATABASE_URL is not set (the database to restore INTO)." >&2
  exit 1
fi

# Split the target URL into: everything up to the database name, the database name, the query.
url_re='^(postgres(ql)?://[^/]*)/([^?]*)(\?.*)?$'
if [[ ! "$TARGET_DATABASE_URL" =~ $url_re ]]; then
  echo "TARGET_DATABASE_URL is not a postgres:// URL with a database name." >&2
  exit 1
fi
base="${BASH_REMATCH[1]}"
db_name="${BASH_REMATCH[3]}"
query="${BASH_REMATCH[4]:-}"

if [[ ! "$db_name" =~ ^[A-Za-z0-9_]+$ ]]; then
  echo "The target database name must be letters, digits and underscores only." >&2
  exit 1
fi

# Host = the part after any user:password@, without the port.
authority="${base#*://}"
hostport="${authority##*@}"
if [[ "$hostport" == \[* ]]; then
  host="${hostport%%]*}]"
else
  host="${hostport%%:*}"
fi
is_local=0
case "$host" in
  localhost | 127.0.0.1 | "[::1]") is_local=1 ;;
esac

if [[ $is_local -eq 0 && $allow_remote -eq 0 ]]; then
  echo "Refusing: the target host is $host, not local. Restoring replaces what is in the target." >&2
  echo "To restore to a non-local database anyway, add --i-know-this-is-not-local." >&2
  exit 1
fi
if [[ $is_local -eq 0 ]]; then
  echo "WARNING: restoring into $db_name on $host (not local). Existing objects there will be dropped."
fi

repo_root="$(cd "$(dirname "$0")/../.." && pwd)"

# Run a Postgres client tool locally or inside the Docker container.
pg() {
  if [[ "${PG_DOCKER:-}" == "1" ]]; then
    docker compose -f "$repo_root/docker-compose.yml" exec -T postgres "$@"
  else
    "$@"
  fi
}

tmp_dir="$(mktemp -d)"
trap 'rm -rf -- "$tmp_dir"' EXIT

dump="$src"
if [[ "$src" == s3://* ]]; then
  dump="$tmp_dir/backup.dump"
  echo "Downloading the dump from S3..."
  aws s3 cp "$src" "$dump" --only-show-errors
fi
if [[ ! -s "$dump" ]]; then
  echo "The dump file is missing or empty." >&2
  exit 1
fi

# Create the target database if needed, using the server's maintenance database.
admin_url="$base/postgres$query"
exists="$(pg psql -X -q -At --dbname "$admin_url" -c "select 1 from pg_database where datname = '$db_name'")"
if [[ -z "$exists" ]]; then
  echo "Creating database $db_name..."
  pg psql -X -q -v ON_ERROR_STOP=1 --dbname "$admin_url" -c "create database \"$db_name\""
fi

echo "Restoring $(basename "$dump") into $db_name..."
# One transaction and stop at the first error: a failed restore leaves the target as it was.
# stdin (not a path) so it also works when pg_restore runs inside the Docker container.
pg pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error --single-transaction \
  --dbname "$TARGET_DATABASE_URL" <"$dump"

echo
echo "Restore finished. Row counts in $db_name:"
DATABASE_URL="$TARGET_DATABASE_URL" "$(dirname "$0")/row-counts.sh" | column -t -s $'\t'
echo
echo "Check that the key tables look right: orders, customers, products, variants, discount_codes."
