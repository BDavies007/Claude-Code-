-- ════════════════════════════════════════════════════════════════════
-- Life OS: areas, goals, measures, a journal, a conversation and weekly
-- updates. Additive: nothing in 0001 or 0002 changes except one new
-- column on profiles.
--
-- Areas and measures are rows, not enums, so anything new can be tracked
-- without a schema or code change.
--
-- References between these tables include user_id, so a row can never
-- point at another user's data (RLS alone does not check foreign keys).
-- ════════════════════════════════════════════════════════════════════

alter table public.profiles add column if not exists vision text;

-- ── Areas of life, e.g. "Health" ────────────────────────────────────
create table if not exists public.life_areas (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 80),
  description text,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, user_id)
);
create unique index if not exists life_areas_user_name
  on public.life_areas (user_id, lower(name));

-- ── Measures: anything recorded over time ───────────────────────────
-- kind:      number | duration (seconds) | yes_no (1 or 0)
-- direction: which way is better
-- summary:   how entries combine into "where it stands now"
create table if not exists public.measures (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  area_id       uuid not null,
  name          text not null check (length(btrim(name)) between 1 and 120),
  kind          text not null default 'number'
                check (kind in ('number', 'duration', 'yes_no')),
  unit          text,
  direction     text not null default 'up' check (direction in ('up', 'down')),
  summary       text not null default 'latest'
                check (summary in ('latest', 'best', 'total')),
  weekly_target numeric check (weekly_target > 0),
  started_on    date not null default current_date,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, user_id),
  foreign key (area_id, user_id)
    references public.life_areas (id, user_id) on delete restrict
);
create unique index if not exists measures_user_name
  on public.measures (user_id, lower(name)) where is_active;

-- ── Entries: one recorded value ─────────────────────────────────────
create table if not exists public.measure_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  measure_id  uuid not null,
  entry_date  date not null,
  value       numeric not null,
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (measure_id, user_id)
    references public.measures (id, user_id) on delete cascade
);
create index if not exists measure_entries_lookup
  on public.measure_entries (user_id, measure_id, entry_date);

-- ── Goals: a target with a date, optionally tied to a measure ───────
create table if not exists public.goals (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  area_id        uuid not null,
  measure_id     uuid,
  title          text not null check (length(btrim(title)) between 1 and 200),
  why            text,
  start_date     date not null default current_date,
  target_date    date not null,
  baseline_value numeric,
  target_value   numeric,
  status         text not null default 'active'
                 check (status in ('active', 'achieved', 'paused', 'dropped')),
  status_note    text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (target_date >= start_date),
  foreign key (area_id, user_id)
    references public.life_areas (id, user_id) on delete restrict,
  foreign key (measure_id, user_id)
    references public.measures (id, user_id) on delete set null (measure_id)
);
create index if not exists goals_user on public.goals (user_id, status, target_date);

-- ── Journal ─────────────────────────────────────────────────────────
create table if not exists public.journal_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  entry_date  date not null default current_date,
  body        text not null check (length(btrim(body)) > 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists journal_user_date
  on public.journal_entries (user_id, entry_date desc);

-- ── Conversation ────────────────────────────────────────────────────
-- `changes` lists what a reply recorded, with enough to undo it.
create table if not exists public.chat_messages (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        text not null check (role in ('user', 'assistant')),
  body        text not null,
  changes     jsonb not null default '[]',
  created_at  timestamptz not null default clock_timestamp()
);
create index if not exists chat_messages_user
  on public.chat_messages (user_id, created_at desc);

-- ── Weekly updates (Monday to Sunday) ───────────────────────────────
-- `report` is a snapshot, so a finished update never changes later.
create table if not exists public.weekly_updates (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  week_start   date not null check (extract(isodow from week_start) = 1),
  report       jsonb not null,
  reflection   text,
  next_focus   text,
  finalised_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (user_id, week_start)
);

-- ── updated_at triggers and owner-only RLS (same pattern as 0001) ───
do $$
declare t text;
begin
  foreach t in array array[
    'life_areas','measures','measure_entries','goals',
    'journal_entries','weekly_updates'
  ] loop
    execute format('drop trigger if exists set_%1$s_updated_at on public.%1$s;', t);
    execute format('create trigger set_%1$s_updated_at before update on public.%1$s
      for each row execute function public.set_updated_at();', t);
  end loop;

  foreach t in array array[
    'life_areas','measures','measure_entries','goals',
    'journal_entries','chat_messages','weekly_updates'
  ] loop
    execute format('alter table public.%1$s enable row level security;', t);
    execute format('drop policy if exists "%1$s_own" on public.%1$s;', t);
    execute format('create policy "%1$s_own" on public.%1$s for all
      using (auth.uid() = user_id) with check (auth.uid() = user_id);', t);
  end loop;
end $$;
