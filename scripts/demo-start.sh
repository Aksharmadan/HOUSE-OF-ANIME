#!/bin/sh
set -eu
umask 077
cd /app
: "${PORT:=10000}"
export STORE_MODE=local PAYMENT_PROVIDER=simulator SHIPPING_PROVIDER=simulator MAIL_PROVIDER=local
unset RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET SHIPROCKET_API_EMAIL SHIPROCKET_API_PASSWORD
export STORE_ORIGIN="${RENDER_EXTERNAL_URL:-http://127.0.0.1:$PORT}"
export OWNER_EMAIL=owner@example.test
export HOSTED_DEMO=1
export OWNER_PASSWORD="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
export DB_ROOT="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
export JOBS_PASSWORD="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
export SANDBOX_SECRET="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
export OWNER_TOTP_SECRET="$(node --input-type=module -e 'import { Secret } from "otpauth";process.stdout.write(new Secret({ size: 20 }).base32)')"
store_password="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
if [ -n "${NEON_DATABASE_URL:-}" ]; then
  demo_mode=neon
  export STORE_MODE=neon_demo
  store_password="$(node scripts/neon-url.mjs hoa password)"
  export JOBS_PASSWORD="$(node scripts/neon-url.mjs hoa_jobs password)"
  export DATABASE_URL="$(node scripts/neon-url.mjs hoa url)"
  export JOBS_DATABASE_URL="$(node scripts/neon-url.mjs hoa_jobs url)"
  { sed '/^commit;/d' db/schema.sql; cat db/providers.sql db/collection.sql; printf 'commit;\n'; } |
    PGDATABASE="$NEON_DATABASE_URL" psql -q -v ON_ERROR_STOP=1 -v pass="$store_password" -v jobpass="$JOBS_PASSWORD"
else
  demo_mode=local
  export DATABASE_URL="postgres://hoa:$store_password@127.0.0.1:55473/hoa"
  postgres_bin="$(find /usr/lib/postgresql -name initdb | head -n 1)"
  postgres_bin="$(dirname "$postgres_bin")"
  demo_data="$(mktemp -d)"
  chown postgres:postgres "$demo_data"
  printf '%s\n' "$DB_ROOT" > "$demo_data/root-password"
  chown postgres:postgres "$demo_data/root-password"
  gosu postgres "$postgres_bin/initdb" -D "$demo_data/db" -U postgres -A scram-sha-256 --pwfile="$demo_data/root-password" >/dev/null
  rm "$demo_data/root-password"
  gosu postgres "$postgres_bin/pg_ctl" -D "$demo_data/db" -o "-h 127.0.0.1 -p 55473 -k $demo_data" -l "$demo_data/postgres.log" -w start >/dev/null
  export PGPASSWORD="$DB_ROOT"
  createdb -h 127.0.0.1 -p 55473 -U postgres hoa
  { sed '/^commit;/d' db/schema.sql; cat db/providers.sql db/collection.sql; printf 'commit;\n'; } |
    psql -q -h 127.0.0.1 -p 55473 -U postgres -d hoa -v ON_ERROR_STOP=1 -v pass="$store_password" -v jobpass="$JOBS_PASSWORD"
fi
node scripts/seed.mjs
unset OWNER_PASSWORD DB_ROOT PGPASSWORD NEON_DATABASE_URL
if [ -n "${DEMO_PERSISTENCE_CHECK:-}" ]; then
  node --import tsx scripts/demo-persistence.ts
fi
if [ "$demo_mode" = local ]; then
  node --import tsx scripts/worker.ts &
  worker_pid=$!
fi
node_modules/.bin/next start -H 0.0.0.0 -p "$PORT" &
next_pid=$!
stop_demo() {
  kill "$next_pid" 2>/dev/null || true
  if [ "$demo_mode" = local ]; then
    kill "$worker_pid" 2>/dev/null || true
    gosu postgres "$postgres_bin/pg_ctl" -D "$demo_data/db" -m fast -w stop >/dev/null
  fi
}
trap stop_demo TERM INT
wait "$next_pid"
