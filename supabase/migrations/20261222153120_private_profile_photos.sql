insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
   'profile-photos', 'profile-photos', false, 5242880,
   array['image/jpeg', 'image/png', 'image/webp']
);

create policy read_own_profile_photos on storage.objects
   for select to authenticated
   using (
      bucket_id = 'profile-photos'
      and (storage.foldername(name))[1] = (select auth.uid())::text
      and (select exists (
         select 1 from shared.user_profiles where user_id = auth.uid()
      ))
   );

create function public.get_my_profile_photo()
returns table (bucket_id text, object_path text, updated_at timestamptz)
language sql stable security invoker set search_path = '' as $$
   select o.bucket_id, o.name, o.updated_at
   from storage.objects as o
   where o.bucket_id = 'profile-photos'
      and o.name like (select auth.uid())::text || '/%'
      and o.metadata ->> 'mimetype' in ('image/jpeg', 'image/png', 'image/webp')
      and o.archived_at is null
      and not coalesce(o.is_delete_marker, false)
   order by o.updated_at desc nulls last, o.name
   limit 1;
$$;

comment on function public.get_my_profile_photo() is
   'Takes no inputs. Returns the current user''s latest private photo location and modification time, or no rows.';
revoke all on function public.get_my_profile_photo() from public, anon, authenticated, service_role;
grant execute on function public.get_my_profile_photo() to authenticated;
