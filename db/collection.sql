create or replace function collector_id() returns uuid language sql stable as $$
  select actor from session_info(current_setting('hoa.token',true)) where email is not null
$$;
revoke all on function collector_id() from public;
grant execute on function collector_id() to hoa;

create table if not exists exhibit_media (
 id uuid primary key default gen_random_uuid(),
 product text not null references products,
 kind text not null check(kind in ('photo','glb','usdz','video')),
 content bytea not null, created timestamptz not null default now()
);
create table if not exists exhibits (
 product text primary key references products, draft jsonb not null,
 live jsonb, revision int not null default 1
);
grant select,insert on exhibit_media to hoa;
grant select,insert,update on exhibits to hoa;
alter table exhibits enable row level security;
drop policy if exists exhibit_read on exhibits;
create policy exhibit_read on exhibits for select to hoa using (live is not null or is_owner());
drop policy if exists exhibit_write on exhibits;
create policy exhibit_write on exhibits for all to hoa using (is_owner()) with check (is_owner());
-- Draft data is read only by authenticated owner paths. Binary data is never embedded in page payloads.
alter table exhibit_media enable row level security;
drop policy if exists exhibit_asset on exhibit_media;
create policy exhibit_asset on exhibit_media for select to hoa using (
 is_owner() or exists(select 1 from exhibits e join products p on p.id=e.product
 where e.product=exhibit_media.product and p.published and e.live->'assets' ? exhibit_media.id::text)
);
drop policy if exists exhibit_asset_upload on exhibit_media;
create policy exhibit_asset_upload on exhibit_media for insert to hoa with check (is_owner());

create table if not exists collector_profiles (
 actor uuid primary key references users,
 settings jsonb not null default '{}',
 share_key uuid unique
);
create table if not exists collector_notes (
 actor uuid not null references users, product text not null references products,
 note text not null default '', favorite boolean not null default false,
 primary key(actor,product)
);
alter table collector_profiles enable row level security;
alter table collector_notes enable row level security;
drop policy if exists profile_access on collector_profiles;
drop policy if exists note_access on collector_notes;
create policy profile_access on collector_profiles to hoa using (actor=(select collector_id())) with check (actor=(select collector_id()));
create policy note_access on collector_notes to hoa using (actor=(select collector_id())) with check (actor=(select collector_id()));
grant select,insert,update on collector_profiles,collector_notes to hoa;
create or replace function collection_joined() returns timestamptz language sql stable security definer set search_path=pg_catalog,public as $$
 select u.created from users u join session_info(current_setting('hoa.token',true)) s on s.actor=u.id
$$;
-- Public projection deliberately excludes prices, order identifiers, dates, addresses, notes and user identity.
create or replace function shared_shelf(key uuid)
returns table(title text, figures jsonb)
language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce(nullif(c.settings->>'title',''),'My collection'),
 coalesce((
  select jsonb_agg(jsonb_build_object('name',chosen.name,'series',chosen.series,'image',chosen.image) order by chosen.name)
  from (
    select distinct on (i->>'id') i->>'name' as name,
      coalesce(i->>'series',p.series,'') as series,i->>'image' as image
    from orders o cross join lateral jsonb_array_elements(o.items) i
    left join products p on p.id=i->>'id'
    where o.actor=c.actor and o.status='Delivered' and o.payment='Paid'
    order by i->>'id',o.created desc
  ) chosen
 ),'[]'::jsonb)
 from collector_profiles c where c.share_key=key
$$;
create or replace function shared_image(path text) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select 1 from orders o join collector_profiles c on c.actor=o.actor and c.share_key is not null
 where o.status='Delivered' and o.payment='Paid'
 and o.items @> jsonb_build_array(jsonb_build_object('image',path)))
$$;
revoke all on function collection_joined(),shared_shelf(uuid),shared_image(text) from public;
grant execute on function collection_joined(),shared_shelf(uuid),shared_image(text) to hoa;

create table if not exists collector_drops (
 id text primary key, title text not null, story text not null, campaign text,
 starts timestamptz not null, ends timestamptz, early timestamptz,
 access text not null default 'invite' check(access in ('invite','collector')),
 dispatch timestamptz, terms text,
 state text not null check(state in ('draft','published','postponed','cancelled')),
 check (ends is null or ends>starts), check(early is null or early<starts),
 check (dispatch is null or dispatch>starts)
);
create table if not exists drop_products (
 drop_id text not null references collector_drops, product text unique not null references products,
 edition int not null check(edition>0), customer_limit int not null check(customer_limit between 1 and 10),
 primary key(drop_id,product)
);
create table if not exists drop_invites (
 drop_id text not null references collector_drops, email text not null, primary key(drop_id,email)
);
create table if not exists drop_waitlist (
 drop_id text not null references collector_drops, actor uuid not null references users,
 reminders boolean not null, restock boolean not null, joined timestamptz not null default now(),
 notified timestamptz, last_stock boolean, restock_cycle int not null default 0,
 primary key(drop_id,actor)
);
create table if not exists drop_allocations (
 order_id uuid not null references orders, product text not null references products,
 drop_id text not null references collector_drops, qty int not null check(qty>0),
 primary key(order_id,product)
);
create index if not exists drop_allocation_release on drop_allocations(drop_id,product);
alter table drop_waitlist enable row level security;
alter table drop_invites enable row level security;
drop policy if exists waitlist_actor on drop_waitlist;
create policy waitlist_actor on drop_waitlist to hoa using (actor=(select collector_id()) or is_owner())
 with check (actor=(select collector_id()));
