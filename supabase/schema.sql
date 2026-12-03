-- Skyline Launcher Supabase PostgreSQL Schema & RLS Policies
create table if not exists public.launcher_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  mc_uuid text not null,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint username_length check (char_length(username) between 3 and 16),
  constraint username_chars check (username ~ '^[A-Za-z0-9_]+$')
);

create unique index if not exists launcher_profiles_username_lower_uidx
  on public.launcher_profiles (lower(username));

alter table public.launcher_profiles enable row level security;

grant select on public.launcher_profiles to anon, authenticated;
grant insert, update on public.launcher_profiles to authenticated;

create policy "Profiles are viewable"
  on public.launcher_profiles
  for select
  to anon, authenticated
  using (true);

create policy "Users insert own profile"
  on public.launcher_profiles
  for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy "Users update own profile"
  on public.launcher_profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Public avatars read"
  on storage.objects
  for select
  using (bucket_id = 'avatars');

create policy "Auth user upload own avatar"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Auth user update own avatar"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Auth user delete own avatar"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ==========================================
-- Friendships & Friend Requests
-- ==========================================
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.launcher_profiles(id) on delete cascade,
  addressee_id uuid not null references public.launcher_profiles(id) on delete cascade,
  status text not null default 'pending',
  note text not null default '',
  room_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friendships_no_self check (requester_id <> addressee_id),
  constraint friendships_status_check check (status in ('pending', 'accepted', 'declined'))
);

create unique index if not exists friendships_pair_uidx
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create index if not exists friendships_requester_idx
  on public.friendships (requester_id, status);

create index if not exists friendships_addressee_idx
  on public.friendships (addressee_id, status);

alter table public.friendships enable row level security;

grant select, insert, update, delete on public.friendships to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'friendships' and policyname = 'Users view own friendships'
  ) then
    create policy "Users view own friendships"
      on public.friendships
      for select
      to authenticated
      using ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'friendships' and policyname = 'Users send friend requests'
  ) then
    create policy "Users send friend requests"
      on public.friendships
      for insert
      to authenticated
      with check ((select auth.uid()) = requester_id and status = 'pending');
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'friendships' and policyname = 'Users update own friendships'
  ) then
    create policy "Users update own friendships"
      on public.friendships
      for update
      to authenticated
      using ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id)
      with check ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'friendships' and policyname = 'Users delete own friendships'
  ) then
    create policy "Users delete own friendships"
      on public.friendships
      for delete
      to authenticated
      using ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id);
  end if;
end $$;
