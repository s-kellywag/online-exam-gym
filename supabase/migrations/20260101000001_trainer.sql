-- ============================================================================
-- Online Exam Gym: optional multi-user store (Supabase / Postgres).
-- ============================================================================
-- The QUESTION BANK is not in the database: it is JSON in the subject folder.
-- These tables hold each learner's answers, the items they have seen, their
-- spaced-review schedule and their mock / drill sessions.
--
-- PRIVACY is enforced at the data layer:
--   * A learner reads, writes and deletes ONLY their own rows (member_id = auth.uid()).
--   * No policy grants anyone else access; no aggregate view; anon has no grants.
--
-- Idempotent. Requires Supabase Auth (auth.uid()).
-- ============================================================================

-- One row per learner per item. `bank` namespaces item ids per subject.
create table if not exists public.trainer_answers (
  member_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  bank         text not null check (bank ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  item_id      text not null check (item_id ~ '^[A-Za-z0-9._-]{1,80}$'),
  verdict      text check (verdict in ('T', 'F', 'U')),
  answer_text  text not null default '' check (char_length(answer_text) <= 2000),
  num_answer   text not null default '' check (char_length(num_answer) <= 40),
  checked      boolean not null default false,
  ticks        boolean[] not null default '{}' check (cardinality(ticks) <= 6),
  -- Earlier attempts kept by "Try again (blank)", newest first, at most 5.
  tries        jsonb not null default '[]'::jsonb
               check (jsonb_typeof(tries) = 'array' and jsonb_array_length(tries) <= 5
                      and pg_column_size(tries) <= 16384),
  ai_grade     jsonb check (ai_grade is null or pg_column_size(ai_grade) <= 16384),
  updated_at   timestamptz not null default now(),
  primary key (member_id, bank, item_id)
);

-- Every item ever shown to the learner. Kept when answers are cleared, so a
-- reset (or a lost session) never re-opens a seen item to mocks.
create table if not exists public.trainer_seen (
  member_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  bank         text not null check (bank ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  item_id      text not null check (item_id ~ '^[A-Za-z0-9._-]{1,80}$'),
  first_seen   timestamptz not null default now(),
  primary key (member_id, bank, item_id)
);

-- Spaced review of missed items: back after 1, 3, then 7 days.
create table if not exists public.trainer_reviews (
  member_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  bank         text not null check (bank ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  item_id      text not null check (item_id ~ '^[A-Za-z0-9._-]{1,80}$'),
  stage        int not null check (stage between 0 and 2),
  due_on       date not null,
  primary key (member_id, bank, item_id)
);

-- Mocks and drills, with the saved score by topic (the "attempts" history).
create table if not exists public.trainer_sessions (
  member_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  bank         text not null check (bank ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  id           text not null check (id ~ '^[a-z]-[a-z0-9]{1,20}-[a-z0-9]{1,8}$'),
  kind         text not null check (kind in ('mock', 'drill')),
  topic        text,
  item_ids     text[] not null check (cardinality(item_ids) between 1 and 100),
  review_ids   text[] not null default '{}',
  minutes      int check (minutes between 1 and 300),
  started_at   timestamptz not null,
  submitted_at timestamptz,
  result_rows  jsonb check (result_rows is null or (jsonb_typeof(result_rows) = 'array'
                                                    and pg_column_size(result_rows) <= 16384)),
  results_on   date,
  primary key (member_id, bank, id)
);

-- Start a session and mark its items seen in one transaction.
-- SECURITY INVOKER: runs under the caller's RLS.
create or replace function public.trainer_start_session(
  p_id text, p_bank text, p_kind text, p_topic text, p_item_ids text[], p_review_ids text[],
  p_minutes int, p_started_at timestamptz)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  insert into public.trainer_sessions (bank, id, kind, topic, item_ids, review_ids, minutes, started_at)
  values (p_bank, p_id, p_kind, p_topic, p_item_ids, p_review_ids, p_minutes, p_started_at);
  insert into public.trainer_seen (bank, item_id, first_seen)
  select p_bank, unnest(p_item_ids), p_started_at
  on conflict do nothing;
end;
$$;
revoke execute on function public.trainer_start_session(text, text, text, text, text[], text[], int, timestamptz) from public, anon;
grant execute on function public.trainer_start_session(text, text, text, text, text[], text[], int, timestamptz) to authenticated;

-- Keep updated_at honest.
create or replace function public.trainer_touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists trainer_answers_touch on public.trainer_answers;
create trigger trainer_answers_touch before update on public.trainer_answers
  for each row execute function public.trainer_touch_updated_at();

-- Row caps so nobody can fill the database through their own account.
create or replace function public.trainer_row_cap()
returns trigger language plpgsql set search_path = public as $$
declare
  v_n int;
begin
  execute format('select count(*) from public.%I where member_id = $1', tg_table_name) into v_n using new.member_id;
  if v_n >= 5000 then
    raise exception 'Trainer row limit reached';
  end if;
  return new;
end;
$$;
revoke execute on function public.trainer_touch_updated_at() from public, anon, authenticated;
revoke execute on function public.trainer_row_cap() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['trainer_answers', 'trainer_seen', 'trainer_reviews', 'trainer_sessions'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_cap', t);
    execute format('create trigger %I before insert on public.%I for each row execute function public.trainer_row_cap()', t || '_cap', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    execute format('create policy %I on public.%I for all to authenticated using (member_id = auth.uid()) with check (member_id = auth.uid())', t || '_own', t);
    execute format('revoke all on public.%I from public, anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    -- Default privileges also hand authenticated TRUNCATE (which ignores RLS).
    execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
  end loop;
end
$$;
