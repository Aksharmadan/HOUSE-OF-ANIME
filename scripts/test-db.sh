#!/bin/sh
set -eu
umask 077
node scripts/private.mjs
. ./.local/provision.env
. ./.env.local
[ "$STORE_MODE" = local ]
case "$DATABASE_URL" in postgres://hoa:*@127.0.0.1:55473/hoa) ;; *) exit 1;; esac
password=${DATABASE_URL#postgres://hoa:}
password=${password%%@*}
docker exec hoa-exhibition-db psql -U postgres -Atc "select 1 from pg_database where datname='hoa_test'" | grep -q 1 || docker exec hoa-exhibition-db createdb -U postgres hoa_test
{ sed '/^commit;/d' db/schema.sql; cat db/providers.sql db/collection.sql; echo "commit;"; } | docker exec -i hoa-exhibition-db psql -v ON_ERROR_STOP=1 -U postgres -d hoa_test -v pass="$password" -v jobpass="$JOBS_PASSWORD"
DATABASE_URL="${DATABASE_URL}_test" node --env-file=.env.local --env-file=.local/provision.env --env-file=.local/test.env scripts/seed.mjs
