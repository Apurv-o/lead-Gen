import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";
import {
  AI_PROVIDER_CATALOG,
  DEFAULT_FOLLOW_UP_INTERVALS,
  DEFAULT_GEMINI_MODEL,
  normalizeGeminiModel,
  QUALIFIED_MINIMUM_SCORE,
  SCORE_BANDS,
  SEARCH_PROVIDER_CATALOG,
  TARGET_COUNTRIES,
  TARGET_INDUSTRIES,
} from "../constants";
import {
  decryptSecret,
  maskSecret,
  normalizeDomain,
  scoreToClassification,
  scoreToTier,
} from "../crypto";
import type {
  ActivityLog,
  AiProviderType,
  ApiUsageLog,
  BackgroundJob,
  Campaign,
  CampaignLead,
  CampaignMetrics,
  ConfidenceLevel,
  Contact,
  DiscoveryRun,
  EmailEvent,
  EmailProviderType,
  EmailStyle,
  EmailTemplate,
  FollowUp,
  Lead,
  LeadResearch,
  LeadScoreRecord,
  LeadStatus,
  OutreachMessage,
  OverviewStats,
  ProviderCategory,
  ProviderConfigPublic,
  ProviderPriorityRole,
  ProviderUsageSummary,
  ScoreBreakdown,
  SearchProviderType,
  SuppressionEntry,
  UserSettingsPublic,
  VerificationStatus,
  WebsiteSignals,
} from "../types";
import type {
  AnalyticsSummary,
  CreateProviderInput,
  DatabaseRepository,
  ExecutableProviderConfig,
  LeadFilters,
  ResolvedSecrets,
  UpdateProviderPatch,
  UpsertLeadInput,
  WorkspaceContext,
} from "./repository";

