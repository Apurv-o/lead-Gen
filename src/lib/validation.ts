import { z } from "zod";
import { LEAD_STATUSES } from "./constants";

export const discoverInputSchema = z.object({
  keywords: z.string().trim().min(2, "Enter search keywords (at least 2 characters).").max(300),
  country: z.string().trim().min(2).max(100),
  city: z.string().trim().max(100).optional().default(""),
  industry: z.string().trim().min(2).max(120),
  businessType: z.string().trim().max(120).optional().default(""),
  companySize: z.string().trim().max(80).optional().default(""),
  websiteAvailability: z.enum(["any", "has_website", "needs_upgrade"]).optional().default("has_website"),
  minScore: z.coerce.number().int().min(0).max(100).optional().default(80),
  techRequirements: z.string().trim().max(250).optional().default(""),
  strategies: z.array(z.string()).optional().default([]),
  targetCount: z.coerce.number().int().min(1).max(25).optional().default(6),
  maxResults: z.coerce.number().int().min(1).max(25).optional(),
  runAiResearch: z.boolean().optional().default(true),
  useCheapScreening: z.boolean().optional().default(true),
  forceRefresh: z.boolean().optional().default(false),
  searchProvider: z
    .enum(["auto", "tavily", "brave", "serpapi", "google_cse", "exa", "custom_search"])
    .optional()
    .default("auto"),
});

export const createLeadSchema = z.object({
  company_name: z.string().trim().min(1, "Company name is required.").max(200),
  website: z.string().trim().min(3, "Website URL is required.").max(400),
  country: z.string().trim().min(2).max(100),
  city: z.string().trim().max(100).optional().default(""),
  industry: z.string().trim().min(2).max(120),
  business_type: z.string().trim().max(120).optional().default(""),
  company_size: z.string().trim().max(80).optional().default(""),
  description: z.string().trim().max(2500).optional().default(""),
  public_email: z.string().trim().email("Invalid email format.").nullable().optional().or(z.literal("")),
  public_phone: z.string().trim().max(60).nullable().optional().or(z.literal("")),
  contact_page: z.string().trim().max(400).nullable().optional().or(z.literal("")),
  source_url: z.string().trim().max(400).nullable().optional().or(z.literal("")),
  notes: z.string().trim().max(5000).optional().default(""),
  status: z.enum(LEAD_STATUSES).optional().default("new"),
  enrichWebsite: z.boolean().optional().default(false),
});

export const updateLeadSchema = z.object({
  company_name: z.string().trim().min(1).max(200).optional(),
  country: z.string().trim().min(2).max(100).optional(),
  city: z.string().trim().max(100).optional(),
  industry: z.string().trim().min(2).max(120).optional(),
  business_type: z.string().trim().max(120).optional(),
  company_size: z.string().trim().max(80).optional(),
  description: z.string().trim().max(2500).optional(),
  public_email: z.string().trim().email("Invalid email format.").nullable().optional().or(z.literal("")),
  public_phone: z.string().trim().max(60).nullable().optional().or(z.literal("")),
  contact_page: z.string().trim().max(400).nullable().optional().or(z.literal("")),
  opportunity_summary: z.string().trim().max(2500).optional(),
  status: z.enum(LEAD_STATUSES).optional(),
  assigned_campaign_id: z.string().uuid().nullable().optional(),
  next_follow_up_date: z.string().nullable().optional(),
  notes: z.string().trim().max(5000).optional(),
});

export const manualScoreOverrideSchema = z.object({
  service_fit_score: z.coerce.number().int().min(0).max(25),
  verified_problems_score: z.coerce.number().int().min(0).max(25),
  growth_potential_score: z.coerce.number().int().min(0).max(20),
  service_need_score: z.coerce.number().int().min(0).max(20),
  info_completeness_score: z.coerce.number().int().min(0).max(10),
  override_reason: z.string().trim().min(3, "Provide a brief audit reason for the score adjustment.").max(500),
});

export const providerCreateSchema = z.object({
  category: z.enum(["ai", "search"]),
  provider_type: z.enum([
    "gemini",
    "openai",
    "anthropic",
    "deepseek",
    "openrouter",
    "groq",
    "mistral",
    "custom_openai",
    "tavily",
    "brave",
    "serpapi",
    "google_cse",
    "exa",
    "custom_search",
  ]),
  label: z.string().trim().min(2, "Provider label is required.").max(120),
  is_enabled: z.boolean().optional().default(true),
  priority_role: z.enum(["primary", "fallback", "secondary", "disabled"]).default("fallback"),
  priority_order: z.coerce.number().int().min(1).max(100).optional().default(10),
  model: z.string().trim().max(150).optional().default(""),
  screening_model: z.string().trim().max(150).optional().default(""),
  base_url: z.string().trim().max(400).optional().default(""),
  extra_config_json: z.record(z.string(), z.unknown()).optional().default({}),
  api_key: z.string().trim().max(1000).optional(),
  monthly_request_limit: z.coerce.number().int().min(0).max(1_000_000).optional().default(1000),
  monthly_budget_usd: z.coerce.number().min(0).max(100000).optional().default(25),
});

