-- Run ONCE in the SQL Editor of an empty, dedicated test project, after migrations.
-- Deliberately outside supabase/migrations. Never install on an application project.
begin;
do $$
begin
  if exists (select from public.players) or exists (select from public.activities)
     or exists (select from public.backend_imports) or exists (select from storage.objects where bucket_id = 'media') then
    raise exception 'Test project must be empty';
  end if;
end $$;

create schema xmas_test;
revoke all on schema xmas_test from public, anon, authenticated;
create table xmas_test.guard (
  singleton boolean primary key default true check (singleton),
  project_id uuid not null default gen_random_uuid(),
  run_id uuid,
  started_at timestamptz
);
insert into xmas_test.guard default values;
create table xmas_test.fixtures (
  run_id uuid not null, source text not null, item text not null,
  primary key (run_id, source, item)
);
grant usage on schema xmas_test to service_role;
grant select on xmas_test.guard to service_role;
grant insert on xmas_test.fixtures to service_role;

create function public.xmas_test_identity() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('project_id', project_id, 'run_id', run_id) from xmas_test.guard;
$$;
revoke all on function public.xmas_test_identity() from public, anon, authenticated;
grant execute on function public.xmas_test_identity() to service_role;

-- Only a currently claimed run may create fixtures. Track its root rows so
-- cleanup can use exact keys, with the usual cascading foreign keys for children.
create function xmas_test.record_fixture() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  expected uuid;
  supplied text := coalesce(
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-xmas-test-run',
    current_setting('xmas.run_id', true)
  );
begin
  select run_id into expected from xmas_test.guard;
  if expected is null or supplied is distinct from expected::text then
    raise exception 'Missing or stale test run';
  end if;
  insert into xmas_test.fixtures values (expected, tg_table_name, to_jsonb(new) ->> tg_argv[0])
    on conflict do nothing;
  return new;
end $$;
revoke all on function xmas_test.record_fixture() from public, anon, authenticated;
grant execute on function xmas_test.record_fixture() to service_role;
create trigger test_players after insert on public.players
  for each row execute function xmas_test.record_fixture('id');
create trigger test_activities after insert on public.activities
  for each row execute function xmas_test.record_fixture('id');
create trigger test_imports after insert on public.backend_imports
  for each row execute function xmas_test.record_fixture('digest');
create trigger test_listeners after insert or update on public.room_listeners
  for each row execute function xmas_test.record_fixture('auth_id');
notify pgrst, 'reload schema';
commit;
