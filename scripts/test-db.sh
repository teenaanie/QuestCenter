#!/bin/bash
# Runs the migrations, the seed and the access-rule tests on a throwaway local
# Postgres (never the live Supabase project). Needs Homebrew postgresql@17.
#   npm run test:db
set -euo pipefail
export LC_ALL="${LC_ALL:-en_US.UTF-8}"

PG_BIN="${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}"
DIR="$(mktemp -d)"
PORT="${TEST_DB_PORT:-5588}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

cleanup() { "$PG_BIN/pg_ctl" -D "$DIR/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT

"$PG_BIN/initdb" -D "$DIR/data" -U postgres -A trust >/dev/null
"$PG_BIN/pg_ctl" -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" -w start >/dev/null

psql() { "$PG_BIN/psql" -h "$DIR" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"; }

psql -f "$ROOT/supabase/tests/auth_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do psql -f "$f"; done
psql -f "$ROOT/supabase/seed.sql"
psql -f "$ROOT/supabase/tests/access_rules.sql" 2>&1 | sed -E "s/^psql:[^ ]+ (NOTICE|ERROR):  /\1 /"
psql -f "$ROOT/supabase/tests/access_online.sql" 2>&1 | sed -E "s/^psql:[^ ]+ (NOTICE|ERROR):  /\1 /"
echo "All access-rule tests passed."
