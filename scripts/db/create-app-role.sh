#!/usr/bin/env bash
# Creates (or rotates) the least-privilege `monmon_app` database role on one Neon branch and
# stores its connection string as that stage's SST DatabaseUrl secret. The password is generated
# here and never printed.
#
# Usage (from the repo root, signed in to AWS: `aws sso login --profile monmon`):
#   OWNER_URL='postgresql://neondb_owner:...@ep-xxx.../neondb?sslmode=require' \
#     AWS_PROFILE=monmon scripts/db/create-app-role.sh staging
#
# OWNER_URL is the branch OWNER connection string from the Neon console (the same value as the
# STAGING_/PRODUCTION_DATABASE_URL GitHub secret). Prefix the command with a space so it stays out
# of shell history. Needs psql (`brew install libpq`, or use the Docker container: see docs).
set -euo pipefail

stage="${1:-}"
if [[ "$stage" != "staging" && "$stage" != "production" ]]; then
  echo "Usage: OWNER_URL=... $0 staging|production" >&2
  exit 1
fi
if [[ -z "${OWNER_URL:-}" ]]; then
  echo "OWNER_URL is not set (the Neon owner connection string for the $stage branch)." >&2
  exit 1
fi

# 64 hex characters: URL-safe and well above Neon's password-strength rule.
password="$(openssl rand -hex 32)"

psql "$OWNER_URL" -X -q -v ON_ERROR_STOP=1 -v app_password="$password" \
  -f "$(dirname "$0")/app-role.sql"

# Same host, database and options as the owner URL, with the app role's credentials.
app_url="$(OWNER_URL="$OWNER_URL" APP_PASSWORD="$password" node -e '
  const u = new URL(process.env.OWNER_URL);
  u.username = "monmon_app";
  u.password = process.env.APP_PASSWORD;
  process.stdout.write(u.toString());
')"

# Piped on stdin so the value never appears in the process list.
printf '%s' "$app_url" | npx sst secret set DatabaseUrl --stage "$stage" >/dev/null
echo "DatabaseUrl for $stage now uses monmon_app. Redeploy $stage for the site to pick it up."
