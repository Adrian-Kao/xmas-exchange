create table if not exists public.players (
  id uuid primary key,
  token_hash text not null unique,
  display_name text not null,
  created_at timestamptz not null
);

create table if not exists public.activities (
  id uuid primary key,
  join_code text not null unique,
  created_at timestamptz not null,
  data jsonb not null,
  updated_at timestamptz not null
);

create table if not exists public.memberships (
  activity_id uuid not null references public.activities(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  created_at timestamptz not null,
  primary key (activity_id, player_id)
);
create index if not exists memberships_player on public.memberships(player_id, created_at desc, activity_id desc);

create table if not exists public.strokes (
  drawing_id uuid primary key,
  activity_id uuid not null references public.activities(id) on delete cascade,
  data jsonb not null
);

create table if not exists public.media (
  id uuid primary key,
  activity_id uuid not null references public.activities(id) on delete cascade,
  member_id uuid not null,
  purpose text not null check (purpose in ('drawing', 'wishlist-image', 'gift-image')),
  resource_id uuid not null,
  mime text not null,
  file text not null,
  created_at timestamptz not null
);
create index if not exists media_created_at on public.media(created_at);

create table if not exists public.request_keys (
  player_id uuid not null references public.players(id) on delete cascade,
  request_id uuid not null,
  fingerprint text not null,
  activity_id uuid not null references public.activities(id) on delete cascade,
  primary key (player_id, request_id)
);

alter table public.players enable row level security;
alter table public.activities enable row level security;
alter table public.memberships enable row level security;
alter table public.strokes enable row level security;
alter table public.media enable row level security;
alter table public.request_keys enable row level security;

insert into storage.buckets (id, name, public)
values ('media', 'media', false)
on conflict (id) do nothing;
