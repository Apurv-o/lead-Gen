export type LeadStatus =
  | "new"
  | "researching"
  | "qualified"
  | "contacted"
  | "replied"
  | "interested"
  | "not_interested"
  | "converted"
  | "disqualified"
  | "do_not_contact";

export type ScoreTier = "high_priority" | "qualified" | "potential" | "low_priority";
export type ScoreClassification = "High priority" | "Qualified" | "Potential" | "Low priority";
export type EmailStyle = "professional" | "friendly" | "short_direct" | "consultative";
export type EmailProviderType = "none" | "gmail" | "resend" | "smtp";
export type CampaignStatus = "draft" | "active" | "paused" | "completed" | "archived";

export interface WebsiteSignals {
  fetched: boolean;
  fetch_status: "ok" | "blocked_or_restricted" | "timeout" | "error" | "not_checked";
  http_status?: number;
  final_url?: string;
  https?: boolean;
  title?: string;
  meta_description?: string;
  h1?: string[];
  has_viewport_meta?: boolean;
  has_contact_form?: boolean;
  has_booking_or_portal_signal?: boolean;
  detected_cms_or_stack?: string[];
  public_emails?: string[];
  public_phones?: string[];
  contact_page_url?: string | null;
  robots_allowed?: boolean;
  blocked_reason?: string;
  text_length?: number;
  extracted_at?: string;
}

export interface Lead {
  id: string;
  organization_id: string;
  company_name: string;
  website: string;
  domain: string;
  country: string;
  city: string;
  industry: string;
  business_type: string;
  company_size: string;
  description: string;
  public_email: string | null;
  public_phone: string | null;
  contact_page: string | null;
  source_url: string | null;
  discovery_date: string;
  opportunity_summary: string;
  lead_score: number;
  score_tier: ScoreTier;
  status: LeadStatus;
  assigned_campaign_id: string | null;
  assigned_campaign_name?: string | null;
  last_contact_date: string | null;
  next_follow_up_date: string | null;
  notes: string;
  website_signals_json: WebsiteSignals;
  created_at: string;
  updated_at: string;
}

export interface Contact {
  id: string;
  organization_id: string;
  lead_id: string;
  full_name: string;
  role_title: string;
  email: string | null;
  phone: string | null;
  contact_page: string | null;
  source_url: string | null;
  is_primary: boolean;
  verification_status: "unverified" | "syntax_valid" | "verified" | "bounced" | "suppressed";
  created_at: string;
  updated_at: string;
}

