-- Run this in your Supabase project's SQL Editor to store user profiles
-- and sync favourite Premier League teams strictly per user_id.

-- 1. User profiles table (stores user_id created on signup)
create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

grant select, insert, update on table public.user_profiles to authenticated;

alter table public.user_profiles enable row level security;

drop policy if exists "Users can view their own profile" on public.user_profiles;
create policy "Users can view their own profile"
  on public.user_profiles
  for select
  using (auth.uid() = id);

drop policy if exists "Users can insert their own profile" on public.user_profiles;
create policy "Users can insert their own profile"
  on public.user_profiles
  for insert
  with check (auth.uid() = id);

drop policy if exists "Users can update their own profile" on public.user_profiles;
create policy "Users can update their own profile"
  on public.user_profiles
  for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Automatically insert a row in public.user_profiles whenever a user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '')
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(excluded.full_name, public.user_profiles.full_name),
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. Per-user favourite teams table (uses the same user_id)
create table if not exists public.user_followed_teams (
  user_id uuid not null references auth.users(id) on delete cascade,
  team_id integer not null,
  created_at timestamptz not null default now(),
  primary key (user_id, team_id)
);

grant select, insert, delete on table public.user_followed_teams to authenticated;

alter table public.user_followed_teams enable row level security;

drop policy if exists "Users can view their followed teams" on public.user_followed_teams;
create policy "Users can view their followed teams"
  on public.user_followed_teams
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can follow teams" on public.user_followed_teams;
create policy "Users can follow teams"
  on public.user_followed_teams
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can unfollow teams" on public.user_followed_teams;
create policy "Users can unfollow teams"
  on public.user_followed_teams
  for delete
  using (auth.uid() = user_id);

notify pgrst, 'reload schema';

-- 3. Per-user match predictions table (uses the same user_id)
create table if not exists public.user_match_predictions (
  user_id uuid not null references auth.users(id) on delete cascade,
  match_id text not null,
  pick text not null check (pick in ('home', 'draw', 'away')),
  home_name text,
  away_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, match_id)
);

grant select, insert, update, delete on table public.user_match_predictions to authenticated;

alter table public.user_match_predictions enable row level security;

drop policy if exists "Users can view their predictions" on public.user_match_predictions;
create policy "Users can view their predictions"
  on public.user_match_predictions
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their predictions" on public.user_match_predictions;
create policy "Users can insert their predictions"
  on public.user_match_predictions
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their predictions" on public.user_match_predictions;
create policy "Users can update their predictions"
  on public.user_match_predictions
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their predictions" on public.user_match_predictions;
create policy "Users can delete their predictions"
  on public.user_match_predictions
  for delete
  using (auth.uid() = user_id);

notify pgrst, 'reload schema';
