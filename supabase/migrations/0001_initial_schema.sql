-- EMS Inventory — initial Supabase/Postgres schema.
-- NOT YET DEPLOYED. The current prototype stores data in the browser / private
-- preview. This schema is the target backend shared by web, iPhone and Android.
--
-- Principles
--  * Every row belongs to a department; row-level security (RLS) isolates departments.
--  * Inventory quantities change ONLY through SECURITY DEFINER functions that check
--    permissions, lock rows and validate before writing (atomic transactions).
--  * Transactions and audit entries are append-only: no UPDATE or DELETE.
--  * Each individually tracked unit has barcode, QR uid, serial and a reserved RFID EPC.

create extension if not exists pgcrypto;

-- ------------------------------------------------------------------ tenancy & people
create table departments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table employees (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references departments(id),
  user_id uuid unique,                 -- auth.users.id (Supabase Auth)
  name text not null,
  role text not null check (role in ('admin','supply_manager','supervisor','paramedic','emt','auditor')),
  active boolean not null default true
);
create index on employees(department_id);

-- Configurable role → permission matrix per department
create table role_permissions (
  department_id uuid not null references departments(id),
  role text not null,
  permission text not null,
  primary key (department_id, role, permission)
);

-- The calling employee (from the signed-in Supabase user)
create or replace function app_employee() returns employees
language sql stable security definer set search_path = public as $$
  select * from employees where user_id = auth.uid() and active limit 1
$$;

create or replace function app_department_id() returns uuid
language sql stable security definer set search_path = public as $$
  select department_id from employees where user_id = auth.uid() and active limit 1
$$;

create or replace function app_can(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from employees e join role_permissions rp
      on rp.department_id = e.department_id and rp.role = e.role
    where e.user_id = auth.uid() and e.active and rp.permission = p)
$$;

-- ------------------------------------------------------------------ locations & layout
create table locations (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references departments(id),
  name text not null,
  kind text not null check (kind in ('closet','ambulance')),
  archived boolean not null default false,
  restricted boolean not null default false,   -- stockroom: only 'inventory.transfer_restricted' may transfer out
  equipment_checks text[] not null default '{}', -- equipment readiness items on the daily checkoff
  sort int not null default 0
);
create unique index locations_name_active on locations(department_id, lower(name)) where not archived;

-- One universal storage section (cabinet, drawer, shelf, bag...)
create table sections (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references departments(id),
  location_id uuid not null references locations(id),
  name text not null,
  sort int not null default 0,
  unique (location_id, name)
);

-- ------------------------------------------------------------------ catalog
create table products (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references departments(id),
  name text not null check (length(trim(name)) > 0),
  category text not null default '',
  manufacturer text not null default '',
  manufacturer_part text not null default '',
  vendor text not null default '',
  vendor_item text not null default '',
  photo_path text,                                  -- Supabase Storage object
  unit_cost numeric(12,4) not null default 0 check (unit_cost >= 0),
  package_qty int not null default 1 check (package_qty >= 0),
  case_qty int not null default 1 check (case_qty >= 0),
  tracking text not null check (tracking in ('bulk','individual')),
  track_expiration boolean not null default false,
  track_lot boolean not null default false,
  controlled boolean not null default false,
  archived boolean not null default false
);

-- Primary barcode + aliases; a code maps to one product per department
create table product_barcodes (
  department_id uuid not null references departments(id),
  code text not null,
  product_id uuid not null references products(id),
  is_primary boolean not null default false,
  primary key (department_id, code)
);

-- Product at a location: layout slot, min/max, bulk quantity, bin barcode
create table stock (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references departments(id),
  location_id uuid not null references locations(id),
  product_id uuid not null references products(id),
  section_id uuid references sections(id) on delete set null,
  sort int not null default 0,
  qty int not null default 0 check (qty >= 0),      -- never negative
  min_qty int not null default 0 check (min_qty >= 0),
  max_qty int not null default 0 check (max_qty >= 0),
  bin_barcode text not null default '',
  check_mode text not null default 'count' check (check_mode in ('count','scan','confirm','skip')),
  unique (location_id, product_id)
);