export interface LeadResearch {
  id: string;
  organization_id: string;
  lead_id: string;
  model_used: string;
  analysis_source: "gemini" | "deterministic_only";
  business_summary: string;
  industry: string;
  target_customers: string;
  has_website: boolean;
  website_quality_indicators: string[];
  observed_facts: string[];
  ai_hypotheses: string[];
  potential_ux_issues: string[];
  automation_opportunities: string[];
  custom_software_requirements: string[];
  saas_integration_opportunities: string[];
  relevant_aurvon_services: string[];
  full_report_markdown: string;
  raw_response_json: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface LeadScoreRecord {
  id: string;
  organization_id: string;
  lead_id: string;
  total_score: number;
  classification: ScoreClassification;
  industry_relevance_score: number;
  technology_opportunity_score: number;
  software_requirement_score: number;
  growth_signals_score: number;
  contact_availability_score: number;
  explanation: string;
  score_source: "ai" | "heuristic_baseline" | "manual_override";
  is_manual_override: boolean;
  override_reason: string | null;
  adjusted_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmailTemplate {
  id: string;
  organization_id: string;
  name: string;
  category: string;
  style: EmailStyle;
  subject_template: string;
  body_template: string;
  is_default: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Campaign {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  status: CampaignStatus;
  target_countries: string[];
  target_industries: string[];
  email_template_id: string | null;
  email_style: EmailStyle;
  daily_limit: number;
  send_window_start: string;
  send_window_end: string;
  follow_up_intervals_json: number[];
  require_human_approval: boolean;
  compliance_verified: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  metrics?: CampaignMetrics;
}

export interface CampaignMetrics {
  total_prospects: number;
  emails_sent: number;
  delivered_emails: number;
  bounces: number;
  replies: number;
  positive_replies: number;
  unsubscribes: number;
  meetings_booked: number;
  conversion_rate: number;
}

export interface CampaignLead {
  id: string;
  organization_id: string;
  campaign_id: string;
  lead_id: string;
  status: "enrolled" | "in_progress" | "paused" | "completed" | "replied" | "unsubscribed" | "bounced" | "stopped";
  current_step: number;
  next_send_at: string | null;
  enrolled_at: string;
  last_sent_at: string | null;
  replied_at: string | null;
  unsubscribed_at: string | null;
  bounced_at: string | null;
  created_at: string;
  updated_at: string;
  lead?: Lead;
}

export interface OutreachMessage {
  id: string;
  organization_id: string;
  campaign_id: string | null;
  lead_id: string;
  contact_id: string | null;
  template_id: string | null;
  step_number: number;
  style: EmailStyle;
  recipient_email: string | null;
  subject: string;
  body: string;
  status: "draft" | "pending_approval" | "approved" | "scheduled" | "sent" | "failed" | "cancelled" | "bounced" | "replied";
  approval_status: "pending" | "approved" | "rejected";
  approved_by: string | null;
  approved_at: string | null;
  compliance_passed: boolean;
  compliance_notes: string[];
  provider: string | null;
  provider_message_id: string | null;
  scheduled_for: string | null;
  sent_at: string | null;
  error_message: string | null;
  unsubscribe_token: string;
  created_at: string;
  updated_at: string;
  lead_company_name?: string;
  lead_website?: string;
  campaign_name?: string | null;
}

export interface EmailEvent {
  id: string;
  organization_id: string;
  outreach_message_id: string | null;
  campaign_id: string | null;
  lead_id: string | null;
  event_type:
    | "queued"
    | "sent"
    | "delivered"
    | "opened"
    | "clicked"
    | "replied"
    | "positive_reply"
    | "meeting_booked"
    | "bounced"
    | "unsubscribed"
    | "complained"
    | "failed";
  provider_event_id: string | null;
  metadata_json: Record<string, unknown>;
  occurred_at: string;
  created_at: string;
  updated_at: string;
}

export interface FollowUp {
  id: string;
  organization_id: string;
  campaign_id: string | null;
  lead_id: string;
  outreach_message_id: string | null;
  step_number: number;
  scheduled_for: string;
  status: "scheduled" | "queued" | "sent" | "cancelled" | "paused" | "skipped";
  cancellation_reason: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  lead_company_name?: string;
  lead_public_email?: string | null;
  lead_status?: LeadStatus;
  campaign_name?: string | null;
}

export interface SuppressionEntry {
  id: string;
  organization_id: string;
  email: string | null;
  domain: string | null;
  reason: "unsubscribed" | "bounced" | "manual_do_not_contact" | "complaint" | "legal_request";
  source: string;
  notes: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ActivityLog {
  id: string;
  organization_id: string;
  lead_id: string | null;
  campaign_id: string | null;
  actor_type: "user" | "system" | "ai" | "worker" | "recipient";
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details_json: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface BackgroundJob {
  id: string;
  organization_id: string;
  job_type:
    | "enrich_and_research_lead"
    | "process_scheduled_outreach"
    | "schedule_due_follow_ups"
    | "sync_provider_replies";
  idempotency_key: string;
  payload_json: Record<string, unknown>;
  status: "queued" | "running" | "completed" | "failed" | "dead_letter";
  attempts: number;
  max_attempts: number;
  run_after: string;
  locked_at: string | null;
  completed_at: string | null;
  last_error: string | null;
  result_json: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface SecretStatus {
  configured: boolean;
  source: "env" | "settings" | "none";
  maskedHint: string | null;
  decryptionError?: boolean;
}

export interface UserSettingsPublic {
  id: string;
  organization_id: string;
  gemini_model: string;
  default_countries: string[];
  default_industries: string[];
  email_provider: EmailProviderType;
  sender_name: string;
  sender_email: string;
  sender_domain: string;
  daily_sending_limit: number;
  follow_up_intervals_json: number[];
  spf_verified: boolean;
  dkim_verified: boolean;
  dmarc_verified: boolean;
  require_human_approval: boolean;
  compliance_lawful_basis: string;
  physical_address: string;
  updated_at: string;
  secrets: {
    gemini: SecretStatus;
    tavily: SecretStatus;
    email_provider_key: SecretStatus;
    supabase_configured: boolean;
    database_mode: "supabase" | "local_sqlite";
    auth_mode: "enforced" | "local_workspace";
  };
}

export interface OverviewStats {
  total_discovered_leads: number;
  qualified_leads: number;
  high_quality_leads: number;
  contactable_leads: number;
  campaigns_count: number;
  active_campaigns_count: number;
  emails_sent: number;
  replies_received: number;
  positive_replies: number;
  meetings_booked: number;
  conversion_rate: number;
  average_lead_score: number;
  acquisition_series: Array<{ date: string; count: number }>;
  country_distribution: Array<{ name: string; count: number }>;
  industry_distribution: Array<{ name: string; count: number }>;
  quality_distribution: Array<{ tier: ScoreClassification; count: number }>;
  recent_activity: ActivityLog[];
  top_prospects: Lead[];
}