drop policy if exists waitlist_worker on drop_waitlist;
create policy waitlist_worker on drop_waitlist to hoa_jobs using (true);
drop policy if exists invite_owner on drop_invites;
create policy invite_owner on drop_invites to hoa using (is_owner()) with check (is_owner());
alter table collector_drops enable row level security;
drop policy if exists drops_read on collector_drops;
create policy drops_read on collector_drops for select to hoa using (state<>'draft' or is_owner());
drop policy if exists drops_write on collector_drops;
create policy drops_write on collector_drops for all to hoa using (is_owner()) with check (is_owner());
grant select,insert,update on collector_drops,drop_products to hoa;
grant select,insert,delete on drop_invites to hoa;
grant select,insert,delete on drop_waitlist to hoa;
grant update(reminders,restock) on drop_waitlist to hoa;
grant insert on drop_allocations to hoa;
grant select on collector_drops,drop_products,drop_waitlist,drop_allocations to hoa_jobs;
grant update(notified,last_stock,restock_cycle) on drop_waitlist to hoa_jobs;
-- Checkout must recognize drafts as well as public releases. Return only decision inputs and counts.
create or replace function drop_rules(sku text)
returns table(drop_id text, starts timestamptz, ends timestamptz, dispatch timestamptz, terms text,
 state text, authorized boolean, member boolean, early_access boolean, edition int, customer_limit int, used int, mine int)
language sql volatile security definer set search_path=pg_catalog,public as $$
 select d.id,d.starts,d.ends,d.dispatch,d.terms,d.state,
 (s.email is not null and d.state='published' and (d.ends is null or clock_timestamp()<d.ends) and
  (clock_timestamp()>=d.starts or eligible.allowed)),
 s.email is not null, eligible.allowed, r.edition,r.customer_limit,
 coalesce(a.used,0)::int,coalesce(a.mine,0)::int
 from drop_products r join collector_drops d on d.id=r.drop_id
 left join session_info(current_setting('hoa.token',true)) s on true
 cross join lateral (
  select coalesce(d.early<=clock_timestamp() and clock_timestamp()<d.starts and (
   (d.access='invite' and exists(select 1 from drop_invites i where i.drop_id=d.id and i.email=s.email))
   or (d.access='collector' and exists(select 1 from orders o where o.actor=s.actor and o.status='Delivered' and o.payment='Paid'))
  ),false) as allowed
 ) eligible
 cross join lateral (
  select sum(a.qty) as used, sum(a.qty) filter(where o.actor=s.actor) as mine
  from drop_allocations a join orders o on o.id=a.order_id
  where a.drop_id=d.id and a.product=r.product and o.status in ('Pending','Confirmed','Packed','Shipped','Delivered','Returned')
  and (o.status<>'Pending' or o.expires>clock_timestamp())
 ) a
 where r.product=sku
$$;
create or replace function drop_metrics(target text)
returns table(waitlist int, invited int, eligible int, reserved int, purchased int, failures int, revenue bigint)
language sql stable security definer set search_path=pg_catalog,public as $$
 with release_orders as (
  select o.id,o.status,o.payment,sum((i->>'price')::bigint*a.qty) as subtotal,sum(a.qty) as units
  from drop_allocations a join orders o on o.id=a.order_id
  cross join lateral jsonb_array_elements(o.items) i
  where a.drop_id=target and i->>'id'=a.product
  and (o.status<>'Pending' or o.expires>now()) group by o.id
 )
 select (select count(*)::int from drop_waitlist where drop_id=target),
 (select count(*)::int from drop_invites where drop_id=target),
 case when (select access from collector_drops where id=target)='collector'
 then (select count(distinct o.actor)::int from orders o join users u on u.id=o.actor where o.status='Delivered' and o.payment='Paid')
 else (select count(*)::int from drop_invites i join users u on u.email=i.email where i.drop_id=target and u.verified_at is not null) end,
 (select coalesce(sum(units),0)::int from release_orders where status='Pending'),
 (select coalesce(sum(units),0)::int from release_orders where payment='Paid'),
 (select count(*)::int from release_orders where payment in ('Review','Voided','Refund failed')),
 (select coalesce(sum(subtotal),0)::bigint from release_orders where payment='Paid')
 where is_owner()
