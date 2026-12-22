create schema if not exists shared;
create schema if not exists peliss;
revoke all on schema peliss from public, anon;
grant usage on schema shared, peliss to authenticated;

create table if not exists shared.app_memberships (
   user_id uuid not null references auth.users(id) on delete cascade,
   app_id text not null check (app_id <> ''),
   primary key (user_id, app_id)
);
alter table shared.app_memberships enable row level security;
revoke all on shared.app_memberships from public, anon, authenticated;
grant select on shared.app_memberships to authenticated;
create policy read_own_assignments on shared.app_memberships
   for select to authenticated using (user_id = (select auth.uid()));

create table peliss.records (
   user_id uuid not null references auth.users(id) on delete cascade,
   item text not null check (item ~ '^(title:(tv:)?[0-9]+|collection:[0-9]+|pick:[0-9]+|movieTier|seriesTier)$'),
   payload jsonb not null,
   revision bigint not null check (revision > 0),
   primary key (user_id, item)
);
create index records_by_revision on peliss.records(user_id, revision);
alter table peliss.records enable row level security;
revoke all on peliss.records from public, anon, authenticated;
grant select, insert, update on peliss.records to authenticated;
create policy own_peliss_records on peliss.records for all to authenticated
   using (user_id = (select auth.uid()) and (select exists (
      select 1 from shared.app_memberships where user_id = auth.uid() and app_id = 'peliss'
   )))
   with check (user_id = (select auth.uid()) and (select exists (
      select 1 from shared.app_memberships where user_id = auth.uid() and app_id = 'peliss'
   )));

create function public.peliss_sync(expected_user uuid, since_revision bigint, changes jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
   owner_id uuid := auth.uid();
   head bigint;
   delta jsonb;
begin
   if owner_id is null or expected_user is distinct from owner_id or not exists (
      select 1 from shared.app_memberships where user_id = owner_id and app_id = 'peliss'
   ) then
      raise insufficient_privilege using message = 'Peliss access required';
   end if;
   if since_revision is null or since_revision < 0 or jsonb_typeof(changes) is distinct from 'object' then
      raise invalid_parameter_value;
   end if;
   perform pg_advisory_xact_lock(hashtextextended('peliss:' || owner_id::text, 0));
   select coalesce(max(revision), 0) into head from peliss.records where user_id = owner_id;
   if since_revision > head then
      raise invalid_parameter_value;
   end if;
   if since_revision < head then
      select jsonb_object_agg(item, payload) into delta from peliss.records
         where user_id = owner_id and revision > since_revision;
      return jsonb_build_object('revision', head, 'accepted', false, 'changes', delta);
   end if;
   if changes <> '{}'::jsonb then
      head := head + 1;
      insert into peliss.records(user_id, item, payload, revision)
         select owner_id, key, value, head from jsonb_each(changes)
         on conflict (user_id, item) do update
            set payload = excluded.payload, revision = excluded.revision;
   end if;
   return jsonb_build_object('revision', head, 'accepted', true, 'changes', '{}'::jsonb);
end;
$$;
comment on function public.peliss_sync(uuid,bigint,jsonb) is
   'Exchanges journal changes for expected_user at since_revision. changes maps item keys to values or JSON null deletions. Returns the revision, acceptance flag and remote changes.';
revoke all on function public.peliss_sync(uuid,bigint,jsonb) from public, anon;
grant execute on function public.peliss_sync(uuid,bigint,jsonb) to authenticated;
