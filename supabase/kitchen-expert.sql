-- Pronorm European Kitchen Expert
-- ---------------------------------------------------------------------------
-- A question-and-answer assistant inside the dealer portal. It answers only
-- from the Pronorm books bundled with the function (netlify/kx-data) and from
-- the confirmed answers stored here. When it has no source it says so, and the
-- dealer can pass the question to Pronorm; the reply is saved as a confirmed
-- answer so the same question is never asked twice.
--
-- Additive only. Depends on design-desk.sql (dd_scope_dealer_id, dd_touch).
-- All writes to kx_questions go through the Netlify functions (service role);
-- signed-in users can only read their own dealer's questions.

-- ── Settings (single row) ───────────────────────────────────────────────────
create table if not exists public.kx_settings (
  id              boolean primary key default true check (id),
  -- Where "Ask Pronorm" questions are emailed. Blank = they wait in the admin
  -- queue and nothing is sent to anyone.
  expert_email    text not null default '' check (expert_email = '' or expert_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  expert_label    text not null default 'Pronorm export team' check (length(expert_label) between 2 and 80),
  model           text not null default 'claude-sonnet-5-5'
                  check (model in ('claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5')),
  dealers_enabled boolean not null default true,
  daily_limit     integer not null default 40 check (daily_limit between 1 and 500),
  updated_at      timestamptz not null default now(),
  updated_by      uuid references auth.users (id) on delete set null
);
insert into public.kx_settings (id) values (true) on conflict (id) do nothing;

-- ── Confirmed answers ───────────────────────────────────────────────────────
create table if not exists public.kx_answers (
  id                 uuid primary key default gen_random_uuid(),
  question           text not null check (length(btrim(question)) between 5 and 500),
  answer             text not null check (length(btrim(answer)) between 5 and 4000),
  product_lines      text[] not null default '{}',
  source_label       text not null default 'Pronorm export team' check (length(source_label) between 2 and 80),
  confirmed_on       date,
  origin             text not null default 'manual' check (origin in ('email', 'escalation', 'manual')),
  -- pending: waiting for an admin to approve; never shown to dealers.
  status             text not null default 'pending' check (status in ('pending', 'approved', 'retired')),
  origin_question_id uuid,
  admin_note         text check (admin_note is null or length(admin_note) <= 1000),
  created_by         uuid references auth.users (id) on delete set null,
  approved_by        uuid references auth.users (id) on delete set null,
  approved_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  fts                tsvector generated always as (to_tsvector('english', question || ' ' || answer)) stored
);
create index if not exists kx_answers_fts_idx on public.kx_answers using gin (fts);
create index if not exists kx_answers_status_idx on public.kx_answers (status, updated_at desc);

-- ── Questions asked ─────────────────────────────────────────────────────────
create table if not exists public.kx_questions (
  id                 uuid primary key default gen_random_uuid(),
  thread_id          uuid not null,
  asked_by           uuid not null references auth.users (id) on delete cascade,
  dealer_id          uuid references public.dealers (id) on delete set null,
  asker_name         text not null default '',
  asker_company      text not null default '',
  question           text not null check (length(btrim(question)) between 3 and 1500),
  context            jsonb not null default '{}'::jsonb,
  status             text not null default 'working' check (status in ('working', 'answered', 'failed')),
  started_at         timestamptz,
  answer             text,
  citations          jsonb not null default '[]'::jsonb,
  grounded           boolean,
  needs_expert       boolean not null default false,
  missing            text,
  feedback           smallint check (feedback in (-1, 1)),
  feedback_note      text check (feedback_note is null or length(feedback_note) <= 1000),
  escalation         text not null default 'none' check (escalation in ('none', 'requested', 'answered', 'dismissed')),
  escalated_at       timestamptz,
  escalation_note    text check (escalation_note is null or length(escalation_note) <= 1500),
  escalation_emailed boolean not null default false,
  expert_answer      text,
  expert_answered_at timestamptz,
  expert_answer_id   uuid references public.kx_answers (id) on delete set null,
  model              text,
  usage              jsonb,
  error              text,
  created_at         timestamptz not null default now(),
  answered_at        timestamptz
);
create index if not exists kx_questions_asker_idx on public.kx_questions (asked_by, created_at desc);
create index if not exists kx_questions_dealer_idx on public.kx_questions (dealer_id, created_at desc);
create index if not exists kx_questions_thread_idx on public.kx_questions (thread_id, created_at);
create index if not exists kx_questions_open_idx on public.kx_questions (escalated_at) where escalation = 'requested';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'kx_answers_origin_question_fk') then
    alter table public.kx_answers add constraint kx_answers_origin_question_fk
      foreign key (origin_question_id) references public.kx_questions (id) on delete set null;
  end if;
