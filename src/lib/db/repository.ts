import type {
  ActivityLog,
  AiProviderType,
  ApiUsageLog,
  BackgroundJob,
  Campaign,
  CampaignLead,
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

export interface WorkspaceContext {
  organizationId: string;
  organizationName: string;
  profileId: string;
  profileEmail: string;
  profileName: string;
  role: "owner" | "admin" | "member";
}

export interface LeadFilters {
  search?: string;
  country?: string;
  industry?: string;
  status?: LeadStatus | "all";
  verificationStatus?: VerificationStatus | "all";
  provider?: string;
  qualityView?: "qualified_80" | "potential" | "unqualified" | "all";
  minScore?: number;
  maxScore?: number;
  hasEmail?: boolean;
  campaignId?: string;
  sortBy?: "lead_score" | "discovery_date" | "company_name" | "last_contact_date" | "updated_at";
  sortDir?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

export interface UpsertLeadInput {
  organization_id: string;
  company_name: string;
  website: string;
  domain: string;
  country: string;
  city?: string;
  industry: string;
  business_type?: string;
  company_size?: string;
  description?: string;
  public_email?: string | null;
  public_phone?: string | null;
  contact_page?: string | null;
  source_url?: string | null;
  opportunity_summary?: string;
  lead_score?: number;
  status?: LeadStatus;
  verification_status?: VerificationStatus;
  confidence_level?: ConfidenceLevel;
  evidence_summary?: string;
  specific_problem?: string;
  recommended_service?: string;
  score_breakdown_json?: Partial<ScoreBreakdown>;
  discovery_provider?: string;
  ai_provider_used?: string;
  ai_model_used?: string;
  last_researched_at?: string | null;
  rejection_reason?: string;
  notes?: string;
  website_signals_json?: WebsiteSignals;
}

export interface ExecutableProviderConfig extends ProviderConfigPublic {
  apiKey: string | null;
}

export interface CreateProviderInput {
  organization_id: string;
  category: ProviderCategory;
  provider_type: AiProviderType | SearchProviderType;
  label: string;
  is_enabled?: boolean;
  priority_role?: ProviderPriorityRole;
  priority_order?: number;
  model?: string;
  screening_model?: string;
  base_url?: string;
  extra_config_json?: Record<string, unknown>;
  api_key_encrypted?: string | null;
  monthly_request_limit?: number;
  monthly_budget_usd?: number;
}

export interface UpdateProviderPatch {
  label?: string;
  is_enabled?: boolean;
  priority_role?: ProviderPriorityRole;
  priority_order?: number;
  model?: string;
  screening_model?: string;
  base_url?: string;
  extra_config_json?: Record<string, unknown>;
  api_key_encrypted?: string | null;
  monthly_request_limit?: number;
  monthly_budget_usd?: number;
  last_tested_at?: string | null;
  last_test_ok?: boolean | null;
  last_test_detail?: string;
}

export interface ResolvedSecrets {
  geminiApiKey: string | null;
  geminiSource: "env" | "settings" | "none";
  geminiDecryptFailed?: boolean;
  tavilyApiKey: string | null;
  tavilySource: "env" | "settings" | "none";
  tavilyDecryptFailed?: boolean;
  emailApiKey: string | null;
  emailSource: "env" | "settings" | "none";
  emailDecryptFailed?: boolean;
}

export interface AnalyticsSummary {
  funnel: Array<{ stage: string; count: number }>;
  campaign_performance: Array<{
    campaign_id: string;
    name: string;
    status: string;
    total_prospects: number;
    emails_sent: number;
    delivered_emails: number;
    bounces: number;
    replies: number;
    positive_replies: number;
    unsubscribes: number;
    meetings_booked: number;
    conversion_rate: number;
  }>;
  score_distribution: Array<{ label: string; count: number }>;
  country_breakdown: Array<{ country: string; leads: number; qualified: number; contacted: number }>;
  industry_breakdown: Array<{ industry: string; leads: number; avg_score: number }>;
  recent_jobs: BackgroundJob[];
}

export interface DatabaseRepository {
  readonly mode: "supabase" | "local_sqlite";

  // Workspace bootstrap & Auth helpers
  ensureDefaultWorkspace(): Promise<WorkspaceContext>;
  getProfileByEmail(email: string): Promise<{
    id: string;
    email: string;
    full_name: string;
    role: "owner" | "admin" | "member";
    default_organization_id: string | null;
  } | null>;

  // Overview & Analytics
  getOverviewStats(organizationId: string): Promise<OverviewStats>;
  getAnalyticsSummary(organizationId: string): Promise<AnalyticsSummary>;

  // Leads
  listLeads(organizationId: string, filters?: LeadFilters): Promise<{ leads: Lead[]; total: number }>;
  getLeadById(organizationId: string, leadId: string): Promise<Lead | null>;
  getLeadByDomain(organizationId: string, domain: string): Promise<Lead | null>;
  createLead(input: UpsertLeadInput): Promise<Lead>;
  upsertLeadByDomain(input: UpsertLeadInput): Promise<{ lead: Lead; created: boolean }>;
  updateLead(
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
  ): Promise<Lead | null>;
  deleteLead(organizationId: string, leadId: string): Promise<boolean>;

  // Contacts
  listContactsForLead(organizationId: string, leadId: string): Promise<Contact[]>;
  upsertContact(input: {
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
  }): Promise<Contact>;

  // Research & Score Audit
  listLeadResearch(organizationId: string, leadId?: string): Promise<LeadResearch[]>;
  createLeadResearch(
    input: Omit<LeadResearch, "id" | "created_at" | "updated_at">
  ): Promise<LeadResearch>;
  listLeadScores(organizationId: string, leadId: string): Promise<LeadScoreRecord[]>;
  createLeadScore(
    input: Omit<LeadScoreRecord, "id" | "created_at" | "updated_at">
  ): Promise<LeadScoreRecord>;

  // Templates
  listEmailTemplates(organizationId: string): Promise<EmailTemplate[]>;
  getEmailTemplateById(organizationId: string, id: string): Promise<EmailTemplate | null>;
  createEmailTemplate(input: {
    organization_id: string;
    name: string;
    category?: string;
    style: EmailStyle;
    subject_template: string;
    body_template: string;
    is_default?: boolean;
    created_by?: string | null;
  }): Promise<EmailTemplate>;
  deleteEmailTemplate(organizationId: string, id: string): Promise<boolean>;

  // Campaigns
  listCampaigns(organizationId: string): Promise<Campaign[]>;
  getCampaignById(organizationId: string, id: string): Promise<Campaign | null>;
  createCampaign(input: {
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
  }): Promise<Campaign>;
  updateCampaign(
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
  ): Promise<Campaign | null>;
  listCampaignLeads(organizationId: string, campaignId: string): Promise<CampaignLead[]>;
  enrollLeadsInCampaign(
    organizationId: string,
    campaignId: string,
    leadIds: string[]
  ): Promise<{ enrolled: number; skipped: number }>;
  updateCampaignLeadStatus(
    organizationId: string,
    campaignId: string,
    leadId: string,
    patch: Partial<
      Pick<
        CampaignLead,
        "status" | "current_step" | "next_send_at" | "last_sent_at" | "replied_at" | "unsubscribed_at" | "bounced_at"
      >
    >
  ): Promise<void>;

  // Outreach Messages & Events
  listOutreachMessages(
    organizationId: string,
    filters?: { campaignId?: string; leadId?: string; status?: string }
  ): Promise<OutreachMessage[]>;
  getOutreachMessageById(organizationId: string, id: string): Promise<OutreachMessage | null>;
  getOutreachMessageByUnsubscribeToken(token: string): Promise<OutreachMessage | null>;
  createOutreachMessage(input: {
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
  }): Promise<OutreachMessage>;
  updateOutreachMessage(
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
  ): Promise<OutreachMessage | null>;
  countSentToday(organizationId: string): Promise<number>;
  hasDuplicateOutreach(
    organizationId: string,
    leadId: string,
    recipientEmail: string,
    stepNumber: number
  ): Promise<boolean>;

  createEmailEvent(input: {
    organization_id: string;
    outreach_message_id?: string | null;
    campaign_id?: string | null;
    lead_id?: string | null;
    event_type: EmailEvent["event_type"];
    provider_event_id?: string | null;
    metadata_json?: Record<string, unknown>;
  }): Promise<EmailEvent>;
  listEmailEvents(organizationId: string, leadId?: string): Promise<EmailEvent[]>;

  // Follow-ups
  listFollowUps(organizationId: string, status?: string): Promise<FollowUp[]>;
  createFollowUp(input: {
    organization_id: string;
    campaign_id?: string | null;
    lead_id: string;
    outreach_message_id?: string | null;
    step_number: number;
    scheduled_for: string;
    status?: FollowUp["status"];
  }): Promise<FollowUp>;
  updateFollowUp(
    organizationId: string,
    id: string,
    patch: Partial<Pick<FollowUp, "status" | "scheduled_for" | "cancellation_reason" | "completed_at">>
  ): Promise<FollowUp | null>;
  cancelPendingFollowUpsForLead(
    organizationId: string,
    leadId: string,
    reason: string
  ): Promise<number>;

  // Suppression List
  listSuppressionEntries(organizationId: string): Promise<SuppressionEntry[]>;
  isSuppressed(organizationId: string, email?: string | null, domain?: string | null): Promise<SuppressionEntry | null>;
  addSuppressionEntry(input: {
    organization_id: string;
    email?: string | null;
    domain?: string | null;
    reason: SuppressionEntry["reason"];
    source: string;
    notes?: string;
    created_by?: string | null;
  }): Promise<SuppressionEntry>;
  removeSuppressionEntry(organizationId: string, id: string): Promise<boolean>;

  // Activity Logs
  listActivityLogs(organizationId: string, leadId?: string, limit?: number): Promise<ActivityLog[]>;
  createActivityLog(input: {
    organization_id: string;
    lead_id?: string | null;
    campaign_id?: string | null;
    actor_type: ActivityLog["actor_type"];
    actor_id?: string | null;
    action: string;
    entity_type: string;
    entity_id?: string | null;
    details_json?: Record<string, unknown>;
  }): Promise<ActivityLog>;

  // Settings & Secrets
  getSettings(organizationId: string): Promise<UserSettingsPublic>;
  getResolvedSecrets(organizationId: string): Promise<ResolvedSecrets>;
  updateSettings(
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
  ): Promise<UserSettingsPublic>;

  // Universal Providers, Usage & Discovery Runs
  listProviderConfigs(organizationId: string, category?: ProviderCategory): Promise<ProviderConfigPublic[]>;
  listExecutableProviders(
    organizationId: string,
    category: ProviderCategory,
    preferredProvider?: string
  ): Promise<ExecutableProviderConfig[]>;
  getExecutableProviderById(organizationId: string, id: string): Promise<ExecutableProviderConfig | null>;
  createProviderConfig(input: CreateProviderInput): Promise<ProviderConfigPublic>;
  updateProviderConfig(
    organizationId: string,
    id: string,
    patch: UpdateProviderPatch
  ): Promise<ProviderConfigPublic | null>;
  deleteProviderConfig(organizationId: string, id: string): Promise<boolean>;

  logApiUsage(input: {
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
  }): Promise<void>;
  getMonthlyUsageSummary(organizationId: string): Promise<{
    totalRequests: number;
    totalCostUsd: number;
    byProvider: ProviderUsageSummary[];
    recentLogs: ApiUsageLog[];
  }>;
  getProviderMonthlyUsage(
    organizationId: string,
    providerId: string
  ): Promise<{ requests: number; costUsd: number }>;

  createDiscoveryRun(input: {
    organization_id: string;
    country: string;
    industry: string;
    keywords: string;
    target_count: number;
  }): Promise<DiscoveryRun>;
  updateDiscoveryRun(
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
  ): Promise<DiscoveryRun | null>;
  listDiscoveryRuns(organizationId: string, limit?: number): Promise<DiscoveryRun[]>;

  // Background Jobs
  listJobs(organizationId: string, limit?: number): Promise<BackgroundJob[]>;
  enqueueJob(input: {
    organization_id: string;
    job_type: BackgroundJob["job_type"];
    idempotency_key: string;
    payload_json: Record<string, unknown>;
    max_attempts?: number;
    run_after?: string;
  }): Promise<{ job: BackgroundJob; deduplicated: boolean }>;
  claimDueJobs(limit: number): Promise<BackgroundJob[]>;
  completeJob(jobId: string, result: Record<string, unknown>): Promise<void>;
  failJob(jobId: string, errorMessage: string): Promise<void>;
}
