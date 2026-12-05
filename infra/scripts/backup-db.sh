#!/bin/sh
# Logical backup of the application database (runbook: backup and restore).
#
#   BACKUP_DATABASE_URL=postgres://app_migrator:...@host:5432/elearning \
#     infra/scripts/backup-db.sh elearning-2026-12-05.dump
#
# Custom format (compressed, restorable table by table). Owners and grants are left out
# so the dump restores into any cluster; `db:migrate` re-applies the runtime grants.
# The file holds learner data: store it encrypted, with the same access as production.
set -eu
out="${1:?usage: backup-db.sh <file.dump>}"
: "${BACKUP_DATABASE_URL:?set BACKUP_DATABASE_URL to the migrator connection string}"

pg_dump --format=custom --no-owner --no-privileges --file="$out" "$BACKUP_DATABASE_URL"
pg_restore --list "$out" >/dev/null # fails if the archive is unreadable
echo "backup written: $out ($(wc -c <"$out" | tr -d ' ') bytes)"
