-- ============================================================================
-- PORTAL SECURITY AND MESSAGES FIXES (applied 2026-12-12)
-- 1. Portal file buckets scoped to the dealer's own team
-- 2. Row level security on 12 unprotected directory tables
-- 3. The conversations / messages tables the Messages page always expected
-- Requires supabase/design-desk.sql (uses dd_scope_dealer_id()).
-- ============================================================================

-- ── 1. Storage ─────────────────────────────────────────────────────────────
-- Paths are "<dealer_id>/<project|order|claim id>/…" or, for the Design Engine,
-- "design-engine/<dealer_id>/…". "analysis-jobs/…" is server-side only.
create or replace function public.portal_can_access_storage(p_name text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.is_admin() or exists (
    select 1 from public.dealers d
    where d.id::text = case when split_part(p_name, '/', 1) = 'design-engine'
                            then split_part(p_name, '/', 2) else split_part(p_name, '/', 1) end
      and (d.user_id = auth.uid()
           or d.id = public.dd_scope_dealer_id()
           or d.parent_dealer_id = public.dd_scope_dealer_id())
  )
$$;
revoke all on function public.portal_can_access_storage(text) from public, anon;
grant execute on function public.portal_can_access_storage(text) to authenticated, service_role;

drop policy if exists "Authenticated users can read project files" on storage.objects;
drop policy if exists "Authenticated users can upload project files" on storage.objects;
drop policy if exists "Authenticated users can read order files" on storage.objects;
drop policy if exists "Authenticated users can upload order files" on storage.objects;
drop policy if exists "Authenticated users can read warranty files" on storage.objects;
drop policy if exists "Authenticated users can upload warranty files" on storage.objects;

create policy "portal files: read own dealer" on storage.objects for select to authenticated
  using (bucket_id in ('project-files','order-files','warranty-files') and public.portal_can_access_storage(name));
create policy "portal files: upload to own dealer" on storage.objects for insert to authenticated
  with check (bucket_id in ('project-files','order-files','warranty-files') and public.portal_can_access_storage(name));

-- ── 2. Unprotected directory tables ────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['analytics_snapshots','brand_interactions','brand_partners','competitor_benchmarks',
                           'lead_credit_packages','lead_events','mood_board_items','mood_boards','project_briefs',
                           'rfq_responses','showroom_photos','sponsored_placements']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || ': admin read', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.is_admin()))', t || ': admin read', t);
  end loop;
end $$;

-- ── 3. Messages ────────────────────────────────────────────────────────────
create table if not exists public.conversations (
  id               uuid primary key default gen_random_uuid(),
  subject          text not null check (length(trim(subject)) > 0),
  dealer_id        uuid not null references public.dealers(id) on delete cascade,
  created_by       uuid references public.dealers(id) on delete set null,
  status           text not null default 'open' check (status in ('open','closed')),
  last_message     text,
  last_sender_name text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists conversations_dealer_idx on public.conversations(dealer_id, updated_at desc);
create index if not exists conversations_created_by_idx on public.conversations(created_by);

create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid references public.dealers(id) on delete set null,
  sender_name     text not null default '',
  sender_role     text not null default 'dealer' check (sender_role in ('dealer','admin','designer')),
  content         text not null check (length(trim(content)) > 0),
  read            boolean not null default false,
  created_at      timestamptz not null default now()
);
create index if not exists messages_conversation_idx on public.messages(conversation_id, created_at);
create index if not exists messages_sender_idx on public.messages(sender_id);

create or replace function public.portal_can_access_conversation(p_conversation uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.conversations c
    where c.id = p_conversation and (public.is_admin() or c.dealer_id = public.dd_scope_dealer_id())
  )
$$;
revoke all on function public.portal_can_access_conversation(uuid) from public, anon;
grant execute on function public.portal_can_access_conversation(uuid) to authenticated, service_role;

alter table public.conversations enable row level security;
alter table public.messages enable row level security;

create policy "conversations: read" on public.conversations for select to authenticated
  using ((select public.is_admin()) or dealer_id = (select public.dd_scope_dealer_id()));
create policy "conversations: insert" on public.conversations for insert to authenticated
  with check ((select public.is_admin()) or dealer_id = (select public.dd_scope_dealer_id()));
create policy "conversations: update" on public.conversations for update to authenticated
  using ((select public.is_admin()) or dealer_id = (select public.dd_scope_dealer_id()))
  with check ((select public.is_admin()) or dealer_id = (select public.dd_scope_dealer_id()));

create policy "messages: read" on public.messages for select to authenticated
  using (public.portal_can_access_conversation(conversation_id));
create policy "messages: insert" on public.messages for insert to authenticated
  with check (public.portal_can_access_conversation(conversation_id)
              and ((select public.is_admin()) or sender_id = (select public.dd_scope_dealer_id()) or sender_id = (select public.current_dealer_id())));
create policy "messages: mark read" on public.messages for update to authenticated
  using (public.portal_can_access_conversation(conversation_id))
  with check (public.portal_can_access_conversation(conversation_id));

-- ── 4. Older directory tables with policies open to everyone ───────────────
-- RLS was on, but the policies granted public read on all of them and public
-- insert/update/delete on several. No current site code uses them.
do $$
declare t text; p record;
begin
  foreach t in array array['budget_estimates','consultation_requests','contact_submissions','designer_answers',
                           'designer_questions','listing_claims','listing_page_views','newsletter_subscribers',
                           'quiz_submissions','referral_accounts','referral_events','remodel_checklists','showroom_spotlights']
  loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.is_admin()))', t || ': admin read', t);
  end loop;
end $$;

-- Blog posts: published posts stay publicly readable; only the service role writes.
drop policy if exists "Service role full access to blog" on public.blog_posts;
drop policy if exists "blog_posts: admin read" on public.blog_posts;
create policy "blog_posts: admin read" on public.blog_posts for select to authenticated using ((select public.is_admin()));

-- kitchen_showrooms is unchanged: public read, service-role-only writes.
