#!/bin/sh
# Creates one database and one login per service, so no service can read another's data.
set -e
for svc in auth catalog booking payment ticket notification tracking; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" <<SQL
CREATE USER ${svc}_svc WITH PASSWORD '${SERVICE_DB_PASSWORD:-railflow}';
CREATE DATABASE ${svc}_db OWNER ${svc}_svc;
REVOKE ALL ON DATABASE ${svc}_db FROM PUBLIC;
SQL
done