$$;
create or replace function drop_mailbox(who uuid) returns text language sql stable security definer set search_path=pg_catalog,public as $$
 select email from users where id=who and verified_at is not null
$$;
revoke all on function drop_rules(text),drop_metrics(text),drop_mailbox(uuid) from public;
grant execute on function drop_rules(text) to hoa;
grant execute on function drop_metrics(text) to hoa;
grant execute on function drop_mailbox(uuid) to hoa_jobs;
alter table drop_products enable row level security;
drop policy if exists drop_product_read on drop_products;
create policy drop_product_read on drop_products for select to hoa using (
 exists(select 1 from collector_drops d where d.id=drop_id)
);
drop policy if exists drop_product_write on drop_products;
create policy drop_product_write on drop_products for all to hoa using(is_owner()) with check(is_owner());
drop policy if exists drop_product_worker on drop_products;
create policy drop_product_worker on drop_products for select to hoa_jobs using(true);
drop policy if exists drop_worker on collector_drops;
create policy drop_worker on collector_drops for select to hoa_jobs using(state='published');
drop policy if exists campaign_asset on exhibit_media;
create policy campaign_asset on exhibit_media for select to hoa using (
 kind='photo' and exists(select 1 from collector_drops d where d.state<>'draft' and d.campaign=exhibit_media.id::text)
);
drop policy if exists exhibit_asset on exhibit_media;
create policy exhibit_asset on exhibit_media for select to hoa using (
 is_owner() or exists(select 1 from exhibits e join products p on p.id=e.product
 where e.product=exhibit_media.product and p.published and e.live->>'enabled'='true'
 and e.live->'assets' ? exhibit_media.id::text)
);
create or replace function drop_contacts(target text)
returns table(email text,reminders boolean,restock boolean,joined timestamptz)
language sql stable security definer set search_path=pg_catalog,public as $$
 select u.email,w.reminders,w.restock,w.joined from drop_waitlist w join users u on u.id=w.actor
 where w.drop_id=target and is_owner() order by w.joined desc limit 200
$$;
create or replace function drop_conversion(target text) returns int
language sql stable security definer set search_path=pg_catalog,public as $$
 select count(distinct w.actor)::int from drop_waitlist w
 join orders o on o.actor=w.actor and o.payment='Paid'
 join drop_allocations a on a.order_id=o.id and a.drop_id=w.drop_id
 where w.drop_id=target and o.created>=w.joined and is_owner()
$$;
revoke all on function drop_contacts(text),drop_conversion(text) from public;
grant execute on function drop_contacts(text),drop_conversion(text) to hoa;

-- Only daily totals persist. Short-lived per-product receipts deduplicate retries.
create table if not exists figure_views (
 product text references products, day date not null, views bigint not null,
 primary key(product,day)
);
create table if not exists view_receipts (
 product text references products, receipt uuid, expires timestamptz not null,
 primary key(product,receipt)
);
create index if not exists receipt_expiry on view_receipts(expires);
alter table figure_views enable row level security;
alter table view_receipts enable row level security;
drop policy if exists owner_read_views on figure_views;
create policy owner_read_views on figure_views for select to hoa using(is_owner());
grant select on figure_views to hoa;
create or replace function count_figure_view(sku text, ticket uuid) returns void
 language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if is_owner() or not exists(select 1 from products where id=sku and published) then return; end if;
 delete from view_receipts where expires<=now();
 insert into view_receipts values(sku,ticket,now()+interval '30 minutes') on conflict do nothing;
 if found then
  insert into figure_views values(sku,(now() at time zone 'Asia/Kolkata')::date,1)
   on conflict(product,day) do update set views=figure_views.views+1;
 end if;
end $$;
revoke all on function count_figure_view(text,uuid) from public;
grant execute on function count_figure_view(text,uuid) to hoa;

-- One current reconstruction per SKU. Replacing the photo invalidates prior leases and URLs.
create table if not exists reconstructions (
 product text primary key references products, source uuid not null references media,
 id uuid unique not null default gen_random_uuid(),
 state text not null default 'queued' check(state in ('queued','building','review','published','failed')),
 lease uuid, due timestamptz not null default now(), attempts int not null default 0,
 content bytea check(octet_length(content)<=8000000),
 check ((state in ('review','published'))=(content is not null))
);
alter table reconstructions enable row level security;
drop policy if exists sculpt_read on reconstructions;
drop policy if exists sculpt_edit on reconstructions;
drop policy if exists sculpt_worker on reconstructions;
create policy sculpt_read on reconstructions for select to hoa using (
 is_owner() or (state='published' and exists(select 1 from products p where p.id=product and p.published and p.image='/media/'||source))
);
create policy sculpt_edit on reconstructions for all to hoa using(is_owner()) with check(is_owner());
create policy sculpt_worker on reconstructions to hoa_jobs using(true);
grant select,insert,update on reconstructions to hoa;
grant select,update on reconstructions to hoa_jobs;
grant select on media to hoa_jobs;