export const providerUpdateSchema = z.object({
  label: z.string().trim().min(2).max(120).optional(),
  is_enabled: z.boolean().optional(),
  priority_role: z.enum(["primary", "fallback", "secondary", "disabled"]).optional(),
  priority_order: z.coerce.number().int().min(1).max(100).optional(),
  model: z.string().trim().max(150).optional(),
  screening_model: z.string().trim().max(150).optional(),
  base_url: z.string().trim().max(400).optional(),
  extra_config_json: z.record(z.string(), z.unknown()).optional(),
  api_key: z.string().trim().max(1000).optional(),
  clear_api_key: z.boolean().optional(),
  monthly_request_limit: z.coerce.number().int().min(0).max(1_000_000).optional(),
  monthly_budget_usd: z.coerce.number().min(0).max(100000).optional(),
});

export const generateDraftSchema = z.object({
  lead_id: z.string().uuid(),
  campaign_id: z.string().uuid().nullable().optional(),
  template_id: z.string().uuid().nullable().optional(),
  style: z.enum(["professional", "friendly", "short_direct", "consultative"]).default("professional"),
  step_number: z.coerce.number().int().min(1).max(5).default(1),
  focus_service: z.string().trim().max(150).optional(),
  save_as_draft: z.boolean().optional().default(true),
  use_ai: z.boolean().optional().default(true),
});

export const campaignCreateSchema = z.object({
  name: z.string().trim().min(2, "Campaign name is required.").max(160),
  description: z.string().trim().max(1000).optional().default(""),
  target_countries: z.array(z.string()).default([]),
  target_industries: z.array(z.string()).default([]),
  email_template_id: z.string().uuid().nullable().optional().default(null),
  email_style: z.enum(["professional", "friendly", "short_direct", "consultative"]).default("professional"),
  daily_limit: z.coerce.number().int().min(1).max(500).default(25),
  send_window_start: z.string().regex(/^\d{2}:\d{2}$/).default("09:00"),
  send_window_end: z.string().regex(/^\d{2}:\d{2}$/).default("17:00"),
  follow_up_intervals_json: z.array(z.coerce.number().int().min(1).max(60)).min(1).max(6).default([1, 4, 8, 14]),
  require_human_approval: z.boolean().default(true),
});

export const settingsUpdateSchema = z.object({
  gemini_model: z.string().trim().min(3).max(80).optional(),
  default_countries: z.array(z.string()).optional(),
  default_industries: z.array(z.string()).optional(),
  email_provider: z.enum(["none", "gmail", "resend", "smtp"]).optional(),
  sender_name: z.string().trim().min(1).max(120).optional(),
  sender_email: z.string().trim().email("Enter a valid sender email address.").or(z.literal("")).optional(),
  sender_domain: z.string().trim().max(120).optional(),
  daily_sending_limit: z.coerce.number().int().min(1).max(500).optional(),
  follow_up_intervals_json: z.array(z.coerce.number().int().min(1).max(60)).min(1).max(6).optional(),
  spf_verified: z.boolean().optional(),
  dkim_verified: z.boolean().optional(),
  dmarc_verified: z.boolean().optional(),
  require_human_approval: z.boolean().optional(),
  compliance_lawful_basis: z.string().trim().max(500).optional(),
  physical_address: z.string().trim().max(500).optional(),
  research_cache_days: z.coerce.number().int().min(0).max(90).optional(),
  enable_cheap_screening: z.boolean().optional(),
  monthly_ai_budget_usd: z.coerce.number().min(0).max(10000).optional(),
  gemini_api_key: z.string().trim().max(500).optional(),
  tavily_api_key: z.string().trim().max(500).optional(),
  email_api_key: z.string().trim().max(2000).optional(),
  clear_gemini_api_key: z.boolean().optional(),
  clear_tavily_api_key: z.boolean().optional(),
  clear_email_api_key: z.boolean().optional(),
});

export const suppressionCreateSchema = z.object({
  email: z.string().trim().email().nullable().optional().or(z.literal("")),
  domain: z.string().trim().max(200).nullable().optional().or(z.literal("")),
  reason: z.enum(["unsubscribed", "bounced", "manual_do_not_contact", "complaint", "legal_request"]),
  notes: z.string().trim().max(1000).optional().default(""),
});
