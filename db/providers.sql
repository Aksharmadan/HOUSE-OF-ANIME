alter table users add column if not exists verified_at timestamptz;
alter table users add column if not exists last_factor bigint;
alter table sessions add column if not exists strong boolean not null default false;
alter table products add column if not exists revision int not null default 1;
create or replace function bump_revision() returns trigger language plpgsql as $$
begin new.revision:=old.revision+1;return new;end;$$;
drop trigger if exists revision_guard on products;
create trigger revision_guard before update on products for each row execute function bump_revision();
alter table orders add column if not exists gateway text not null default 'simulator' check(gateway in ('simulator','razorpay_test'));
alter table orders add column if not exists gateway_order text unique;
alter table orders add column if not exists gateway_attempted timestamptz;
alter table orders add column if not exists refund_id text unique;
alter table orders add column if not exists carrier text not null default 'simulator';
alter table orders add column if not exists carrier_quote jsonb;
alter table orders add column if not exists return_requested timestamptz;
alter table orders add column if not exists quarantine boolean not null default false;
alter table orders drop constraint if exists orders_payment_check;
alter table orders add constraint orders_payment_check check(payment in ('Pending','Paid','Refunded','Review','Voided','Refund pending','Refund failed'));
create table if not exists challenges(
 email text primary key, purpose text not null, proof text not null, expires timestamptz not null);
create table if not exists provider_jobs(
 id text primary key,order_id uuid references orders,kind text not null,attempts int not null default 0,
 due timestamptz not null default now(),lease uuid,done timestamptz,failed timestamptz,
 created timestamptz not null default now());
create index if not exists provider_due on provider_jobs(due) where done is null and failed is null;
create table if not exists deliveries(
 id text primary key,kind text not null,created timestamptz default now());
create table if not exists carrier_events(
 id text primary key,awb text not null,status int not null,created timestamptz default now());
grant select,insert,update,delete on challenges to hoa;
grant select,insert,update on provider_jobs to hoa;
grant select,insert on deliveries,carrier_events to hoa;
grant update(last_factor,verified_at) on users to hoa;
revoke update(hash) on users from hoa;
-- Existing owner sessions have no second factor. Revoke them on migration.
delete from sessions using users where sessions.member=users.id and owner and not strong;
-- Runtime code can retrieve one login record or session, but cannot enumerate hashes.
create or replace function login_record(target text)
returns table(id uuid, hash text, owner boolean, verified_at timestamptz)
language sql stable security definer set search_path=pg_catalog,public as $$
 select u.id,u.hash,u.owner,u.verified_at from users u where u.email=target
$$;
create or replace function session_info(target text)
returns table(actor uuid,name text,email text,owner boolean)
language sql stable security definer set search_path=pg_catalog,public as $$
 select s.actor,u.name,u.email,u.owner from sessions s left join users u on u.id=s.member
 where s.token=target and s.expires>now() and (u.owner is not true or s.strong)
$$;
create or replace function is_owner() returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select 1 from session_info(current_setting('hoa.token',true)) s where s.owner and s.actor=nullif(current_setting('hoa.actor',true),'')::uuid)
$$;
revoke all on function login_record(text),session_info(text) from public;
grant execute on function login_record(text),session_info(text) to hoa;
revoke select on users from hoa;
grant select(id,last_factor) on users to hoa;

-- The ordinary role cannot opt into worker access by setting a session parameter.
select 'create role hoa_jobs login' where not exists (select 1 from pg_roles where rolname='hoa_jobs') \gexec
alter role hoa_jobs password :'jobpass';
grant select,update on orders,products,coupons,provider_jobs to hoa_jobs;
grant select,insert on events,deliveries to hoa_jobs;
grant insert on provider_jobs,movements to hoa_jobs;
grant usage on all sequences in schema public to hoa_jobs;
grant delete on sessions,rate_limits,challenges to hoa_jobs;
grant select(expires) on sessions,challenges to hoa_jobs;
grant select(until_at) on rate_limits to hoa_jobs;
revoke update,select on provider_jobs from hoa;
revoke select,insert on deliveries from hoa;
drop policy if exists order_access on orders;
create policy order_access on orders to hoa using (
 actor=(select s.actor from session_info(current_setting('hoa.token',true)) s)
 or (select is_owner()));
drop policy if exists worker_access on orders;
create policy worker_access on orders to hoa_jobs using (true);
drop policy if exists shelf_access on shelf;
create policy shelf_access on shelf to hoa using (
 actor=(select s.actor from session_info(current_setting('hoa.token',true)) s));
create or replace function end_session(target text) returns void language sql security definer set search_path=pg_catalog,public as $$
 delete from sessions where token=target
$$;
-- Serialize demo sign-ins without changing the one-time-code replay counter.
create or replace function end_owner_sessions(target uuid) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 perform 1 from users where id=target and owner for update;
 if found then delete from sessions where member=target; end if;
end;$$;
revoke all on function end_owner_sessions(uuid) from public;
grant execute on function end_owner_sessions(uuid) to hoa;
create or replace function rotate_owner(target uuid,step bigint) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 update users set last_factor=step where id=target and owner and (last_factor is null or last_factor<step);
 if not found then return false;end if;
 delete from sessions where member=target;
 return true;
end;$$;
-- Require the same actor, mailbox and one-time proof before moving any guest orders.
create or replace function claim_guest_orders(expected text) returns int language plpgsql security definer set search_path=pg_catalog,public as $$
declare who uuid; mailbox text; total int;
begin
 select s.actor,s.email into who,mailbox from session_info(current_setting('hoa.token',true)) s;
 delete from challenges where email=mailbox and purpose='claim' and proof=expected and expires>clock_timestamp();
 if not found then return -1;end if;
 update orders o set actor=who where lower(address->>'email')=mailbox and actor<>who
 and not exists(select 1 from users where id=o.actor);
 get diagnostics total=row_count;
 return total;
end;$$;
drop function if exists reset_customer(text,text);
create or replace function reset_customer(target text,new_hash text,expected text) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare subject uuid;
begin
 delete from challenges where email=target and purpose='reset' and proof=expected and expires>clock_timestamp();
 if not found then return false;end if;
 update users set hash=new_hash,verified_at=now() where email=target and owner=false returning id into subject;
 delete from sessions where member=subject;
 return true;
end;$$;
create or replace function consume_registration(target text,expected text) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 delete from challenges where email=target and purpose='register' and proof=expected and expires>clock_timestamp();
 return found;
end;$$;
revoke all on function end_session(text),rotate_owner(uuid,bigint),claim_guest_orders(text),reset_customer(text,text,text),consume_registration(text,text) from public;
grant execute on function end_session(text),rotate_owner(uuid,bigint),claim_guest_orders(text),reset_customer(text,text,text),consume_registration(text,text) to hoa;
revoke select,delete on sessions,challenges from hoa;
revoke update(last_factor),select(last_factor) on users from hoa;
create or replace function issue_challenge(target text,action text,expected text) returns void language sql security definer set search_path=pg_catalog,public as $$
 insert into challenges values(target,action,expected,now()+interval '10 minutes')
 on conflict(email) do update set purpose=excluded.purpose,proof=excluded.proof,expires=excluded.expires
$$;
revoke all on function issue_challenge(text,text,text) from public;
grant execute on function issue_challenge(text,text,text) to hoa;
revoke all on challenges from hoa;
grant select(product,amount) on movements to hoa_jobs;
create index if not exists stock_history on movements(product) include(amount);
