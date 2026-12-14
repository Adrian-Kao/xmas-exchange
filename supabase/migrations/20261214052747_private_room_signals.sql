-- The app token remains the credential for every game operation. An Auth session
-- grants only the ability to hear an empty notification on this private topic.
-- The GitHub integration can apply this version after a manual SQL Editor run.
-- Keep existing device grants and rate-limit windows in that case.
create table if not exists public.room_listeners (
  auth_id uuid not null references auth.users(id) on delete cascade,
  activity_id uuid not null,
  player_id uuid not null,
  expires_at timestamptz not null default (now() + interval '2 hours'),
  primary key (auth_id, activity_id),
  foreign key (activity_id, player_id) references public.memberships(activity_id, player_id) on delete cascade
);
create index if not exists room_listener_membership on public.room_listeners(activity_id, player_id);
alter table public.room_listeners enable row level security;
revoke all on public.room_listeners from public, anon, authenticated;
grant select, insert, update, delete on public.room_listeners to service_role;
grant select (activity_id) on public.room_listeners to authenticated;

-- Replace only our policies atomically. A permissive policy from another app
-- must never grant access while the restrictive policies are being refreshed.
do $policies$
begin
  drop policy if exists own_listeners on public.room_listeners;
  create policy own_listeners on public.room_listeners for select to authenticated
    using (auth_id = (select auth.uid()) and expires_at > now());

  drop policy if exists xmas_listen on realtime.messages;
  create policy xmas_listen on realtime.messages for select to authenticated
    using (extension = 'broadcast' and (select realtime.topic()) like 'xmas:%');
  drop policy if exists xmas_member on realtime.messages;
  create policy xmas_member on realtime.messages as restrictive for select to authenticated
    using ((select realtime.topic()) not like 'xmas:%' or
      (extension = 'broadcast' and (select realtime.topic()) in
        (select 'xmas:' || activity_id::text from public.room_listeners)));
  drop policy if exists xmas_no_guest on realtime.messages;
  create policy xmas_no_guest on realtime.messages as restrictive for select to anon
    using ((select realtime.topic()) not like 'xmas:%');
  drop policy if exists xmas_server_sends on realtime.messages;
  create policy xmas_server_sends on realtime.messages as restrictive for insert to anon, authenticated
    with check ((select realtime.topic()) not like 'xmas:%');
end;
$policies$;

create schema if not exists xmas_private;
revoke all on schema xmas_private from public, anon, authenticated;
grant usage on schema xmas_private to service_role;
create or replace function xmas_private.signal_room() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  -- Never broadcast NEW/OLD. They contain answers, private drafts and pairings.
  perform realtime.send('{}'::jsonb, 'changed', 'xmas:' || new.id::text, true);
  return new;
end $$;
revoke all on function xmas_private.signal_room() from public, anon, authenticated;
grant execute on function xmas_private.signal_room() to service_role;
create or replace trigger signal_room after update of lock_version on public.activities
  for each row when (new.lock_version is distinct from old.lock_version)
  execute function xmas_private.signal_room();

-- Vercel instances do not share memory. Serialize the small, bounded window
-- per player, without holding a lock during image processing or a game RPC.
create table if not exists xmas_private.attempts (
  player_id uuid not null references public.players(id) on delete cascade,
  action text not null check (action in ('join', 'upload')),
  hits timestamptz[] not null default '{}',
  primary key (player_id, action)
);
alter table xmas_private.attempts enable row level security;
grant select, insert, update on xmas_private.attempts to service_role;
create or replace function public.backend_take_slot(p_player_id uuid, p_action text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  times timestamptz[];
  current_time_utc timestamptz;
  cutoff timestamptz;
begin
  insert into xmas_private.attempts (player_id, action) values (p_player_id, p_action)
    on conflict (player_id, action) do nothing;
  select hits into times from xmas_private.attempts
    where player_id = p_player_id and action = p_action for update;
  current_time_utc := clock_timestamp();
  cutoff := current_time_utc - case when p_action = 'join' then interval '1 minute' else interval '1 hour' end;
  times := array(select t from unnest(times) as t where t > cutoff);
  if cardinality(times) >= (case when p_action = 'join' then 20 else 30 end) then
    return false;
  end if;
  update xmas_private.attempts set hits = array_append(times, current_time_utc)
    where player_id = p_player_id and action = p_action;
  return true;
end $$;
revoke all on function public.backend_take_slot(uuid, text) from public, anon, authenticated;
grant execute on function public.backend_take_slot(uuid, text) to service_role;
notify pgrst, 'reload schema';
