#!/bin/sh
# Only disposable fixtures in the dedicated local test database.
set -eu
docker exec hoa-exhibition-db psql -U postgres -d hoa_test -v ON_ERROR_STOP=1 -c "truncate collector_drops,exhibits,provider_jobs,deliveries,carrier_events,challenges,orders,events,media,products,movements,shelf,audit,coupons,users,sessions,rate_limits cascade"
sh scripts/test-db.sh