-- Individually tracked units (medications)
create table items (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references departments(id),
  uid text not null,                                 -- printed on internal QR label
  product_id uuid not null references products(id),
  location_id uuid not null references locations(id),
  status text not null default 'in_stock' check (status in ('in_stock','administered','wasted','disposed','removed')),
  lot text not null default '',
  expiration date,
  serial text not null default '',
  manufacturer_barcode text not null default '',
  rfid_epc text,                                     -- reserved for future RFID
  received_at timestamptz not null default now(),
  unique (department_id, uid),
  unique (department_id, rfid_epc)
);
create index on items(location_id, product_id) where status = 'in_stock';
create index on items(expiration) where status = 'in_stock';

-- ------------------------------------------------------------------ history (append-only)
create table transactions (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references departments(id),
  request_id uuid not null,                          -- client idempotency key
  type text not null check (type in ('transfer','receive','adjust')),
  at timestamptz not null default now(),
  employee_id uuid not null references employees(id),
  from_location_id uuid references locations(id),
  to_location_id uuid references locations(id),
  reason text not null default '',
  unique (department_id, request_id)
);

create table transaction_lines (
  id bigserial primary key,
  transaction_id uuid not null references transactions(id),
  product_id uuid not null references products(id),
  qty int not null check (qty > 0),
  item_ids uuid[] not null default '{}'
);

-- Daily checkoffs (append-only) and replenishment requests
create table checkoffs (
  id uuid primary key,
  department_id uuid not null references departments(id),
  location_id uuid not null references locations(id),
  employee_id uuid not null references employees(id),
  started_at timestamptz not null,
  completed_at timestamptz not null default now(),
  signature text not null check (length(trim(signature)) > 0),
  lines jsonb not null,        -- [{product_id, mode, expected, found, status, damaged, note, scanned_item_ids, expired_item_ids}]
  equipment jsonb not null,    -- [{name, ok, note}]
  notes text not null default ''
);
create index on checkoffs(location_id, completed_at);

create table replenishment_requests (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references departments(id),
  location_id uuid not null references locations(id),
  employee_id uuid not null references employees(id),
  checkoff_id uuid references checkoffs(id),
  source_location_id uuid not null references locations(id), -- supply closet the request goes to
  created_at timestamptz not null default now(),
  lines jsonb not null,        -- [{product_id, qty}]
  status text not null default 'open' check (status in ('open','filled','cancelled')),
  closed_at timestamptz,
  closed_by uuid references employees(id),
  note text not null default ''
);

create table audit_log (
  id bigserial primary key,
  department_id uuid not null references departments(id),
  at timestamptz not null default now(),
  employee_id uuid references employees(id),
  action text not null,
  detail text not null default ''
);

create or replace function forbid_change() returns trigger language plpgsql as $$
begin
  raise exception 'History is append-only: record a correcting transaction instead';
end $$;
create trigger transactions_append_only before update or delete on transactions for each row execute function forbid_change();
create trigger transaction_lines_append_only before update or delete on transaction_lines for each row execute function forbid_change();
create trigger checkoffs_append_only before update or delete on checkoffs for each row execute function forbid_change();
create trigger audit_append_only before update or delete on audit_log for each row execute function forbid_change();

