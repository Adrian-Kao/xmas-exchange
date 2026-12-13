-- Only the trusted Node backend can access aggregates (which contain unrevealed secrets).
alter table public.activities add column lock_version bigint not null default 0;
alter table public.media add column status text not null default 'committed'
  check (status in ('pending', 'committed', 'abandoned'));
alter table public.media add column expires_at timestamptz;
alter table public.media add constraint media_pending_expiry check (status <> 'pending' or expires_at is not null);
create index strokes_activity on public.strokes(activity_id);
create index media_activity on public.media(activity_id);
create index request_keys_activity on public.request_keys(activity_id);

create function public.backend_read_activity(p_id uuid, p_include_strokes boolean default false)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('activity', a.data, 'lock_version', a.lock_version,
    'strokes', case when p_include_strokes then coalesce((
      select jsonb_object_agg(s.drawing_id::text, s.data) from public.strokes s where s.activity_id = a.id
    ), '{}'::jsonb) else '{}'::jsonb end)
  from public.activities a where a.id = p_id;
$$;

create function public.backend_sync_memberships(p_id uuid, p_data jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.memberships m where m.activity_id = p_id and not exists (
    select 1 from jsonb_array_elements(p_data->'members') v
    where (v->>'player_id')::uuid = m.player_id and v->>'status' = 'active'
  );
  insert into public.memberships(activity_id, player_id, created_at)
    select p_id, (v->>'player_id')::uuid, (p_data->>'created_at')::timestamptz
    from jsonb_array_elements(p_data->'members') v where v->>'status' = 'active'
    on conflict (activity_id, player_id) do nothing;
end;
$$;

-- Version is independent of the public room revision: private drafts also compete.
create function public.backend_commit_activity(
  p_id uuid, p_expected_version bigint, p_data jsonb,
  p_strokes jsonb default '{}', p_media_id uuid default null
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare current_row public.activities; asset public.media; stroke record;
begin
  select * into current_row from public.activities where id = p_id for update;
  if not found or current_row.lock_version <> p_expected_version then return false; end if;
  if p_data->>'id' is distinct from p_id::text
    or p_data->>'join_code' is distinct from current_row.join_code
    or p_data->>'host_player_id' is distinct from current_row.data->>'host_player_id' then
    raise exception 'INVALID_AGGREGATE' using errcode = '23514';
  end if;
  update public.activities set data = p_data, updated_at = clock_timestamp(),
    lock_version = lock_version + 1 where id = p_id;
  perform public.backend_sync_memberships(p_id, p_data);
  for stroke in select key, value from jsonb_each(p_strokes) loop
    insert into public.strokes(drawing_id, activity_id, data) values (stroke.key::uuid, p_id, stroke.value)
      on conflict (drawing_id) do update set data = excluded.data
      where public.strokes.activity_id = excluded.activity_id;
    if not found then raise exception 'DRAWING_ROOM_MISMATCH' using errcode = '23514'; end if;
  end loop;
  if p_media_id is not null then
    select * into asset from public.media where id = p_media_id and activity_id = p_id for update;
    if not found or asset.status <> 'pending' or asset.expires_at <= clock_timestamp() then
      raise exception 'MEDIA_NOT_PENDING' using errcode = '23514';
    end if;
    if not exists (select 1 from jsonb_array_elements(p_data->'members') m
      where m->>'id' = asset.member_id::text and m->>'status' = 'active') or not (
      (asset.purpose = 'drawing' and exists (select 1 from jsonb_array_elements(p_data->'wishes') w
        where w->>'member_id' = asset.member_id::text and w->'payload'->>'drawing_id' = asset.resource_id::text
        and w->'payload'->>'image_asset_id' = asset.id::text))
      or (asset.purpose = 'wishlist-image' and exists (select 1 from jsonb_array_elements(p_data->'wishes') w,
        jsonb_array_elements(coalesce(w->'payload'->'items', '[]')) i
        where w->>'member_id' = asset.member_id::text and i->>'id' = asset.resource_id::text and i->>'image_asset_id' = asset.id::text))
      or (asset.purpose = 'gift-image' and exists (select 1 from jsonb_array_elements(p_data->'gifts') g
        where g->>'owner_id' = asset.member_id::text and g->>'id' = asset.resource_id::text and g->>'image_asset_id' = asset.id::text))
    ) then raise exception 'MEDIA_RESOURCE_MISMATCH' using errcode = '23514'; end if;
    update public.media set status = 'committed', expires_at = null where id = p_media_id;
  end if;
  return true;
end;
$$;

create function public.backend_create_activity(p_data jsonb, p_player_id uuid, p_request_id uuid, p_fingerprint text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare previous public.request_keys; result uuid := (p_data->>'id')::uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_player_id::text || ':' || p_request_id::text, 0));
  select * into previous from public.request_keys where player_id = p_player_id and request_id = p_request_id;
  if found then
    if previous.fingerprint <> p_fingerprint then raise exception 'REQUEST_MISMATCH' using errcode = '22023'; end if;
    return previous.activity_id;
  end if;
  if p_data->>'host_player_id' is distinct from p_player_id::text then raise exception 'INVALID_HOST'; end if;
  insert into public.activities(id, join_code, created_at, data, updated_at)
    values (result, p_data->>'join_code', (p_data->>'created_at')::timestamptz, p_data, clock_timestamp());
  perform public.backend_sync_memberships(result, p_data);
  insert into public.request_keys values (p_player_id, p_request_id, p_fingerprint, result);
  return result;
end;
$$;

-- Claim before deleting through the Storage API. A timed-out successful commit is never deleted.
create function public.backend_abandon_media(p_id uuid, p_expired_only boolean default false)
returns text language plpgsql security invoker set search_path = '' as $$
declare asset public.media;
begin
  perform 1 from public.activities where id = (select activity_id from public.media where id = p_id) for update;
  select * into asset from public.media where id = p_id for update;
  if not found or asset.status = 'committed' then return null; end if;
  if p_expired_only and asset.status = 'pending' and asset.expires_at > clock_timestamp() then return null; end if;
  update public.media set status = 'abandoned' where id = p_id;
  return asset.file;
end;
$$;

-- Immutable import receipt makes an interrupted legacy import safe to repeat.
create table public.backend_imports (
  digest text primary key, imported_at timestamptz not null default now()
);
alter table public.backend_imports enable row level security;
create function public.backend_import_legacy(p_digest text, p_bundle jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare r jsonb; existing public.players;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('legacy-import', 0));
  if exists (select 1 from public.backend_imports where digest = p_digest) then return false; end if;
  for r in select value from jsonb_array_elements(p_bundle->'players') loop
    select * into existing from public.players where id = (r->>'id')::uuid;
    if found and (existing.token_hash <> r->>'token_hash' or existing.display_name <> r->>'display_name') then
      raise exception 'IMPORT_IDENTITY_CONFLICT' using errcode = '23505';
    end if;
    insert into public.players select * from jsonb_populate_record(null::public.players, r) on conflict (id) do nothing;
  end loop;
  -- INSERT only: never overwrite rooms that have already been used in Supabase.
  for r in select value from jsonb_array_elements(p_bundle->'activities') loop
    insert into public.activities(id, join_code, created_at, data, updated_at)
      values ((r->>'id')::uuid, r->>'join_code', (r->>'created_at')::timestamptz, r->'data', clock_timestamp());
    perform public.backend_sync_memberships((r->>'id')::uuid, r->'data');
  end loop;
  insert into public.strokes select * from jsonb_populate_recordset(null::public.strokes, p_bundle->'strokes');
  insert into public.media select * from jsonb_populate_recordset(null::public.media, p_bundle->'media');
  insert into public.request_keys select * from jsonb_populate_recordset(null::public.request_keys, p_bundle->'request_keys');
  insert into public.backend_imports(digest) values (p_digest);
  return true;
end;
$$;

revoke all on table public.players, public.activities, public.memberships, public.strokes,
  public.media, public.request_keys, public.backend_imports from public, anon, authenticated;
grant all on table public.players, public.activities, public.memberships, public.strokes,
  public.media, public.request_keys, public.backend_imports to service_role;
revoke all on function public.backend_read_activity(uuid, boolean), public.backend_sync_memberships(uuid, jsonb),
  public.backend_commit_activity(uuid, bigint, jsonb, jsonb, uuid),
  public.backend_create_activity(jsonb, uuid, uuid, text), public.backend_abandon_media(uuid, boolean),
  public.backend_import_legacy(text, jsonb) from public, anon, authenticated;
grant execute on function public.backend_read_activity(uuid, boolean), public.backend_sync_memberships(uuid, jsonb),
  public.backend_commit_activity(uuid, bigint, jsonb, jsonb, uuid),
  public.backend_create_activity(jsonb, uuid, uuid, text), public.backend_abandon_media(uuid, boolean),
  public.backend_import_legacy(text, jsonb) to service_role;
update storage.buckets set public = false where id = 'media';
-- Defense against an unrelated permissive Storage policy on an existing project.
create policy backend_media_server_only on storage.objects as restrictive for all
  to anon, authenticated using (bucket_id <> 'media') with check (bucket_id <> 'media');
