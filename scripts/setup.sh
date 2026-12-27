#!/bin/sh
set -eu
umask 077
node scripts/private.mjs
. ./.local/provision.env
. ./.env.local
[ "$STORE_MODE" = local ]
case "$DATABASE_URL" in postgres://hoa:*@127.0.0.1:55473/hoa) ;; *) exit 1;; esac
if ! docker inspect hoa-exhibition-db >/dev/null 2>&1; then
  docker run --name hoa-exhibition-db -d -e POSTGRES_PASSWORD="$DB_ROOT" -e POSTGRES_DB=hoa -p 127.0.0.1:55473:5432 -v hoa-exhibition-data:/var/lib/postgresql/data postgres:17-alpine
else
  docker start hoa-exhibition-db
fi
until docker exec hoa-exhibition-db pg_isready -h 127.0.0.1 -U postgres >/dev/null; do sleep 1; done
password=${DATABASE_URL#postgres://hoa:}
password=${password%%@*}
{ sed '/^commit;/d' db/schema.sql; cat db/providers.sql db/collection.sql; echo "commit;"; } | docker exec -i hoa-exhibition-db psql -v ON_ERROR_STOP=1 -U postgres -d hoa -v pass="$password" -v jobpass="$JOBS_PASSWORD"
node --env-file=.env.local --env-file=.local/provision.env scripts/seed.mjs
