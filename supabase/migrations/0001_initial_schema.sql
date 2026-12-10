-- ============================================================================
-- AURVON LEAD ENGINE - Migration 0001: Core Normalized Schema
-- Target: Supabase PostgreSQL 15+
-- ============================================================================

create extension if not exists pgcrypto;

-- Shared updated_at trigger function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Organizations
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  website text,
  sender_domain text,
  owner_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Profiles (maps to Supabase auth.users id when Supabase Auth is active)
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  full_name text not null default '',
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  avatar_url text,
  default_organization_id uuid references public.organizations(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Organization membership join table for strict multi-user org access control
create table if not exists public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, profile_id)
);

-- 3. Email Templates (referenced by campaigns)
create table if not exists public.email_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  category text not null default 'cold_outreach',
  style text not null default 'professional' check (style in ('professional', 'friendly', 'short_direct', 'consultative')),
  subject_template text not null,
  body_template text not null,
  is_default boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Campaigns (referenced by leads.assigned_campaign_id)
create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text default '',
  status text not null default 'draft' check (status in ('draft', 'active', 'paused', 'completed', 'archived')),
  target_countries jsonb not null default '[]'::jsonb,
  target_industries jsonb not null default '[]'::jsonb,
  email_template_id uuid references public.email_templates(id) on delete set null,
  email_style text not null default 'professional' check (email_style in ('professional', 'friendly', 'short_direct', 'consultative')),
  daily_limit integer not null default 25 check (daily_limit between 1 and 500),
  send_window_start text not null default '09:00',
  send_window_end text not null default '17:00',
  follow_up_intervals_json jsonb not null default '[1, 4, 8, 14]'::jsonb,
  require_human_approval boolean not null default true,
  compliance_verified boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Leads
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  company_name text not null,
  website text not null,
  domain text not null,
  country text not null,
  city text not null default '',
  industry text not null,
  business_type text not null default '',
  company_size text not null default '',
  description text not null default '',
  public_email text,
  public_phone text,
  contact_page text,
  source_url text,
  discovery_date timestamptz not null default now(),
  opportunity_summary text not null default '',
  lead_score integer not null default 0 check (lead_score between 0 and 100),
  score_tier text not null default 'low_priority' check (score_tier in ('high_priority', 'qualified', 'potential', 'low_priority')),
  status text not null default 'new' check (status in (
    'new',
    'researching',
    'qualified',
    'contacted',
    'replied',
    'interested',
    'not_interested',
    'converted',
    'disqualified',
    'do_not_contact'
  )),
  assigned_campaign_id uuid references public.campaigns(id) on delete set null,
  last_contact_date timestamptz,
  next_follow_up_date timestamptz,
  notes text not null default '',
  website_signals_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leads_org_domain_unique unique (organization_id, domain)
);

-- 6. Contacts
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  full_name text not null default '',
  role_title text not null default '',
  email text,
  phone text,
  contact_page text,
  source_url text,
  is_primary boolean not null default false,
  verification_status text not null default 'unverified' check (verification_status in ('unverified', 'syntax_valid', 'verified', 'bounced', 'suppressed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. Lead Research Reports
create table if not exists public.lead_research (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  model_used text not null,
  analysis_source text not null default 'gemini' check (analysis_source in ('gemini', 'deterministic_only')),
  business_summary text not null default '',
  industry text not null default '',
  target_customers text not null default '',
  has_website boolean not null default true,
  website_quality_indicators jsonb not null default '[]'::jsonb,
  observed_facts jsonb not null default '[]'::jsonb,
  ai_hypotheses jsonb not null default '[]'::jsonb,
  potential_ux_issues jsonb not null default '[]'::jsonb,
  automation_opportunities jsonb not null default '[]'::jsonb,
  custom_software_requirements jsonb not null default '[]'::jsonb,
  saas_integration_opportunities jsonb not null default '[]'::jsonb,
  relevant_aurvon_services jsonb not null default '[]'::jsonb,
  full_report_markdown text not null default '',
  raw_response_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 8. Lead Scores (Audit Trail + Component Breakdown)
create table if not exists public.lead_scores (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  total_score integer not null check (total_score between 0 and 100),
  classification text not null check (classification in ('High priority', 'Qualified', 'Potential', 'Low priority')),
  industry_relevance_score integer not null default 0 check (industry_relevance_score between 0 and 25),
  technology_opportunity_score integer not null default 0 check (technology_opportunity_score between 0 and 25),
  software_requirement_score integer not null default 0 check (software_requirement_score between 0 and 20),
  growth_signals_score integer not null default 0 check (growth_signals_score between 0 and 15),
  contact_availability_score integer not null default 0 check (contact_availability_score between 0 and 15),
  explanation text not null default '',
  score_source text not null default 'ai' check (score_source in ('ai', 'heuristic_baseline', 'manual_override')),
  is_manual_override boolean not null default false,
  override_reason text,
  adjusted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 9. Campaign Leads
create table if not exists public.campaign_leads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  status text not null default 'enrolled' check (status in ('enrolled', 'in_progress', 'paused', 'completed', 'replied', 'unsubscribed', 'bounced', 'stopped')),
  current_step integer not null default 0,
  next_send_at timestamptz,
  enrolled_at timestamptz not null default now(),
  last_sent_at timestamptz,
  replied_at timestamptz,
  unsubscribed_at timestamptz,
  bounced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, lead_id)
);

-- 10. Outreach Messages
create table if not exists public.outreach_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  lead_id uuid not null references public.leads(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  template_id uuid references public.email_templates(id) on delete set null,
  step_number integer not null default 1,
  style text not null default 'professional' check (style in ('professional', 'friendly', 'short_direct', 'consultative')),
  recipient_email text,
  subject text not null,
  body text not null,
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'scheduled', 'sent', 'failed', 'cancelled', 'bounced', 'replied')),
  approval_status text not null default 'pending' check (approval_status in ('pending', 'approved', 'rejected')),
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  compliance_passed boolean not null default false,
  compliance_notes jsonb not null default '[]'::jsonb,
  provider text,
  provider_message_id text,
  scheduled_for timestamptz,
  sent_at timestamptz,
  error_message text,
  unsubscribe_token text not null unique default encode(gen_random_bytes(24), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 11. Email Events
create table if not exists public.email_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  outreach_message_id uuid references public.outreach_messages(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  lead_id uuid references public.leads(id) on delete cascade,
  event_type text not null check (event_type in ('queued', 'sent', 'delivered', 'opened', 'clicked', 'replied', 'positive_reply', 'meeting_booked', 'bounced', 'unsubscribed', 'complained', 'failed')),
  provider_event_id text,
  metadata_json jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 12. Follow-ups
create table if not exists public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  outreach_message_id uuid references public.outreach_messages(id) on delete set null,
  step_number integer not null check (step_number >= 1),
  scheduled_for timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'queued', 'sent', 'cancelled', 'paused', 'skipped')),
  cancellation_reason text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 13. Suppression List
create table if not exists public.suppression_list (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text,
  domain text,
  reason text not null check (reason in ('unsubscribed', 'bounced', 'manual_do_not_contact', 'complaint', 'legal_request')),
  source text not null default 'system',
  notes text default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email is not null or domain is not null)
);

