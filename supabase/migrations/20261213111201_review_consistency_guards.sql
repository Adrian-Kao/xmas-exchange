-- A single snapshot joins memberships and activities, avoiding PostgREST row caps
-- and inconsistent reads between the index and the room JSON.
create function public.backend_list_rooms(
  p_player_id uuid, p_filter text default 'all', p_cursor uuid default null, p_limit integer default 20
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with candidates as (
    select a.id, a.created_at, a.data, v.member
    from public.memberships m join public.activities a on a.id = m.activity_id
    cross join lateral jsonb_array_elements(a.data->'members') v(member)
    where m.player_id = p_player_id and v.member->>'player_id' = p_player_id::text
      and v.member->>'status' = 'active'
      and (p_filter = 'all'
        or (p_filter = 'active' and a.data->>'status' in ('waiting','collecting','drawing','assigned','preparing','revealing'))
        or (p_filter = 'history' and a.data->>'status' not in ('waiting','collecting','drawing','assigned','preparing','revealing')))
      and (p_cursor is null or (a.created_at, a.id) < (
        select c.created_at, c.id from public.activities c where c.id = p_cursor
      ))
    order by a.created_at desc, a.id desc
    limit greatest(1, least(p_limit, 50)) + 1
  ), page as (
    select * from candidates order by created_at desc, id desc limit greatest(1, least(p_limit, 50))
  )
  select jsonb_build_object('rooms', coalesce((select jsonb_agg(jsonb_build_object(
    'id', id, 'name', data->>'name', 'game_mode', data->>'game_mode', 'status', data->>'status',
    'role', member->>'role', 'nickname', member->>'nickname', 'created_at', data->>'created_at', 'revealed_at', data->'revealed_at'
  ) order by created_at desc, id desc) from page), '[]'::jsonb),
    'next_cursor', case when (select count(*) from candidates) > greatest(1, least(p_limit, 50))
      then (select id from page order by created_at asc, id asc limit 1) else null end);
$$;
revoke all on function public.backend_list_rooms(uuid, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.backend_list_rooms(uuid, text, uuid, integer) to service_role;