function nowIso(): string {
  return new Date().toISOString();
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function boolFromInt(val: unknown): boolean {
  return Boolean(Number(val));
}

function getEnvKeyForProvider(providerType: string): string | null {
  switch (providerType) {
    case "gemini":
      return process.env.GEMINI_API_KEY?.trim() || null;
    case "openai":
      return process.env.OPENAI_API_KEY?.trim() || null;
    case "anthropic":
      return process.env.ANTHROPIC_API_KEY?.trim() || null;
    case "deepseek":
      return process.env.DEEPSEEK_API_KEY?.trim() || null;
    case "openrouter":
      return process.env.OPENROUTER_API_KEY?.trim() || null;
    case "groq":
      return process.env.GROQ_API_KEY?.trim() || null;
    case "mistral":
      return process.env.MISTRAL_API_KEY?.trim() || null;
    case "custom_openai":
      return process.env.CUSTOM_AI_API_KEY?.trim() || null;
    case "tavily":
      return process.env.TAVILY_API_KEY?.trim() || null;
    case "brave":
      return process.env.BRAVE_SEARCH_API_KEY?.trim() || null;
    case "serpapi":
      return process.env.SERPAPI_API_KEY?.trim() || null;
    case "google_cse":
      return process.env.GOOGLE_CSE_API_KEY?.trim() || null;
    case "exa":
      return process.env.EXA_API_KEY?.trim() || null;
    case "custom_search":
      return process.env.CUSTOM_SEARCH_API_KEY?.trim() || null;
    default:
      return null;
  }
}

function ensureColumn(db: DatabaseSyncType, table: string, column: string, definition: string): void {
  const cols = db.prepare(`pragma table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`alter table ${table} add column ${column} ${definition};`);
  }
}

function monthStartIso(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0)).toISOString();
}

const DEFAULT_TEMPLATES: Array<{
  name: string;
  category: string;
  style: EmailStyle;
  subject_template: string;
  body_template: string;
  is_default: boolean;
}> = [
  {
    name: "Executive Website & Automation Intro",
    category: "cold_outreach",
    style: "professional",
    subject_template: "Question regarding {{company_name}}'s digital workflow",
    body_template:
      "Hello {{company_name}} team,\n\nI was reviewing {{website}} and noted your work in {{industry}} ({{country}}). {{observed_fact}}\n\nAt AURVON TECH, we help growing teams modernize client-facing web platforms and reduce manual operational bottlenecks through custom software and business automation.\n\nIf improving {{opportunity_focus}} is on your roadmap this quarter, would you be open to a brief 15-minute introductory call?\n\nBest regards,\n{{sender_name}}\nAURVON TECH\nWebsite: https://aurvontech.online",
    is_default: true,
  },
  {
    name: "Warm Consultative Note",
    category: "cold_outreach",
    style: "consultative",
    subject_template: "Idea for {{company_name}} — {{opportunity_focus}}",
    body_template:
      "Hi {{company_name}} team,\n\nCame across {{website}} while researching {{industry}} businesses in {{country}}. {{observed_fact}}\n\nMany organizations at a similar stage explore {{aurvon_service}} to streamline internal workflows and elevate customer experience without adding manual overhead.\n\nHappy to share a short, no-obligation outline of what we noticed if that would be useful.\n\nWarm regards,\n{{sender_name}}\nAURVON TECH\nWebsite: https://aurvontech.online",
    is_default: false,
  },
  {
    name: "Concise Direct Outreach",
    category: "cold_outreach",
    style: "short_direct",
    subject_template: "{{company_name}} / {{aurvon_service}}",
    body_template:
      "Hi {{company_name}} team,\n\nQuick note after looking at {{website}}: {{observed_fact}}\n\nAURVON TECH builds custom web applications, SaaS tools, and workflow automation for {{industry}} companies. Is {{opportunity_focus}} a priority for your team right now?\n\nBest,\n{{sender_name}}\nAURVON TECH\nWebsite: https://aurvontech.online",
    is_default: false,
  },
  {
    name: "Friendly Follow-Up Check-In",
    category: "follow_up",
    style: "friendly",
    subject_template: "Re: Question regarding {{company_name}}'s digital workflow",
    body_template:
      "Hi {{company_name}} team,\n\nFollowing up briefly on my earlier note regarding {{opportunity_focus}} at {{company_name}}. Totally understand schedules get busy.\n\nIf you'd ever like a quick technical perspective on {{website}} or workflow automation options, feel free to reply here.\n\nBest wishes,\n{{sender_name}}\nAURVON TECH\nWebsite: https://aurvontech.online",
    is_default: false,
  },
];

let singletonDb: DatabaseSyncType | null = null;
let initializedPath: string | null = null;

async function openSqliteDb(): Promise<DatabaseSyncType> {
  const configuredPath = process.env.LOCAL_SQLITE_PATH?.trim();
  const dbPath = configuredPath || path.join(process.cwd(), ".data", "aurvon-engine.db");

  if (singletonDb && initializedPath === dbPath) {
    return singletonDb;
  }

  const dir = path.dirname(dbPath);
  if (dbPath !== ":memory:" && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const sqliteMod = await import(/* webpackIgnore: true */ "node:sqlite");
  const db = new sqliteMod.DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    create table if not exists organizations (
      id text primary key,
      name text not null,
      slug text not null unique,
      website text,
      sender_domain text,
      owner_id text,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists profiles (
      id text primary key,
      email text not null unique,
      full_name text not null default '',
      role text not null default 'member',
      avatar_url text,
      default_organization_id text references organizations(id) on delete set null,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists organization_members (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      profile_id text not null references profiles(id) on delete cascade,
      role text not null default 'member',
      created_at text not null,
      updated_at text not null,
      unique(organization_id, profile_id)
    );

    create table if not exists email_templates (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      name text not null,
      category text not null default 'cold_outreach',
      style text not null default 'professional',
      subject_template text not null,
      body_template text not null,
      is_default integer not null default 0,
      created_by text references profiles(id) on delete set null,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists campaigns (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      name text not null,
      description text default '',
      status text not null default 'draft',
      target_countries text not null default '[]',
      target_industries text not null default '[]',
      email_template_id text references email_templates(id) on delete set null,
      email_style text not null default 'professional',
      daily_limit integer not null default 25,
      send_window_start text not null default '09:00',
      send_window_end text not null default '17:00',
      follow_up_intervals_json text not null default '[1,4,8,14]',
      require_human_approval integer not null default 1,
      compliance_verified integer not null default 0,
      created_by text references profiles(id) on delete set null,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists leads (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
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
      discovery_date text not null,
      opportunity_summary text not null default '',
      lead_score integer not null default 0,
      score_tier text not null default 'low_priority',
      status text not null default 'new',
      assigned_campaign_id text references campaigns(id) on delete set null,
      last_contact_date text,
      next_follow_up_date text,
      notes text not null default '',
      website_signals_json text not null default '{}',
      created_at text not null,
      updated_at text not null,
      unique(organization_id, domain)
    );

    create table if not exists contacts (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      lead_id text not null references leads(id) on delete cascade,
      full_name text not null default '',
      role_title text not null default '',
      email text,
      phone text,
      contact_page text,
      source_url text,
      is_primary integer not null default 0,
      verification_status text not null default 'unverified',
      created_at text not null,
      updated_at text not null
    );

    create table if not exists lead_research (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      lead_id text not null references leads(id) on delete cascade,
      model_used text not null,
      analysis_source text not null default 'gemini',
      business_summary text not null default '',
      industry text not null default '',
      target_customers text not null default '',
      has_website integer not null default 1,
      website_quality_indicators text not null default '[]',
      observed_facts text not null default '[]',
      ai_hypotheses text not null default '[]',
      potential_ux_issues text not null default '[]',
      automation_opportunities text not null default '[]',
      custom_software_requirements text not null default '[]',
      saas_integration_opportunities text not null default '[]',
      relevant_aurvon_services text not null default '[]',
      full_report_markdown text not null default '',
      raw_response_json text not null default '{}',
      created_at text not null,
      updated_at text not null
    );

    create table if not exists lead_scores (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      lead_id text not null references leads(id) on delete cascade,
      total_score integer not null,
      classification text not null,
      industry_relevance_score integer not null default 0,
      technology_opportunity_score integer not null default 0,
      software_requirement_score integer not null default 0,
      growth_signals_score integer not null default 0,
      contact_availability_score integer not null default 0,
      explanation text not null default '',
      score_source text not null default 'ai',
      is_manual_override integer not null default 0,
      override_reason text,
      adjusted_by text references profiles(id) on delete set null,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists campaign_leads (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      campaign_id text not null references campaigns(id) on delete cascade,
      lead_id text not null references leads(id) on delete cascade,
      status text not null default 'enrolled',
      current_step integer not null default 0,
      next_send_at text,
      enrolled_at text not null,
      last_sent_at text,
      replied_at text,
      unsubscribed_at text,
      bounced_at text,
      created_at text not null,
      updated_at text not null,
      unique(campaign_id, lead_id)
    );

    create table if not exists outreach_messages (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      campaign_id text references campaigns(id) on delete set null,
      lead_id text not null references leads(id) on delete cascade,
      contact_id text references contacts(id) on delete set null,
      template_id text references email_templates(id) on delete set null,
      step_number integer not null default 1,
      style text not null default 'professional',
      recipient_email text,
      subject text not null,
      body text not null,
      status text not null default 'draft',
      approval_status text not null default 'pending',
      approved_by text references profiles(id) on delete set null,
      approved_at text,
      compliance_passed integer not null default 0,
      compliance_notes text not null default '[]',
      provider text,
      provider_message_id text,
      scheduled_for text,
      sent_at text,
      error_message text,
      unsubscribe_token text not null unique,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists email_events (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      outreach_message_id text references outreach_messages(id) on delete cascade,
      campaign_id text references campaigns(id) on delete set null,
      lead_id text references leads(id) on delete cascade,
      event_type text not null,
      provider_event_id text,
      metadata_json text not null default '{}',
      occurred_at text not null,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists follow_ups (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      campaign_id text references campaigns(id) on delete cascade,
      lead_id text not null references leads(id) on delete cascade,
      outreach_message_id text references outreach_messages(id) on delete set null,
      step_number integer not null,
      scheduled_for text not null,
      status text not null default 'scheduled',
      cancellation_reason text,
      completed_at text,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists suppression_list (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      email text,
      domain text,
      reason text not null,
      source text not null default 'system',
      notes text default '',
      created_by text references profiles(id) on delete set null,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists activity_logs (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      lead_id text references leads(id) on delete cascade,
      campaign_id text references campaigns(id) on delete set null,
      actor_type text not null default 'system',
      actor_id text,
      action text not null,
      entity_type text not null,
      entity_id text,
      details_json text not null default '{}',
      created_at text not null,
      updated_at text not null
    );

    create table if not exists user_settings (
      id text primary key,
      organization_id text not null unique references organizations(id) on delete cascade,
      user_id text references profiles(id) on delete set null,
      gemini_model text not null default 'gemini-3.8-flash',
      default_countries text not null default '[]',
      default_industries text not null default '[]',
      email_provider text not null default 'none',
      sender_name text not null default 'AURVON TECH',
      sender_email text not null default '',
      sender_domain text not null default 'aurvontech.online',
      daily_sending_limit integer not null default 25,
      follow_up_intervals_json text not null default '[1,4,8,14]',
      spf_verified integer not null default 0,
      dkim_verified integer not null default 0,
      dmarc_verified integer not null default 0,
      require_human_approval integer not null default 1,
      compliance_lawful_basis text not null default '',
      physical_address text not null default '',
      gemini_api_key_encrypted text,
      tavily_api_key_encrypted text,
      email_api_key_encrypted text,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists background_jobs (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      job_type text not null,
      idempotency_key text not null unique,
      payload_json text not null default '{}',
      status text not null default 'queued',
      attempts integer not null default 0,
      max_attempts integer not null default 3,
      run_after text not null,
      locked_at text,
      completed_at text,
      last_error text,
      result_json text,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists provider_configs (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      category text not null,
      provider_type text not null,
      label text not null,
      is_enabled integer not null default 1,
      priority_role text not null default 'secondary',
      priority_order integer not null default 10,
      model text not null default '',
      screening_model text not null default '',
      base_url text not null default '',
      extra_config_json text not null default '{}',
      api_key_encrypted text,
      monthly_request_limit integer not null default 1000,
      monthly_budget_usd real not null default 25.0,
      last_tested_at text,
      last_test_ok integer,
      last_test_detail text not null default '',
      created_at text not null,
      updated_at text not null
    );

    create table if not exists api_usage_logs (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      category text not null,
      provider_id text references provider_configs(id) on delete set null,
      provider_type text not null,
      model text not null default '',
      operation text not null,
      status text not null,
      prompt_tokens integer not null default 0,
      completion_tokens integer not null default 0,
      requests_count integer not null default 1,
      estimated_cost_usd real not null default 0,
      latency_ms integer not null default 0,
      error_message text,
      created_at text not null,
      updated_at text not null
    );

    create table if not exists discovery_runs (
      id text primary key,
      organization_id text not null references organizations(id) on delete cascade,
      country text not null,
      industry text not null,
      keywords text not null,
      target_count integer not null default 10,
      stage text not null default 'queued',
      stages_json text not null default '[]',
      discovered_raw_count integer not null default 0,
      verified_websites_count integer not null default 0,
      qualified_count integer not null default 0,
      unqualified_count integer not null default 0,
      duplicates_skipped integer not null default 0,
      providers_used_json text not null default '{}',
      status text not null default 'running',
      error_message text,
      created_at text not null,
      updated_at text not null
    );

    create index if not exists idx_leads_org_score on leads(organization_id, lead_score desc);
    create index if not exists idx_leads_org_status on leads(organization_id, status);
    create index if not exists idx_jobs_poll on background_jobs(status, run_after);
    create index if not exists idx_provider_configs_org on provider_configs(organization_id, category, is_enabled, priority_order);
    create index if not exists idx_api_usage_org on api_usage_logs(organization_id, created_at desc);
    create index if not exists idx_discovery_runs_org on discovery_runs(organization_id, created_at desc);
    create unique index if not exists idx_suppression_email on suppression_list(organization_id, lower(email)) where email is not null;
    create unique index if not exists idx_suppression_domain on suppression_list(organization_id, lower(domain)) where domain is not null;
  `);

  // Additive column upgrades for existing databases (preserves all existing records)
  ensureColumn(db, "leads", "verification_status", "text not null default 'unverified'");
  ensureColumn(db, "leads", "confidence_level", "text not null default 'low'");
  ensureColumn(db, "leads", "evidence_summary", "text not null default ''");
  ensureColumn(db, "leads", "specific_problem", "text not null default ''");
  ensureColumn(db, "leads", "recommended_service", "text not null default ''");
  ensureColumn(db, "leads", "score_breakdown_json", "text not null default '{}'");
  ensureColumn(db, "leads", "discovery_provider", "text not null default 'manual'");
  ensureColumn(db, "leads", "ai_provider_used", "text not null default ''");
  ensureColumn(db, "leads", "ai_model_used", "text not null default ''");
  ensureColumn(db, "leads", "last_researched_at", "text");
  ensureColumn(db, "leads", "rejection_reason", "text not null default ''");
  db.exec("create index if not exists idx_leads_verification on leads(organization_id, verification_status, lead_score desc);");

  ensureColumn(db, "lead_scores", "service_fit_score", "integer not null default 0");
  ensureColumn(db, "lead_scores", "verified_problems_score", "integer not null default 0");
  ensureColumn(db, "lead_scores", "growth_potential_score", "integer not null default 0");
  ensureColumn(db, "lead_scores", "service_need_score", "integer not null default 0");
  ensureColumn(db, "lead_scores", "info_completeness_score", "integer not null default 0");
  ensureColumn(db, "lead_scores", "confidence_level", "text not null default 'low'");
  ensureColumn(db, "lead_scores", "ai_provider", "text not null default ''");
  ensureColumn(db, "lead_scores", "ai_model", "text not null default ''");
  ensureColumn(db, "lead_scores", "is_verified_evidence", "integer not null default 0");

  ensureColumn(db, "user_settings", "research_cache_days", "integer not null default 7");
  ensureColumn(db, "user_settings", "enable_cheap_screening", "integer not null default 1");
  ensureColumn(db, "user_settings", "monthly_ai_budget_usd", "real not null default 20.0");

  // Migrate any legacy retired Gemini defaults to the current default model
  db.prepare(
    `update user_settings
     set gemini_model = ?
     where gemini_model in ('gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-2.0-flash-exp', 'gemini-2.0-flash-lite', 'gemini-1.5-flash', 'gemini-1.5-pro')`
  ).run(DEFAULT_GEMINI_MODEL);

  singletonDb = db;
  initializedPath = dbPath;
  return db;
}

export class SqliteRepository implements DatabaseRepository {
  readonly mode = "local_sqlite" as const;

  private mapLead(row: Record<string, unknown>): Lead {
    return {
      id: String(row.id),
      organization_id: String(row.organization_id),
      company_name: String(row.company_name),
      website: String(row.website),
      domain: String(row.domain),
      country: String(row.country),
      city: String(row.city || ""),
      industry: String(row.industry),
      business_type: String(row.business_type || ""),
      company_size: String(row.company_size || ""),
      description: String(row.description || ""),
      public_email: row.public_email ? String(row.public_email) : null,
      public_phone: row.public_phone ? String(row.public_phone) : null,
      contact_page: row.contact_page ? String(row.contact_page) : null,
      source_url: row.source_url ? String(row.source_url) : null,
      discovery_date: String(row.discovery_date),
      opportunity_summary: String(row.opportunity_summary || ""),
      lead_score: Number(row.lead_score || 0),
      score_tier: (row.score_tier as Lead["score_tier"]) || "unqualified",
      status: (row.status as LeadStatus) || "new",
      verification_status: (row.verification_status as VerificationStatus) || "unverified",
      confidence_level: (row.confidence_level as ConfidenceLevel) || "low",
      evidence_summary: String(row.evidence_summary || ""),
      specific_problem: String(row.specific_problem || ""),
      recommended_service: String(row.recommended_service || ""),
      score_breakdown_json: parseJson<Partial<ScoreBreakdown>>(row.score_breakdown_json, {}),
      discovery_provider: String(row.discovery_provider || "manual"),
      ai_provider_used: String(row.ai_provider_used || ""),
      ai_model_used: String(row.ai_model_used || ""),
      last_researched_at: row.last_researched_at ? String(row.last_researched_at) : null,
      rejection_reason: String(row.rejection_reason || ""),
      assigned_campaign_id: row.assigned_campaign_id ? String(row.assigned_campaign_id) : null,
      assigned_campaign_name: row.assigned_campaign_name ? String(row.assigned_campaign_name) : null,
      last_contact_date: row.last_contact_date ? String(row.last_contact_date) : null,
      next_follow_up_date: row.next_follow_up_date ? String(row.next_follow_up_date) : null,
      notes: String(row.notes || ""),
      website_signals_json: parseJson<WebsiteSignals>(row.website_signals_json, {
        fetched: false,
        fetch_status: "not_checked",
      }),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  private mapCampaign(row: Record<string, unknown>, metrics?: CampaignMetrics): Campaign {
    return {
      id: String(row.id),
      organization_id: String(row.organization_id),
      name: String(row.name),
      description: String(row.description || ""),
      status: row.status as Campaign["status"],
      target_countries: parseJson<string[]>(row.target_countries, []),
      target_industries: parseJson<string[]>(row.target_industries, []),
      email_template_id: row.email_template_id ? String(row.email_template_id) : null,
      email_style: (row.email_style as EmailStyle) || "professional",
      daily_limit: Number(row.daily_limit || 25),
      send_window_start: String(row.send_window_start || "09:00"),
      send_window_end: String(row.send_window_end || "17:00"),
      follow_up_intervals_json: parseJson<number[]>(row.follow_up_intervals_json, DEFAULT_FOLLOW_UP_INTERVALS),
      require_human_approval: boolFromInt(row.require_human_approval),
      compliance_verified: boolFromInt(row.compliance_verified),
      created_by: row.created_by ? String(row.created_by) : null,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
      metrics,
    };
  }

  private mapOutreach(row: Record<string, unknown>): OutreachMessage {
    return {
      id: String(row.id),
      organization_id: String(row.organization_id),
      campaign_id: row.campaign_id ? String(row.campaign_id) : null,
      lead_id: String(row.lead_id),
      contact_id: row.contact_id ? String(row.contact_id) : null,
      template_id: row.template_id ? String(row.template_id) : null,
      step_number: Number(row.step_number || 1),
      style: (row.style as EmailStyle) || "professional",
      recipient_email: row.recipient_email ? String(row.recipient_email) : null,
      subject: String(row.subject),
      body: String(row.body),
      status: row.status as OutreachMessage["status"],
      approval_status: row.approval_status as OutreachMessage["approval_status"],
      approved_by: row.approved_by ? String(row.approved_by) : null,
      approved_at: row.approved_at ? String(row.approved_at) : null,
      compliance_passed: boolFromInt(row.compliance_passed),
      compliance_notes: parseJson<string[]>(row.compliance_notes, []),
      provider: row.provider ? String(row.provider) : null,
      provider_message_id: row.provider_message_id ? String(row.provider_message_id) : null,
      scheduled_for: row.scheduled_for ? String(row.scheduled_for) : null,
      sent_at: row.sent_at ? String(row.sent_at) : null,
      error_message: row.error_message ? String(row.error_message) : null,
      unsubscribe_token: String(row.unsubscribe_token),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
      lead_company_name: row.lead_company_name ? String(row.lead_company_name) : undefined,
      lead_website: row.lead_website ? String(row.lead_website) : undefined,
      campaign_name: row.campaign_name ? String(row.campaign_name) : undefined,
    };
  }

  async ensureDefaultWorkspace(): Promise<WorkspaceContext> {
    const db = await openSqliteDb();
    const existingOrg = db
      .prepare("select id, name from organizations where slug = ? limit 1")
      .get("aurvon-tech") as { id: string; name: string } | undefined;

    const now = nowIso();
    let orgId = existingOrg?.id;
    let orgName = existingOrg?.name || "AURVON TECH";

    if (!orgId) {
      orgId = crypto.randomUUID();
      db.prepare(
        "insert into organizations (id, name, slug, website, sender_domain, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?)"
      ).run(orgId, "AURVON TECH", "aurvon-tech", "https://aurvontech.online", "aurvontech.online", now, now);
    }

    const adminEmail = process.env.AUTH_ADMIN_EMAIL?.trim() || "ops@aurvontech.online";
    let profile = db
      .prepare("select id, email, full_name, role from profiles where email = ? limit 1")
      .get(adminEmail) as { id: string; email: string; full_name: string; role: "owner" | "admin" | "member" } | undefined;

    if (!profile) {
      const profileId = crypto.randomUUID();
      db.prepare(
        "insert into profiles (id, email, full_name, role, default_organization_id, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?)"
      ).run(profileId, adminEmail, "Aurvon Operations", "owner", orgId, now, now);
      db.prepare(
        "insert or ignore into organization_members (id, organization_id, profile_id, role, created_at, updated_at) values (?, ?, ?, ?, ?, ?)"
      ).run(crypto.randomUUID(), orgId, profileId, "owner", now, now);
      profile = { id: profileId, email: adminEmail, full_name: "Aurvon Operations", role: "owner" };
    }

    // Ensure settings exist
    const existingSettings = db
      .prepare("select id from user_settings where organization_id = ? limit 1")
      .get(orgId);
    if (!existingSettings) {
      db.prepare(
        `insert into user_settings (
          id, organization_id, user_id, gemini_model, default_countries, default_industries,
          email_provider, sender_name, sender_email, sender_domain, daily_sending_limit,
          follow_up_intervals_json, spf_verified, dkim_verified, dmarc_verified,
          require_human_approval, compliance_lawful_basis, physical_address, created_at, updated_at
        ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 1, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        orgId,
        profile.id,
        normalizeGeminiModel(process.env.GEMINI_MODEL),
        JSON.stringify([...TARGET_COUNTRIES.slice(0, 6)]),
        JSON.stringify([...TARGET_INDUSTRIES.slice(0, 7)]),
        "none",
        "AURVON TECH",
        process.env.SENDER_EMAIL || "",
        "aurvontech.online",
        25,
        JSON.stringify(DEFAULT_FOLLOW_UP_INTERVALS),
        "",
        "",
        now,
        now
      );
    }

    // Ensure starter email templates exist (structural templates only, zero fake metrics)
    const templateCount = db
      .prepare("select count(*) as cnt from email_templates where organization_id = ?")
      .get(orgId) as { cnt: number };
    if (templateCount.cnt === 0) {
      const insertTpl = db.prepare(
        `insert into email_templates (id, organization_id, name, category, style, subject_template, body_template, is_default, created_by, created_at, updated_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const tpl of DEFAULT_TEMPLATES) {
        insertTpl.run(
          crypto.randomUUID(),
          orgId,
          tpl.name,
          tpl.category,
          tpl.style,
          tpl.subject_template,
          tpl.body_template,
          tpl.is_default ? 1 : 0,
          profile.id,
          now,
          now
        );
      }
    }

    this.ensureSeededProvidersSync(db, orgId);

    return {
      organizationId: orgId,
      organizationName: orgName,
      profileId: profile.id,
      profileEmail: profile.email,
      profileName: profile.full_name,
      role: profile.role,
    };
  }

  private ensureSeededProvidersSync(db: DatabaseSyncType, organizationId: string): void {
    const existing = db
      .prepare("select count(*) as cnt from provider_configs where organization_id = ?")
      .get(organizationId) as { cnt: number };
    if (existing.cnt > 0) return;

    const settingsRow = db
      .prepare("select gemini_model, gemini_api_key_encrypted, tavily_api_key_encrypted, monthly_ai_budget_usd from user_settings where organization_id = ? limit 1")
      .get(organizationId) as
      | {
          gemini_model?: string;
          gemini_api_key_encrypted?: string | null;
          tavily_api_key_encrypted?: string | null;
          monthly_ai_budget_usd?: number;
        }
      | undefined;

    const now = nowIso();
    const insert = db.prepare(
      `insert into provider_configs (
        id, organization_id, category, provider_type, label, is_enabled, priority_role, priority_order,
        model, screening_model, base_url, extra_config_json, api_key_encrypted,
        monthly_request_limit, monthly_budget_usd, created_at, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?, ?, ?)`
    );

    const geminiCatalog = AI_PROVIDER_CATALOG.find((p) => p.id === "gemini")!;
    insert.run(
      crypto.randomUUID(),
      organizationId,
      "ai",
      "gemini",
      "Google Gemini (Primary)",
      1,
      "primary",
      1,
      normalizeGeminiModel(settingsRow?.gemini_model),
      geminiCatalog.defaultScreeningModel,
      geminiCatalog.defaultBaseUrl,
      settingsRow?.gemini_api_key_encrypted ?? null,
      2000,
      Number(settingsRow?.monthly_ai_budget_usd ?? 20),
      now,
      now
    );

    const tavilyCatalog = SEARCH_PROVIDER_CATALOG.find((p) => p.id === "tavily")!;
    insert.run(
      crypto.randomUUID(),
      organizationId,
      "search",
      "tavily",
      "Tavily Search (Primary)",
      1,
      "primary",
      1,
      "advanced",
      "basic",
      tavilyCatalog.defaultBaseUrl,
      settingsRow?.tavily_api_key_encrypted ?? null,
      1000,
      20,
      now,
      now
    );
  }

  async getProfileByEmail(email: string) {
    const db = await openSqliteDb();
    const row = db
      .prepare("select id, email, full_name, role, default_organization_id from profiles where lower(email) = lower(?) limit 1")
      .get(email) as
      | {
          id: string;
          email: string;
          full_name: string;
          role: "owner" | "admin" | "member";
          default_organization_id: string | null;
        }
      | undefined;
    return row ?? null;
  }

  async getOverviewStats(organizationId: string): Promise<OverviewStats> {
    const db = await openSqliteDb();

    const leadStats = db
      .prepare(
        `select
           count(*) as total,
           sum(case when lead_score >= ${QUALIFIED_MINIMUM_SCORE} and verification_status = 'verified' and status not in ('disqualified', 'do_not_contact') then 1 else 0 end) as qualified,
           sum(case when lead_score >= ${SCORE_BANDS.EXCELLENT_MIN} and verification_status = 'verified' and status not in ('disqualified', 'do_not_contact') then 1 else 0 end) as excellent,
           sum(case when lead_score >= ${SCORE_BANDS.HIGH_QUALITY_MIN} and lead_score < ${SCORE_BANDS.EXCELLENT_MIN} and verification_status = 'verified' and status not in ('disqualified', 'do_not_contact') then 1 else 0 end) as high_quality,
           sum(case when lead_score >= ${SCORE_BANDS.POTENTIAL_MIN} and not (lead_score >= ${QUALIFIED_MINIMUM_SCORE} and verification_status = 'verified') and verification_status != 'rejected' and status not in ('disqualified', 'do_not_contact') then 1 else 0 end) as potential,
           sum(case when lead_score < ${SCORE_BANDS.POTENTIAL_MIN} or verification_status = 'rejected' or status in ('disqualified', 'do_not_contact') then 1 else 0 end) as unqualified,
           sum(case when verification_status = 'verified' then 1 else 0 end) as verified_websites,
           sum(case when verification_status = 'unverified' then 1 else 0 end) as unverified_prospects,
           sum(case when (public_email is not null and trim(public_email) != '') or (public_phone is not null and trim(public_phone) != '') or (contact_page is not null and trim(contact_page) != '') then 1 else 0 end) as contactable,
           coalesce(avg(lead_score), 0) as avg_score,
           sum(case when status = 'converted' then 1 else 0 end) as converted
         from leads where organization_id = ?`
      )
      .get(organizationId) as Record<string, number>;

    const campStats = db
      .prepare(
        `select
           count(*) as total,
           sum(case when status = 'active' then 1 else 0 end) as active
         from campaigns where organization_id = ?`
      )
      .get(organizationId) as Record<string, number>;

    const sentRow = db
      .prepare(
        `select count(*) as cnt from outreach_messages where organization_id = ? and status in ('sent', 'replied', 'bounced')`
      )
      .get(organizationId) as { cnt: number };

    const eventRows = db
      .prepare(
        `select event_type, count(*) as cnt from email_events where organization_id = ? group by event_type`
      )
      .all(organizationId) as Array<{ event_type: string; cnt: number }>;

    const eventMap = new Map(eventRows.map((r) => [r.event_type, Number(r.cnt)]));
    const replies = (eventMap.get("replied") || 0) + (eventMap.get("positive_reply") || 0);
    const positiveReplies = eventMap.get("positive_reply") || 0;
    const meetingsBooked = eventMap.get("meeting_booked") || 0;

    const totalLeads = Number(leadStats.total || 0);
    const emailsSent = Number(sentRow.cnt || 0);
    const convertedLeads = Number(leadStats.converted || 0);
    const conversionRate =
      emailsSent > 0
        ? Number((((convertedLeads || meetingsBooked) / emailsSent) * 100).toFixed(1))
        : totalLeads > 0 && convertedLeads > 0
          ? Number(((convertedLeads / totalLeads) * 100).toFixed(1))
          : 0;

    const acqRows = db
      .prepare(
        `select substr(discovery_date, 1, 10) as day, count(*) as cnt
         from leads where organization_id = ?
         group by substr(discovery_date, 1, 10)
         order by day asc
         limit 30`
      )
      .all(organizationId) as Array<{ day: string; cnt: number }>;

    const countryRows = db
      .prepare(
        `select country as name,
                count(*) as cnt,
                sum(case when lead_score >= ${QUALIFIED_MINIMUM_SCORE} and verification_status = 'verified' then 1 else 0 end) as qualified_cnt,
                coalesce(round(avg(lead_score), 1), 0) as avg_score
         from leads where organization_id = ? group by country order by cnt desc limit 10`
      )
      .all(organizationId) as Array<{ name: string; cnt: number; qualified_cnt: number; avg_score: number }>;

    const industryRows = db
      .prepare(
        `select industry as name,
                count(*) as cnt,
                sum(case when lead_score >= ${QUALIFIED_MINIMUM_SCORE} and verification_status = 'verified' then 1 else 0 end) as qualified_cnt,
                coalesce(round(avg(lead_score), 1), 0) as avg_score
         from leads where organization_id = ? group by industry order by cnt desc limit 10`
      )
      .all(organizationId) as Array<{ name: string; cnt: number; qualified_cnt: number; avg_score: number }>;

    const runAgg = db
      .prepare(
        `select
           count(*) as runs_cnt,
           sum(case when status = 'completed' then 1 else 0 end) as completed_cnt,
           coalesce(sum(discovered_raw_count), 0) as raw_sum,
           coalesce(sum(qualified_count), 0) as qualified_sum
         from discovery_runs where organization_id = ?`
      )
      .get(organizationId) as Record<string, number>;

    const discoveryRunsCount = Number(runAgg.runs_cnt || 0);
    const rawSum = Number(runAgg.raw_sum || 0);
    const qualifiedSum = Number(runAgg.qualified_sum || 0);
    const completedRunsCount = Number(runAgg.completed_cnt || 0);
    const discoverySuccessRate =
      rawSum > 0
        ? Number(((qualifiedSum / rawSum) * 100).toFixed(1))
        : discoveryRunsCount > 0
          ? Number(((completedRunsCount / discoveryRunsCount) * 100).toFixed(1))
          : 0;

    const usageSummary = await this.getMonthlyUsageSummary(organizationId);
    const providers = await this.listProviderConfigs(organizationId);
    const recentActivity = await this.listActivityLogs(organizationId, undefined, 10);
    const topProspects = (
      await this.listLeads(organizationId, {
        qualityView: "qualified_80",
        sortBy: "lead_score",
        sortDir: "desc",
        limit: 6,
      })
    ).leads;

    const excellentCount = Number(leadStats.excellent || 0);
    const highQualityCount = Number(leadStats.high_quality || 0);
    const potentialCount = Number(leadStats.potential || 0);
    const unqualifiedCount = Number(leadStats.unqualified || 0);

    return {
      total_discovered_leads: totalLeads,
      qualified_leads: Number(leadStats.qualified || 0),
      excellent_leads: excellentCount,
      high_quality_leads: highQualityCount,
      potential_leads: potentialCount,
      unqualified_leads: unqualifiedCount,
      verified_websites: Number(leadStats.verified_websites || 0),
      unverified_prospects: Number(leadStats.unverified_prospects || 0),
      contactable_leads: Number(leadStats.contactable || 0),
      campaigns_count: Number(campStats.total || 0),
      active_campaigns_count: Number(campStats.active || 0),
      emails_sent: emailsSent,
      replies_received: replies,
      positive_replies: positiveReplies,
      meetings_booked: meetingsBooked,
      conversion_rate: conversionRate,
      average_lead_score: Math.round(Number(leadStats.avg_score || 0)),
      discovery_runs_count: discoveryRunsCount,
      discovery_success_rate: discoverySuccessRate,
      monthly_api_requests: usageSummary.totalRequests,
      monthly_estimated_cost_usd: usageSummary.totalCostUsd,
      provider_health: providers.map((p) => ({
        id: p.id,
        label: p.label,
        category: p.category,
        provider_type: p.provider_type,
        priority_role: p.priority_role,
        is_enabled: p.is_enabled,
        last_test_ok: p.last_test_ok,
        last_tested_at: p.last_tested_at,
      })),
      acquisition_series: acqRows.map((r) => ({ date: r.day, count: Number(r.cnt) })),
      country_distribution: countryRows.map((r) => ({
        name: r.name,
        count: Number(r.cnt),
        qualified_count: Number(r.qualified_cnt || 0),
        avg_score: Number(r.avg_score || 0),
      })),
      industry_distribution: industryRows.map((r) => ({
        name: r.name,
        count: Number(r.cnt),
        qualified_count: Number(r.qualified_cnt || 0),
        avg_score: Number(r.avg_score || 0),
      })),
      quality_distribution: [
        { tier: "Excellent", count: excellentCount },
        { tier: "High quality", count: highQualityCount },
        { tier: "Potential", count: potentialCount },
        { tier: "Unqualified", count: unqualifiedCount },
      ],
      recent_activity: recentActivity,
      top_prospects: topProspects,
    };
  }

  async getAnalyticsSummary(organizationId: string): Promise<AnalyticsSummary> {
    const db = await openSqliteDb();
    const overview = await this.getOverviewStats(organizationId);
    const campaigns = await this.listCampaigns(organizationId);

    const statusCounts = db
      .prepare(`select status, count(*) as cnt from leads where organization_id = ? group by status`)
      .all(organizationId) as Array<{ status: string; cnt: number }>;
    const sMap = new Map(statusCounts.map((r) => [r.status, Number(r.cnt)]));

    const approvedDrafts = db
      .prepare(`select count(*) as cnt from outreach_messages where organization_id = ? and approval_status = 'approved'`)
      .get(organizationId) as { cnt: number };

    const countryBreakdown = db
      .prepare(
        `select country,
                count(*) as leads,
                sum(case when lead_score >= ${QUALIFIED_MINIMUM_SCORE} and verification_status = 'verified' then 1 else 0 end) as qualified,
                sum(case when status in ('contacted','replied','interested','converted') then 1 else 0 end) as contacted
         from leads where organization_id = ? group by country order by leads desc`
      )
      .all(organizationId) as Array<{ country: string; leads: number; qualified: number; contacted: number }>;

    const industryBreakdown = db
      .prepare(
        `select industry, count(*) as leads, round(avg(lead_score), 1) as avg_score
         from leads where organization_id = ? group by industry order by leads desc`
      )
      .all(organizationId) as Array<{ industry: string; leads: number; avg_score: number }>;

    const jobs = await this.listJobs(organizationId, 15);

    return {
      funnel: [
        { stage: "Discovered", count: overview.total_discovered_leads },
        { stage: "Qualified (80+ Verified)", count: overview.qualified_leads },
        { stage: "Approved Outreach", count: Number(approvedDrafts.cnt || 0) },
        { stage: "Emails Sent", count: overview.emails_sent },
        { stage: "Replies", count: overview.replies_received },
        { stage: "Interested", count: sMap.get("interested") || 0 },
        { stage: "Meetings Booked", count: overview.meetings_booked },
        { stage: "Converted", count: sMap.get("converted") || 0 },
      ],
      campaign_performance: campaigns.map((c) => ({
        campaign_id: c.id,
        name: c.name,
        status: c.status,
        total_prospects: c.metrics?.total_prospects || 0,
        emails_sent: c.metrics?.emails_sent || 0,
        delivered_emails: c.metrics?.delivered_emails || 0,
        bounces: c.metrics?.bounces || 0,
        replies: c.metrics?.replies || 0,
        positive_replies: c.metrics?.positive_replies || 0,
        unsubscribes: c.metrics?.unsubscribes || 0,
        meetings_booked: c.metrics?.meetings_booked || 0,
        conversion_rate: c.metrics?.conversion_rate || 0,
      })),
      score_distribution: overview.quality_distribution.map((q) => ({ label: q.tier, count: q.count })),
      country_breakdown: countryBreakdown.map((r) => ({
        country: r.country,
        leads: Number(r.leads),
        qualified: Number(r.qualified || 0),
        contacted: Number(r.contacted || 0),
      })),
      industry_breakdown: industryBreakdown.map((r) => ({
        industry: r.industry,
        leads: Number(r.leads),
        avg_score: Number(r.avg_score || 0),
      })),
      recent_jobs: jobs,
    };
  }

  async listLeads(organizationId: string, filters: LeadFilters = {}): Promise<{ leads: Lead[]; total: number }> {
    const db = await openSqliteDb();
    const where: string[] = ["l.organization_id = ?"];
    const params: Array<string | number> = [organizationId];

    if (filters.search?.trim()) {
      const q = `%${filters.search.trim().toLowerCase()}%`;
      where.push(
        "(lower(l.company_name) like ? or lower(l.domain) like ? or lower(l.description) like ? or lower(l.city) like ? or lower(coalesce(l.public_email,'')) like ?)"
      );
      params.push(q, q, q, q, q);
    }
    if (filters.country && filters.country !== "all") {
      where.push("l.country = ?");
      params.push(filters.country);
    }
    if (filters.industry && filters.industry !== "all") {
      where.push("l.industry = ?");
      params.push(filters.industry);
    }
    if (filters.status && filters.status !== "all") {
      where.push("l.status = ?");
      params.push(filters.status);
    }
    if (filters.verificationStatus && filters.verificationStatus !== "all") {
      where.push("l.verification_status = ?");
      params.push(filters.verificationStatus);
    }
    if (filters.provider && filters.provider !== "all") {
      where.push("(lower(l.discovery_provider) = lower(?) or lower(l.ai_provider_used) = lower(?))");
      params.push(filters.provider, filters.provider);
    }
    if (filters.qualityView === "qualified_80") {
      where.push(
        `(l.lead_score >= ${QUALIFIED_MINIMUM_SCORE} and l.verification_status = 'verified' and l.status not in ('disqualified', 'do_not_contact'))`
      );
    } else if (filters.qualityView === "potential") {
      where.push(
        `(l.lead_score >= ${SCORE_BANDS.POTENTIAL_MIN} and not (l.lead_score >= ${QUALIFIED_MINIMUM_SCORE} and l.verification_status = 'verified') and l.verification_status != 'rejected' and l.status not in ('disqualified', 'do_not_contact'))`
      );
    } else if (filters.qualityView === "unqualified") {
      where.push(
        `(l.lead_score < ${SCORE_BANDS.POTENTIAL_MIN} or l.verification_status = 'rejected' or l.status in ('disqualified', 'do_not_contact'))`
      );
    }
    if (typeof filters.minScore === "number") {
      where.push("l.lead_score >= ?");
      params.push(filters.minScore);
    }
    if (typeof filters.maxScore === "number") {
      where.push("l.lead_score <= ?");
      params.push(filters.maxScore);
    }
    if (filters.hasEmail) {
      where.push("(l.public_email is not null and trim(l.public_email) != '')");
    }
    if (filters.campaignId && filters.campaignId !== "all") {
      where.push("l.assigned_campaign_id = ?");
      params.push(filters.campaignId);
    }

    const whereSql = where.join(" and ");
    const sortColumnMap: Record<NonNullable<LeadFilters["sortBy"]>, string> = {
      lead_score: "l.lead_score",
      discovery_date: "l.discovery_date",
      company_name: "l.company_name",
      last_contact_date: "l.last_contact_date",
      updated_at: "l.updated_at",
    };
    const orderCol = sortColumnMap[filters.sortBy || "lead_score"] || "l.lead_score";
    const orderDir = filters.sortDir === "asc" ? "asc" : "desc";

    const countRow = db
      .prepare(`select count(*) as cnt from leads l where ${whereSql}`)
      .get(...params) as { cnt: number };

    const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);
    const offset = Math.max(filters.offset ?? 0, 0);

    const rows = db
      .prepare(
        `select l.*, c.name as assigned_campaign_name
         from leads l
         left join campaigns c on c.id = l.assigned_campaign_id
         where ${whereSql}
         order by ${orderCol} ${orderDir}, l.created_at desc
         limit ? offset ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    return {
      leads: rows.map((r) => this.mapLead(r)),
      total: Number(countRow.cnt || 0),
    };
  }

  async getLeadById(organizationId: string, leadId: string): Promise<Lead | null> {
    const db = await openSqliteDb();
    const row = db
      .prepare(
        `select l.*, c.name as assigned_campaign_name
         from leads l
         left join campaigns c on c.id = l.assigned_campaign_id
         where l.organization_id = ? and l.id = ? limit 1`
      )
      .get(organizationId, leadId) as Record<string, unknown> | undefined;
    return row ? this.mapLead(row) : null;
  }

  async getLeadByDomain(organizationId: string, domain: string): Promise<Lead | null> {
    const db = await openSqliteDb();
    const clean = normalizeDomain(domain);
    const row = db
      .prepare("select * from leads where organization_id = ? and lower(domain) = lower(?) limit 1")
      .get(organizationId, clean) as Record<string, unknown> | undefined;
    return row ? this.mapLead(row) : null;
  }

  async createLead(input: UpsertLeadInput): Promise<Lead> {
    const db = await openSqliteDb();
    const now = nowIso();
    const id = crypto.randomUUID();
    const score = Math.max(0, Math.min(100, Math.round(input.lead_score ?? 0)));
    const domain = normalizeDomain(input.domain || input.website);

    db.prepare(
      `insert into leads (
        id, organization_id, company_name, website, domain, country, city, industry,
        business_type, company_size, description, public_email, public_phone, contact_page,
        source_url, discovery_date, opportunity_summary, lead_score, score_tier, status,
        verification_status, confidence_level, evidence_summary, specific_problem, recommended_service,
        score_breakdown_json, discovery_provider, ai_provider_used, ai_model_used, last_researched_at, rejection_reason,
        notes, website_signals_json, created_at, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.company_name,
      input.website,
      domain,
      input.country,
      input.city || "",
      input.industry,
      input.business_type || "",
      input.company_size || "",
      input.description || "",
      input.public_email ?? null,
      input.public_phone ?? null,
      input.contact_page ?? null,
      input.source_url ?? input.website,
      now,
      input.opportunity_summary || "",
      score,
      scoreToTier(score),
      input.status || "new",
      input.verification_status || "unverified",
      input.confidence_level || "low",
      input.evidence_summary || "",
      input.specific_problem || "",
      input.recommended_service || "",
      JSON.stringify(input.score_breakdown_json || {}),
      input.discovery_provider || "manual",
      input.ai_provider_used || "",
      input.ai_model_used || "",
      input.last_researched_at ?? null,
      input.rejection_reason || "",
      input.notes || "",
      JSON.stringify(input.website_signals_json || { fetched: false, fetch_status: "not_checked" }),
      now,
      now
    );

    const created = await this.getLeadById(input.organization_id, id);
    if (!created) throw new Error("Failed to read created lead.");
    return created;
  }

  async upsertLeadByDomain(input: UpsertLeadInput): Promise<{ lead: Lead; created: boolean }> {
    const domain = normalizeDomain(input.domain || input.website);
    const existing = await this.getLeadByDomain(input.organization_id, domain);
    if (!existing) {
      const lead = await this.createLead({ ...input, domain });
      return { lead, created: true };
    }
    const updated = await this.updateLead(input.organization_id, existing.id, {
      company_name: input.company_name || existing.company_name,
      city: input.city || existing.city,
      description: input.description || existing.description,
      public_email: input.public_email ?? existing.public_email,
      public_phone: input.public_phone ?? existing.public_phone,
      contact_page: input.contact_page ?? existing.contact_page,
      opportunity_summary: input.opportunity_summary || existing.opportunity_summary,
      lead_score: typeof input.lead_score === "number" ? input.lead_score : existing.lead_score,
      score_tier: typeof input.lead_score === "number" ? scoreToTier(input.lead_score) : existing.score_tier,
      verification_status: input.verification_status ?? existing.verification_status,
      confidence_level: input.confidence_level ?? existing.confidence_level,
      evidence_summary: input.evidence_summary || existing.evidence_summary,
      specific_problem: input.specific_problem || existing.specific_problem,
      recommended_service: input.recommended_service || existing.recommended_service,
      score_breakdown_json: input.score_breakdown_json ?? existing.score_breakdown_json,
      discovery_provider: input.discovery_provider || existing.discovery_provider,
      ai_provider_used: input.ai_provider_used || existing.ai_provider_used,
      ai_model_used: input.ai_model_used || existing.ai_model_used,
      last_researched_at: input.last_researched_at ?? existing.last_researched_at,
      rejection_reason: input.rejection_reason ?? existing.rejection_reason,
      website_signals_json: input.website_signals_json ?? existing.website_signals_json,
    });
    return { lead: updated || existing, created: false };
  }

  async updateLead(
    organizationId: string,
    leadId: string,
    patch: Partial<
      Pick<
        Lead,
        | "company_name"
        | "country"
        | "city"
        | "industry"
        | "business_type"
        | "company_size"
        | "description"
        | "public_email"
        | "public_phone"
        | "contact_page"
        | "opportunity_summary"
        | "lead_score"
        | "score_tier"
        | "status"
        | "verification_status"
        | "confidence_level"
        | "evidence_summary"
        | "specific_problem"
        | "recommended_service"
        | "score_breakdown_json"
        | "discovery_provider"
        | "ai_provider_used"
        | "ai_model_used"
        | "last_researched_at"
        | "rejection_reason"
        | "assigned_campaign_id"
        | "last_contact_date"
        | "next_follow_up_date"
        | "notes"
        | "website_signals_json"
      >
    >
  ): Promise<Lead | null> {
    const db = await openSqliteDb();
    const sets: string[] = [];
    const values: Array<string | number | null> = [];

    const assign = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(val);
    };

    if (patch.company_name !== undefined) assign("company_name", patch.company_name);
    if (patch.country !== undefined) assign("country", patch.country);
    if (patch.city !== undefined) assign("city", patch.city);
    if (patch.industry !== undefined) assign("industry", patch.industry);
    if (patch.business_type !== undefined) assign("business_type", patch.business_type);
    if (patch.company_size !== undefined) assign("company_size", patch.company_size);
    if (patch.description !== undefined) assign("description", patch.description);
    if (patch.public_email !== undefined) assign("public_email", patch.public_email);
    if (patch.public_phone !== undefined) assign("public_phone", patch.public_phone);
    if (patch.contact_page !== undefined) assign("contact_page", patch.contact_page);
    if (patch.opportunity_summary !== undefined) assign("opportunity_summary", patch.opportunity_summary);
    if (patch.lead_score !== undefined) {
      const clamped = Math.max(0, Math.min(100, Math.round(patch.lead_score)));
      assign("lead_score", clamped);
      assign("score_tier", patch.score_tier ?? scoreToTier(clamped));
    } else if (patch.score_tier !== undefined) {
      assign("score_tier", patch.score_tier);
    }
    if (patch.status !== undefined) assign("status", patch.status);
    if (patch.verification_status !== undefined) assign("verification_status", patch.verification_status);
    if (patch.confidence_level !== undefined) assign("confidence_level", patch.confidence_level);
    if (patch.evidence_summary !== undefined) assign("evidence_summary", patch.evidence_summary);
    if (patch.specific_problem !== undefined) assign("specific_problem", patch.specific_problem);
    if (patch.recommended_service !== undefined) assign("recommended_service", patch.recommended_service);
    if (patch.score_breakdown_json !== undefined) {
      assign("score_breakdown_json", JSON.stringify(patch.score_breakdown_json));
    }
    if (patch.discovery_provider !== undefined) assign("discovery_provider", patch.discovery_provider);
    if (patch.ai_provider_used !== undefined) assign("ai_provider_used", patch.ai_provider_used);
    if (patch.ai_model_used !== undefined) assign("ai_model_used", patch.ai_model_used);
    if (patch.last_researched_at !== undefined) assign("last_researched_at", patch.last_researched_at);
    if (patch.rejection_reason !== undefined) assign("rejection_reason", patch.rejection_reason);
    if (patch.assigned_campaign_id !== undefined) assign("assigned_campaign_id", patch.assigned_campaign_id);
    if (patch.last_contact_date !== undefined) assign("last_contact_date", patch.last_contact_date);
    if (patch.next_follow_up_date !== undefined) assign("next_follow_up_date", patch.next_follow_up_date);
    if (patch.notes !== undefined) assign("notes", patch.notes);
    if (patch.website_signals_json !== undefined) {
      assign("website_signals_json", JSON.stringify(patch.website_signals_json));
    }

    if (sets.length === 0) return this.getLeadById(organizationId, leadId);
    assign("updated_at", nowIso());

    db.prepare(`update leads set ${sets.join(", ")} where organization_id = ? and id = ?`).run(
      ...values,
      organizationId,
      leadId
    );
    return this.getLeadById(organizationId, leadId);
  }

  async deleteLead(organizationId: string, leadId: string): Promise<boolean> {
    const db = await openSqliteDb();
    const res = db
      .prepare("delete from leads where organization_id = ? and id = ?")
      .run(organizationId, leadId);
    return res.changes > 0;
  }

  async listContactsForLead(organizationId: string, leadId: string): Promise<Contact[]> {
    const db = await openSqliteDb();
    const rows = db
      .prepare("select * from contacts where organization_id = ? and lead_id = ? order by is_primary desc, created_at asc")
      .all(organizationId, leadId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      lead_id: String(r.lead_id),
      full_name: String(r.full_name || ""),
      role_title: String(r.role_title || ""),
      email: r.email ? String(r.email) : null,
      phone: r.phone ? String(r.phone) : null,
      contact_page: r.contact_page ? String(r.contact_page) : null,
      source_url: r.source_url ? String(r.source_url) : null,
      is_primary: boolFromInt(r.is_primary),
      verification_status: r.verification_status as Contact["verification_status"],
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    }));
  }

  async upsertContact(input: {
    organization_id: string;
    lead_id: string;
    full_name?: string;
    role_title?: string;
    email?: string | null;
    phone?: string | null;
    contact_page?: string | null;
    source_url?: string | null;
    is_primary?: boolean;
    verification_status?: Contact["verification_status"];
  }): Promise<Contact> {
    const db = await openSqliteDb();
    const now = nowIso();

    if (input.email) {
      const existing = db
        .prepare("select id from contacts where organization_id = ? and lead_id = ? and lower(email) = lower(?) limit 1")
        .get(input.organization_id, input.lead_id, input.email) as { id: string } | undefined;
      if (existing) {
        db.prepare(
          "update contacts set full_name = coalesce(nullif(?,''), full_name), role_title = coalesce(nullif(?,''), role_title), phone = coalesce(?, phone), updated_at = ? where id = ?"
        ).run(input.full_name || "", input.role_title || "", input.phone ?? null, now, existing.id);
        const list = await this.listContactsForLead(input.organization_id, input.lead_id);
        const found = list.find((c) => c.id === existing.id);
        if (found) return found;
      }
    }

    const id = crypto.randomUUID();
    db.prepare(
      `insert into contacts (id, organization_id, lead_id, full_name, role_title, email, phone, contact_page, source_url, is_primary, verification_status, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.lead_id,
      input.full_name || "",
      input.role_title || "",
      input.email ?? null,
      input.phone ?? null,
      input.contact_page ?? null,
      input.source_url ?? null,
      input.is_primary ? 1 : 0,
      input.verification_status || "unverified",
      now,
      now
    );

    const list = await this.listContactsForLead(input.organization_id, input.lead_id);
    const created = list.find((c) => c.id === id);
    if (!created) throw new Error("Failed to read created contact.");
    return created;
  }

  async listLeadResearch(organizationId: string, leadId?: string): Promise<LeadResearch[]> {
    const db = await openSqliteDb();
    const rows = leadId
      ? (db
          .prepare("select * from lead_research where organization_id = ? and lead_id = ? order by created_at desc")
          .all(organizationId, leadId) as Array<Record<string, unknown>>)
      : (db
          .prepare("select * from lead_research where organization_id = ? order by created_at desc limit 100")
          .all(organizationId) as Array<Record<string, unknown>>);

    return rows.map((r) => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      lead_id: String(r.lead_id),
      model_used: String(r.model_used),
      analysis_source: r.analysis_source as LeadResearch["analysis_source"],
      business_summary: String(r.business_summary || ""),
      industry: String(r.industry || ""),
      target_customers: String(r.target_customers || ""),
      has_website: boolFromInt(r.has_website),
      website_quality_indicators: parseJson<string[]>(r.website_quality_indicators, []),
      observed_facts: parseJson<string[]>(r.observed_facts, []),
      ai_hypotheses: parseJson<string[]>(r.ai_hypotheses, []),
      potential_ux_issues: parseJson<string[]>(r.potential_ux_issues, []),
      automation_opportunities: parseJson<string[]>(r.automation_opportunities, []),
      custom_software_requirements: parseJson<string[]>(r.custom_software_requirements, []),
      saas_integration_opportunities: parseJson<string[]>(r.saas_integration_opportunities, []),
      relevant_aurvon_services: parseJson<string[]>(r.relevant_aurvon_services, []),
      full_report_markdown: String(r.full_report_markdown || ""),
      raw_response_json: parseJson<Record<string, unknown>>(r.raw_response_json, {}),
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    }));
  }

  async createLeadResearch(
    input: Omit<LeadResearch, "id" | "created_at" | "updated_at">
  ): Promise<LeadResearch> {
    const db = await openSqliteDb();
    const now = nowIso();
    const id = crypto.randomUUID();
    db.prepare(
      `insert into lead_research (
        id, organization_id, lead_id, model_used, analysis_source, business_summary, industry,
        target_customers, has_website, website_quality_indicators, observed_facts, ai_hypotheses,
        potential_ux_issues, automation_opportunities, custom_software_requirements,
        saas_integration_opportunities, relevant_aurvon_services, full_report_markdown,
        raw_response_json, created_at, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.lead_id,
      input.model_used,
      input.analysis_source,
      input.business_summary,
      input.industry,
      input.target_customers,
      input.has_website ? 1 : 0,
      JSON.stringify(input.website_quality_indicators),
      JSON.stringify(input.observed_facts),
      JSON.stringify(input.ai_hypotheses),
      JSON.stringify(input.potential_ux_issues),
      JSON.stringify(input.automation_opportunities),
      JSON.stringify(input.custom_software_requirements),
      JSON.stringify(input.saas_integration_opportunities),
      JSON.stringify(input.relevant_aurvon_services),
      input.full_report_markdown,
      JSON.stringify(input.raw_response_json),
      now,
      now
    );
    return { ...input, id, created_at: now, updated_at: now };
  }

  async listLeadScores(organizationId: string, leadId: string): Promise<LeadScoreRecord[]> {
    const db = await openSqliteDb();
    const rows = db
      .prepare("select * from lead_scores where organization_id = ? and lead_id = ? order by created_at desc")
      .all(organizationId, leadId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      lead_id: String(r.lead_id),
      total_score: Number(r.total_score),
      classification: r.classification as LeadScoreRecord["classification"],
      industry_relevance_score: Number(r.industry_relevance_score),
      technology_opportunity_score: Number(r.technology_opportunity_score),
      software_requirement_score: Number(r.software_requirement_score),
      growth_signals_score: Number(r.growth_signals_score),
      contact_availability_score: Number(r.contact_availability_score),
      service_fit_score: Number(r.service_fit_score ?? r.industry_relevance_score ?? 0),
      verified_problems_score: Number(r.verified_problems_score ?? r.technology_opportunity_score ?? 0),
      growth_potential_score: Number(r.growth_potential_score ?? r.growth_signals_score ?? 0),
      service_need_score: Number(r.service_need_score ?? r.software_requirement_score ?? 0),
      info_completeness_score: Number(r.info_completeness_score ?? r.contact_availability_score ?? 0),
      confidence_level: (r.confidence_level as ConfidenceLevel) || "low",
      ai_provider: String(r.ai_provider || ""),
      ai_model: String(r.ai_model || ""),
      is_verified_evidence: boolFromInt(r.is_verified_evidence),
      explanation: String(r.explanation || ""),
      score_source: r.score_source as LeadScoreRecord["score_source"],
      is_manual_override: boolFromInt(r.is_manual_override),
      override_reason: r.override_reason ? String(r.override_reason) : null,
      adjusted_by: r.adjusted_by ? String(r.adjusted_by) : null,
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    }));
  }

  async createLeadScore(
    input: Omit<LeadScoreRecord, "id" | "created_at" | "updated_at">
  ): Promise<LeadScoreRecord> {
    const db = await openSqliteDb();
    const now = nowIso();
    const id = crypto.randomUUID();
    db.prepare(
      `insert into lead_scores (
        id, organization_id, lead_id, total_score, classification,
        industry_relevance_score, technology_opportunity_score, software_requirement_score,
        growth_signals_score, contact_availability_score,
        service_fit_score, verified_problems_score, growth_potential_score, service_need_score, info_completeness_score,
        confidence_level, ai_provider, ai_model, is_verified_evidence,
        explanation, score_source,
        is_manual_override, override_reason, adjusted_by, created_at, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.lead_id,
      input.total_score,
      input.classification,
      input.industry_relevance_score,
      input.technology_opportunity_score,
      input.software_requirement_score,
      input.growth_signals_score,
      input.contact_availability_score,
      input.service_fit_score,
      input.verified_problems_score,
      input.growth_potential_score,
      input.service_need_score,
      input.info_completeness_score,
      input.confidence_level,
      input.ai_provider,
      input.ai_model,
      input.is_verified_evidence ? 1 : 0,
      input.explanation,
      input.score_source,
      input.is_manual_override ? 1 : 0,
      input.override_reason,
      input.adjusted_by,
      now,
      now
    );

    await this.updateLead(input.organization_id, input.lead_id, {
      lead_score: input.total_score,
      score_tier: scoreToTier(input.total_score),
    });

    return { ...input, id, created_at: now, updated_at: now };
  }

  async listEmailTemplates(organizationId: string): Promise<EmailTemplate[]> {
    const db = await openSqliteDb();
    const rows = db
      .prepare("select * from email_templates where organization_id = ? order by is_default desc, created_at asc")
      .all(organizationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      name: String(r.name),
      category: String(r.category),
      style: r.style as EmailStyle,
      subject_template: String(r.subject_template),
      body_template: String(r.body_template),
      is_default: boolFromInt(r.is_default),
      created_by: r.created_by ? String(r.created_by) : null,
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    }));
  }

  async getEmailTemplateById(organizationId: string, id: string): Promise<EmailTemplate | null> {
    const list = await this.listEmailTemplates(organizationId);
    return list.find((t) => t.id === id) ?? null;
  }

  async createEmailTemplate(input: {
    organization_id: string;
    name: string;
    category?: string;
    style: EmailStyle;
    subject_template: string;
    body_template: string;
    is_default?: boolean;
    created_by?: string | null;
  }): Promise<EmailTemplate> {
    const db = await openSqliteDb();
    const now = nowIso();
    const id = crypto.randomUUID();
    db.prepare(
      `insert into email_templates (id, organization_id, name, category, style, subject_template, body_template, is_default, created_by, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.name,
      input.category || "cold_outreach",
      input.style,
      input.subject_template,
      input.body_template,
      input.is_default ? 1 : 0,
      input.created_by ?? null,
      now,
      now
    );
    const tpl = await this.getEmailTemplateById(input.organization_id, id);
    if (!tpl) throw new Error("Failed to create template.");
    return tpl;
  }

  async deleteEmailTemplate(organizationId: string, id: string): Promise<boolean> {
    const db = await openSqliteDb();
    const res = db
      .prepare("delete from email_templates where organization_id = ? and id = ?")
      .run(organizationId, id);
    return res.changes > 0;
  }

  private async computeCampaignMetrics(organizationId: string, campaignId: string): Promise<CampaignMetrics> {
    const db = await openSqliteDb();
    const totalProspects = (
      db
        .prepare("select count(*) as cnt from campaign_leads where organization_id = ? and campaign_id = ?")
        .get(organizationId, campaignId) as { cnt: number }
    ).cnt;

    const sentCount = (
      db
        .prepare(
          "select count(*) as cnt from outreach_messages where organization_id = ? and campaign_id = ? and status in ('sent', 'replied', 'bounced')"
        )
        .get(organizationId, campaignId) as { cnt: number }
    ).cnt;

    const events = db
      .prepare(
        "select event_type, count(*) as cnt from email_events where organization_id = ? and campaign_id = ? group by event_type"
      )
      .all(organizationId, campaignId) as Array<{ event_type: string; cnt: number }>;
    const eMap = new Map(events.map((e) => [e.event_type, Number(e.cnt)]));

    const delivered = eMap.get("delivered") || Math.max(0, sentCount - (eMap.get("bounced") || 0));
    const bounces = eMap.get("bounced") || 0;
    const positiveReplies = eMap.get("positive_reply") || 0;
    const replies = (eMap.get("replied") || 0) + positiveReplies;
    const unsubscribes = eMap.get("unsubscribed") || 0;
    const meetings = eMap.get("meeting_booked") || 0;
    const conversionRate =
      sentCount > 0 ? Number((((meetings || positiveReplies) / sentCount) * 100).toFixed(1)) : 0;

    return {
      total_prospects: Number(totalProspects || 0),
      emails_sent: Number(sentCount || 0),
      delivered_emails: Number(delivered || 0),
      bounces,
      replies,
      positive_replies: positiveReplies,
      unsubscribes,
      meetings_booked: meetings,
      conversion_rate: conversionRate,
    };
  }

  async listCampaigns(organizationId: string): Promise<Campaign[]> {
    const db = await openSqliteDb();
    const rows = db
      .prepare("select * from campaigns where organization_id = ? order by created_at desc")
      .all(organizationId) as Array<Record<string, unknown>>;

    const results: Campaign[] = [];
    for (const r of rows) {
      const metrics = await this.computeCampaignMetrics(organizationId, String(r.id));
      results.push(this.mapCampaign(r, metrics));
    }
    return results;
  }

  async getCampaignById(organizationId: string, id: string): Promise<Campaign | null> {
    const db = await openSqliteDb();
    const row = db
      .prepare("select * from campaigns where organization_id = ? and id = ? limit 1")
      .get(organizationId, id) as Record<string, unknown> | undefined;
    if (!row) return null;
    const metrics = await this.computeCampaignMetrics(organizationId, id);
    return this.mapCampaign(row, metrics);
  }

  async createCampaign(input: {
    organization_id: string;
    name: string;
    description?: string;
    target_countries: string[];
    target_industries: string[];
    email_template_id?: string | null;
    email_style: EmailStyle;
    daily_limit: number;
    send_window_start: string;
    send_window_end: string;
    follow_up_intervals_json: number[];
    require_human_approval: boolean;
    compliance_verified?: boolean;
    created_by?: string | null;
  }): Promise<Campaign> {
    const db = await openSqliteDb();
    const now = nowIso();
    const id = crypto.randomUUID();
    db.prepare(
      `insert into campaigns (
        id, organization_id, name, description, status, target_countries, target_industries,
        email_template_id, email_style, daily_limit, send_window_start, send_window_end,
        follow_up_intervals_json, require_human_approval, compliance_verified, created_by, created_at, updated_at
      ) values (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.name,
      input.description || "",
      JSON.stringify(input.target_countries),
      JSON.stringify(input.target_industries),
      input.email_template_id ?? null,
      input.email_style,
      input.daily_limit,
      input.send_window_start,
      input.send_window_end,
      JSON.stringify(input.follow_up_intervals_json),
      input.require_human_approval ? 1 : 0,
      input.compliance_verified ? 1 : 0,
      input.created_by ?? null,
      now,
      now
    );
    const created = await this.getCampaignById(input.organization_id, id);
    if (!created) throw new Error("Failed to create campaign.");
    return created;
  }

  async updateCampaign(
    organizationId: string,
    id: string,
    patch: Partial<
      Pick<
        Campaign,
        | "name"
        | "description"
        | "status"
        | "target_countries"
        | "target_industries"
        | "email_template_id"
        | "email_style"
        | "daily_limit"
        | "send_window_start"
        | "send_window_end"
        | "follow_up_intervals_json"
        | "require_human_approval"
        | "compliance_verified"
      >
    >
  ): Promise<Campaign | null> {
    const db = await openSqliteDb();
    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    const push = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(val);
    };

    if (patch.name !== undefined) push("name", patch.name);
    if (patch.description !== undefined) push("description", patch.description);
    if (patch.status !== undefined) push("status", patch.status);
    if (patch.target_countries !== undefined) push("target_countries", JSON.stringify(patch.target_countries));
    if (patch.target_industries !== undefined) push("target_industries", JSON.stringify(patch.target_industries));
    if (patch.email_template_id !== undefined) push("email_template_id", patch.email_template_id);
    if (patch.email_style !== undefined) push("email_style", patch.email_style);
    if (patch.daily_limit !== undefined) push("daily_limit", patch.daily_limit);
    if (patch.send_window_start !== undefined) push("send_window_start", patch.send_window_start);
    if (patch.send_window_end !== undefined) push("send_window_end", patch.send_window_end);
    if (patch.follow_up_intervals_json !== undefined) {
      push("follow_up_intervals_json", JSON.stringify(patch.follow_up_intervals_json));
    }
    if (patch.require_human_approval !== undefined) push("require_human_approval", patch.require_human_approval ? 1 : 0);
    if (patch.compliance_verified !== undefined) push("compliance_verified", patch.compliance_verified ? 1 : 0);

    if (sets.length === 0) return this.getCampaignById(organizationId, id);
    push("updated_at", nowIso());
    db.prepare(`update campaigns set ${sets.join(", ")} where organization_id = ? and id = ?`).run(
      ...values,
      organizationId,
      id
    );
    return this.getCampaignById(organizationId, id);
  }

  async listCampaignLeads(organizationId: string, campaignId: string): Promise<CampaignLead[]> {
    const db = await openSqliteDb();
    const rows = db
      .prepare(
        `select cl.*, l.company_name, l.website, l.domain, l.country, l.industry, l.public_email, l.lead_score, l.status as lead_status,
                l.verification_status, l.confidence_level, l.evidence_summary, l.specific_problem, l.recommended_service,
                l.score_breakdown_json, l.discovery_provider, l.ai_provider_used, l.ai_model_used, l.last_researched_at, l.rejection_reason
         from campaign_leads cl
         join leads l on l.id = cl.lead_id
         where cl.organization_id = ? and cl.campaign_id = ?
         order by cl.enrolled_at desc`
      )
      .all(organizationId, campaignId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      campaign_id: String(r.campaign_id),
      lead_id: String(r.lead_id),
      status: r.status as CampaignLead["status"],
      current_step: Number(r.current_step || 0),
      next_send_at: r.next_send_at ? String(r.next_send_at) : null,
      enrolled_at: String(r.enrolled_at),
      last_sent_at: r.last_sent_at ? String(r.last_sent_at) : null,
      replied_at: r.replied_at ? String(r.replied_at) : null,
      unsubscribed_at: r.unsubscribed_at ? String(r.unsubscribed_at) : null,
      bounced_at: r.bounced_at ? String(r.bounced_at) : null,
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
      lead: {
        id: String(r.lead_id),
        organization_id: String(r.organization_id),
        company_name: String(r.company_name),
        website: String(r.website),
        domain: String(r.domain),
        country: String(r.country),
        city: "",
        industry: String(r.industry),
        business_type: "",
        company_size: "",
        description: "",
        public_email: r.public_email ? String(r.public_email) : null,
        public_phone: null,
        contact_page: null,
        source_url: null,
        discovery_date: String(r.created_at),
        opportunity_summary: "",
        lead_score: Number(r.lead_score || 0),
        score_tier: scoreToTier(Number(r.lead_score || 0)),
        status: r.lead_status as LeadStatus,
        verification_status: (r.verification_status as VerificationStatus) || "unverified",
        confidence_level: (r.confidence_level as ConfidenceLevel) || "low",
        evidence_summary: String(r.evidence_summary || ""),
        specific_problem: String(r.specific_problem || ""),
        recommended_service: String(r.recommended_service || ""),
        score_breakdown_json: parseJson<Partial<ScoreBreakdown>>(r.score_breakdown_json, {}),
        discovery_provider: String(r.discovery_provider || "manual"),
        ai_provider_used: String(r.ai_provider_used || ""),
        ai_model_used: String(r.ai_model_used || ""),
        last_researched_at: r.last_researched_at ? String(r.last_researched_at) : null,
        rejection_reason: String(r.rejection_reason || ""),
        assigned_campaign_id: String(r.campaign_id),
        last_contact_date: r.last_sent_at ? String(r.last_sent_at) : null,
        next_follow_up_date: r.next_send_at ? String(r.next_send_at) : null,
        notes: "",
        website_signals_json: { fetched: false, fetch_status: "not_checked" },
        created_at: String(r.created_at),
        updated_at: String(r.updated_at),
      },
    }));
  }

  async enrollLeadsInCampaign(
    organizationId: string,
    campaignId: string,
    leadIds: string[]
  ): Promise<{ enrolled: number; skipped: number }> {
    const db = await openSqliteDb();
    const now = nowIso();
    let enrolled = 0;
    let skipped = 0;

    for (const leadId of leadIds) {
      const lead = await this.getLeadById(organizationId, leadId);
      if (!lead || lead.status === "do_not_contact" || lead.status === "disqualified") {
        skipped += 1;
        continue;
      }
      const suppressed = await this.isSuppressed(organizationId, lead.public_email, lead.domain);
      if (suppressed) {
        skipped += 1;
        continue;
      }
      const res = db
        .prepare(
          `insert or ignore into campaign_leads (
            id, organization_id, campaign_id, lead_id, status, current_step, enrolled_at, created_at, updated_at
          ) values (?, ?, ?, ?, 'enrolled', 0, ?, ?, ?)`
        )
        .run(crypto.randomUUID(), organizationId, campaignId, leadId, now, now, now);
      if (res.changes > 0) {
        enrolled += 1;
        db.prepare("update leads set assigned_campaign_id = ?, updated_at = ? where organization_id = ? and id = ?").run(
          campaignId,
          now,
          organizationId,
          leadId
        );
      } else {
        skipped += 1;
      }
    }
    return { enrolled, skipped };
  }

  async updateCampaignLeadStatus(
    organizationId: string,
    campaignId: string,
    leadId: string,
    patch: Partial<
      Pick<
        CampaignLead,
        "status" | "current_step" | "next_send_at" | "last_sent_at" | "replied_at" | "unsubscribed_at" | "bounced_at"
      >
    >
  ): Promise<void> {
    const db = await openSqliteDb();
    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    const push = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(val);
    };
    if (patch.status !== undefined) push("status", patch.status);
    if (patch.current_step !== undefined) push("current_step", patch.current_step);
    if (patch.next_send_at !== undefined) push("next_send_at", patch.next_send_at);
    if (patch.last_sent_at !== undefined) push("last_sent_at", patch.last_sent_at);
    if (patch.replied_at !== undefined) push("replied_at", patch.replied_at);
    if (patch.unsubscribed_at !== undefined) push("unsubscribed_at", patch.unsubscribed_at);
    if (patch.bounced_at !== undefined) push("bounced_at", patch.bounced_at);
    if (sets.length === 0) return;
    push("updated_at", nowIso());
    db.prepare(
      `update campaign_leads set ${sets.join(", ")} where organization_id = ? and campaign_id = ? and lead_id = ?`
    ).run(...values, organizationId, campaignId, leadId);
  }

  async listOutreachMessages(
    organizationId: string,
    filters: { campaignId?: string; leadId?: string; status?: string } = {}
  ): Promise<OutreachMessage[]> {
    const db = await openSqliteDb();
    const where: string[] = ["m.organization_id = ?"];
    const params: string[] = [organizationId];
    if (filters.campaignId) {
      where.push("m.campaign_id = ?");
      params.push(filters.campaignId);
    }
    if (filters.leadId) {
      where.push("m.lead_id = ?");
      params.push(filters.leadId);
    }
    if (filters.status && filters.status !== "all") {
      where.push("m.status = ?");
      params.push(filters.status);
    }

    const rows = db
      .prepare(
        `select m.*, l.company_name as lead_company_name, l.website as lead_website, c.name as campaign_name
         from outreach_messages m
         join leads l on l.id = m.lead_id
         left join campaigns c on c.id = m.campaign_id
         where ${where.join(" and ")}
         order by m.created_at desc
         limit 200`
      )
      .all(...params) as Array<Record<string, unknown>>;

    return rows.map((r) => this.mapOutreach(r));
  }

  async getOutreachMessageById(organizationId: string, id: string): Promise<OutreachMessage | null> {
    const db = await openSqliteDb();
    const row = db
      .prepare(
        `select m.*, l.company_name as lead_company_name, l.website as lead_website, c.name as campaign_name
         from outreach_messages m
         join leads l on l.id = m.lead_id
         left join campaigns c on c.id = m.campaign_id
         where m.organization_id = ? and m.id = ? limit 1`
      )
      .get(organizationId, id) as Record<string, unknown> | undefined;
    return row ? this.mapOutreach(row) : null;
  }

  async getOutreachMessageByUnsubscribeToken(token: string): Promise<OutreachMessage | null> {
    const db = await openSqliteDb();
    const row = db
      .prepare(
        `select m.*, l.company_name as lead_company_name, l.website as lead_website, c.name as campaign_name
         from outreach_messages m
         join leads l on l.id = m.lead_id
         left join campaigns c on c.id = m.campaign_id
         where m.unsubscribe_token = ? limit 1`
      )
      .get(token) as Record<string, unknown> | undefined;
    return row ? this.mapOutreach(row) : null;
  }

  async createOutreachMessage(input: {
    organization_id: string;
    campaign_id?: string | null;
    lead_id: string;
    contact_id?: string | null;
    template_id?: string | null;
    step_number?: number;
    style: EmailStyle;
    recipient_email?: string | null;
    subject: string;
    body: string;
    status?: OutreachMessage["status"];
    approval_status?: OutreachMessage["approval_status"];
    scheduled_for?: string | null;
    unsubscribe_token?: string;
  }): Promise<OutreachMessage> {
    const db = await openSqliteDb();
    const now = nowIso();
    const id = crypto.randomUUID();
    const token = input.unsubscribe_token || crypto.randomBytes(24).toString("hex");
    db.prepare(
      `insert into outreach_messages (
        id, organization_id, campaign_id, lead_id, contact_id, template_id, step_number,
        style, recipient_email, subject, body, status, approval_status, compliance_passed,
        compliance_notes, scheduled_for, unsubscribe_token, created_at, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '[]', ?, ?, ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.campaign_id ?? null,
      input.lead_id,
      input.contact_id ?? null,
      input.template_id ?? null,
      input.step_number ?? 1,
      input.style,
      input.recipient_email ?? null,
      input.subject,
      input.body,
      input.status || "draft",
      input.approval_status || "pending",
      input.scheduled_for ?? null,
      token,
      now,
      now
    );

    const created = await this.getOutreachMessageById(input.organization_id, id);
    if (!created) throw new Error("Failed to read created outreach message.");
    return created;
  }

  async updateOutreachMessage(
    organizationId: string,
    id: string,
    patch: Partial<
      Pick<
        OutreachMessage,
        | "recipient_email"
        | "subject"
        | "body"
        | "status"
        | "approval_status"
        | "approved_by"
        | "approved_at"
        | "compliance_passed"
        | "compliance_notes"
        | "provider"
        | "provider_message_id"
        | "scheduled_for"
        | "sent_at"
        | "error_message"
      >
    >
  ): Promise<OutreachMessage | null> {
    const db = await openSqliteDb();
    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    const push = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(val);
    };

    if (patch.recipient_email !== undefined) push("recipient_email", patch.recipient_email);
    if (patch.subject !== undefined) push("subject", patch.subject);
    if (patch.body !== undefined) push("body", patch.body);
    if (patch.status !== undefined) push("status", patch.status);
    if (patch.approval_status !== undefined) push("approval_status", patch.approval_status);
    if (patch.approved_by !== undefined) push("approved_by", patch.approved_by);
    if (patch.approved_at !== undefined) push("approved_at", patch.approved_at);
    if (patch.compliance_passed !== undefined) push("compliance_passed", patch.compliance_passed ? 1 : 0);
    if (patch.compliance_notes !== undefined) push("compliance_notes", JSON.stringify(patch.compliance_notes));
    if (patch.provider !== undefined) push("provider", patch.provider);
    if (patch.provider_message_id !== undefined) push("provider_message_id", patch.provider_message_id);
    if (patch.scheduled_for !== undefined) push("scheduled_for", patch.scheduled_for);
    if (patch.sent_at !== undefined) push("sent_at", patch.sent_at);
    if (patch.error_message !== undefined) push("error_message", patch.error_message);

    if (sets.length === 0) return this.getOutreachMessageById(organizationId, id);
    push("updated_at", nowIso());

    db.prepare(`update outreach_messages set ${sets.join(", ")} where organization_id = ? and id = ?`).run(
      ...values,
      organizationId,
      id
    );
    return this.getOutreachMessageById(organizationId, id);
  }

  async countSentToday(organizationId: string): Promise<number> {
    const db = await openSqliteDb();
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const row = db
      .prepare(
        `select count(*) as cnt from outreach_messages
         where organization_id = ? and status in ('sent', 'replied', 'bounced') and substr(sent_at, 1, 10) = ?`
      )
      .get(organizationId, todayPrefix) as { cnt: number };
    return Number(row.cnt || 0);
  }

  async hasDuplicateOutreach(
    organizationId: string,
    leadId: string,
    recipientEmail: string,
    stepNumber: number
  ): Promise<boolean> {
    const db = await openSqliteDb();
    const row = db
      .prepare(
        `select count(*) as cnt from outreach_messages
         where organization_id = ?
           and step_number = ?
           and status in ('sent', 'replied', 'scheduled')
           and (lead_id = ? or lower(coalesce(recipient_email, '')) = lower(?))`
      )
      .get(organizationId, stepNumber, leadId, recipientEmail) as { cnt: number };
    return Number(row.cnt || 0) > 0;
  }

  async createEmailEvent(input: {
    organization_id: string;
    outreach_message_id?: string | null;
    campaign_id?: string | null;
    lead_id?: string | null;
    event_type: EmailEvent["event_type"];
    provider_event_id?: string | null;
    metadata_json?: Record<string, unknown>;
  }): Promise<EmailEvent> {
    const db = await openSqliteDb();
    const now = nowIso();
    const id = crypto.randomUUID();
    db.prepare(
      `insert into email_events (
        id, organization_id, outreach_message_id, campaign_id, lead_id, event_type,
        provider_event_id, metadata_json, occurred_at, created_at, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.outreach_message_id ?? null,
      input.campaign_id ?? null,
      input.lead_id ?? null,
      input.event_type,
      input.provider_event_id ?? null,
      JSON.stringify(input.metadata_json || {}),
      now,
      now,
      now
    );

    return {
      id,
      organization_id: input.organization_id,
      outreach_message_id: input.outreach_message_id ?? null,
      campaign_id: input.campaign_id ?? null,
      lead_id: input.lead_id ?? null,
      event_type: input.event_type,
      provider_event_id: input.provider_event_id ?? null,
      metadata_json: input.metadata_json || {},
      occurred_at: now,
      created_at: now,
      updated_at: now,
    };
  }

  async listEmailEvents(organizationId: string, leadId?: string): Promise<EmailEvent[]> {
    const db = await openSqliteDb();
    const rows = leadId
      ? (db
          .prepare("select * from email_events where organization_id = ? and lead_id = ? order by occurred_at desc")
          .all(organizationId, leadId) as Array<Record<string, unknown>>)
      : (db
          .prepare("select * from email_events where organization_id = ? order by occurred_at desc limit 100")
          .all(organizationId) as Array<Record<string, unknown>>);

    return rows.map((r) => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      outreach_message_id: r.outreach_message_id ? String(r.outreach_message_id) : null,
      campaign_id: r.campaign_id ? String(r.campaign_id) : null,
      lead_id: r.lead_id ? String(r.lead_id) : null,
      event_type: r.event_type as EmailEvent["event_type"],
      provider_event_id: r.provider_event_id ? String(r.provider_event_id) : null,
      metadata_json: parseJson<Record<string, unknown>>(r.metadata_json, {}),
      occurred_at: String(r.occurred_at),
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    }));
  }

  async listFollowUps(organizationId: string, status?: string): Promise<FollowUp[]> {
    const db = await openSqliteDb();
    const where: string[] = ["f.organization_id = ?"];
    const params: string[] = [organizationId];
    if (status && status !== "all") {
      where.push("f.status = ?");
      params.push(status);
    }
    const rows = db
      .prepare(
        `select f.*, l.company_name as lead_company_name, l.public_email as lead_public_email, l.status as lead_status, c.name as campaign_name
         from follow_ups f
         join leads l on l.id = f.lead_id
         left join campaigns c on c.id = f.campaign_id
         where ${where.join(" and ")}
         order by f.scheduled_for asc
         limit 200`
      )
      .all(...params) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      campaign_id: r.campaign_id ? String(r.campaign_id) : null,
      lead_id: String(r.lead_id),
      outreach_message_id: r.outreach_message_id ? String(r.outreach_message_id) : null,
      step_number: Number(r.step_number),
      scheduled_for: String(r.scheduled_for),
      status: r.status as FollowUp["status"],
      cancellation_reason: r.cancellation_reason ? String(r.cancellation_reason) : null,
      completed_at: r.completed_at ? String(r.completed_at) : null,
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
      lead_company_name: r.lead_company_name ? String(r.lead_company_name) : undefined,
      lead_public_email: r.lead_public_email ? String(r.lead_public_email) : null,
      lead_status: r.lead_status as LeadStatus,
      campaign_name: r.campaign_name ? String(r.campaign_name) : null,
    }));
  }

  async createFollowUp(input: {
    organization_id: string;
    campaign_id?: string | null;
    lead_id: string;
    outreach_message_id?: string | null;
    step_number: number;
    scheduled_for: string;
    status?: FollowUp["status"];
  }): Promise<FollowUp> {
    const db = await openSqliteDb();
    const now = nowIso();
    const id = crypto.randomUUID();
    db.prepare(
      `insert into follow_ups (id, organization_id, campaign_id, lead_id, outreach_message_id, step_number, scheduled_for, status, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.campaign_id ?? null,
      input.lead_id,
      input.outreach_message_id ?? null,
      input.step_number,
      input.scheduled_for,
      input.status || "scheduled",
      now,
      now
    );
    return {
      id,
      organization_id: input.organization_id,
      campaign_id: input.campaign_id ?? null,
      lead_id: input.lead_id,
      outreach_message_id: input.outreach_message_id ?? null,
      step_number: input.step_number,
      scheduled_for: input.scheduled_for,
      status: input.status || "scheduled",
      cancellation_reason: null,
      completed_at: null,
      created_at: now,
      updated_at: now,
    };
  }

  async updateFollowUp(
    organizationId: string,
    id: string,
    patch: Partial<Pick<FollowUp, "status" | "scheduled_for" | "cancellation_reason" | "completed_at">>
  ): Promise<FollowUp | null> {
    const db = await openSqliteDb();
    const sets: string[] = [];
    const values: Array<string | null> = [];
    const push = (col: string, val: string | null) => {
      sets.push(`${col} = ?`);
      values.push(val);
    };
    if (patch.status !== undefined) push("status", patch.status);
    if (patch.scheduled_for !== undefined) push("scheduled_for", patch.scheduled_for);
    if (patch.cancellation_reason !== undefined) push("cancellation_reason", patch.cancellation_reason);
    if (patch.completed_at !== undefined) push("completed_at", patch.completed_at);
    if (sets.length > 0) {
      push("updated_at", nowIso());
      db.prepare(`update follow_ups set ${sets.join(", ")} where organization_id = ? and id = ?`).run(
        ...values,
        organizationId,
        id
      );
    }
    const list = await this.listFollowUps(organizationId);
    return list.find((f) => f.id === id) ?? null;
  }

  async cancelPendingFollowUpsForLead(organizationId: string, leadId: string, reason: string): Promise<number> {
    const db = await openSqliteDb();
    const now = nowIso();
    const res = db
      .prepare(
        `update follow_ups
         set status = 'cancelled', cancellation_reason = ?, completed_at = ?, updated_at = ?
         where organization_id = ? and lead_id = ? and status in ('scheduled', 'queued', 'paused')`
      )
      .run(reason, now, now, organizationId, leadId);

    db.prepare(
      `update outreach_messages
       set status = 'cancelled', error_message = ?, updated_at = ?
       where organization_id = ? and lead_id = ? and status in ('scheduled', 'pending_approval')`
    ).run(reason, now, organizationId, leadId);

    return Number(res.changes || 0);
  }

  async listSuppressionEntries(organizationId: string): Promise<SuppressionEntry[]> {
    const db = await openSqliteDb();
    const rows = db
      .prepare("select * from suppression_list where organization_id = ? order by created_at desc")
      .all(organizationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      email: r.email ? String(r.email) : null,
      domain: r.domain ? String(r.domain) : null,
      reason: r.reason as SuppressionEntry["reason"],
      source: String(r.source),
      notes: String(r.notes || ""),
      created_by: r.created_by ? String(r.created_by) : null,
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    }));
  }

  async isSuppressed(organizationId: string, email?: string | null, domain?: string | null): Promise<SuppressionEntry | null> {
    const db = await openSqliteDb();
    const cleanEmail = email?.trim().toLowerCase() || null;
    const cleanDomain = domain ? normalizeDomain(domain) : cleanEmail ? cleanEmail.split("@")[1] : null;

    if (cleanEmail) {
      const row = db
        .prepare("select * from suppression_list where organization_id = ? and lower(email) = ? limit 1")
        .get(organizationId, cleanEmail) as Record<string, unknown> | undefined;
      if (row) {
        return {
          id: String(row.id),
          organization_id: String(row.organization_id),
          email: row.email ? String(row.email) : null,
          domain: row.domain ? String(row.domain) : null,
          reason: row.reason as SuppressionEntry["reason"],
          source: String(row.source),
          notes: String(row.notes || ""),
          created_by: row.created_by ? String(row.created_by) : null,
          created_at: String(row.created_at),
          updated_at: String(row.updated_at),
        };
      }
    }

    if (cleanDomain) {
      const row = db
        .prepare("select * from suppression_list where organization_id = ? and lower(domain) = ? limit 1")
        .get(organizationId, cleanDomain) as Record<string, unknown> | undefined;
      if (row) {
        return {
          id: String(row.id),
          organization_id: String(row.organization_id),
          email: row.email ? String(row.email) : null,
          domain: row.domain ? String(row.domain) : null,
          reason: row.reason as SuppressionEntry["reason"],
          source: String(row.source),
          notes: String(row.notes || ""),
          created_by: row.created_by ? String(row.created_by) : null,
          created_at: String(row.created_at),
          updated_at: String(row.updated_at),
        };
      }
    }
    return null;
  }

  async addSuppressionEntry(input: {
    organization_id: string;
    email?: string | null;
    domain?: string | null;
    reason: SuppressionEntry["reason"];
    source: string;
    notes?: string;
    created_by?: string | null;
  }): Promise<SuppressionEntry> {
    const db = await openSqliteDb();
    const existing = await this.isSuppressed(input.organization_id, input.email, input.domain);
    if (existing) return existing;

    const now = nowIso();
    const id = crypto.randomUUID();
    const emailVal = input.email?.trim().toLowerCase() || null;
    const domainVal = input.domain ? normalizeDomain(input.domain) : null;

    db.prepare(
      `insert into suppression_list (id, organization_id, email, domain, reason, source, notes, created_by, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, input.organization_id, emailVal, domainVal, input.reason, input.source, input.notes || "", input.created_by ?? null, now, now);

    return {
      id,
      organization_id: input.organization_id,
      email: emailVal,
      domain: domainVal,
      reason: input.reason,
      source: input.source,
      notes: input.notes || "",
      created_by: input.created_by ?? null,
      created_at: now,
      updated_at: now,
    };
  }

  async removeSuppressionEntry(organizationId: string, id: string): Promise<boolean> {
    const db = await openSqliteDb();
    const res = db
      .prepare("delete from suppression_list where organization_id = ? and id = ?")
      .run(organizationId, id);
    return res.changes > 0;
  }

  async listActivityLogs(organizationId: string, leadId?: string, limit = 50): Promise<ActivityLog[]> {
    const db = await openSqliteDb();
    const rows = leadId
      ? (db
          .prepare("select * from activity_logs where organization_id = ? and lead_id = ? order by created_at desc limit ?")
          .all(organizationId, leadId, limit) as Array<Record<string, unknown>>)
      : (db
          .prepare("select * from activity_logs where organization_id = ? order by created_at desc limit ?")
          .all(organizationId, limit) as Array<Record<string, unknown>>);

    return rows.map((r) => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      lead_id: r.lead_id ? String(r.lead_id) : null,
      campaign_id: r.campaign_id ? String(r.campaign_id) : null,
      actor_type: r.actor_type as ActivityLog["actor_type"],
      actor_id: r.actor_id ? String(r.actor_id) : null,
      action: String(r.action),
      entity_type: String(r.entity_type),
      entity_id: r.entity_id ? String(r.entity_id) : null,
      details_json: parseJson<Record<string, unknown>>(r.details_json, {}),
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    }));
  }

  async createActivityLog(input: {
    organization_id: string;
    lead_id?: string | null;
    campaign_id?: string | null;
    actor_type: ActivityLog["actor_type"];
    actor_id?: string | null;
    action: string;
    entity_type: string;
    entity_id?: string | null;
    details_json?: Record<string, unknown>;
  }): Promise<ActivityLog> {
    const db = await openSqliteDb();
    const now = nowIso();
    const id = crypto.randomUUID();
    db.prepare(
      `insert into activity_logs (id, organization_id, lead_id, campaign_id, actor_type, actor_id, action, entity_type, entity_id, details_json, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.lead_id ?? null,
      input.campaign_id ?? null,
      input.actor_type,
      input.actor_id ?? null,
      input.action,
      input.entity_type,
      input.entity_id ?? null,
      JSON.stringify(input.details_json || {}),
      now,
      now
    );

    return {
      id,
      organization_id: input.organization_id,
      lead_id: input.lead_id ?? null,
      campaign_id: input.campaign_id ?? null,
      actor_type: input.actor_type,
      actor_id: input.actor_id ?? null,
      action: input.action,
      entity_type: input.entity_type,
      entity_id: input.entity_id ?? null,
      details_json: input.details_json || {},
      created_at: now,
      updated_at: now,
    };
  }

  private async getRawSettingsRow(organizationId: string): Promise<Record<string, unknown>> {
    const db = await openSqliteDb();
    let row = db
      .prepare("select * from user_settings where organization_id = ? limit 1")
      .get(organizationId) as Record<string, unknown> | undefined;
    if (!row) {
      await this.ensureDefaultWorkspace();
      row = db
        .prepare("select * from user_settings where organization_id = ? limit 1")
        .get(organizationId) as Record<string, unknown> | undefined;
    }
    return row || {};
  }

  async getResolvedSecrets(organizationId: string): Promise<ResolvedSecrets> {
    const db = await openSqliteDb();
    this.ensureSeededProvidersSync(db, organizationId);
    const row = await this.getRawSettingsRow(organizationId);
    const envGemini = process.env.GEMINI_API_KEY?.trim() || null;
    const rawDbGemini = row.gemini_api_key_encrypted as string | null;
    const dbGemini = decryptSecret(rawDbGemini);
    const envTavily = process.env.TAVILY_API_KEY?.trim() || null;
    const rawDbTavily = row.tavily_api_key_encrypted as string | null;
    const dbTavily = decryptSecret(rawDbTavily);

    // Also inspect provider_configs in case the primary Gemini/Tavily key was updated there
    const providerGemini = db
      .prepare(
        `select api_key_encrypted from provider_configs
         where organization_id = ? and category = 'ai' and provider_type = 'gemini' and api_key_encrypted is not null
         order by case priority_role when 'primary' then 0 when 'fallback' then 1 else 2 end, priority_order asc limit 1`
      )
      .get(organizationId) as { api_key_encrypted?: string | null } | undefined;
    const providerTavily = db
      .prepare(
        `select api_key_encrypted from provider_configs
         where organization_id = ? and category = 'search' and provider_type = 'tavily' and api_key_encrypted is not null
         order by case priority_role when 'primary' then 0 when 'fallback' then 1 else 2 end, priority_order asc limit 1`
      )
      .get(organizationId) as { api_key_encrypted?: string | null } | undefined;

    const pGem = decryptSecret(providerGemini?.api_key_encrypted);
    const pTav = decryptSecret(providerTavily?.api_key_encrypted);

    const envEmail =
      process.env.RESEND_API_KEY?.trim() ||
      process.env.GMAIL_REFRESH_TOKEN?.trim() ||
      process.env.SMTP_PASS?.trim() ||
      null;
    const rawDbEmail = row.email_api_key_encrypted as string | null;
    const dbEmail = decryptSecret(rawDbEmail);

    const resolvedGemini = pGem || dbGemini || envGemini;
    const resolvedTavily = pTav || dbTavily || envTavily;

    return {
      geminiApiKey: resolvedGemini,
      geminiSource: pGem || dbGemini ? "settings" : envGemini ? "env" : "none",
      geminiDecryptFailed: Boolean((rawDbGemini && !dbGemini) || (providerGemini?.api_key_encrypted && !pGem)),
      tavilyApiKey: resolvedTavily,
      tavilySource: pTav || dbTavily ? "settings" : envTavily ? "env" : "none",
      tavilyDecryptFailed: Boolean((rawDbTavily && !dbTavily) || (providerTavily?.api_key_encrypted && !pTav)),
      emailApiKey: dbEmail || envEmail,
      emailSource: dbEmail ? "settings" : envEmail ? "env" : "none",
      emailDecryptFailed: Boolean(rawDbEmail && !dbEmail),
    };
  }

  async getSettings(organizationId: string): Promise<UserSettingsPublic> {
    const row = await this.getRawSettingsRow(organizationId);
    const secrets = await this.getResolvedSecrets(organizationId);
    const authEnforced = Boolean(
      process.env.AUTH_REQUIRED === "true" ||
        (process.env.AUTH_ADMIN_EMAIL && process.env.AUTH_ADMIN_PASSWORD)
    );

    return {
      id: String(row.id || ""),
      organization_id: organizationId,
      gemini_model: normalizeGeminiModel(row.gemini_model as string | null),
      default_countries: parseJson<string[]>(row.default_countries, [...TARGET_COUNTRIES.slice(0, 6)]),
      default_industries: parseJson<string[]>(row.default_industries, [...TARGET_INDUSTRIES.slice(0, 7)]),
      email_provider: (row.email_provider as EmailProviderType) || "none",
      sender_name: String(row.sender_name || "AURVON TECH"),
      sender_email: String(row.sender_email || ""),
      sender_domain: String(row.sender_domain || "aurvontech.online"),
      daily_sending_limit: Number(row.daily_sending_limit || 25),
      follow_up_intervals_json: parseJson<number[]>(row.follow_up_intervals_json, DEFAULT_FOLLOW_UP_INTERVALS),
      spf_verified: boolFromInt(row.spf_verified),
      dkim_verified: boolFromInt(row.dkim_verified),
      dmarc_verified: boolFromInt(row.dmarc_verified),
      require_human_approval: row.require_human_approval === undefined ? true : boolFromInt(row.require_human_approval),
      compliance_lawful_basis: String(row.compliance_lawful_basis || ""),
      physical_address: String(row.physical_address || ""),
      research_cache_days: Number(row.research_cache_days ?? 7),
      enable_cheap_screening: row.enable_cheap_screening === undefined ? true : boolFromInt(row.enable_cheap_screening),
      monthly_ai_budget_usd: Number(row.monthly_ai_budget_usd ?? 20),
      updated_at: String(row.updated_at || nowIso()),
      secrets: {
        gemini: {
          configured: Boolean(secrets.geminiApiKey),
          source: secrets.geminiSource,
          maskedHint: maskSecret(secrets.geminiApiKey),
          decryptionError: secrets.geminiDecryptFailed,
        },
        tavily: {
          configured: Boolean(secrets.tavilyApiKey),
          source: secrets.tavilySource,
          maskedHint: maskSecret(secrets.tavilyApiKey),
          decryptionError: secrets.tavilyDecryptFailed,
        },
        email_provider_key: {
          configured: Boolean(secrets.emailApiKey),
          source: secrets.emailSource,
          maskedHint: maskSecret(secrets.emailApiKey),
          decryptionError: secrets.emailDecryptFailed,
        },
        supabase_configured: false,
        database_mode: "local_sqlite",
        auth_mode: authEnforced ? "enforced" : "local_workspace",
      },
    };
  }

  async updateSettings(
    organizationId: string,
    patch: {
      gemini_model?: string;
      default_countries?: string[];
      default_industries?: string[];
      email_provider?: EmailProviderType;
      sender_name?: string;
      sender_email?: string;
      sender_domain?: string;
      daily_sending_limit?: number;
      follow_up_intervals_json?: number[];
      spf_verified?: boolean;
      dkim_verified?: boolean;
      dmarc_verified?: boolean;
      require_human_approval?: boolean;
      compliance_lawful_basis?: string;
      physical_address?: string;
      research_cache_days?: number;
      enable_cheap_screening?: boolean;
      monthly_ai_budget_usd?: number;
      gemini_api_key_encrypted?: string | null;
      tavily_api_key_encrypted?: string | null;
      email_api_key_encrypted?: string | null;
    }
  ): Promise<UserSettingsPublic> {
    const db = await openSqliteDb();
    this.ensureSeededProvidersSync(db, organizationId);
    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    const push = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(val);
    };

    if (patch.gemini_model !== undefined) push("gemini_model", patch.gemini_model);
    if (patch.default_countries !== undefined) push("default_countries", JSON.stringify(patch.default_countries));
    if (patch.default_industries !== undefined) push("default_industries", JSON.stringify(patch.default_industries));
    if (patch.email_provider !== undefined) push("email_provider", patch.email_provider);
    if (patch.sender_name !== undefined) push("sender_name", patch.sender_name);
    if (patch.sender_email !== undefined) push("sender_email", patch.sender_email);
    if (patch.sender_domain !== undefined) push("sender_domain", patch.sender_domain);
    if (patch.daily_sending_limit !== undefined) push("daily_sending_limit", patch.daily_sending_limit);
    if (patch.follow_up_intervals_json !== undefined) {
      push("follow_up_intervals_json", JSON.stringify(patch.follow_up_intervals_json));
    }
    if (patch.spf_verified !== undefined) push("spf_verified", patch.spf_verified ? 1 : 0);
    if (patch.dkim_verified !== undefined) push("dkim_verified", patch.dkim_verified ? 1 : 0);
    if (patch.dmarc_verified !== undefined) push("dmarc_verified", patch.dmarc_verified ? 1 : 0);
    if (patch.require_human_approval !== undefined) {
      push("require_human_approval", patch.require_human_approval ? 1 : 0);
    }
    if (patch.compliance_lawful_basis !== undefined) push("compliance_lawful_basis", patch.compliance_lawful_basis);
    if (patch.physical_address !== undefined) push("physical_address", patch.physical_address);
    if (patch.research_cache_days !== undefined) push("research_cache_days", patch.research_cache_days);
    if (patch.enable_cheap_screening !== undefined) {
      push("enable_cheap_screening", patch.enable_cheap_screening ? 1 : 0);
    }
    if (patch.monthly_ai_budget_usd !== undefined) push("monthly_ai_budget_usd", patch.monthly_ai_budget_usd);
    if (patch.gemini_api_key_encrypted !== undefined) {
      push("gemini_api_key_encrypted", patch.gemini_api_key_encrypted);
    }
    if (patch.tavily_api_key_encrypted !== undefined) {
      push("tavily_api_key_encrypted", patch.tavily_api_key_encrypted);
    }
    if (patch.email_api_key_encrypted !== undefined) {
      push("email_api_key_encrypted", patch.email_api_key_encrypted);
    }

    const now = nowIso();
    if (sets.length > 0) {
      push("updated_at", now);
      db.prepare(`update user_settings set ${sets.join(", ")} where organization_id = ?`).run(...values, organizationId);
    }

    // Keep seeded primary Gemini & Tavily rows in sync with Settings saves
    if (patch.gemini_model !== undefined || patch.gemini_api_key_encrypted !== undefined) {
      const target = db
        .prepare(
          `select id from provider_configs where organization_id = ? and category = 'ai' and provider_type = 'gemini'
           order by case priority_role when 'primary' then 0 else 1 end, priority_order asc limit 1`
        )
        .get(organizationId) as { id: string } | undefined;
      if (target) {
        if (patch.gemini_model !== undefined) {
          db.prepare("update provider_configs set model = ?, updated_at = ? where id = ?").run(
            patch.gemini_model,
            now,
            target.id
          );
        }
        if (patch.gemini_api_key_encrypted !== undefined) {
          db.prepare("update provider_configs set api_key_encrypted = ?, updated_at = ? where id = ?").run(
            patch.gemini_api_key_encrypted,
            now,
            target.id
          );
        }
      }
    }
    if (patch.tavily_api_key_encrypted !== undefined) {
      const target = db
        .prepare(
          `select id from provider_configs where organization_id = ? and category = 'search' and provider_type = 'tavily'
           order by case priority_role when 'primary' then 0 else 1 end, priority_order asc limit 1`
        )
        .get(organizationId) as { id: string } | undefined;
      if (target) {
        db.prepare("update provider_configs set api_key_encrypted = ?, updated_at = ? where id = ?").run(
          patch.tavily_api_key_encrypted,
          now,
          target.id
        );
      }
    }

    return this.getSettings(organizationId);
  }

  private resolveProviderKey(row: Record<string, unknown>): {
    apiKey: string | null;
    keySource: "settings" | "env" | "none";
    decryptionError: boolean;
  } {
    const rawEnc = row.api_key_encrypted ? String(row.api_key_encrypted) : null;
    const dbKey = decryptSecret(rawEnc);
    const envKey = getEnvKeyForProvider(String(row.provider_type));
    const decryptionError = Boolean(rawEnc && !dbKey);
    const apiKey = dbKey || envKey;
    const keySource: "settings" | "env" | "none" = dbKey ? "settings" : envKey ? "env" : "none";
    return { apiKey, keySource, decryptionError };
  }

  private mapProviderConfigPublic(row: Record<string, unknown>): ProviderConfigPublic {
    const { apiKey, keySource, decryptionError } = this.resolveProviderKey(row);
    const providerType = String(row.provider_type) as AiProviderType | SearchProviderType;
    return {
      id: String(row.id),
      organization_id: String(row.organization_id),
      category: String(row.category) as ProviderCategory,
      provider_type: providerType,
      label: String(row.label),
      is_enabled: boolFromInt(row.is_enabled),
      priority_role: String(row.priority_role || "secondary") as ProviderPriorityRole,
      priority_order: Number(row.priority_order ?? 10),
      model:
        providerType === "gemini"
          ? normalizeGeminiModel(String(row.model || ""))
          : String(row.model || ""),
      screening_model: String(row.screening_model || ""),
      base_url: String(row.base_url || ""),
      extra_config_json: parseJson<Record<string, unknown>>(row.extra_config_json, {}),
      has_key: Boolean(apiKey),
      key_source: keySource,
      masked_hint: maskSecret(apiKey),
      decryption_error: decryptionError,
      monthly_request_limit: Number(row.monthly_request_limit ?? 1000),
      monthly_budget_usd: Number(row.monthly_budget_usd ?? 25),
      last_tested_at: row.last_tested_at ? String(row.last_tested_at) : null,
      last_test_ok:
        row.last_test_ok === null || row.last_test_ok === undefined
          ? null
          : boolFromInt(row.last_test_ok),
      last_test_detail: String(row.last_test_detail || ""),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  private mapExecutableProvider(row: Record<string, unknown>): ExecutableProviderConfig {
    const pub = this.mapProviderConfigPublic(row);
    const { apiKey } = this.resolveProviderKey(row);
    return { ...pub, apiKey };
  }

  async listProviderConfigs(organizationId: string, category?: ProviderCategory): Promise<ProviderConfigPublic[]> {
    const db = await openSqliteDb();
    this.ensureSeededProvidersSync(db, organizationId);
    const query = category
      ? `select * from provider_configs where organization_id = ? and category = ?
         order by case priority_role when 'primary' then 0 when 'fallback' then 1 when 'secondary' then 2 else 3 end, priority_order asc, created_at asc`
      : `select * from provider_configs where organization_id = ?
         order by category asc, case priority_role when 'primary' then 0 when 'fallback' then 1 when 'secondary' then 2 else 3 end, priority_order asc, created_at asc`;
    const rows = (category
      ? db.prepare(query).all(organizationId, category)
      : db.prepare(query).all(organizationId)) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapProviderConfigPublic(r));
  }

  async listExecutableProviders(
    organizationId: string,
    category: ProviderCategory,
    preferredProvider?: string
  ): Promise<ExecutableProviderConfig[]> {
    const db = await openSqliteDb();
    this.ensureSeededProvidersSync(db, organizationId);
    const rows = db
      .prepare(
        `select * from provider_configs
         where organization_id = ? and category = ? and is_enabled = 1 and priority_role != 'disabled'
         order by case priority_role when 'primary' then 0 when 'fallback' then 1 when 'secondary' then 2 else 3 end, priority_order asc, created_at asc`
      )
      .all(organizationId, category) as Array<Record<string, unknown>>;

    const mapped = rows
      .map((r) => this.mapExecutableProvider(r))
      .filter((p) => Boolean(p.apiKey) || (p.provider_type.startsWith("custom_") && Boolean(p.base_url)));

    if (preferredProvider && preferredProvider !== "auto") {
      mapped.sort((a, b) => {
        const aPref = a.id === preferredProvider || a.provider_type === preferredProvider ? 0 : 1;
        const bPref = b.id === preferredProvider || b.provider_type === preferredProvider ? 0 : 1;
        return aPref - bPref;
      });
    }
    return mapped;
  }

  async getExecutableProviderById(organizationId: string, id: string): Promise<ExecutableProviderConfig | null> {
    const db = await openSqliteDb();
    this.ensureSeededProvidersSync(db, organizationId);
    const row = db
      .prepare("select * from provider_configs where organization_id = ? and id = ? limit 1")
      .get(organizationId, id) as Record<string, unknown> | undefined;
    return row ? this.mapExecutableProvider(row) : null;
  }

  async createProviderConfig(input: CreateProviderInput): Promise<ProviderConfigPublic> {
    const db = await openSqliteDb();
    const now = nowIso();
    const id = crypto.randomUUID();
    const role = input.priority_role || "secondary";

    // Demote any previous primary in same org+category when promoting new primary
    if (role === "primary") {
      db.prepare(
        `update provider_configs set priority_role = 'fallback', updated_at = ?
         where organization_id = ? and category = ? and priority_role = 'primary'`
      ).run(now, input.organization_id, input.category);
    }

    db.prepare(
      `insert into provider_configs (
        id, organization_id, category, provider_type, label, is_enabled, priority_role, priority_order,
        model, screening_model, base_url, extra_config_json, api_key_encrypted,
        monthly_request_limit, monthly_budget_usd, created_at, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.category,
      input.provider_type,
      input.label.trim(),
      input.is_enabled === false ? 0 : 1,
      role,
      input.priority_order ?? (role === "primary" ? 1 : role === "fallback" ? 2 : 10),
      input.provider_type === "gemini" ? normalizeGeminiModel(input.model) : input.model || "",
      input.screening_model || "",
      input.base_url || "",
      JSON.stringify(input.extra_config_json || {}),
      input.api_key_encrypted ?? null,
      input.monthly_request_limit ?? 1000,
      input.monthly_budget_usd ?? 25,
      now,
      now
    );

    const created = db.prepare("select * from provider_configs where id = ?").get(id) as Record<string, unknown>;
    return this.mapProviderConfigPublic(created);
  }

  async updateProviderConfig(
    organizationId: string,
    id: string,
    patch: UpdateProviderPatch
  ): Promise<ProviderConfigPublic | null> {
    const db = await openSqliteDb();
    const existing = db
      .prepare("select * from provider_configs where organization_id = ? and id = ? limit 1")
      .get(organizationId, id) as Record<string, unknown> | undefined;
    if (!existing) return null;

    const now = nowIso();
    if (patch.priority_role === "primary") {
      db.prepare(
        `update provider_configs set priority_role = 'fallback', updated_at = ?
         where organization_id = ? and category = ? and id != ? and priority_role = 'primary'`
      ).run(now, organizationId, String(existing.category), id);
    }

    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    const push = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(val);
    };

    if (patch.label !== undefined) push("label", patch.label.trim());
    if (patch.is_enabled !== undefined) push("is_enabled", patch.is_enabled ? 1 : 0);
    if (patch.priority_role !== undefined) push("priority_role", patch.priority_role);
    if (patch.priority_order !== undefined) push("priority_order", patch.priority_order);
    if (patch.model !== undefined) {
      push(
        "model",
        String(existing.provider_type) === "gemini" ? normalizeGeminiModel(patch.model) : patch.model
      );
    }
    if (patch.screening_model !== undefined) push("screening_model", patch.screening_model);
    if (patch.base_url !== undefined) push("base_url", patch.base_url);
    if (patch.extra_config_json !== undefined) push("extra_config_json", JSON.stringify(patch.extra_config_json));
    if (patch.api_key_encrypted !== undefined) push("api_key_encrypted", patch.api_key_encrypted);
    if (patch.monthly_request_limit !== undefined) push("monthly_request_limit", patch.monthly_request_limit);
    if (patch.monthly_budget_usd !== undefined) push("monthly_budget_usd", patch.monthly_budget_usd);
    if (patch.last_tested_at !== undefined) push("last_tested_at", patch.last_tested_at);
    if (patch.last_test_ok !== undefined) {
      push("last_test_ok", patch.last_test_ok === null ? null : patch.last_test_ok ? 1 : 0);
    }
    if (patch.last_test_detail !== undefined) push("last_test_detail", patch.last_test_detail);

    if (sets.length > 0) {
      push("updated_at", now);
      db.prepare(`update provider_configs set ${sets.join(", ")} where organization_id = ? and id = ?`).run(
        ...values,
        organizationId,
        id
      );
    }

    // Keep user_settings synced if primary Gemini model or key was edited here
    if (String(existing.provider_type) === "gemini" && (patch.priority_role === "primary" || String(existing.priority_role) === "primary")) {
      if (patch.model !== undefined) {
        db.prepare("update user_settings set gemini_model = ?, updated_at = ? where organization_id = ?").run(
          normalizeGeminiModel(patch.model),
          now,
          organizationId
        );
      }
      if (patch.api_key_encrypted !== undefined) {
        db.prepare("update user_settings set gemini_api_key_encrypted = ?, updated_at = ? where organization_id = ?").run(
          patch.api_key_encrypted,
          now,
          organizationId
        );
      }
    }
    if (String(existing.provider_type) === "tavily" && (patch.priority_role === "primary" || String(existing.priority_role) === "primary")) {
      if (patch.api_key_encrypted !== undefined) {
        db.prepare("update user_settings set tavily_api_key_encrypted = ?, updated_at = ? where organization_id = ?").run(
          patch.api_key_encrypted,
          now,
          organizationId
        );
      }
    }

    const updated = db.prepare("select * from provider_configs where id = ?").get(id) as Record<string, unknown>;
    return this.mapProviderConfigPublic(updated);
  }

  async deleteProviderConfig(organizationId: string, id: string): Promise<boolean> {
    const db = await openSqliteDb();
    const res = db
      .prepare("delete from provider_configs where organization_id = ? and id = ?")
      .run(organizationId, id);
    return res.changes > 0;
  }

  async logApiUsage(input: {
    organization_id: string;
    category: ProviderCategory;
    provider_id?: string | null;
    provider_type: string;
    model?: string;
    operation: ApiUsageLog["operation"];
    status: ApiUsageLog["status"];
    prompt_tokens?: number;
    completion_tokens?: number;
    requests_count?: number;
    estimated_cost_usd?: number;
    latency_ms?: number;
    error_message?: string | null;
  }): Promise<void> {
    const db = await openSqliteDb();
    const now = nowIso();
    db.prepare(
      `insert into api_usage_logs (
        id, organization_id, category, provider_id, provider_type, model, operation, status,
        prompt_tokens, completion_tokens, requests_count, estimated_cost_usd, latency_ms,
        error_message, created_at, updated_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      input.organization_id,
      input.category,
      input.provider_id ?? null,
      input.provider_type,
      input.model || "",
      input.operation,
      input.status,
      input.prompt_tokens ?? 0,
      input.completion_tokens ?? 0,
      input.requests_count ?? 1,
      input.estimated_cost_usd ?? 0,
      input.latency_ms ?? 0,
      input.error_message ?? null,
      now,
      now
    );
  }

  async getMonthlyUsageSummary(organizationId: string): Promise<{
    totalRequests: number;
    totalCostUsd: number;
    byProvider: ProviderUsageSummary[];
    recentLogs: ApiUsageLog[];
  }> {
    const db = await openSqliteDb();
    const since = monthStartIso();

    const grouped = db
      .prepare(
        `select
           provider_id,
           provider_type,
           category,
           coalesce(sum(requests_count), 0) as requests_this_month,
           sum(case when status = 'success' then requests_count else 0 end) as successful_requests,
           sum(case when status in ('failed', 'rate_limited') then requests_count else 0 end) as failed_requests,
           sum(case when status = 'cached_hit' then requests_count else 0 end) as cached_hits,
           coalesce(sum(prompt_tokens), 0) as prompt_tokens,
           coalesce(sum(completion_tokens), 0) as completion_tokens,
           coalesce(sum(estimated_cost_usd), 0) as estimated_cost_usd
         from api_usage_logs
         where organization_id = ? and created_at >= ?
         group by provider_id, provider_type, category
         order by requests_this_month desc`
      )
      .all(organizationId, since) as Array<Record<string, unknown>>;

    const byProvider: ProviderUsageSummary[] = grouped.map((r) => ({
      provider_id: r.provider_id ? String(r.provider_id) : null,
      provider_type: String(r.provider_type),
      category: String(r.category) as ProviderCategory,
      requests_this_month: Number(r.requests_this_month || 0),
      successful_requests: Number(r.successful_requests || 0),
      failed_requests: Number(r.failed_requests || 0),
      cached_hits: Number(r.cached_hits || 0),
      prompt_tokens: Number(r.prompt_tokens || 0),
      completion_tokens: Number(r.completion_tokens || 0),
      estimated_cost_usd: Number(Number(r.estimated_cost_usd || 0).toFixed(4)),
    }));

    const totalRequests = byProvider.reduce((acc, p) => acc + p.requests_this_month, 0);
    const totalCostUsd = Number(byProvider.reduce((acc, p) => acc + p.estimated_cost_usd, 0).toFixed(4));

    const recentRows = db
      .prepare("select * from api_usage_logs where organization_id = ? order by created_at desc limit 25")
      .all(organizationId) as Array<Record<string, unknown>>;

    const recentLogs: ApiUsageLog[] = recentRows.map((r) => ({
      id: String(r.id),
      organization_id: String(r.organization_id),
      category: String(r.category) as ProviderCategory,
      provider_id: r.provider_id ? String(r.provider_id) : null,
      provider_type: String(r.provider_type),
      model: String(r.model || ""),
      operation: String(r.operation) as ApiUsageLog["operation"],
      status: String(r.status) as ApiUsageLog["status"],
      prompt_tokens: Number(r.prompt_tokens || 0),
      completion_tokens: Number(r.completion_tokens || 0),
      requests_count: Number(r.requests_count || 1),
      estimated_cost_usd: Number(r.estimated_cost_usd || 0),
      latency_ms: Number(r.latency_ms || 0),
      error_message: r.error_message ? String(r.error_message) : null,
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    }));

    return { totalRequests, totalCostUsd, byProvider, recentLogs };
  }

  async getProviderMonthlyUsage(
    organizationId: string,
    providerId: string
  ): Promise<{ requests: number; costUsd: number }> {
    const db = await openSqliteDb();
    const since = monthStartIso();
    const row = db
      .prepare(
        `select coalesce(sum(requests_count), 0) as requests, coalesce(sum(estimated_cost_usd), 0) as cost_usd
         from api_usage_logs
         where organization_id = ? and provider_id = ? and created_at >= ? and status != 'cached_hit'`
      )
      .get(organizationId, providerId, since) as { requests: number; cost_usd: number } | undefined;
    return {
      requests: Number(row?.requests || 0),
      costUsd: Number(row?.cost_usd || 0),
    };
  }

  private mapDiscoveryRun(row: Record<string, unknown>): DiscoveryRun {
    return {
      id: String(row.id),
      organization_id: String(row.organization_id),
      country: String(row.country),
      industry: String(row.industry),
      keywords: String(row.keywords),
      target_count: Number(row.target_count || 10),
      stage: String(row.stage || "queued"),
      stages_json: parseJson<DiscoveryRun["stages_json"]>(row.stages_json, []),
      discovered_raw_count: Number(row.discovered_raw_count || 0),
      verified_websites_count: Number(row.verified_websites_count || 0),
      qualified_count: Number(row.qualified_count || 0),
      unqualified_count: Number(row.unqualified_count || 0),
      duplicates_skipped: Number(row.duplicates_skipped || 0),
      providers_used_json: parseJson<Record<string, unknown>>(row.providers_used_json, {}),
      status: String(row.status || "running") as DiscoveryRun["status"],
      error_message: row.error_message ? String(row.error_message) : null,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  async createDiscoveryRun(input: {
    organization_id: string;
    country: string;
    industry: string;
    keywords: string;
    target_count: number;
  }): Promise<DiscoveryRun> {
    const db = await openSqliteDb();
    const now = nowIso();
    const id = crypto.randomUUID();
    const initialStages: DiscoveryRun["stages_json"] = [
      { stage: "search", label: "Searching business directories & web", status: "pending" },
      { stage: "verify", label: "Verifying official websites", status: "pending" },
      { stage: "screen", label: "Cost-control screening", status: "pending" },
      { stage: "research", label: "Deep AI research & opportunity evidence", status: "pending" },
      { stage: "score", label: "Strict 80+ lead scoring & deduplication", status: "pending" },
      { stage: "save", label: "Saving qualified & unverified cohorts", status: "pending" },
    ];
    db.prepare(
      `insert into discovery_runs (
        id, organization_id, country, industry, keywords, target_count, stage, stages_json, status, created_at, updated_at
      ) values (?, ?, ?, ?, ?, ?, 'search', ?, 'running', ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.country,
      input.industry,
      input.keywords,
      input.target_count,
      JSON.stringify(initialStages),
      now,
      now
    );
    const created = db.prepare("select * from discovery_runs where id = ?").get(id) as Record<string, unknown>;
    return this.mapDiscoveryRun(created);
  }

  async updateDiscoveryRun(
    organizationId: string,
    id: string,
    patch: Partial<
      Pick<
        DiscoveryRun,
        | "stage"
        | "stages_json"
        | "discovered_raw_count"
        | "verified_websites_count"
        | "qualified_count"
        | "unqualified_count"
        | "duplicates_skipped"
        | "providers_used_json"
        | "status"
        | "error_message"
      >
    >
  ): Promise<DiscoveryRun | null> {
    const db = await openSqliteDb();
    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    const push = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(val);
    };
    if (patch.stage !== undefined) push("stage", patch.stage);
    if (patch.stages_json !== undefined) push("stages_json", JSON.stringify(patch.stages_json));
    if (patch.discovered_raw_count !== undefined) push("discovered_raw_count", patch.discovered_raw_count);
    if (patch.verified_websites_count !== undefined) push("verified_websites_count", patch.verified_websites_count);
    if (patch.qualified_count !== undefined) push("qualified_count", patch.qualified_count);
    if (patch.unqualified_count !== undefined) push("unqualified_count", patch.unqualified_count);
    if (patch.duplicates_skipped !== undefined) push("duplicates_skipped", patch.duplicates_skipped);
    if (patch.providers_used_json !== undefined) push("providers_used_json", JSON.stringify(patch.providers_used_json));
    if (patch.status !== undefined) push("status", patch.status);
    if (patch.error_message !== undefined) push("error_message", patch.error_message);
    if (sets.length > 0) {
      push("updated_at", nowIso());
      db.prepare(`update discovery_runs set ${sets.join(", ")} where organization_id = ? and id = ?`).run(
        ...values,
        organizationId,
        id
      );
    }
    const row = db
      .prepare("select * from discovery_runs where organization_id = ? and id = ? limit 1")
      .get(organizationId, id) as Record<string, unknown> | undefined;
    return row ? this.mapDiscoveryRun(row) : null;
  }

  async listDiscoveryRuns(organizationId: string, limit = 15): Promise<DiscoveryRun[]> {
    const db = await openSqliteDb();
    const rows = db
      .prepare("select * from discovery_runs where organization_id = ? order by created_at desc limit ?")
      .all(organizationId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapDiscoveryRun(r));
  }

  private mapJob(row: Record<string, unknown>): BackgroundJob {
    return {
      id: String(row.id),
      organization_id: String(row.organization_id),
      job_type: row.job_type as BackgroundJob["job_type"],
      idempotency_key: String(row.idempotency_key),
      payload_json: parseJson<Record<string, unknown>>(row.payload_json, {}),
      status: row.status as BackgroundJob["status"],
      attempts: Number(row.attempts || 0),
      max_attempts: Number(row.max_attempts || 3),
      run_after: String(row.run_after),
      locked_at: row.locked_at ? String(row.locked_at) : null,
      completed_at: row.completed_at ? String(row.completed_at) : null,
      last_error: row.last_error ? String(row.last_error) : null,
      result_json: row.result_json ? parseJson<Record<string, unknown>>(row.result_json, {}) : null,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  async listJobs(organizationId: string, limit = 30): Promise<BackgroundJob[]> {
    const db = await openSqliteDb();
    const rows = db
      .prepare("select * from background_jobs where organization_id = ? order by created_at desc limit ?")
      .all(organizationId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapJob(r));
  }

  async enqueueJob(input: {
    organization_id: string;
    job_type: BackgroundJob["job_type"];
    idempotency_key: string;
    payload_json: Record<string, unknown>;
    max_attempts?: number;
    run_after?: string;
  }): Promise<{ job: BackgroundJob; deduplicated: boolean }> {
    const db = await openSqliteDb();
    const existing = db
      .prepare("select * from background_jobs where idempotency_key = ? limit 1")
      .get(input.idempotency_key) as Record<string, unknown> | undefined;
    if (existing) {
      return { job: this.mapJob(existing), deduplicated: true };
    }
    const now = nowIso();
    const id = crypto.randomUUID();
    const runAfter = input.run_after || now;
    db.prepare(
      `insert into background_jobs (id, organization_id, job_type, idempotency_key, payload_json, status, attempts, max_attempts, run_after, created_at, updated_at)
       values (?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?, ?)`
    ).run(
      id,
      input.organization_id,
      input.job_type,
      input.idempotency_key,
      JSON.stringify(input.payload_json),
      input.max_attempts ?? 3,
      runAfter,
      now,
      now
    );
    const created = db
      .prepare("select * from background_jobs where id = ?")
      .get(id) as Record<string, unknown>;
    return { job: this.mapJob(created), deduplicated: false };
  }

  async claimDueJobs(limit: number): Promise<BackgroundJob[]> {
    const db = await openSqliteDb();
    const now = nowIso();
    const due = db
      .prepare(
        `select * from background_jobs
         where status in ('queued', 'failed') and run_after <= ? and attempts < max_attempts
         order by run_after asc
         limit ?`
      )
      .all(now, limit) as Array<Record<string, unknown>>;

    const claimed: BackgroundJob[] = [];
    for (const row of due) {
      const id = String(row.id);
      const res = db
        .prepare(
          `update background_jobs
           set status = 'running', attempts = attempts + 1, locked_at = ?, updated_at = ?
           where id = ? and status in ('queued', 'failed')`
        )
        .run(now, now, id);
      if (res.changes > 0) {
        const refreshed = db
          .prepare("select * from background_jobs where id = ?")
          .get(id) as Record<string, unknown>;
        claimed.push(this.mapJob(refreshed));
      }
    }
    return claimed;
  }

  async completeJob(jobId: string, result: Record<string, unknown>): Promise<void> {
    const db = await openSqliteDb();
    const now = nowIso();
    db.prepare(
      `update background_jobs set status = 'completed', completed_at = ?, result_json = ?, last_error = null, updated_at = ? where id = ?`
    ).run(now, JSON.stringify(result), now, jobId);
  }

  async failJob(jobId: string, errorMessage: string): Promise<void> {
    const db = await openSqliteDb();
    const now = nowIso();
    const row = db
      .prepare("select attempts, max_attempts from background_jobs where id = ?")
      .get(jobId) as { attempts: number; max_attempts: number } | undefined;
    const exhausted = row && row.attempts >= row.max_attempts;
    const backoffSeconds = row ? Math.pow(2, row.attempts) * 30 : 60;
    const nextRun = new Date(Date.now() + backoffSeconds * 1000).toISOString();

    db.prepare(
      `update background_jobs set status = ?, last_error = ?, run_after = ?, updated_at = ? where id = ?`
    ).run(exhausted ? "dead_letter" : "failed", errorMessage, nextRun, now, jobId);
  }
}

export { scoreToClassification };
