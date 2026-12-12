-- ============================================================================
-- DESIGN DESK
-- Dealer <-> Kitchen Finder collaboration, with Pronorm USA watching.
-- Additive only: creates dd_* tables, helper functions, triggers and one
-- private storage bucket. Touches no existing table, policy or bucket.
-- ============================================================================

-- ── Helpers ────────────────────────────────────────────────────────────────

-- The dealer a signed-in user works for. Designers resolve to their parent dealer.
create or replace function public.dd_scope_dealer_id()
returns uuid language sql stable security definer set search_path to 'public' as $$
  select coalesce(parent_dealer_id, id) from public.dealers where user_id = auth.uid() limit 1
$$;

-- ── Tables ─────────────────────────────────────────────────────────────────

create table public.dd_jobs (
  id            uuid primary key default gen_random_uuid(),
  dealer_id     uuid not null references public.dealers(id) on delete restrict,
  created_by    uuid references public.dealers(id) on delete set null,
  name          text not null check (length(trim(name)) > 0),
  client_name   text not null default '',
  site_city     text not null default '',
  kf_reference  text not null default '',
  deadline_at   timestamptz,
  deadline_note text not null default '',
  status        text not null default 'open'
                check (status in ('open','quote_requested','quote_locked','ordered','lost','archived')),
  kf_order_refs text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index dd_jobs_dealer_idx on public.dd_jobs(dealer_id);

create table public.dd_rooms (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid not null references public.dd_jobs(id) on delete cascade,
  name            text not null check (length(trim(name)) > 0),
  unit_label      text not null default '',
  room_type       text not null default 'kitchen'
                  check (room_type in ('kitchen','bath','laundry','mudroom','pantry','bar','closet','living','other')),
  package_kind    text not null default 'OD' check (package_kind in ('KD','OD')),
  kf_package_no   text not null default '',
  spec            jsonb not null default '{}'::jsonb,
  spec_version    integer not null default 1,
  spec_updated_at timestamptz not null default now(),
  status          text not null default 'draft'
                  check (status in ('draft','with_kf','delivered','changes_requested','approved')),
  sort            integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index dd_rooms_job_idx on public.dd_rooms(job_id);

create table public.dd_revisions (
  id                uuid primary key default gen_random_uuid(),
  room_id           uuid not null references public.dd_rooms(id) on delete cascade,
  rev_no            integer not null check (rev_no >= 0),
  kind              text not null default 'revision' check (kind in ('initial','revision','new_package')),
  status            text not null default 'draft' check (status in ('draft','sent','delivered','superseded')),
  summary           text not null default '',
  deliverables      text not null default 'pricing_and_drawings'
                    check (deliverables in ('pricing_only','pricing_and_drawings','with_renderings')),
  layout_changed    boolean not null default false,
  spec_snapshot     jsonb,
  spec_version      integer,
  preflight         jsonb,
  billable          boolean not null default false,
  cost_approved_at  timestamptz,
  cost_approved_by  uuid references public.dealers(id) on delete set null,
  requested_by      uuid references public.dealers(id) on delete set null,
  requested_by_name text not null default '',
  sent_at           timestamptz,
  delivered_at      timestamptz,
  kf_notes          text not null default '',
  list_total        numeric,
  list_currency     text not null default '',
  catalogue_year    integer,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (room_id, rev_no)
);
create index dd_revisions_room_idx on public.dd_revisions(room_id);

create table public.dd_change_items (
  id               uuid primary key default gen_random_uuid(),
  revision_id      uuid not null references public.dd_revisions(id) on delete cascade,
  seq              integer not null default 1,
  elevation        text not null default '',
  position_no      text not null default '',
  action           text not null default 'other'
                   check (action in ('add','remove','replace','resize','move','finish','accessory','lighting','other')),
  instruction      text not null check (length(trim(instruction)) > 0),
  markup_file_id   uuid,
  pin_x            numeric check (pin_x is null or (pin_x >= 0 and pin_x <= 1)),
  pin_y            numeric check (pin_y is null or (pin_y >= 0 and pin_y <= 1)),
  pin_page         integer,
  kf_status        text not null default 'open' check (kf_status in ('open','done','cannot','question')),
  kf_reply         text not null default '',
  dealer_confirmed boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index dd_change_items_revision_idx on public.dd_change_items(revision_id);

create table public.dd_files (
  id               uuid primary key default gen_random_uuid(),
  job_id           uuid not null references public.dd_jobs(id) on delete cascade,
  room_id          uuid references public.dd_rooms(id) on delete cascade,
  revision_id      uuid references public.dd_revisions(id) on delete set null,
  file_name        text not null,
  file_path        text not null unique,
  file_type        text not null default '',
  file_size        bigint not null default 0,
  category         text not null default 'other'
                   check (category in ('dealer_drawing','appliance_spec','markup','kf_package','kf_elevations','element_list','other')),
  uploaded_by_role text not null default 'dealer' check (uploaded_by_role in ('dealer','kf','admin')),
  uploaded_by_name text not null default '',
  uploaded_at      timestamptz not null default now()
);
create index dd_files_job_idx on public.dd_files(job_id);
create index dd_files_room_idx on public.dd_files(room_id);
create index dd_files_revision_idx on public.dd_files(revision_id);
alter table public.dd_change_items
  add constraint dd_change_items_markup_fk foreign key (markup_file_id) references public.dd_files(id) on delete set null;
create index dd_change_items_markup_idx on public.dd_change_items(markup_file_id);

create table public.dd_messages (
  id               uuid primary key default gen_random_uuid(),
  job_id           uuid not null references public.dd_jobs(id) on delete cascade,
  room_id          uuid references public.dd_rooms(id) on delete cascade,
  author_role      text not null default 'dealer' check (author_role in ('dealer','kf','admin','system')),
  author_name      text not null default '',
  author_dealer_id uuid references public.dealers(id) on delete set null,
  via              text not null default 'portal' check (via in ('portal','link','email')),
  body             text not null check (length(trim(body)) > 0),
  created_at       timestamptz not null default now()
);
create index dd_messages_job_idx on public.dd_messages(job_id, created_at);
create index dd_messages_room_idx on public.dd_messages(room_id);
create index dd_messages_author_idx on public.dd_messages(author_dealer_id);

create table public.dd_events (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid not null references public.dd_jobs(id) on delete cascade,
  room_id         uuid references public.dd_rooms(id) on delete cascade,
  revision_id     uuid references public.dd_revisions(id) on delete cascade,
  type            text not null,
  severity        text not null default 'info' check (severity in ('info','alert')),
  detail          jsonb not null default '{}'::jsonb,
  acknowledged_at timestamptz,
  acknowledged_by uuid references public.dealers(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index dd_events_job_idx on public.dd_events(job_id, created_at desc);
create index dd_events_room_idx on public.dd_events(room_id);
create index dd_events_revision_idx on public.dd_events(revision_id);
create index dd_events_ack_by_idx on public.dd_events(acknowledged_by);
create index dd_events_open_alerts_idx on public.dd_events(created_at desc) where severity = 'alert' and acknowledged_at is null;

-- Secure links for Kitchen Finder. Only a SHA-256 of the token is stored.
create table public.dd_kf_links (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid not null references public.dd_jobs(id) on delete cascade,
  token_hash   text not null unique,
  created_by   uuid references public.dealers(id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default (now() + interval '90 days'),
  revoked_at   timestamptz,
  last_used_at timestamptz
);
create index dd_kf_links_job_idx on public.dd_kf_links(job_id);
create index dd_kf_links_created_by_idx on public.dd_kf_links(created_by);

-- Dollar quotes are locked by Pronorm USA only. Kitchen Finder never sees them.
create table public.dd_quotes (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references public.dd_jobs(id) on delete cascade,
  amount_usd  numeric not null check (amount_usd >= 0),
  freight_usd numeric check (freight_usd is null or freight_usd >= 0),
  notes       text not null default '',
  based_on    jsonb not null default '[]'::jsonb,
  valid_until date,
  locked_by   uuid references public.dealers(id) on delete set null,
  locked_at   timestamptz not null default now()
);
create index dd_quotes_job_idx on public.dd_quotes(job_id, locked_at desc);
create index dd_quotes_locked_by_idx on public.dd_quotes(locked_by);

create table public.dd_settings (
  id                         boolean primary key default true check (id),
  kf_email                   text not null default '',
  kf_cc                      text not null default '',
  alert_emails               text not null default '',
  price_jump_pct             numeric not null default 5,
  free_revisions_per_package integer not null default 1,
  tall_widths_mm             integer[] not null default '{300,450,600}',
  base_widths_mm             integer[] not null default '{}',
  wall_widths_mm             integer[] not null default '{}',
  default_catalogue_year     integer not null default 2027,
  show_list_to_dealer        boolean not null default true,
  updated_at                 timestamptz not null default now()
);
insert into public.dd_settings (id) values (true);

-- ── Access helpers that depend on the tables ───────────────────────────────

create or replace function public.dd_can_access_job(p_job uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.dd_jobs j
    where j.id = p_job and (public.is_admin() or j.dealer_id = public.dd_scope_dealer_id())
  )
$$;

create or replace function public.dd_can_access_room(p_room uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.dd_rooms r where r.id = p_room and public.dd_can_access_job(r.job_id))
$$;

create or replace function public.dd_can_access_revision(p_rev uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.dd_revisions v join public.dd_rooms r on r.id = v.room_id
    where v.id = p_rev and public.dd_can_access_job(r.job_id)
  )
$$;

-- Storage paths are "<job_id>/…". Anything else is refused.
create or replace function public.dd_can_access_path(p_name text)
returns boolean language plpgsql stable security definer set search_path to 'public' as $$
declare v_job uuid;
begin
  begin
    v_job := split_part(p_name, '/', 1)::uuid;
  exception when others then
    return false;
  end;
  return public.dd_can_access_job(v_job);
end
$$;

revoke all on function public.dd_scope_dealer_id() from public, anon;
revoke all on function public.dd_can_access_job(uuid) from public, anon;
revoke all on function public.dd_can_access_room(uuid) from public, anon;
revoke all on function public.dd_can_access_revision(uuid) from public, anon;
revoke all on function public.dd_can_access_path(text) from public, anon;
grant execute on function public.dd_scope_dealer_id() to authenticated, service_role;
grant execute on function public.dd_can_access_job(uuid) to authenticated, service_role;
grant execute on function public.dd_can_access_room(uuid) to authenticated, service_role;
grant execute on function public.dd_can_access_revision(uuid) to authenticated, service_role;
grant execute on function public.dd_can_access_path(text) to authenticated, service_role;

-- ── Triggers: bookkeeping, guards and alerts ───────────────────────────────

create or replace function public.dd_touch() returns trigger language plpgsql set search_path to 'public' as $$
begin new.updated_at := now(); return new; end $$;

create trigger dd_jobs_touch before update on public.dd_jobs for each row execute function public.dd_touch();
create trigger dd_revisions_touch before update on public.dd_revisions for each row execute function public.dd_touch();
create trigger dd_change_items_touch before update on public.dd_change_items for each row execute function public.dd_touch();
create trigger dd_settings_touch before update on public.dd_settings for each row execute function public.dd_touch();

-- Signed-in non-admin users are "dealer side". The service role (Netlify
-- functions acting for Kitchen Finder or sending a brief) has no auth.uid().
create or replace function public.dd_is_dealer_side() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select auth.uid() is not null and not public.is_admin()
$$;
revoke all on function public.dd_is_dealer_side() from public, anon;
grant execute on function public.dd_is_dealer_side() to authenticated, service_role;

-- Rooms: every spec change bumps the version and is logged.
create or replace function public.dd_rooms_before() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.spec is distinct from old.spec then
    new.spec_version := old.spec_version + 1;
    new.spec_updated_at := now();
  end if;
  return new;
end $$;
create trigger dd_rooms_before before insert or update on public.dd_rooms
  for each row execute function public.dd_rooms_before();

create or replace function public.dd_rooms_after() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare v_keys text[];
begin
  if new.spec is distinct from old.spec then
    select coalesce(array_agg(k order by k), '{}') into v_keys
    from (
      select coalesce(n.key, o.key) as k
      from jsonb_each(new.spec) n full join jsonb_each(old.spec) o on o.key = n.key
      where n.value is distinct from o.value
    ) d;
    insert into public.dd_events (job_id, room_id, type, severity, detail)
    values (new.job_id, new.id, 'spec_changed', 'info',
            jsonb_build_object('fields', to_jsonb(v_keys), 'spec_version', new.spec_version));
  end if;
  return null;
end $$;
create trigger dd_rooms_after after update on public.dd_rooms
  for each row execute function public.dd_rooms_after();

-- Revisions: dealers work on drafts only. Sending and delivery go through the
-- server so the pre-flight check and the money gate cannot be skipped.
create or replace function public.dd_revisions_guard() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if public.dd_is_dealer_side() then
    if tg_op = 'INSERT' then
      if new.status <> 'draft' or new.sent_at is not null or new.delivered_at is not null
         or new.list_total is not null or new.kf_notes <> '' then
        raise exception 'New revisions start as drafts.';
      end if;
    else
      if old.status <> 'draft' or new.status <> 'draft' then
        raise exception 'This revision has been sent and can no longer be edited here.';
      end if;
      if new.list_total is distinct from old.list_total or new.list_currency is distinct from old.list_currency
         or new.catalogue_year is distinct from old.catalogue_year or new.kf_notes is distinct from old.kf_notes
         or new.delivered_at is distinct from old.delivered_at or new.sent_at is distinct from old.sent_at
         or new.rev_no is distinct from old.rev_no or new.room_id is distinct from old.room_id then
        raise exception 'Only Kitchen Finder or Pronorm USA can change delivery fields.';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger dd_revisions_guard before insert or update on public.dd_revisions
  for each row execute function public.dd_revisions_guard();

create or replace function public.dd_revisions_guard_delete() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if public.dd_is_dealer_side() and old.status <> 'draft' then
    raise exception 'A sent revision cannot be deleted.';
  end if;
  return old;
end $$;
create trigger dd_revisions_guard_delete before delete on public.dd_revisions
  for each row execute function public.dd_revisions_guard_delete();

create or replace function public.dd_revisions_alerts() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  v_job uuid;
  v_prev public.dd_revisions%rowtype;
  v_threshold numeric;
  v_pct numeric;
begin
  select r.job_id into v_job from public.dd_rooms r where r.id = new.room_id;

  if tg_op = 'UPDATE' and new.status = 'sent' and old.status is distinct from 'sent' then
    insert into public.dd_events (job_id, room_id, revision_id, type, severity, detail)
    values (v_job, new.room_id, new.id, 'sent', 'info', jsonb_build_object('rev_no', new.rev_no, 'kind', new.kind));
    if new.kind = 'new_package' then
      insert into public.dd_events (job_id, room_id, revision_id, type, severity, detail)
      values (v_job, new.room_id, new.id, 'new_package', 'alert', jsonb_build_object('rev_no', new.rev_no));
    elsif new.rev_no >= 3 then
      insert into public.dd_events (job_id, room_id, revision_id, type, severity, detail)
      values (v_job, new.room_id, new.id, 'third_revision', 'alert', jsonb_build_object('rev_no', new.rev_no));
    end if;
    update public.dd_rooms set status = 'with_kf' where id = new.room_id;
  end if;

  if tg_op = 'UPDATE' and new.status = 'delivered' and old.status is distinct from 'delivered' then
    insert into public.dd_events (job_id, room_id, revision_id, type, severity, detail)
    values (v_job, new.room_id, new.id, 'delivered', 'info',
            jsonb_build_object('rev_no', new.rev_no, 'list_total', new.list_total, 'list_currency', new.list_currency));

    select * into v_prev from public.dd_revisions p
    where p.room_id = new.room_id and p.rev_no < new.rev_no and p.status in ('delivered','superseded')
      and p.list_total is not null
    order by p.rev_no desc limit 1;

    if found then
      select price_jump_pct into v_threshold from public.dd_settings limit 1;
      if new.list_total is not null and new.list_currency <> '' and v_prev.list_currency <> ''
         and new.list_currency <> v_prev.list_currency then
        insert into public.dd_events (job_id, room_id, revision_id, type, severity, detail)
        values (v_job, new.room_id, new.id, 'currency_change', 'alert',
                jsonb_build_object('from', v_prev.list_currency, 'to', new.list_currency));
      elsif new.list_total is not null and v_prev.list_total > 0 then
        v_pct := round((new.list_total - v_prev.list_total) / v_prev.list_total * 100, 1);
        if abs(v_pct) >= coalesce(v_threshold, 5) then
          insert into public.dd_events (job_id, room_id, revision_id, type, severity, detail)
          values (v_job, new.room_id, new.id, 'price_change', 'alert',
                  jsonb_build_object('pct', v_pct, 'from', v_prev.list_total, 'to', new.list_total,
                                     'currency', new.list_currency, 'from_rev', v_prev.rev_no, 'to_rev', new.rev_no));
        end if;
      end if;
      if new.catalogue_year is not null and v_prev.catalogue_year is not null
         and new.catalogue_year <> v_prev.catalogue_year then
        insert into public.dd_events (job_id, room_id, revision_id, type, severity, detail)
        values (v_job, new.room_id, new.id, 'catalogue_change', 'alert',
                jsonb_build_object('from', v_prev.catalogue_year, 'to', new.catalogue_year));
      end if;
    end if;

    update public.dd_revisions set status = 'superseded'
      where room_id = new.room_id and rev_no < new.rev_no and status = 'delivered';
    update public.dd_rooms set status = 'delivered' where id = new.room_id;
  end if;
  return null;
end $$;
create trigger dd_revisions_alerts after insert or update on public.dd_revisions
  for each row execute function public.dd_revisions_alerts();

-- Change items: dealers edit them only while the revision is a draft. After it
-- is sent they may only tick "confirmed". Kitchen Finder's answers are theirs.
create or replace function public.dd_change_items_guard() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare v_status text; v_rev uuid;
begin
  if not public.dd_is_dealer_side() then
    return coalesce(new, old);
  end if;
  v_rev := case when tg_op = 'DELETE' then old.revision_id else new.revision_id end;
  select status into v_status from public.dd_revisions where id = v_rev;
  if tg_op = 'INSERT' then
    if v_status <> 'draft' then raise exception 'Add changes to a draft revision.'; end if;
    new.kf_status := 'open'; new.kf_reply := ''; new.dealer_confirmed := false;
    return new;
  elsif tg_op = 'DELETE' then
    if v_status <> 'draft' then raise exception 'A sent change cannot be deleted.'; end if;
    return old;
  else
    if new.kf_status is distinct from old.kf_status or new.kf_reply is distinct from old.kf_reply
       or new.revision_id is distinct from old.revision_id then
      raise exception 'Only Kitchen Finder can answer a change item.';
    end if;
    if v_status <> 'draft' and (
         new.seq is distinct from old.seq or new.elevation is distinct from old.elevation
         or new.position_no is distinct from old.position_no or new.action is distinct from old.action
         or new.instruction is distinct from old.instruction or new.markup_file_id is distinct from old.markup_file_id
         or new.pin_x is distinct from old.pin_x or new.pin_y is distinct from old.pin_y
         or new.pin_page is distinct from old.pin_page) then
      raise exception 'A sent change cannot be edited. Start a new revision instead.';
    end if;
    return new;
  end if;
end $$;
create trigger dd_change_items_guard before insert or update or delete on public.dd_change_items
  for each row execute function public.dd_change_items_guard();

create or replace function public.dd_change_items_alerts() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare v_room uuid; v_job uuid;
begin
  if new.kf_status in ('cannot','question') and new.kf_status is distinct from old.kf_status then
    select v.room_id, r.job_id into v_room, v_job
    from public.dd_revisions v join public.dd_rooms r on r.id = v.room_id where v.id = new.revision_id;
    insert into public.dd_events (job_id, room_id, revision_id, type, severity, detail)
    values (v_job, v_room, new.revision_id, 'kf_' || new.kf_status, 'alert',
            jsonb_build_object('seq', new.seq, 'position_no', new.position_no, 'reply', left(new.kf_reply, 400)));
  end if;
  return null;
end $$;
create trigger dd_change_items_alerts after update on public.dd_change_items
  for each row execute function public.dd_change_items_alerts();

-- Messages and files: who wrote it is decided by the server, never the client.
create or replace function public.dd_stamp_author() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare v public.dealers%rowtype;
begin
  if auth.uid() is not null then
    select * into v from public.dealers where user_id = auth.uid() limit 1;
    if tg_table_name = 'dd_messages' then
      new.author_role := case when v.role = 'admin' then 'admin' else 'dealer' end;
      new.author_dealer_id := v.id;
      new.author_name := trim(coalesce(v.contact_name, '') || case when v.company_name is not null then ' · ' || v.company_name else '' end);
      new.via := 'portal';
    else
      new.uploaded_by_role := case when v.role = 'admin' then 'admin' else 'dealer' end;
      new.uploaded_by_name := trim(coalesce(v.contact_name, '') || case when v.company_name is not null then ' · ' || v.company_name else '' end);
    end if;
  end if;
  return new;
end $$;
create trigger dd_messages_stamp before insert on public.dd_messages
  for each row execute function public.dd_stamp_author();
create trigger dd_files_stamp before insert on public.dd_files
  for each row execute function public.dd_stamp_author();

create or replace function public.dd_quotes_after() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  update public.dd_jobs set status = 'quote_locked' where id = new.job_id and status in ('open','quote_requested');
  insert into public.dd_events (job_id, type, severity, detail)
  values (new.job_id, 'quote_locked', 'info', jsonb_build_object('amount_usd', new.amount_usd, 'freight_usd', new.freight_usd));
  return null;
end $$;
create trigger dd_quotes_after after insert on public.dd_quotes
  for each row execute function public.dd_quotes_after();

-- Jobs: a dealer asking for a locked quote raises an alert; only Pronorm USA locks.
create or replace function public.dd_jobs_status() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.status is distinct from old.status then
    if public.dd_is_dealer_side() and new.status = 'quote_locked' then
      raise exception 'Only Pronorm USA can lock a quote.';
    end if;
    if new.status = 'quote_requested' then
      insert into public.dd_events (job_id, type, severity, detail)
      values (new.id, 'quote_requested', 'alert', '{}'::jsonb);
    end if;
  end if;
  return null;
end $$;
create trigger dd_jobs_status after update on public.dd_jobs
  for each row execute function public.dd_jobs_status();
revoke all on function public.dd_jobs_status() from public, anon, authenticated;

-- Trigger functions are never called directly.
revoke all on function public.dd_touch() from public, anon, authenticated;
revoke all on function public.dd_rooms_before() from public, anon, authenticated;
revoke all on function public.dd_rooms_after() from public, anon, authenticated;
revoke all on function public.dd_revisions_guard() from public, anon, authenticated;
revoke all on function public.dd_revisions_guard_delete() from public, anon, authenticated;
revoke all on function public.dd_revisions_alerts() from public, anon, authenticated;
revoke all on function public.dd_change_items_guard() from public, anon, authenticated;
revoke all on function public.dd_change_items_alerts() from public, anon, authenticated;
revoke all on function public.dd_stamp_author() from public, anon, authenticated;
revoke all on function public.dd_quotes_after() from public, anon, authenticated;

-- ── Row level security ─────────────────────────────────────────────────────

alter table public.dd_jobs         enable row level security;
alter table public.dd_rooms        enable row level security;
alter table public.dd_revisions    enable row level security;
alter table public.dd_change_items enable row level security;
alter table public.dd_files        enable row level security;
alter table public.dd_messages     enable row level security;
alter table public.dd_events       enable row level security;
alter table public.dd_kf_links     enable row level security;
alter table public.dd_quotes       enable row level security;
alter table public.dd_settings     enable row level security;

create policy "dd_jobs: read" on public.dd_jobs for select to authenticated
  using ((select public.is_admin()) or dealer_id = (select public.dd_scope_dealer_id()));
create policy "dd_jobs: insert" on public.dd_jobs for insert to authenticated
  with check ((select public.is_admin()) or dealer_id = (select public.dd_scope_dealer_id()));
create policy "dd_jobs: update" on public.dd_jobs for update to authenticated
  using ((select public.is_admin()) or dealer_id = (select public.dd_scope_dealer_id()))
  with check ((select public.is_admin()) or dealer_id = (select public.dd_scope_dealer_id()));
create policy "dd_jobs: delete" on public.dd_jobs for delete to authenticated
  using ((select public.is_admin()));

create policy "dd_rooms: read" on public.dd_rooms for select to authenticated
  using (public.dd_can_access_job(job_id));
create policy "dd_rooms: insert" on public.dd_rooms for insert to authenticated
  with check (public.dd_can_access_job(job_id));
create policy "dd_rooms: update" on public.dd_rooms for update to authenticated
  using (public.dd_can_access_job(job_id)) with check (public.dd_can_access_job(job_id));
create policy "dd_rooms: delete" on public.dd_rooms for delete to authenticated
  using ((select public.is_admin()));

create policy "dd_revisions: read" on public.dd_revisions for select to authenticated
  using (public.dd_can_access_room(room_id));
create policy "dd_revisions: insert" on public.dd_revisions for insert to authenticated
  with check (public.dd_can_access_room(room_id));
create policy "dd_revisions: update" on public.dd_revisions for update to authenticated
  using (public.dd_can_access_room(room_id)) with check (public.dd_can_access_room(room_id));
create policy "dd_revisions: delete" on public.dd_revisions for delete to authenticated
  using (public.dd_can_access_room(room_id));

create policy "dd_change_items: read" on public.dd_change_items for select to authenticated
  using (public.dd_can_access_revision(revision_id));
create policy "dd_change_items: insert" on public.dd_change_items for insert to authenticated
  with check (public.dd_can_access_revision(revision_id));
create policy "dd_change_items: update" on public.dd_change_items for update to authenticated
  using (public.dd_can_access_revision(revision_id)) with check (public.dd_can_access_revision(revision_id));
create policy "dd_change_items: delete" on public.dd_change_items for delete to authenticated
  using (public.dd_can_access_revision(revision_id));

create policy "dd_files: read" on public.dd_files for select to authenticated
  using (public.dd_can_access_job(job_id));
create policy "dd_files: insert" on public.dd_files for insert to authenticated
  with check (public.dd_can_access_job(job_id) and file_path like job_id::text || '/%');
create policy "dd_files: delete" on public.dd_files for delete to authenticated
  using ((select public.is_admin()));

create policy "dd_messages: read" on public.dd_messages for select to authenticated
  using (public.dd_can_access_job(job_id));
create policy "dd_messages: insert" on public.dd_messages for insert to authenticated
  with check (public.dd_can_access_job(job_id));

create policy "dd_events: read" on public.dd_events for select to authenticated
  using (public.dd_can_access_job(job_id));
create policy "dd_events: acknowledge" on public.dd_events for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "dd_kf_links: admin read" on public.dd_kf_links for select to authenticated
  using ((select public.is_admin()));

create policy "dd_quotes: read" on public.dd_quotes for select to authenticated
  using (public.dd_can_access_job(job_id));
create policy "dd_quotes: admin insert" on public.dd_quotes for insert to authenticated
  with check ((select public.is_admin()));

create policy "dd_settings: read" on public.dd_settings for select to authenticated using (true);
create policy "dd_settings: admin update" on public.dd_settings for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ── Storage: one private bucket, scoped per job ────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit)
values ('design-desk', 'design-desk', false, 104857600)
on conflict (id) do nothing;

create policy "design-desk: read own jobs" on storage.objects for select to authenticated
  using (bucket_id = 'design-desk' and public.dd_can_access_path(name));
create policy "design-desk: upload to own jobs" on storage.objects for insert to authenticated
  with check (bucket_id = 'design-desk' and public.dd_can_access_path(name));
create policy "design-desk: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'design-desk' and (select public.is_admin()));