-- ------------------------------------------------------------------ row-level security
do $$
declare t text;
begin
  foreach t in array array['employees','role_permissions','locations','sections','products','product_barcodes','stock','items','transactions','audit_log','checkoffs','replenishment_requests'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select to authenticated using (department_id = app_department_id())', t || '_read', t);
  end loop;
end $$;
alter table departments enable row level security;
create policy departments_read on departments for select to authenticated using (id = app_department_id());
alter table transaction_lines enable row level security;
create policy transaction_lines_read on transaction_lines for select to authenticated
  using (exists (select 1 from transactions t where t.id = transaction_id and t.department_id = app_department_id()));

-- Catalog / layout writes allowed directly with the right permission (same department only).
create policy products_write on products for all to authenticated
  using (department_id = app_department_id() and app_can('catalog.edit'))
  with check (department_id = app_department_id() and app_can('catalog.edit'));
create policy barcodes_write on product_barcodes for all to authenticated
  using (department_id = app_department_id() and app_can('catalog.edit'))
  with check (department_id = app_department_id() and app_can('catalog.edit'));
create policy locations_write on locations for all to authenticated
  using (department_id = app_department_id() and app_can('locations.manage'))
  with check (department_id = app_department_id() and app_can('locations.manage'));
create policy sections_write on sections for all to authenticated
  using (department_id = app_department_id() and app_can('layout.edit'))
  with check (department_id = app_department_id() and app_can('layout.edit'));
create policy checkoffs_insert on checkoffs for insert to authenticated
  with check (department_id = app_department_id() and app_can('checkoff.perform') and employee_id = (app_employee()).id);
create policy replenishment_insert on replenishment_requests for insert to authenticated
  with check (department_id = app_department_id() and app_can('checkoff.perform') and employee_id = (app_employee()).id);
create policy replenishment_close on replenishment_requests for update to authenticated
  using (department_id = app_department_id() and app_can('replenishment.manage') and status = 'open')
  with check (department_id = app_department_id());
-- stock, items, transactions, audit_log: NO direct write policies. Use the functions below.

-- ------------------------------------------------------------------ atomic transfer
-- p_bulk: [{"product_id": "...", "qty": 5}, ...]
create or replace function transfer_inventory(p_request_id uuid, p_from uuid, p_to uuid, p_bulk jsonb, p_item_ids uuid[], p_note text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me employees := app_employee();
  tx_id uuid;
  line record;
  avail int;
  moved int;
begin
  if me.id is null then raise exception 'Not signed in'; end if;
  if not app_can('inventory.transfer') then raise exception 'You do not have permission to do that.'; end if;
  if p_from = p_to then raise exception 'Origin and destination must be different.'; end if;
  if not exists (select 1 from locations where id = p_from and department_id = me.department_id and not archived)
     or not exists (select 1 from locations where id = p_to and department_id = me.department_id and not archived) then
    raise exception 'Location not found.';
  end if;
  if (select restricted from locations where id = p_from) and not app_can('inventory.transfer_restricted') then
    raise exception 'Only supply managers and administrators can transfer out of this location.';
  end if;

  -- idempotency: the same request can only ever apply once
  insert into transactions(department_id, request_id, type, employee_id, from_location_id, to_location_id, reason)
  values (me.department_id, p_request_id, 'transfer', me.id, p_from, p_to, coalesce(p_note, ''))
  on conflict (department_id, request_id) do nothing
  returning id into tx_id;
  if tx_id is null then raise exception 'This transfer was already completed.'; end if;

  -- bulk lines (merged per product); rows locked to serialise concurrent users
  for line in
    select (b->>'product_id')::uuid as product_id, sum((b->>'qty')::int) as qty
    from jsonb_array_elements(coalesce(p_bulk, '[]'::jsonb)) b group by 1
  loop
    if line.qty is null or line.qty <= 0 then raise exception 'Quantities must be whole numbers greater than zero.'; end if;
    if (select tracking from products where id = line.product_id and department_id = me.department_id) is distinct from 'bulk' then
      raise exception 'Individually tracked products must be scanned unit by unit.';
    end if;
    select qty into avail from stock where location_id = p_from and product_id = line.product_id for update;
    if coalesce(avail, 0) < line.qty then raise exception 'Only % available at origin.', coalesce(avail, 0); end if;
    update stock set qty = qty - line.qty where location_id = p_from and product_id = line.product_id;
    insert into stock(department_id, location_id, product_id, qty) values (me.department_id, p_to, line.product_id, line.qty)
      on conflict (location_id, product_id) do update set qty = stock.qty + excluded.qty;
    insert into transaction_lines(transaction_id, product_id, qty) values (tx_id, line.product_id, line.qty);
  end loop;

  -- individually tracked units
  if coalesce(array_length(p_item_ids, 1), 0) > 0 then
    if (select count(distinct x) from unnest(p_item_ids) x) <> array_length(p_item_ids, 1) then
      raise exception 'The same unit was scanned more than once.';
    end if;
    perform 1 from items where id = any(p_item_ids) for update;
    select count(*) into moved from items
      where id = any(p_item_ids) and department_id = me.department_id and location_id = p_from and status = 'in_stock';
    if moved <> array_length(p_item_ids, 1) then
      raise exception 'One or more units are not in stock at the origin (already transferred?).';
    end if;
    update items set location_id = p_to where id = any(p_item_ids);
    insert into stock(department_id, location_id, product_id)
      select distinct me.department_id, p_to, product_id from items where id = any(p_item_ids)
      on conflict (location_id, product_id) do nothing;
    insert into transaction_lines(transaction_id, product_id, qty, item_ids)
      select tx_id, product_id, count(*), array_agg(id) from items where id = any(p_item_ids) group by product_id;
  end if;

  if not exists (select 1 from transaction_lines where transaction_id = tx_id) then raise exception 'Nothing to transfer.'; end if;
  return tx_id;
end $$;

-- ------------------------------------------------------------------ adjustment with reason
create or replace function adjust_quantity(p_request_id uuid, p_location uuid, p_product uuid, p_new_qty int, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me employees := app_employee();
  cur int;
  tx_id uuid;
begin
  if me.id is null or not app_can('inventory.adjust') then raise exception 'You do not have permission to do that.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required for every adjustment.'; end if;
  if p_new_qty is null or p_new_qty < 0 then raise exception 'Quantity must be zero or more.'; end if;
  if (select tracking from products where id = p_product and department_id = me.department_id) is distinct from 'bulk' then
    raise exception 'Individually tracked units are adjusted one unit at a time.';
  end if;
  insert into stock(department_id, location_id, product_id) values (me.department_id, p_location, p_product)
    on conflict (location_id, product_id) do nothing;
  select qty into cur from stock where location_id = p_location and product_id = p_product and department_id = me.department_id for update;
  if cur is null then raise exception 'Location not found.'; end if;
  if cur = p_new_qty then raise exception 'Quantity is unchanged.'; end if;
  insert into transactions(department_id, request_id, type, employee_id, from_location_id, to_location_id, reason)
  values (me.department_id, p_request_id, 'adjust', me.id,
          case when p_new_qty < cur then p_location end, case when p_new_qty > cur then p_location end, trim(p_reason))
  on conflict (department_id, request_id) do nothing returning id into tx_id;
  if tx_id is null then raise exception 'Already saved.'; end if;
  update stock set qty = p_new_qty where location_id = p_location and product_id = p_product;
  insert into transaction_lines(transaction_id, product_id, qty) values (tx_id, p_product, abs(p_new_qty - cur));
  return tx_id;
end $$;

-- Layout saves only touch section_id/sort, never quantities.
create or replace function save_layout_slot(p_stock uuid, p_section uuid, p_sort int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app_can('layout.edit') then raise exception 'You do not have permission to do that.'; end if;
  update stock set section_id = p_section, sort = p_sort
    where id = p_stock and department_id = app_department_id();
end $$;

-- ------------------------------------------------------------------ receiving
-- p_bulk: [{"product_id","qty"}]; p_units: [{"product_id","count","lot","expiration","serial","manufacturer_barcode"}]
create or replace function receive_inventory(p_request_id uuid, p_location uuid, p_reference text, p_bulk jsonb, p_units jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me employees := app_employee();
  tx_id uuid;
  line record;
  u record;
  prod products;
  ids uuid[];
  i int;
  new_uid text;
begin
  if me.id is null or not app_can('inventory.receive') then raise exception 'You do not have permission to do that.'; end if;
  if not exists (select 1 from locations where id = p_location and department_id = me.department_id and not archived) then raise exception 'Location not found.'; end if;
  insert into transactions(department_id, request_id, type, employee_id, to_location_id, reason)
  values (me.department_id, p_request_id, 'receive', me.id, p_location, coalesce(nullif(trim(p_reference), ''), ''))
  on conflict (department_id, request_id) do nothing returning id into tx_id;
  if tx_id is null then raise exception 'This shipment was already received.'; end if;

  for line in select (b->>'product_id')::uuid as product_id, sum((b->>'qty')::int) as qty from jsonb_array_elements(coalesce(p_bulk, '[]')) b group by 1 loop
    select * into prod from products where id = line.product_id and department_id = me.department_id;
    if prod.id is null then raise exception 'Product not found.'; end if;
    if prod.tracking <> 'bulk' then raise exception '% is tracked per unit — register each unit.', prod.name; end if;
    if line.qty is null or line.qty <= 0 then raise exception 'Quantities must be whole numbers greater than zero.'; end if;
    insert into stock(department_id, location_id, product_id, qty) values (me.department_id, p_location, line.product_id, line.qty)
      on conflict (location_id, product_id) do update set qty = stock.qty + excluded.qty;
    insert into transaction_lines(transaction_id, product_id, qty) values (tx_id, line.product_id, line.qty);
  end loop;

  for u in select (x->>'product_id')::uuid as product_id, (x->>'count')::int as cnt, coalesce(x->>'lot', '') as lot,
                  nullif(x->>'expiration', '')::date as expiration, coalesce(x->>'serial', '') as serial, coalesce(x->>'manufacturer_barcode', '') as mfr
           from jsonb_array_elements(coalesce(p_units, '[]')) x loop
    select * into prod from products where id = u.product_id and department_id = me.department_id;
    if prod.id is null then raise exception 'Product not found.'; end if;
    if prod.tracking <> 'individual' then raise exception '% is a bulk item — enter a quantity instead.', prod.name; end if;
    if u.cnt is null or u.cnt < 1 or u.cnt > 500 then raise exception 'Unit count must be between 1 and 500.'; end if;
    if prod.track_expiration and u.expiration is null then raise exception '%: expiration date is required.', prod.name; end if;
    if prod.track_lot and trim(u.lot) = '' then raise exception '%: lot number is required.', prod.name; end if;
    if u.serial <> '' then
      if u.cnt <> 1 then raise exception 'A serial number identifies exactly one unit.'; end if;
      if exists (select 1 from items where product_id = u.product_id and serial = u.serial) then raise exception '% serial % is already registered.', prod.name, u.serial; end if;
    end if;
    insert into stock(department_id, location_id, product_id) values (me.department_id, p_location, u.product_id)
      on conflict (location_id, product_id) do nothing;
    ids := '{}';
    for i in 1..u.cnt loop
      loop -- unique human-readable unit id
        new_uid := 'MED-' || (select string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 6));
        exit when not exists (select 1 from items where department_id = me.department_id and uid = new_uid);
      end loop;
      insert into items(department_id, uid, product_id, location_id, lot, expiration, serial, manufacturer_barcode)
      values (me.department_id, new_uid, u.product_id, p_location, trim(u.lot), u.expiration, u.serial, u.mfr)
      returning id into tx_id;  -- reuse var briefly
      ids := ids || tx_id;
    end loop;
    select id into tx_id from transactions where department_id = me.department_id and request_id = p_request_id;
    insert into transaction_lines(transaction_id, product_id, qty, item_ids) values (tx_id, u.product_id, u.cnt, ids);
  end loop;

  if not exists (select 1 from transaction_lines where transaction_id = tx_id) then raise exception 'Nothing to receive.'; end if;
  return tx_id;
end $$;

revoke all on function transfer_inventory, adjust_quantity, save_layout_slot, receive_inventory from public;
grant execute on function transfer_inventory, adjust_quantity, save_layout_slot, receive_inventory to authenticated;
