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

-- ==========================================
-- Users View, Linked Accounts, Active Lobbies & Notifications
-- ==========================================
create or replace view public.users with (security_invoker = true) as
  select id, username, mc_uuid, avatar_url, created_at, updated_at
  from public.launcher_profiles;

grant select on public.users to anon, authenticated;

create table if not exists public.linked_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.launcher_profiles(id) on delete cascade,
  provider text not null check (provider in ('skyline', 'elyby', 'microsoft', 'offline')),
  provider_account_id text not null,
  provider_username text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists linked_accounts_provider_account_uidx
  on public.linked_accounts (provider, provider_account_id);

create index if not exists linked_accounts_user_id_idx
  on public.linked_accounts (user_id);

alter table public.linked_accounts enable row level security;

grant select, insert, update, delete on public.linked_accounts to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'linked_accounts' and policyname = 'Users view own linked accounts'
  ) then
    create policy "Users view own linked accounts"
      on public.linked_accounts
      for select
      to authenticated
      using ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'linked_accounts' and policyname = 'Users insert own linked accounts'
  ) then
    create policy "Users insert own linked accounts"
      on public.linked_accounts
      for insert
      to authenticated
      with check ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'linked_accounts' and policyname = 'Users update own linked accounts'
  ) then
    create policy "Users update own linked accounts"
      on public.linked_accounts
      for update
      to authenticated
      using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'linked_accounts' and policyname = 'Users delete own linked accounts'
  ) then
    create policy "Users delete own linked accounts"
      on public.linked_accounts
      for delete
      to authenticated
      using ((select auth.uid()) = user_id);
  end if;
end $$;

create table if not exists public.active_lobbies (
  user_id uuid primary key references public.launcher_profiles(id) on delete cascade,
  status text not null default 'online' check (status in ('online', 'hosting', 'playing', 'offline')),
  room_name text not null default '',
  room_code text,
  mc_version text,
  engine text default 'Java',
  loader text default 'Vanilla',
  players_count int not null default 1,
  max_players int not null default 20,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists active_lobbies_status_updated_idx
  on public.active_lobbies (status, updated_at desc);

alter table public.active_lobbies enable row level security;

grant select, insert, update, delete on public.active_lobbies to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'active_lobbies' and policyname = 'Users view own and friends lobbies'
  ) then
    create policy "Users view own and friends lobbies"
      on public.active_lobbies
      for select
      to authenticated
      using (
        (select auth.uid()) = user_id
        or exists (
          select 1 from public.friendships f
          where f.status = 'accepted'
            and (
              (f.requester_id = (select auth.uid()) and f.addressee_id = user_id)
              or (f.addressee_id = (select auth.uid()) and f.requester_id = user_id)
            )
        )
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'active_lobbies' and policyname = 'Users insert own lobby'
  ) then
    create policy "Users insert own lobby"
      on public.active_lobbies
      for insert
      to authenticated
      with check ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'active_lobbies' and policyname = 'Users update own lobby'
  ) then
    create policy "Users update own lobby"
      on public.active_lobbies
      for update
      to authenticated
      using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'active_lobbies' and policyname = 'Users delete own lobby'
  ) then
    create policy "Users delete own lobby"
      on public.active_lobbies
      for delete
      to authenticated
      using ((select auth.uid()) = user_id);
  end if;
end $$;

create table if not exists public.friend_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.launcher_profiles(id) on delete cascade,
  sender_id uuid not null references public.launcher_profiles(id) on delete cascade,
  sender_username text not null,
  kind text not null check (kind in ('host_started', 'friend_request', 'friend_accepted')),
  title text not null,
  message text not null,
  room_code text,
  mc_version text,
  engine text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists friend_notifications_recipient_created_idx
  on public.friend_notifications (recipient_id, created_at desc);

create index if not exists friend_notifications_sender_idx
  on public.friend_notifications (sender_id);

alter table public.friend_notifications enable row level security;

grant select, update, delete on public.friend_notifications to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'friend_notifications' and policyname = 'Users view own notifications'
  ) then
    create policy "Users view own notifications"
      on public.friend_notifications
      for select
      to authenticated
      using ((select auth.uid()) = recipient_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'friend_notifications' and policyname = 'Users update own notifications'
  ) then
    create policy "Users update own notifications"
      on public.friend_notifications
      for update
      to authenticated
      using ((select auth.uid()) = recipient_id)
      with check ((select auth.uid()) = recipient_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'friend_notifications' and policyname = 'Users delete own notifications'
  ) then
    create policy "Users delete own notifications"
      on public.friend_notifications
      for delete
      to authenticated
      using ((select auth.uid()) = recipient_id);
  end if;
end $$;

alter table public.active_lobbies replica identity full;
alter table public.friendships replica identity full;

do $$
declare
  t text;
begin
  foreach t in array array['linked_accounts', 'friendships', 'active_lobbies', 'friend_notifications']
  loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (
         select 1 from pg_publication_tables
         where pubname = 'supabase_realtime'
           and schemaname = 'public'
           and tablename = t
       )
    then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
