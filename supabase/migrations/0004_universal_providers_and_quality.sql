-- ============================================================================
-- AURVON LEAD ENGINE - Migration 0004: Universal Providers, Usage Tracking &
-- Strict 80+ Evidence-Based Lead Scoring
-- Additive & backwards-compatible with existing data.
-- ============================================================================

-- 1. Universal AI & Search Provider Configurations (multi-provider, multi-key, fallback)
create table if not exists public.provider_configs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  category text not null check (category in ('ai', 'search')),
  provider_type text not null check (provider_type in (
    'gemini', 'openai', 'anthropic', 'deepseek', 'openrouter', 'groq', 'mistral', 'custom_openai',
    'tavily', 'brave', 'serpapi', 'google_cse', 'exa', 'custom_search'
  )),
  label text not null,
  is_enabled boolean not null default true,
  priority_role text not null default 'secondary' check (priority_role in ('primary', 'fallback', 'secondary', 'disabled')),
  priority_order integer not null default 10,
  model text not null default '',
  screening_model text not null default '',
  base_url text not null default '',
  extra_config_json jsonb not null default '{}'::jsonb,
  api_key_encrypted text,
  monthly_request_limit integer not null default 1000 check (monthly_request_limit >= 0),
  monthly_budget_usd numeric(10, 4) not null default 25.0000,
  last_tested_at timestamptz,
  last_test_ok boolean,
  last_test_detail text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_provider_configs_org_cat
  on public.provider_configs(organization_id, category, is_enabled, priority_order);

-- 2. API Usage & Cost Control Tracking
create table if not exists public.api_usage_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  category text not null check (category in ('ai', 'search')),
  provider_id uuid references public.provider_configs(id) on delete set null,
  provider_type text not null,
  model text not null default '',
  operation text not null check (operation in ('discovery_search', 'screening', 'deep_research', 'email_draft', 'test_connection')),
  status text not null check (status in ('success', 'failed', 'rate_limited', 'cached_hit')),
  prompt_tokens integer not null default 0,
  completion_tokens integer not null default 0,
  requests_count integer not null default 1,
  estimated_cost_usd numeric(10, 6) not null default 0,
  latency_ms integer not null default 0,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_api_usage_org_month
  on public.api_usage_logs(organization_id, created_at desc);
create index if not exists idx_api_usage_provider
  on public.api_usage_logs(provider_id, created_at desc);

-- 3. Discovery Runs (multi-stage progress & discovery success rate metrics)
create table if not exists public.discovery_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  country text not null,
  industry text not null,
  keywords text not null,
  target_count integer not null default 10,
  stage text not null default 'queued',
  stages_json jsonb not null default '[]'::jsonb,
  discovered_raw_count integer not null default 0,
  verified_websites_count integer not null default 0,
  qualified_count integer not null default 0,
  unqualified_count integer not null default 0,
  duplicates_skipped integer not null default 0,
  providers_used_json jsonb not null default '{}'::jsonb,
  status text not null default 'running' check (status in ('running', 'completed', 'failed')),
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_discovery_runs_org
  on public.discovery_runs(organization_id, created_at desc);

-- 4. Additive upgrades on leads (preserving all existing records)
alter table public.leads
  add column if not exists verification_status text not null default 'unverified'
    check (verification_status in ('verified', 'unverified', 'rejected')),
  add column if not exists confidence_level text not null default 'low'
    check (confidence_level in ('high', 'medium', 'low')),
  add column if not exists evidence_summary text not null default '',
  add column if not exists specific_problem text not null default '',
  add column if not exists recommended_service text not null default '',
  add column if not exists score_breakdown_json jsonb not null default '{}'::jsonb,
  add column if not exists discovery_provider text not null default 'manual',
  add column if not exists ai_provider_used text not null default '',
  add column if not exists ai_model_used text not null default '',
  add column if not exists last_researched_at timestamptz,
  add column if not exists rejection_reason text not null default '';

alter table public.leads drop constraint if exists leads_score_tier_check;
alter table public.leads
  add constraint leads_score_tier_check
  check (score_tier in ('excellent', 'high_quality', 'potential', 'unqualified', 'high_priority', 'qualified', 'low_priority'));

create index if not exists idx_leads_verification on public.leads(organization_id, verification_status, lead_score desc);

-- 5. Additive upgrades on lead_scores (new 25/25/20/20/10 criteria alongside legacy cols)
alter table public.lead_scores
  add column if not exists service_fit_score integer not null default 0,
  add column if not exists verified_problems_score integer not null default 0,
  add column if not exists growth_potential_score integer not null default 0,
  add column if not exists service_need_score integer not null default 0,
  add column if not exists info_completeness_score integer not null default 0,
  add column if not exists confidence_level text not null default 'low',
  add column if not exists ai_provider text not null default '',
  add column if not exists ai_model text not null default '',
  add column if not exists is_verified_evidence boolean not null default false;

alter table public.lead_scores drop constraint if exists lead_scores_classification_check;
alter table public.lead_scores
  add constraint lead_scores_classification_check
  check (classification in ('Excellent', 'High quality', 'Potential', 'Unqualified', 'High priority', 'Qualified', 'Low priority'));

-- 6. Research cache & budget fields on user_settings
alter table public.user_settings
  add column if not exists research_cache_days integer not null default 7,
  add column if not exists enable_cheap_screening boolean not null default true,
  add column if not exists monthly_ai_budget_usd numeric(10, 4) not null default 20.0000;

-- 7. Triggers & RLS for new tables
do $$
declare
  tbl text;
begin
  foreach tbl in array array['provider_configs', 'api_usage_logs', 'discovery_runs']
  loop
    execute format('drop trigger if exists trg_%I_updated_at on public.%I;', tbl, tbl);
    execute format('create trigger trg_%I_updated_at before update on public.%I for each row execute function public.set_updated_at();', tbl, tbl);
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('drop policy if exists "%I_org_all" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%I_org_all" on public.%I for all using (public.is_org_member(organization_id)) with check (public.is_org_member(organization_id));',
      tbl, tbl
    );
  end loop;
end $$;
