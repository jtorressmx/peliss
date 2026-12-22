create table shared.user_profiles (
   user_id uuid primary key references auth.users(id) on delete cascade,
   full_name text not null check (full_name = btrim(full_name) and full_name <> ''),
   age smallint not null check (age between 0 and 130),
   username text not null check (username = btrim(username) and username <> '')
);

create unique index user_profiles_username_unique on shared.user_profiles (lower(username));

alter table shared.user_profiles enable row level security;
revoke all on table shared.user_profiles from public, anon, authenticated, service_role;
grant select on table shared.user_profiles to authenticated;

create policy read_own_profile on shared.user_profiles
   for select to authenticated
   using (user_id = (select auth.uid()));

create function public.get_my_profile()
returns table (full_name text, age smallint, username text)
language sql stable security invoker set search_path = '' as $$
   select p.full_name, p.age, p.username
   from shared.user_profiles as p
   where p.user_id = (select auth.uid());
$$;

comment on function public.get_my_profile() is
   'Takes no inputs. Returns the authenticated user''s name, recorded age and username, or no rows if unassigned.';
revoke all on function public.get_my_profile() from public, anon, authenticated, service_role;
grant execute on function public.get_my_profile() to authenticated;