-- 14. Activity Logs
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  actor_type text not null default 'system' check (actor_type in ('user', 'system', 'ai', 'worker', 'recipient')),
  actor_id uuid,
  action text not null,
  entity_type text not null,
  entity_id text,
  details_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 15. User Settings (secrets stored server-side encrypted; never returned in plaintext)
create table if not exists public.user_settings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade unique,
  user_id uuid references public.profiles(id) on delete set null,
  gemini_model text not null default 'gemini-3.8-flash',
  default_countries jsonb not null default '["United States","United Kingdom","Australia","Canada","Germany","Mexico"]'::jsonb,
  default_industries jsonb not null default '["Professional Services","Healthcare","Retail","Manufacturing","Logistics","Hospitality","Real Estate"]'::jsonb,
  email_provider text not null default 'none' check (email_provider in ('none', 'gmail', 'resend', 'smtp')),
  sender_name text not null default 'AURVON TECH',
  sender_email text not null default '',
  sender_domain text not null default 'aurvontech.online',
  daily_sending_limit integer not null default 25 check (daily_sending_limit between 1 and 500),
  follow_up_intervals_json jsonb not null default '[1, 4, 8, 14]'::jsonb,
  spf_verified boolean not null default false,
  dkim_verified boolean not null default false,
  dmarc_verified boolean not null default false,
  require_human_approval boolean not null default true,
  compliance_lawful_basis text not null default '',
  physical_address text not null default '',
  gemini_api_key_encrypted text,
  tavily_api_key_encrypted text,
  email_api_key_encrypted text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes for core query patterns
create index if not exists idx_leads_org_score on public.leads(organization_id, lead_score desc);
create index if not exists idx_leads_org_country on public.leads(organization_id, country);
create index if not exists idx_leads_org_industry on public.leads(organization_id, industry);
create index if not exists idx_leads_org_status on public.leads(organization_id, status);
create index if not exists idx_leads_org_campaign on public.leads(organization_id, assigned_campaign_id);
create index if not exists idx_leads_discovery_date on public.leads(organization_id, discovery_date desc);

create index if not exists idx_contacts_lead on public.contacts(lead_id);
create index if not exists idx_contacts_email on public.contacts(organization_id, lower(email));
create index if not exists idx_lead_research_lead on public.lead_research(lead_id, created_at desc);
create index if not exists idx_lead_scores_lead on public.lead_scores(lead_id, created_at desc);

create index if not exists idx_campaigns_org_status on public.campaigns(organization_id, status);
create index if not exists idx_campaign_leads_campaign on public.campaign_leads(campaign_id, status);
create index if not exists idx_campaign_leads_next_send on public.campaign_leads(status, next_send_at);

create index if not exists idx_outreach_org_status on public.outreach_messages(organization_id, status);
create index if not exists idx_outreach_lead on public.outreach_messages(lead_id, created_at desc);
create index if not exists idx_outreach_sent_at on public.outreach_messages(organization_id, sent_at desc);
create index if not exists idx_outreach_unsub_token on public.outreach_messages(unsubscribe_token);

create index if not exists idx_email_events_org_type on public.email_events(organization_id, event_type, occurred_at desc);
create index if not exists idx_email_events_campaign on public.email_events(campaign_id, event_type);
create index if not exists idx_follow_ups_due on public.follow_ups(status, scheduled_for);
create index if not exists idx_follow_ups_lead on public.follow_ups(lead_id, status);

create unique index if not exists idx_suppression_org_email on public.suppression_list(organization_id, lower(email)) where email is not null;
create unique index if not exists idx_suppression_org_domain on public.suppression_list(organization_id, lower(domain)) where domain is not null;

create index if not exists idx_activity_logs_org_created on public.activity_logs(organization_id, created_at desc);
create index if not exists idx_activity_logs_lead on public.activity_logs(lead_id, created_at desc);
