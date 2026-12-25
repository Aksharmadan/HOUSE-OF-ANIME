#!/bin/sh
set -eu
set -a
. ./.env.local
. ./.local/test.env
set +a
unset OWNER_PASSWORD
export MAIL_PROVIDER=local PAYMENT_PROVIDER=simulator SHIPPING_PROVIDER=simulator
export STORE_ORIGIN=http://127.0.0.1:3411
export DATABASE_URL="${DATABASE_URL}_test"
exec ./node_modules/.bin/next start -p 3411 -H 127.0.0.1
