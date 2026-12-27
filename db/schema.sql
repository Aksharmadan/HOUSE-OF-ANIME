begin;
select 'create role hoa login' where not exists (select 1 from pg_roles where rolname='hoa') \gexec
alter role hoa password :'pass';
create table if not exists users (
 id uuid primary key default gen_random_uuid(), name text not null, email text unique not null,
 hash text not null, owner boolean not null default false, created timestamptz default now());
create table if not exists sessions (
 token text primary key, actor uuid not null, member uuid references users, expires timestamptz not null, check(member is null or member=actor));
create index if not exists active_sessions on sessions(expires);
create table if not exists media(id uuid primary key default gen_random_uuid(), content bytea not null);
create table if not exists products(
 id text primary key, name text not null, series text not null, description text not null, height int not null check(height>0),
 price int not null check(price>0), stock int not null check(stock>=0), image text not null, banner text, published boolean default true not null,
 created timestamptz not null default clock_timestamp());
alter table products add column if not exists published_at timestamptz;
create table if not exists coupons(
 code text primary key, percent int check(percent between 1 and 100) not null, minimum int not null, expires timestamptz not null, remaining int not null check(remaining>=0));
create table if not exists orders(
 id uuid primary key default gen_random_uuid(),actor uuid not null, request uuid not null, fingerprint text not null,
 address jsonb not null, items jsonb not null, subtotal int not null, discount int not null, shipping int not null,
 total int not null check(total=subtotal-discount+shipping and total>0), coupon text references coupons,
 status text not null default 'Pending' check(status in ('Pending','Confirmed','Packed','Shipped','Delivered','Cancelled','Expired','Returned')),
 payment text not null default 'Pending' check(payment in ('Pending','Paid','Refunded','Review','Voided')),
 payment_id text unique, tracking text unique, history jsonb not null default '[]', created timestamptz not null default now(), expires timestamptz not null default now()+interval '15 minutes', unique(actor,request));
create index if not exists order_actor on orders(actor,created desc);
create index if not exists expired_orders on orders(expires) where status='Pending';
create table if not exists events(id text primary key, order_id uuid not null references orders, kind text not null, amount int not null, created timestamptz default now());
create table if not exists movements(id bigserial primary key, product text references products, amount int not null, reason text not null, reference text, created timestamptz default now());
create table if not exists rate_limits(key text primary key, count int not null, until_at timestamptz not null);
create table if not exists audit(id bigserial primary key, actor uuid, action text, reference text, created timestamptz default now());
create table if not exists shelf(actor uuid not null,product text references products,primary key(actor,product));
create or replace function is_owner() returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
select exists(select 1 from users where id=nullif(current_setting('hoa.actor',true),'')::uuid and owner)
$$;
alter table orders enable row level security;
alter table shelf enable row level security;
drop policy if exists order_access on orders;
create policy order_access on orders using(actor=nullif(current_setting('hoa.actor',true),'')::uuid or is_owner() or current_setting('hoa.worker',true)='on');
drop policy if exists shelf_access on shelf;
create policy shelf_access on shelf using(actor=nullif(current_setting('hoa.actor',true),'')::uuid);
grant select on users,products,orders,shelf,sessions,coupons,events,media,rate_limits to hoa;
grant insert (name,email,hash) on users to hoa;
grant insert,delete on sessions,shelf to hoa;
grant insert,update on orders,products,rate_limits to hoa;
grant delete on rate_limits to hoa;
grant update(remaining) on coupons to hoa;
grant insert on movements,audit,events,media to hoa;
grant usage on all sequences in schema public to hoa;

commit;
