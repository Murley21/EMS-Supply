#!/usr/bin/env bash
# Validates the migration against a throwaway local Postgres 16 with a minimal
# stand-in for Supabase's auth schema. Run: bash supabase/test_schema.sh
set -euo pipefail
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
DIR=$(mktemp -d)
cleanup() { su postgres -c "$PGBIN/pg_ctl -D $DIR/data stop -m immediate" >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
chown postgres "$DIR"
su postgres -c "$PGBIN/initdb -D $DIR/data -A trust" >/dev/null
su postgres -c "$PGBIN/pg_ctl -D $DIR/data -o '-k $DIR -p 54329 -c listen_addresses=' -l $DIR/log start -w" >/dev/null
PSQL="psql -h $DIR -p 54329 -U postgres -v ON_ERROR_STOP=1 -q"

$PSQL <<'SQL'
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth to authenticated;
SQL
$PSQL -f "$(dirname "$0")/migrations/0001_initial_schema.sql"

$PSQL <<'SQL'
grant select, insert, update, delete on all tables in schema public to authenticated;
insert into departments(id, name) values ('00000000-0000-0000-0000-00000000000a', 'Dept A'), ('00000000-0000-0000-0000-00000000000b', 'Dept B');
insert into employees(id, department_id, user_id, name, role) values
 ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', 'Medic A', 'paramedic'),
 ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1', 'Medic B', 'paramedic'),
 ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a3', 'Auditor A', 'auditor'),
 ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a4', 'Supply A', 'supply_manager');
insert into role_permissions values ('00000000-0000-0000-0000-00000000000a', 'paramedic', 'inventory.transfer'), ('00000000-0000-0000-0000-00000000000b', 'paramedic', 'inventory.transfer'),
 ('00000000-0000-0000-0000-00000000000a', 'supply_manager', 'inventory.transfer'), ('00000000-0000-0000-0000-00000000000a', 'supply_manager', 'inventory.transfer_restricted'),
 ('00000000-0000-0000-0000-00000000000a', 'supply_manager', 'inventory.receive'), ('00000000-0000-0000-0000-00000000000a', 'paramedic', 'checkoff.perform');
insert into locations(id, department_id, name, kind, restricted) values
 ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-00000000000a', 'Main Closet', 'closet', true),
 ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-00000000000a', 'M101', 'ambulance', false);
insert into products(id, department_id, name, tracking) values
 ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-00000000000a', '16g IV catheter', 'bulk'),
 ('00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-00000000000a', 'Zofran 4mg', 'individual');
insert into stock(department_id, location_id, product_id, qty) values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000201', 100);
insert into items(id, department_id, uid, product_id, location_id, lot, expiration) values
 ('00000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-00000000000a', 'MED-AAAAAA', '00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-000000000101', 'LOT1', '2027-01-31');
SQL

run_as() { $PSQL -tA -c "set role authenticated; set test.uid = '$1'; $2" 2>&1 || true; }
expect() { # name, expected substring, output
  if [[ "$3" == *"$2"* ]]; then echo "PASS  $1"; else echo "FAIL  $1 -> $3"; FAIL=1; fi
}
FAIL=0
A=00000000-0000-0000-0000-0000000000a1
B=00000000-0000-0000-0000-0000000000b1
AUD=00000000-0000-0000-0000-0000000000a3
SUP=00000000-0000-0000-0000-0000000000a4
MAIN=00000000-0000-0000-0000-000000000101
M101=00000000-0000-0000-0000-000000000102
IV=00000000-0000-0000-0000-000000000201
VIAL=00000000-0000-0000-0000-000000000301
R1=11111111-1111-1111-1111-111111111111

out=$(run_as $A "select transfer_inventory(gen_random_uuid(), '$MAIN', '$M101', '[{\"product_id\":\"$IV\",\"qty\":1}]', '{}')")
expect "paramedic cannot transfer out of Main Closet" "Only supply managers" "$out"
out=$(run_as $SUP "select transfer_inventory('$R1', '$MAIN', '$M101', '[{\"product_id\":\"$IV\",\"qty\":5}]', array['$VIAL']::uuid[]) is not null")
expect "transfer 5 catheters + 1 vial" "t" "$out"
out=$(run_as $A "select string_agg(l.name || '=' || s.qty, ',' order by l.name) from stock s join locations l on l.id = s.location_id where product_id = '$IV'")
expect "Main Closet 95, M101 5" "M101=5,Main Closet=95" "$out"
out=$(run_as $A "select location_id || ' ' || lot || ' ' || expiration from items where id = '$VIAL'")
expect "vial moved, lot/expiration kept" "$M101 LOT1 2027-01-31" "$out"
out=$(run_as $SUP "select transfer_inventory('$R1', '$MAIN', '$M101', '[{\"product_id\":\"$IV\",\"qty\":1}]', '{}')")
expect "same request cannot apply twice" "already completed" "$out"
out=$(run_as $SUP "select transfer_inventory(gen_random_uuid(), '$MAIN', '$M101', '[]', array['$VIAL']::uuid[])")
expect "same vial cannot transfer twice" "not in stock at the origin" "$out"
out=$(run_as $SUP "select transfer_inventory(gen_random_uuid(), '$MAIN', '$M101', '[{\"product_id\":\"$IV\",\"qty\":500}]', '{}')")
expect "no negative inventory" "Only 95 available" "$out"
out=$(run_as $SUP "select transfer_inventory(gen_random_uuid(), '$MAIN', '$M101', '[{\"product_id\":\"00000000-0000-0000-0000-000000000202\",\"qty\":3}]', '{}')")
expect "no bulk quantity for medications" "unit by unit" "$out"
out=$(run_as $AUD "select transfer_inventory(gen_random_uuid(), '$MAIN', '$M101', '[{\"product_id\":\"$IV\",\"qty\":1}]', '{}')")
expect "auditor cannot transfer" "permission" "$out"
out=$(run_as $B "select count(*) from stock")
expect "department B sees none of department A's stock" "0" "$out"
out=$(run_as $B "select transfer_inventory(gen_random_uuid(), '$MAIN', '$M101', '[{\"product_id\":\"$IV\",\"qty\":1}]', '{}')")
expect "department B cannot move department A's stock" "Location not found" "$out"
out=$(run_as $A "select transfer_inventory(gen_random_uuid(), '$M101', '$MAIN', '[{\"product_id\":\"$IV\",\"qty\":1}]', '{}') is not null")
expect "paramedic can transfer from M101 back to Main Closet" "t" "$out"
ZOF=00000000-0000-0000-0000-000000000202
out=$(run_as $SUP "select receive_inventory(gen_random_uuid(), '$MAIN', 'PS-1', '[{\"product_id\":\"$IV\",\"qty\":10}]', '[{\"product_id\":\"$ZOF\",\"count\":3,\"lot\":\"L9\",\"expiration\":\"2028-05-31\"}]') is not null")
expect "receive bulk + 3 individually registered units" "t" "$out"
out=$(run_as $A "select count(distinct uid) || '/' || count(*) from items where lot = 'L9' and location_id = '$MAIN'")
expect "3 units with unique ids share the lot" "3/3" "$out"
out=$(run_as $A "select receive_inventory(gen_random_uuid(), '$MAIN', '', '[{\"product_id\":\"$IV\",\"qty\":1}]', '[]')")
expect "paramedic cannot receive" "permission" "$out"
out=$(run_as $A "insert into checkoffs(id, department_id, location_id, employee_id, started_at, signature, lines, equipment) values (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '$M101', '00000000-0000-0000-0000-0000000000e1', now(), 'Medic A', '[]', '[]') returning 'ok'")
expect "paramedic can save own checkoff" "ok" "$out"
out=$(run_as $A "insert into checkoffs(id, department_id, location_id, employee_id, started_at, signature, lines, equipment) values (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '$M101', '00000000-0000-0000-0000-0000000000e4', now(), 'Someone Else', '[]', '[]') returning 'ok'")
expect "cannot sign a checkoff as another employee" "row-level security" "$out"
run_as $A "update stock set qty = 1000" >/dev/null
out=$(run_as $A "select max(qty) from stock")
expect "no direct quantity edits (RLS)" "106" "$out"
out=$($PSQL -tA -c "delete from transactions" 2>&1 || true)
expect "transaction history is append-only" "append-only" "$out"

exit $FAIL
