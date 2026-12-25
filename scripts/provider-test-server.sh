#!/bin/sh
set -eu
set -a
. ./.env.local
. ./.local/test.env
set +a
unset OWNER_PASSWORD
export MAIL_PROVIDER=local PAYMENT_PROVIDER=simulator SHIPPING_PROVIDER=simulator
export DATABASE_URL="${DATABASE_URL}_test"
export STORE_ORIGIN=http://127.0.0.1:3412
exec node --import ./tests/provider-server.mjs node_modules/next/dist/bin/next start -p 3412 -H 127.0.0.1
