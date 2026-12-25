#!/bin/sh
# Local synthetic data only. A dedicated scratch DB with a unique name is
# removed only after createdb succeeds. No existing database is overwritten.
set -eu
umask 077
mkdir -p .local
container=hoa-exhibition-db
name="hoa_rehearsal_$$"
archive=".local/$name.dump"
docker exec "$container" pg_dump -U postgres -Fc -d hoa_test > "$archive"
docker exec "$container" createdb -U postgres "$name"
trap 'docker exec "$container" dropdb -U postgres "$name"' EXIT
docker exec -i "$container" pg_restore --exit-on-error -U postgres -d "$name" < "$archive"
check="select json_build_array((select count(*) from products),(select sum(stock) from products),(select count(*) from orders),(select coalesce(sum(total),0) from orders),(select count(*) from events),(select count(*) from movements),(select count(*) from users),(select count(*) from provider_jobs),(select count(*) from deliveries),(select count(*) from carrier_events),(select count(*) from pg_policies where tablename in ('orders','shelf')))"
original=$(docker exec "$container" psql -U postgres -d hoa_test -Atc "$check")
restored=$(docker exec "$container" psql -U postgres -d "$name" -Atc "$check")
echo "products, stock, orders, gross order paise, events, stock movements, users, jobs, webhook deliveries, carrier events, RLS policies"
echo "source   $original"
echo "restored $restored"
test "$original" = "$restored"
echo 'Restore comparison passed'