end $$;

-- ── Housekeeping triggers ───────────────────────────────────────────────────
create or replace function public.kx_answers_before() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.question := btrim(new.question);
  new.answer := btrim(new.answer);
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    new.approved_at := now();
    new.approved_by := coalesce(auth.uid(), new.approved_by);
    new.confirmed_on := coalesce(new.confirmed_on, current_date);
  end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
  end if;
  return new;
end $$;

drop trigger if exists kx_answers_before on public.kx_answers;
create trigger kx_answers_before before insert or update on public.kx_answers
  for each row execute function public.kx_answers_before();

create or replace function public.kx_settings_before() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.expert_email := lower(btrim(new.expert_email));
  return new;
end $$;

drop trigger if exists kx_settings_before on public.kx_settings;
create trigger kx_settings_before before update on public.kx_settings
  for each row execute function public.kx_settings_before();

-- ── Search over confirmed answers (called by the function with the service role) ──
create or replace function public.kx_search_answers(q text, include_pending boolean default false, max_rows integer default 6)
returns table (id uuid, question text, answer text, product_lines text[], source_label text, confirmed_on date, status text, rank real)
language sql stable security invoker set search_path = public as $$
  with tq as (
    -- any of the words, not all of them: a dealer's wording rarely matches the stored question exactly
    select nullif(replace(plainto_tsquery('english', coalesce(q, ''))::text, '&', '|'), '')::tsquery as t
  )
  select a.id, a.question, a.answer, a.product_lines, a.source_label, a.confirmed_on, a.status, ts_rank(a.fts, tq.t) as rank
  from public.kx_answers a, tq
  where tq.t is not null
    and a.fts @@ tq.t
    and (a.status = 'approved' or (include_pending and a.status = 'pending'))
  order by rank desc, a.updated_at desc
  limit greatest(1, least(coalesce(max_rows, 6), 20));
$$;
revoke all on function public.kx_search_answers(text, boolean, integer) from public, anon;
grant execute on function public.kx_search_answers(text, boolean, integer) to authenticated, service_role;

-- ── Row level security ──────────────────────────────────────────────────────
alter table public.kx_settings enable row level security;
alter table public.kx_answers enable row level security;
alter table public.kx_questions enable row level security;

drop policy if exists "kx_settings: admin read" on public.kx_settings;
create policy "kx_settings: admin read" on public.kx_settings for select to authenticated using ((select public.is_admin()));
drop policy if exists "kx_settings: admin update" on public.kx_settings;
create policy "kx_settings: admin update" on public.kx_settings for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Confirmed answers are managed by admins only. Dealers never read this table:
-- they see an answer only as a source under a reply the function wrote for them.
drop policy if exists "kx_answers: admin read" on public.kx_answers;
create policy "kx_answers: admin read" on public.kx_answers for select to authenticated using ((select public.is_admin()));
drop policy if exists "kx_answers: admin insert" on public.kx_answers;
create policy "kx_answers: admin insert" on public.kx_answers for insert to authenticated with check ((select public.is_admin()));
drop policy if exists "kx_answers: admin update" on public.kx_answers;
create policy "kx_answers: admin update" on public.kx_answers for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "kx_answers: admin delete" on public.kx_answers;
create policy "kx_answers: admin delete" on public.kx_answers for delete to authenticated using ((select public.is_admin()));

-- Questions: read your own, your dealership's, or everything if admin. No client writes.
drop policy if exists "kx_questions: read own dealer" on public.kx_questions;
create policy "kx_questions: read own dealer" on public.kx_questions for select to authenticated
  using (
    asked_by = (select auth.uid())
    or (dealer_id is not null and dealer_id = (select public.dd_scope_dealer_id()))
    or (select public.is_admin())
  );

-- ── Reply-to for "Ask Pronorm" emails ───────────────────────────────────────
-- Replies must come back to Pronorm USA so the answer can be recorded as a confirmed answer.
alter table public.kx_settings add column if not exists reply_to_email text not null default ''
  check (reply_to_email = '' or reply_to_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');
alter table public.kx_settings drop constraint if exists kx_settings_reply_needed;
alter table public.kx_settings add constraint kx_settings_reply_needed check (expert_email = '' or reply_to_email <> '');

create or replace function public.kx_settings_before() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.expert_email := lower(btrim(new.expert_email));
  new.reply_to_email := lower(btrim(new.reply_to_email));
  return new;
end $$;

-- Trigger functions are only ever run by their triggers.
revoke all on function public.kx_answers_before() from public, anon, authenticated;
revoke all on function public.kx_settings_before() from public, anon, authenticated;
