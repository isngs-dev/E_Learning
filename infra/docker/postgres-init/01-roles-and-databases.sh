#!/bin/sh
# Runs once, when the local data volume is first created.
# Creates a migrator role (owns schema, runs DDL) and a runtime role (DML only).
# Runtime privileges are granted by the migration script, so local and hosted
# environments are configured by the same code.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v migrator_pw="$APP_MIGRATOR_PASSWORD" -v runtime_pw="$APP_RUNTIME_PASSWORD" <<'SQL'
CREATE ROLE app_migrator LOGIN PASSWORD :'migrator_pw';
CREATE ROLE app_runtime LOGIN PASSWORD :'runtime_pw';
CREATE DATABASE elearning_dev OWNER app_migrator;
CREATE DATABASE elearning_test OWNER app_migrator;
REVOKE ALL ON DATABASE elearning_dev FROM PUBLIC;
REVOKE ALL ON DATABASE elearning_test FROM PUBLIC;
SQL

for db in elearning_dev elearning_test; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" <<'SQL'
ALTER SCHEMA public OWNER TO app_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
SQL
done
