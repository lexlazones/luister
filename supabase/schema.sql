-- luister. cloudopslag v0.13
-- Uitvoeren in Supabase > SQL Editor, op een afzonderlijk project.
create table if not exists public.luister_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.luister_profiles enable row level security;
revoke all on public.luister_profiles from anon;
grant select, insert, update on public.luister_profiles to authenticated;
drop policy if exists "Own luister data select" on public.luister_profiles;
drop policy if exists "Own luister data insert" on public.luister_profiles;
drop policy if exists "Own luister data update" on public.luister_profiles;
create policy "Own luister data select" on public.luister_profiles
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Own luister data insert" on public.luister_profiles
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Own luister data update" on public.luister_profiles
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
