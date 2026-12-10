-- ============================================================================
-- AURVON LEAD ENGINE - Migration 0002: Background Jobs, Triggers & RLS
-- ============================================================================

-- 16. Background Job Queue (for reliable server-side async pipeline execution)
create table if not exists public.background_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  job_type text not null check (job_type in (
    'enrich_and_research_lead',
    'process_scheduled_outreach',
    'schedule_due_follow_ups',
    'sync_provider_replies'
  )),
  idempotency_key text not null unique,
  payload_json jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'completed', 'failed', 'dead_letter')),
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  completed_at timestamptz,
  last_error text,
  result_json jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_jobs_poll on public.background_jobs(status, run_after);
create index if not exists idx_jobs_org on public.background_jobs(organization_id, created_at desc);

-- Updated_at triggers across all tables
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'organizations', 'profiles', 'organization_members', 'email_templates',
    'campaigns', 'leads', 'contacts', 'lead_research', 'lead_scores',
    'campaign_leads', 'outreach_messages', 'email_events', 'follow_ups',
    'suppression_list', 'activity_logs', 'user_settings', 'background_jobs'
  ]
  loop
    execute format('drop trigger if exists trg_%I_updated_at on public.%I;', tbl, tbl);
    execute format('create trigger trg_%I_updated_at before update on public.%I for each row execute function public.set_updated_at();', tbl, tbl);
  end loop;
end $$;

-- Helper function for organization-level RLS
create or replace function public.is_org_member(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = target_org_id
      and m.profile_id = auth.uid()
  );
$$;

-- Enable Row-Level Security on all 17 tables
alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.organization_members enable row level security;
alter table public.email_templates enable row level security;
alter table public.campaigns enable row level security;
alter table public.leads enable row level security;
alter table public.contacts enable row level security;
alter table public.lead_research enable row level security;
alter table public.lead_scores enable row level security;
alter table public.campaign_leads enable row level security;
alter table public.outreach_messages enable row level security;
alter table public.email_events enable row level security;
alter table public.follow_ups enable row level security;
alter table public.suppression_list enable row level security;
alter table public.activity_logs enable row level security;
alter table public.user_settings enable row level security;
alter table public.background_jobs enable row level security;

-- Organization-scoped RLS policies for authenticated Supabase users
-- Note: Trusted server-side Next.js routes use SUPABASE_SERVICE_ROLE_KEY which bypasses RLS
-- after server-side session & organization checks.

drop policy if exists "profiles_self_select" on public.profiles;
create policy "profiles_self_select" on public.profiles
  for select using (id = auth.uid());

drop policy if exists "profiles_self_update" on public.profiles;
create policy "profiles_self_update" on public.profiles
  for update using (id = auth.uid());

drop policy if exists "orgs_member_select" on public.organizations;
create policy "orgs_member_select" on public.organizations
  for select using (public.is_org_member(id));

drop policy if exists "org_members_select" on public.organization_members;
create policy "org_members_select" on public.organization_members
  for select using (public.is_org_member(organization_id));

do $$
declare
  org_tbl text;
begin
  foreach org_tbl in array array[
    'email_templates', 'campaigns', 'leads', 'contacts', 'lead_research',
    'lead_scores', 'campaign_leads', 'outreach_messages', 'email_events',
    'follow_ups', 'suppression_list', 'activity_logs', 'user_settings',
    'background_jobs'
  ]
  loop
    execute format('drop policy if exists "%I_org_all" on public.%I;', org_tbl, org_tbl);
    execute format(
      'create policy "%I_org_all" on public.%I for all using (public.is_org_member(organization_id)) with check (public.is_org_member(organization_id));',
      org_tbl, org_tbl
    );
  end loop;
end $$;
