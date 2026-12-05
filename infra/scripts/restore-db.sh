#!/bin/sh
# Restores a backup into an EMPTY database (runbook: backup and restore). Refuses a
# database that already has tables, so it can never overwrite live data.
#
#   RESTORE_DATABASE_URL=postgres://app_migrator:...@host:5432/elearning_restore \
#     infra/scripts/restore-db.sh elearning-2026-12-05.dump
#
# Then run `npm run db:migrate:prod -w @elearning/api` against the restored database to
# re-apply the runtime role's grants, and compare row counts with db-row-counts.sql.
set -eu
file="${1:?usage: restore-db.sh <file.dump>}"
: "${RESTORE_DATABASE_URL:?set RESTORE_DATABASE_URL to the migrator connection string}"

tables=$(psql "$RESTORE_DATABASE_URL" -Atc \
  "select count(*) from pg_tables where schemaname not in ('pg_catalog', 'information_schema')")
if [ "$tables" != "0" ]; then
  echo "refusing to restore: the target database already has $tables tables" >&2
  exit 1
fi
pg_restore --no-owner --no-privileges --exit-on-error --single-transaction \
  --dbname="$RESTORE_DATABASE_URL" "$file"
echo "restored $file"
