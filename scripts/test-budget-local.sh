#!/usr/bin/env bash
# Run from the checkout root, after a build using the synthetic public configuration.
set -euo pipefail
: "${BUDGET_TEST_TOOLS:?Provide a test-only npm prefix with pg and playwright-core}"
export BUDGET_SCREENSHOTS="${BUDGET_SCREENSHOTS:-$(mktemp -d)}"
export BUDGET_DISPOSABLE_MARKER="$(node -p 'crypto.randomUUID()')"
work="$(mktemp -d)"
initdb -D "$work/db" -U postgres --no-locale -E UTF8 --auth=trust >/dev/null
pg_ctl -D "$work/db" -l "$work/db.log" -o "-c unix_socket_directories='' -c listen_addresses=127.0.0.1 -p 55517" start
trap 'if [[ -n "${server:-}" ]]; then kill "$server" 2>/dev/null || true; fi; pg_ctl -D "$work/db" -m fast stop' EXIT
python3 scripts/budget-baseline.py > "$work/baseline.sql"
node --input-type=module - "$work/baseline.sql" supabase/migrations/*_personal_budget_{ledger,reports,session_guard,msi,msi_edit}.sql sql/test/personal_budget.sql sql/test/personal_budget_msi.sql sql/test/personal_budget_msi_edit.sql <<'JS'
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
const {Client}=createRequire(resolve(process.env.BUDGET_TEST_TOOLS,'package.json'))('pg');
const db=new Client({host:'127.0.0.1',port:55517,user:'postgres',database:'postgres'});
await db.connect();
try {
  const shim=await readFile('sql/test/bootstrap_auth.sql','utf8');
  await db.query(shim.replace('DROP SCHEMA public;',''));
  for (const file of process.argv.slice(2)) await db.query(await readFile(file,'utf8'));
  await db.query('create table public.budget_disposable_guard(marker text)');
  await db.query('insert into public.budget_disposable_guard values ($1)',[process.env.BUDGET_DISPOSABLE_MARKER]);
} finally { await db.end(); }
JS
node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3100 > "$work/next.log" 2>&1 &
server=$!
for attempt in {1..50}; do
  if curl -fsS http://127.0.0.1:3100/login >/dev/null 2>&1; then break; fi
  sleep 1
done
kill -0 "$server"
node scripts/test-budget-browser.mjs
echo "Capturas en $BUDGET_SCREENSHOTS"
