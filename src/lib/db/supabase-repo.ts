import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AI_PROVIDER_CATALOG,
  DEFAULT_FOLLOW_UP_INTERVALS,
  normalizeGeminiModel,
  QUALIFIED_MINIMUM_SCORE,
  SCORE_BANDS,
  SEARCH_PROVIDER_CATALOG,
  TARGET_COUNTRIES,
  TARGET_INDUSTRIES,
} from "../constants";
import { decryptSecret, maskSecret, normalizeDomain, scoreToTier } from "../crypto";
import {
  buildPublicProviderFromRow,
  INITIAL_DISCOVERY_STAGES,
  monthStartIso,
  resolveProviderSecret,
  sortExecutableProviders,
} from "../providers/helpers";
import { getSupabaseAdmin } from "../supabase";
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

function sb(): SupabaseClient {
  const client = getSupabaseAdmin();
  if (!client) {
    throw new Error("Supabase client is not configured.");
  }
  return client;
}

function assertOk<T>(res: { data: T; error: { message: string } | null }, context: string): T {
  if (res.error) {
    throw new Error(`Supabase error (${context}): ${res.error.message}`);
  }
  return res.data;
}

export class SupabaseRepository implements DatabaseRepository {
  readonly mode = "supabase" as const;

  private mapLead(row: Record<string, unknown>): Lead {
    const campObj = row.campaigns as { name?: string } | null | undefined;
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
      score_breakdown_json: (row.score_breakdown_json as Partial<ScoreBreakdown>) || {},
      discovery_provider: String(row.discovery_provider || "manual"),
      ai_provider_used: String(row.ai_provider_used || ""),
      ai_model_used: String(row.ai_model_used || ""),
      last_researched_at: row.last_researched_at ? String(row.last_researched_at) : null,
      rejection_reason: String(row.rejection_reason || ""),
      assigned_campaign_id: row.assigned_campaign_id ? String(row.assigned_campaign_id) : null,
      assigned_campaign_name: campObj?.name ? String(campObj.name) : null,
      last_contact_date: row.last_contact_date ? String(row.last_contact_date) : null,
      next_follow_up_date: row.next_follow_up_date ? String(row.next_follow_up_date) : null,
      notes: String(row.notes || ""),
      website_signals_json: (row.website_signals_json as WebsiteSignals) || {
        fetched: false,
        fetch_status: "not_checked",
      },
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  async ensureDefaultWorkspace(): Promise<WorkspaceContext> {
    const client = sb();
    const orgRes = await client
      .from("organizations")
      .select("id, name")
      .eq("slug", "aurvon-tech")
      .maybeSingle();

    let org = assertOk(orgRes, "select organization") as { id: string; name: string } | null;
    if (!org) {
      org = assertOk(
        await client
          .from("organizations")
          .insert({
            name: "AURVON TECH",
            slug: "aurvon-tech",
            website: "https://aurvontech.online",
            sender_domain: "aurvontech.online",
          })
          .select("id, name")
          .single(),
        "insert organization"
      ) as { id: string; name: string };
    }
    if (!org) throw new Error("Failed to resolve default organization.");

    const adminEmail = process.env.AUTH_ADMIN_EMAIL?.trim() || "ops@aurvontech.online";
    let profile = assertOk(
      await client
        .from("profiles")
        .select("id, email, full_name, role")
        .ilike("email", adminEmail)
        .maybeSingle(),
      "select profile"
    ) as { id: string; email: string; full_name: string; role: "owner" | "admin" | "member" } | null;

    if (!profile) {
      profile = assertOk(
        await client
          .from("profiles")
          .insert({
            email: adminEmail,
            full_name: "Aurvon Operations",
            role: "owner",
            default_organization_id: org.id,
          })
          .select("id, email, full_name, role")
          .single(),
        "insert profile"
      ) as { id: string; email: string; full_name: string; role: "owner" | "admin" | "member" };
      await client.from("organization_members").upsert(
        {
          organization_id: org.id,
          profile_id: profile.id,
          role: "owner",
        },
        { onConflict: "organization_id,profile_id" }
      );
    }
    if (!profile) throw new Error("Failed to resolve default profile.");

    const existingSettings = assertOk(
      await client
        .from("user_settings")
        .select("id")
        .eq("organization_id", org.id)
        .maybeSingle(),
      "select settings"
    );

    if (!existingSettings) {
      assertOk(
        await client.from("user_settings").insert({
          organization_id: org.id,
          user_id: profile.id,
          gemini_model: normalizeGeminiModel(process.env.GEMINI_MODEL),
          default_countries: [...TARGET_COUNTRIES.slice(0, 6)],
          default_industries: [...TARGET_INDUSTRIES.slice(0, 7)],
          email_provider: "none",
          sender_name: "AURVON TECH",
          sender_email: process.env.SENDER_EMAIL || "",
          sender_domain: "aurvontech.online",
          daily_sending_limit: 25,
          follow_up_intervals_json: DEFAULT_FOLLOW_UP_INTERVALS,
          require_human_approval: true,
        }),
        "insert default settings"
      );
    }

    const { count } = await client
      .from("email_templates")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org.id);

    if (!count || count === 0) {
      await client.from("email_templates").insert(
        DEFAULT_TEMPLATES.map((tpl) => ({
          organization_id: org.id,
          name: tpl.name,
          category: tpl.category,
          style: tpl.style,
          subject_template: tpl.subject_template,
          body_template: tpl.body_template,
          is_default: tpl.is_default,
          created_by: profile.id,
        }))
      );
    }

    await this.ensureSeededProviders(org.id);

    return {
      organizationId: org.id,
      organizationName: org.name,
      profileId: profile.id,
      profileEmail: profile.email,
      profileName: profile.full_name,
      role: profile.role,
    };
  }

  private async ensureSeededProviders(organizationId: string): Promise<void> {
    const client = sb();
    const { count } = await client
      .from("provider_configs")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId);
    if (count && count > 0) return;

    const settingsRow = (
      await client
        .from("user_settings")
        .select("gemini_model, gemini_api_key_encrypted, tavily_api_key_encrypted, monthly_ai_budget_usd")
        .eq("organization_id", organizationId)
        .maybeSingle()
    ).data as
      | {
          gemini_model?: string;
          gemini_api_key_encrypted?: string | null;
          tavily_api_key_encrypted?: string | null;
          monthly_ai_budget_usd?: number;
        }
      | null;

    const geminiCat = AI_PROVIDER_CATALOG.find((p) => p.id === "gemini")!;
    const tavilyCat = SEARCH_PROVIDER_CATALOG.find((p) => p.id === "tavily")!;
    await client.from("provider_configs").insert([
      {
        organization_id: organizationId,
        category: "ai",
        provider_type: "gemini",
        label: "Google Gemini (Primary)",
        is_enabled: true,
        priority_role: "primary",
        priority_order: 1,
        model: normalizeGeminiModel(settingsRow?.gemini_model),
        screening_model: geminiCat.defaultScreeningModel,
        base_url: geminiCat.defaultBaseUrl,
        api_key_encrypted: settingsRow?.gemini_api_key_encrypted ?? null,
        monthly_request_limit: 2000,
        monthly_budget_usd: Number(settingsRow?.monthly_ai_budget_usd ?? 20),
      },
      {
        organization_id: organizationId,
        category: "search",
        provider_type: "tavily",
        label: "Tavily Search (Primary)",
        is_enabled: true,
        priority_role: "primary",
        priority_order: 1,
        model: "advanced",
        screening_model: "basic",
        base_url: tavilyCat.defaultBaseUrl,
        api_key_encrypted: settingsRow?.tavily_api_key_encrypted ?? null,
        monthly_request_limit: 1000,
        monthly_budget_usd: 20,
      },
    ]);
  }

  async getProfileByEmail(email: string) {
    const client = sb();
    const row = assertOk(
      await client
        .from("profiles")
        .select("id, email, full_name, role, default_organization_id")
        .ilike("email", email)
        .maybeSingle(),
      "getProfileByEmail"
    );
    return row ?? null;
  }

  async getOverviewStats(organizationId: string): Promise<OverviewStats> {
    const client = sb();
    const leads = assertOk(
      await client
        .from("leads")
        .select("*, campaigns(name)")
        .eq("organization_id", organizationId)
        .order("lead_score", { ascending: false }),
      "overview leads"
    ) as Array<Record<string, unknown>>;

    const campaigns = assertOk(
      await client.from("campaigns").select("id, status").eq("organization_id", organizationId),
      "overview campaigns"
    ) as Array<{ id: string; status: string }>;

    const outreach = assertOk(
      await client
        .from("outreach_messages")
        .select("id, status")
        .eq("organization_id", organizationId)
        .in("status", ["sent", "replied", "bounced"]),
      "overview outreach"
    ) as Array<{ id: string; status: string }>;

    const events = assertOk(
      await client.from("email_events").select("event_type").eq("organization_id", organizationId),
      "overview events"
    ) as Array<{ event_type: string }>;

    const mappedLeads = leads.map((r) => this.mapLead(r));
    const totalLeads = mappedLeads.length;
    const isQual80 = (l: Lead) =>
      l.lead_score >= QUALIFIED_MINIMUM_SCORE &&
      l.verification_status === "verified" &&
      l.status !== "disqualified" &&
      l.status !== "do_not_contact";

    const qualifiedLeads = mappedLeads.filter(isQual80).length;
    const excellentLeads = mappedLeads.filter((l) => isQual80(l) && l.lead_score >= SCORE_BANDS.EXCELLENT_MIN).length;
    const highQualityLeads = mappedLeads.filter(
      (l) => isQual80(l) && l.lead_score < SCORE_BANDS.EXCELLENT_MIN
    ).length;
    const potentialLeads = mappedLeads.filter(
      (l) =>
        l.lead_score >= SCORE_BANDS.POTENTIAL_MIN &&
        !isQual80(l) &&
        l.verification_status !== "rejected" &&
        l.status !== "disqualified" &&
        l.status !== "do_not_contact"
    ).length;
    const unqualifiedLeads = mappedLeads.filter(
      (l) =>
        l.lead_score < SCORE_BANDS.POTENTIAL_MIN ||
        l.verification_status === "rejected" ||
        l.status === "disqualified" ||
        l.status === "do_not_contact"
    ).length;
    const verifiedWebsites = mappedLeads.filter((l) => l.verification_status === "verified").length;
    const unverifiedProspects = mappedLeads.filter((l) => l.verification_status === "unverified").length;
    const contactableLeads = mappedLeads.filter(
      (l) => Boolean(l.public_email || l.public_phone || l.contact_page)
    ).length;
    const convertedLeads = mappedLeads.filter((l) => l.status === "converted").length;
    const avgScore = totalLeads
      ? Math.round(mappedLeads.reduce((acc, l) => acc + l.lead_score, 0) / totalLeads)
      : 0;

    const replies = events.filter((e) => e.event_type === "replied" || e.event_type === "positive_reply").length;
    const positiveReplies = events.filter((e) => e.event_type === "positive_reply").length;
    const meetingsBooked = events.filter((e) => e.event_type === "meeting_booked").length;
    const emailsSent = outreach.length;
    const conversionRate =
      emailsSent > 0
        ? Number((((convertedLeads || meetingsBooked) / emailsSent) * 100).toFixed(1))
        : totalLeads > 0 && convertedLeads > 0
          ? Number(((convertedLeads / totalLeads) * 100).toFixed(1))
          : 0;

    const acqMap = new Map<string, number>();
    const countryMap = new Map<string, { count: number; qualified: number; scoreSum: number }>();
    const industryMap = new Map<string, { count: number; qualified: number; scoreSum: number }>();

    for (const l of mappedLeads) {
      const day = l.discovery_date.slice(0, 10);
      acqMap.set(day, (acqMap.get(day) || 0) + 1);
      const cEntry = countryMap.get(l.country) || { count: 0, qualified: 0, scoreSum: 0 };
      cEntry.count += 1;
      if (isQual80(l)) cEntry.qualified += 1;
      cEntry.scoreSum += l.lead_score;
      countryMap.set(l.country, cEntry);

      const iEntry = industryMap.get(l.industry) || { count: 0, qualified: 0, scoreSum: 0 };
      iEntry.count += 1;
      if (isQual80(l)) iEntry.qualified += 1;
      iEntry.scoreSum += l.lead_score;
      industryMap.set(l.industry, iEntry);
    }

    const runs = await this.listDiscoveryRuns(organizationId, 50);
    const rawSum = runs.reduce((acc, r) => acc + r.discovered_raw_count, 0);
    const qualSum = runs.reduce((acc, r) => acc + r.qualified_count, 0);
    const completedRuns = runs.filter((r) => r.status === "completed").length;
    const discoverySuccessRate =
      rawSum > 0
        ? Number(((qualSum / rawSum) * 100).toFixed(1))
        : runs.length > 0
          ? Number(((completedRuns / runs.length) * 100).toFixed(1))
          : 0;

    const usageSummary = await this.getMonthlyUsageSummary(organizationId);
    const providers = await this.listProviderConfigs(organizationId);
    const recentActivity = await this.listActivityLogs(organizationId, undefined, 10);
    const topProspects = mappedLeads.filter(isQual80).slice(0, 6);

    return {
      total_discovered_leads: totalLeads,
      qualified_leads: qualifiedLeads,
      excellent_leads: excellentLeads,
      high_quality_leads: highQualityLeads,
      potential_leads: potentialLeads,
      unqualified_leads: unqualifiedLeads,
      verified_websites: verifiedWebsites,
      unverified_prospects: unverifiedProspects,
      contactable_leads: contactableLeads,
      campaigns_count: campaigns.length,
      active_campaigns_count: campaigns.filter((c) => c.status === "active").length,
      emails_sent: emailsSent,
      replies_received: replies,
      positive_replies: positiveReplies,
      meetings_booked: meetingsBooked,
      conversion_rate: conversionRate,
      average_lead_score: avgScore,
      discovery_runs_count: runs.length,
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
      acquisition_series: [...acqMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-30)
        .map(([date, count]) => ({ date, count })),
      country_distribution: [...countryMap.entries()]
        .sort((a, b) => b[1].count - a[1].count)
        .slice(0, 10)
        .map(([name, v]) => ({
          name,
          count: v.count,
          qualified_count: v.qualified,
          avg_score: v.count ? Number((v.scoreSum / v.count).toFixed(1)) : 0,
        })),
      industry_distribution: [...industryMap.entries()]
        .sort((a, b) => b[1].count - a[1].count)
        .slice(0, 10)
        .map(([name, v]) => ({
          name,
          count: v.count,
          qualified_count: v.qualified,
          avg_score: v.count ? Number((v.scoreSum / v.count).toFixed(1)) : 0,
        })),
      quality_distribution: [
        { tier: "Excellent", count: excellentLeads },
        { tier: "High quality", count: highQualityLeads },
        { tier: "Potential", count: potentialLeads },
        { tier: "Unqualified", count: unqualifiedLeads },
      ],
      recent_activity: recentActivity,
      top_prospects: topProspects,
    };
  }

  async getAnalyticsSummary(organizationId: string): Promise<AnalyticsSummary> {
    const client = sb();
    const overview = await this.getOverviewStats(organizationId);
    const campaigns = await this.listCampaigns(organizationId);
    const { leads } = await this.listLeads(organizationId, { limit: 500 });
    const approvedCountRes = await client
      .from("outreach_messages")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("approval_status", "approved");

    const countryMap = new Map<string, { leads: number; qualified: number; contacted: number }>();
    const industryMap = new Map<string, { leads: number; totalScore: number }>();

    for (const l of leads) {
      const c = countryMap.get(l.country) || { leads: 0, qualified: 0, contacted: 0 };
      c.leads += 1;
      if (l.lead_score >= QUALIFIED_MINIMUM_SCORE && l.verification_status === "verified") c.qualified += 1;
      if (["contacted", "replied", "interested", "converted"].includes(l.status)) c.contacted += 1;
      countryMap.set(l.country, c);

      const ind = industryMap.get(l.industry) || { leads: 0, totalScore: 0 };
      ind.leads += 1;
      ind.totalScore += l.lead_score;
      industryMap.set(l.industry, ind);
    }

    const recentJobs = await this.listJobs(organizationId, 15);

    return {
      funnel: [
        { stage: "Discovered", count: overview.total_discovered_leads },
        { stage: "Qualified (80+ Verified)", count: overview.qualified_leads },
        { stage: "Approved Outreach", count: Number(approvedCountRes.count || 0) },
        { stage: "Emails Sent", count: overview.emails_sent },
        { stage: "Replies", count: overview.replies_received },
        { stage: "Interested", count: leads.filter((l) => l.status === "interested").length },
        { stage: "Meetings Booked", count: overview.meetings_booked },
        { stage: "Converted", count: leads.filter((l) => l.status === "converted").length },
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
      country_breakdown: [...countryMap.entries()].map(([country, v]) => ({ country, ...v })),
      industry_breakdown: [...industryMap.entries()].map(([industry, v]) => ({
        industry,
        leads: v.leads,
        avg_score: v.leads ? Number((v.totalScore / v.leads).toFixed(1)) : 0,
      })),
      recent_jobs: recentJobs,
    };
  }

  async listLeads(organizationId: string, filters: LeadFilters = {}): Promise<{ leads: Lead[]; total: number }> {
    const client = sb();
    let q = client
      .from("leads")
      .select("*, campaigns(name)", { count: "exact" })
      .eq("organization_id", organizationId);

    if (filters.search?.trim()) {
      const term = filters.search.trim();
      q = q.or(
        `company_name.ilike.%${term}%,domain.ilike.%${term}%,description.ilike.%${term}%,city.ilike.%${term}%,public_email.ilike.%${term}%`
      );
    }
    if (filters.country && filters.country !== "all") q = q.eq("country", filters.country);
    if (filters.industry && filters.industry !== "all") q = q.eq("industry", filters.industry);
    if (filters.status && filters.status !== "all") q = q.eq("status", filters.status);
    if (filters.verificationStatus && filters.verificationStatus !== "all") {
      q = q.eq("verification_status", filters.verificationStatus);
    }
    if (filters.provider && filters.provider !== "all") {
      q = q.or(`discovery_provider.ilike.${filters.provider},ai_provider_used.ilike.${filters.provider}`);
    }
    if (filters.qualityView === "qualified_80") {
      q = q
        .gte("lead_score", QUALIFIED_MINIMUM_SCORE)
        .eq("verification_status", "verified")
        .neq("status", "disqualified")
        .neq("status", "do_not_contact");
    } else if (filters.qualityView === "potential") {
      q = q
        .gte("lead_score", SCORE_BANDS.POTENTIAL_MIN)
        .neq("verification_status", "rejected")
        .neq("status", "disqualified")
        .neq("status", "do_not_contact")
        .or(`lead_score.lt.${QUALIFIED_MINIMUM_SCORE},verification_status.neq.verified`);
    } else if (filters.qualityView === "unqualified") {
      q = q.or(
        `lead_score.lt.${SCORE_BANDS.POTENTIAL_MIN},verification_status.eq.rejected,status.eq.disqualified,status.eq.do_not_contact`
      );
    }
    if (typeof filters.minScore === "number") q = q.gte("lead_score", filters.minScore);
    if (typeof filters.maxScore === "number") q = q.lte("lead_score", filters.maxScore);
    if (filters.hasEmail) q = q.not("public_email", "is", null).neq("public_email", "");
    if (filters.campaignId && filters.campaignId !== "all") q = q.eq("assigned_campaign_id", filters.campaignId);

    const sortCol = filters.sortBy || "lead_score";
    const ascending = filters.sortDir === "asc";
    const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);
    const offset = Math.max(filters.offset ?? 0, 0);

    const res = await q.order(sortCol, { ascending }).range(offset, offset + limit - 1);
    const rows = assertOk(res, "listLeads") as Array<Record<string, unknown>>;
    return { leads: rows.map((r) => this.mapLead(r)), total: res.count ?? rows.length };
  }

  async getLeadById(organizationId: string, leadId: string): Promise<Lead | null> {
    const client = sb();
    const row = assertOk(
      await client
        .from("leads")
        .select("*, campaigns(name)")
        .eq("organization_id", organizationId)
        .eq("id", leadId)
        .maybeSingle(),
      "getLeadById"
    ) as Record<string, unknown> | null;
    return row ? this.mapLead(row) : null;
  }

  async getLeadByDomain(organizationId: string, domain: string): Promise<Lead | null> {
    const client = sb();
    const clean = normalizeDomain(domain);
    const row = assertOk(
      await client
        .from("leads")
        .select("*, campaigns(name)")
        .eq("organization_id", organizationId)
        .eq("domain", clean)
        .maybeSingle(),
      "getLeadByDomain"
    ) as Record<string, unknown> | null;
    return row ? this.mapLead(row) : null;
  }

  async createLead(input: UpsertLeadInput): Promise<Lead> {
    const client = sb();
    const score = Math.max(0, Math.min(100, Math.round(input.lead_score ?? 0)));
    const domain = normalizeDomain(input.domain || input.website);
    const row = assertOk(
      await client
        .from("leads")
        .insert({
          organization_id: input.organization_id,
          company_name: input.company_name,
          website: input.website,
          domain,
          country: input.country,
          city: input.city || "",
          industry: input.industry,
          business_type: input.business_type || "",
          company_size: input.company_size || "",
          description: input.description || "",
          public_email: input.public_email ?? null,
          public_phone: input.public_phone ?? null,
          contact_page: input.contact_page ?? null,
          source_url: input.source_url ?? input.website,
          opportunity_summary: input.opportunity_summary || "",
          lead_score: score,
          score_tier: scoreToTier(score),
          status: input.status || "new",
          verification_status: input.verification_status || "unverified",
          confidence_level: input.confidence_level || "low",
          evidence_summary: input.evidence_summary || "",
          specific_problem: input.specific_problem || "",
          recommended_service: input.recommended_service || "",
          score_breakdown_json: input.score_breakdown_json || {},
          discovery_provider: input.discovery_provider || "manual",
          ai_provider_used: input.ai_provider_used || "",
          ai_model_used: input.ai_model_used || "",
          last_researched_at: input.last_researched_at ?? null,
          rejection_reason: input.rejection_reason || "",
          notes: input.notes || "",
          website_signals_json: input.website_signals_json || { fetched: false, fetch_status: "not_checked" },
        })
        .select("*, campaigns(name)")
        .single(),
      "createLead"
    ) as Record<string, unknown>;
    return this.mapLead(row);
  }

  async upsertLeadByDomain(input: UpsertLeadInput): Promise<{ lead: Lead; created: boolean }> {
    const domain = normalizeDomain(input.domain || input.website);
    const existing = await this.getLeadByDomain(input.organization_id, domain);
    if (!existing) {
      return { lead: await this.createLead({ ...input, domain }), created: true };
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
    const client = sb();
    const updateObj: Record<string, unknown> = { ...patch };
    if (typeof patch.lead_score === "number") {
      const clamped = Math.max(0, Math.min(100, Math.round(patch.lead_score)));
      updateObj.lead_score = clamped;
      updateObj.score_tier = patch.score_tier ?? scoreToTier(clamped);
    }
    const row = assertOk(
      await client
        .from("leads")
        .update(updateObj)
        .eq("organization_id", organizationId)
        .eq("id", leadId)
        .select("*, campaigns(name)")
        .maybeSingle(),
      "updateLead"
    ) as Record<string, unknown> | null;
    return row ? this.mapLead(row) : null;
  }

  async deleteLead(organizationId: string, leadId: string): Promise<boolean> {
    const client = sb();
    const res = await client.from("leads").delete().eq("organization_id", organizationId).eq("id", leadId);
    assertOk(res, "deleteLead");
    return true;
  }

  async listContactsForLead(organizationId: string, leadId: string): Promise<Contact[]> {
    const client = sb();
    const rows = assertOk(
      await client
        .from("contacts")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("lead_id", leadId)
        .order("is_primary", { ascending: false }),
      "listContactsForLead"
    );
    return rows as Contact[];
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
    const client = sb();
    if (input.email) {
      const existing = assertOk(
        await client
          .from("contacts")
          .select("*")
          .eq("organization_id", input.organization_id)
          .eq("lead_id", input.lead_id)
          .ilike("email", input.email)
          .maybeSingle(),
        "findContact"
      ) as Contact | null;
      if (existing) {
        return assertOk(
          await client
            .from("contacts")
            .update({
              full_name: input.full_name || existing.full_name,
              role_title: input.role_title || existing.role_title,
              phone: input.phone ?? existing.phone,
            })
            .eq("id", existing.id)
            .select("*")
            .single(),
          "updateContact"
        ) as Contact;
      }
    }
    return assertOk(
      await client
        .from("contacts")
        .insert({
          organization_id: input.organization_id,
          lead_id: input.lead_id,
          full_name: input.full_name || "",
          role_title: input.role_title || "",
          email: input.email ?? null,
          phone: input.phone ?? null,
          contact_page: input.contact_page ?? null,
          source_url: input.source_url ?? null,
          is_primary: Boolean(input.is_primary),
          verification_status: input.verification_status || "unverified",
        })
        .select("*")
        .single(),
      "insertContact"
    ) as Contact;
  }

  async listLeadResearch(organizationId: string, leadId?: string): Promise<LeadResearch[]> {
    const client = sb();
    let q = client.from("lead_research").select("*").eq("organization_id", organizationId);
    if (leadId) q = q.eq("lead_id", leadId);
    return assertOk(await q.order("created_at", { ascending: false }).limit(100), "listLeadResearch") as LeadResearch[];
  }

  async createLeadResearch(input: Omit<LeadResearch, "id" | "created_at" | "updated_at">): Promise<LeadResearch> {
    const client = sb();
    return assertOk(
      await client.from("lead_research").insert(input).select("*").single(),
      "createLeadResearch"
    ) as LeadResearch;
  }

  async listLeadScores(organizationId: string, leadId: string): Promise<LeadScoreRecord[]> {
    const client = sb();
    return assertOk(
      await client
        .from("lead_scores")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("lead_id", leadId)
        .order("created_at", { ascending: false }),
      "listLeadScores"
    ) as LeadScoreRecord[];
  }

  async createLeadScore(input: Omit<LeadScoreRecord, "id" | "created_at" | "updated_at">): Promise<LeadScoreRecord> {
    const client = sb();
    const record = assertOk(
      await client.from("lead_scores").insert(input).select("*").single(),
      "createLeadScore"
    ) as LeadScoreRecord;
    await this.updateLead(input.organization_id, input.lead_id, {
      lead_score: input.total_score,
      score_tier: scoreToTier(input.total_score),
    });
    return record;
  }

  async listEmailTemplates(organizationId: string): Promise<EmailTemplate[]> {
    const client = sb();
    return assertOk(
      await client
        .from("email_templates")
        .select("*")
        .eq("organization_id", organizationId)
        .order("is_default", { ascending: false }),
      "listEmailTemplates"
    ) as EmailTemplate[];
  }

  async getEmailTemplateById(organizationId: string, id: string): Promise<EmailTemplate | null> {
    const client = sb();
    return assertOk(
      await client
        .from("email_templates")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("id", id)
        .maybeSingle(),
      "getEmailTemplateById"
    ) as EmailTemplate | null;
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
    const client = sb();
    return assertOk(
      await client
        .from("email_templates")
        .insert({
          organization_id: input.organization_id,
          name: input.name,
          category: input.category || "cold_outreach",
          style: input.style,
          subject_template: input.subject_template,
          body_template: input.body_template,
          is_default: Boolean(input.is_default),
          created_by: input.created_by ?? null,
        })
        .select("*")
        .single(),
      "createEmailTemplate"
    ) as EmailTemplate;
  }

  async deleteEmailTemplate(organizationId: string, id: string): Promise<boolean> {
    const client = sb();
    assertOk(
      await client.from("email_templates").delete().eq("organization_id", organizationId).eq("id", id),
      "deleteEmailTemplate"
    );
    return true;
  }

  private async computeCampaignMetrics(organizationId: string, campaignId: string): Promise<CampaignMetrics> {
    const client = sb();
    const [{ count: prospects }, { count: sent }, eventsRes] = await Promise.all([
      client
        .from("campaign_leads")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId)
        .eq("campaign_id", campaignId),
      client
        .from("outreach_messages")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId)
        .eq("campaign_id", campaignId)
        .in("status", ["sent", "replied", "bounced"]),
      client
        .from("email_events")
        .select("event_type")
        .eq("organization_id", organizationId)
        .eq("campaign_id", campaignId),
    ]);

    const events = assertOk(eventsRes, "campaign events") as Array<{ event_type: string }>;
    const countType = (t: string) => events.filter((e) => e.event_type === t).length;
    const sentCount = Number(sent || 0);
    const bounces = countType("bounced");
    const delivered = countType("delivered") || Math.max(0, sentCount - bounces);
    const positiveReplies = countType("positive_reply");
    const replies = countType("replied") + positiveReplies;
    const unsubscribes = countType("unsubscribed");
    const meetings = countType("meeting_booked");
    const conversionRate =
      sentCount > 0 ? Number((((meetings || positiveReplies) / sentCount) * 100).toFixed(1)) : 0;

    return {
      total_prospects: Number(prospects || 0),
      emails_sent: sentCount,
      delivered_emails: delivered,
      bounces,
      replies,
      positive_replies: positiveReplies,
      unsubscribes,
      meetings_booked: meetings,
      conversion_rate: conversionRate,
    };
  }

  async listCampaigns(organizationId: string): Promise<Campaign[]> {
    const client = sb();
    const rows = assertOk(
      await client
        .from("campaigns")
        .select("*")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false }),
      "listCampaigns"
    ) as Campaign[];

    for (const c of rows) {
      c.metrics = await this.computeCampaignMetrics(organizationId, c.id);
    }
    return rows;
  }

  async getCampaignById(organizationId: string, id: string): Promise<Campaign | null> {
    const client = sb();
    const row = assertOk(
      await client
        .from("campaigns")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("id", id)
        .maybeSingle(),
      "getCampaignById"
    ) as Campaign | null;
    if (!row) return null;
    row.metrics = await this.computeCampaignMetrics(organizationId, id);
    return row;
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
    const client = sb();
    const row = assertOk(
      await client
        .from("campaigns")
        .insert({
          organization_id: input.organization_id,
          name: input.name,
          description: input.description || "",
          status: "draft",
          target_countries: input.target_countries,
          target_industries: input.target_industries,
          email_template_id: input.email_template_id ?? null,
          email_style: input.email_style,
          daily_limit: input.daily_limit,
          send_window_start: input.send_window_start,
          send_window_end: input.send_window_end,
          follow_up_intervals_json: input.follow_up_intervals_json,
          require_human_approval: input.require_human_approval,
          compliance_verified: Boolean(input.compliance_verified),
          created_by: input.created_by ?? null,
        })
        .select("*")
        .single(),
      "createCampaign"
    ) as Campaign;
    row.metrics = await this.computeCampaignMetrics(input.organization_id, row.id);
    return row;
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
    const client = sb();
    const row = assertOk(
      await client
        .from("campaigns")
        .update(patch)
        .eq("organization_id", organizationId)
        .eq("id", id)
        .select("*")
        .maybeSingle(),
      "updateCampaign"
    ) as Campaign | null;
    if (!row) return null;
    row.metrics = await this.computeCampaignMetrics(organizationId, id);
    return row;
  }

  async listCampaignLeads(organizationId: string, campaignId: string): Promise<CampaignLead[]> {
    const client = sb();
    const rows = assertOk(
      await client
        .from("campaign_leads")
        .select("*, leads(*)")
        .eq("organization_id", organizationId)
        .eq("campaign_id", campaignId)
        .order("enrolled_at", { ascending: false }),
      "listCampaignLeads"
    ) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      ...(r as unknown as CampaignLead),
      lead: r.leads ? this.mapLead(r.leads as Record<string, unknown>) : undefined,
    }));
  }

  async enrollLeadsInCampaign(
    organizationId: string,
    campaignId: string,
    leadIds: string[]
  ): Promise<{ enrolled: number; skipped: number }> {
    const client = sb();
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
      const { error } = await client.from("campaign_leads").insert({
        organization_id: organizationId,
        campaign_id: campaignId,
        lead_id: leadId,
        status: "enrolled",
        current_step: 0,
      });
      if (error) {
        skipped += 1;
      } else {
        enrolled += 1;
        await this.updateLead(organizationId, leadId, { assigned_campaign_id: campaignId });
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
    const client = sb();
    assertOk(
      await client
        .from("campaign_leads")
        .update(patch)
        .eq("organization_id", organizationId)
        .eq("campaign_id", campaignId)
        .eq("lead_id", leadId),
      "updateCampaignLeadStatus"
    );
  }

  private mapOutreach(r: Record<string, unknown>): OutreachMessage {
    const lead = r.leads as { company_name?: string; website?: string } | null | undefined;
    const camp = r.campaigns as { name?: string } | null | undefined;
    return {
      ...(r as unknown as OutreachMessage),
      lead_company_name: lead?.company_name,
      lead_website: lead?.website,
      campaign_name: camp?.name ?? null,
    };
  }

  async listOutreachMessages(
    organizationId: string,
    filters: { campaignId?: string; leadId?: string; status?: string } = {}
  ): Promise<OutreachMessage[]> {
    const client = sb();
    let q = client
      .from("outreach_messages")
      .select("*, leads(company_name, website), campaigns(name)")
      .eq("organization_id", organizationId);
    if (filters.campaignId) q = q.eq("campaign_id", filters.campaignId);
    if (filters.leadId) q = q.eq("lead_id", filters.leadId);
    if (filters.status && filters.status !== "all") q = q.eq("status", filters.status);
    const rows = assertOk(
      await q.order("created_at", { ascending: false }).limit(200),
      "listOutreachMessages"
    ) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapOutreach(r));
  }

  async getOutreachMessageById(organizationId: string, id: string): Promise<OutreachMessage | null> {
    const client = sb();
    const row = assertOk(
      await client
        .from("outreach_messages")
        .select("*, leads(company_name, website), campaigns(name)")
        .eq("organization_id", organizationId)
        .eq("id", id)
        .maybeSingle(),
      "getOutreachMessageById"
    ) as Record<string, unknown> | null;
    return row ? this.mapOutreach(row) : null;
  }

  async getOutreachMessageByUnsubscribeToken(token: string): Promise<OutreachMessage | null> {
    const client = sb();
    const row = assertOk(
      await client
        .from("outreach_messages")
        .select("*, leads(company_name, website), campaigns(name)")
        .eq("unsubscribe_token", token)
        .maybeSingle(),
      "getOutreachMessageByUnsubscribeToken"
    ) as Record<string, unknown> | null;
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
    const client = sb();
    const row = assertOk(
      await client
        .from("outreach_messages")
        .insert({
          organization_id: input.organization_id,
          campaign_id: input.campaign_id ?? null,
          lead_id: input.lead_id,
          contact_id: input.contact_id ?? null,
          template_id: input.template_id ?? null,
          step_number: input.step_number ?? 1,
          style: input.style,
          recipient_email: input.recipient_email ?? null,
          subject: input.subject,
          body: input.body,
          status: input.status || "draft",
          approval_status: input.approval_status || "pending",
          scheduled_for: input.scheduled_for ?? null,
          unsubscribe_token: input.unsubscribe_token || crypto.randomBytes(24).toString("hex"),
        })
        .select("*, leads(company_name, website), campaigns(name)")
        .single(),
      "createOutreachMessage"
    ) as Record<string, unknown>;
    return this.mapOutreach(row);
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
    const client = sb();
    const row = assertOk(
      await client
        .from("outreach_messages")
        .update(patch)
        .eq("organization_id", organizationId)
        .eq("id", id)
        .select("*, leads(company_name, website), campaigns(name)")
        .maybeSingle(),
      "updateOutreachMessage"
    ) as Record<string, unknown> | null;
    return row ? this.mapOutreach(row) : null;
  }

  async countSentToday(organizationId: string): Promise<number> {
    const client = sb();
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const { count, error } = await client
      .from("outreach_messages")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .in("status", ["sent", "replied", "bounced"])
      .gte("sent_at", startOfDay.toISOString());
    if (error) throw new Error(`Supabase countSentToday failed: ${error.message}`);
    return Number(count || 0);
  }

  async hasDuplicateOutreach(
    organizationId: string,
    leadId: string,
    recipientEmail: string,
    stepNumber: number
  ): Promise<boolean> {
    const client = sb();
    const { count, error } = await client
      .from("outreach_messages")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("step_number", stepNumber)
      .in("status", ["sent", "replied", "scheduled"])
      .or(`lead_id.eq.${leadId},recipient_email.ilike.${recipientEmail}`);
    if (error) throw new Error(`Supabase hasDuplicateOutreach failed: ${error.message}`);
    return Number(count || 0) > 0;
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
    const client = sb();
    return assertOk(
      await client
        .from("email_events")
        .insert({
          organization_id: input.organization_id,
          outreach_message_id: input.outreach_message_id ?? null,
          campaign_id: input.campaign_id ?? null,
          lead_id: input.lead_id ?? null,
          event_type: input.event_type,
          provider_event_id: input.provider_event_id ?? null,
          metadata_json: input.metadata_json || {},
        })
        .select("*")
        .single(),
      "createEmailEvent"
    ) as EmailEvent;
  }

  async listEmailEvents(organizationId: string, leadId?: string): Promise<EmailEvent[]> {
    const client = sb();
    let q = client.from("email_events").select("*").eq("organization_id", organizationId);
    if (leadId) q = q.eq("lead_id", leadId);
    return assertOk(await q.order("occurred_at", { ascending: false }).limit(100), "listEmailEvents") as EmailEvent[];
  }

  async listFollowUps(organizationId: string, status?: string): Promise<FollowUp[]> {
    const client = sb();
    let q = client
      .from("follow_ups")
      .select("*, leads(company_name, public_email, status), campaigns(name)")
      .eq("organization_id", organizationId);
    if (status && status !== "all") q = q.eq("status", status);
    const rows = assertOk(
      await q.order("scheduled_for", { ascending: true }).limit(200),
      "listFollowUps"
    ) as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const lead = r.leads as { company_name?: string; public_email?: string | null; status?: LeadStatus } | null;
      const camp = r.campaigns as { name?: string } | null;
      return {
        ...(r as unknown as FollowUp),
        lead_company_name: lead?.company_name,
        lead_public_email: lead?.public_email ?? null,
        lead_status: lead?.status,
        campaign_name: camp?.name ?? null,
      };
    });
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
    const client = sb();
    return assertOk(
      await client
        .from("follow_ups")
        .insert({
          organization_id: input.organization_id,
          campaign_id: input.campaign_id ?? null,
          lead_id: input.lead_id,
          outreach_message_id: input.outreach_message_id ?? null,
          step_number: input.step_number,
          scheduled_for: input.scheduled_for,
          status: input.status || "scheduled",
        })
        .select("*")
        .single(),
      "createFollowUp"
    ) as FollowUp;
  }

  async updateFollowUp(
    organizationId: string,
    id: string,
    patch: Partial<Pick<FollowUp, "status" | "scheduled_for" | "cancellation_reason" | "completed_at">>
  ): Promise<FollowUp | null> {
    const client = sb();
    return assertOk(
      await client
        .from("follow_ups")
        .update(patch)
        .eq("organization_id", organizationId)
        .eq("id", id)
        .select("*")
        .maybeSingle(),
      "updateFollowUp"
    ) as FollowUp | null;
  }

  async cancelPendingFollowUpsForLead(organizationId: string, leadId: string, reason: string): Promise<number> {
    const client = sb();
    const now = new Date().toISOString();
    const res = assertOk(
      await client
        .from("follow_ups")
        .update({ status: "cancelled", cancellation_reason: reason, completed_at: now })
        .eq("organization_id", organizationId)
        .eq("lead_id", leadId)
        .in("status", ["scheduled", "queued", "paused"])
        .select("id"),
      "cancelFollowUps"
    ) as Array<{ id: string }>;

    await client
      .from("outreach_messages")
      .update({ status: "cancelled", error_message: reason })
      .eq("organization_id", organizationId)
      .eq("lead_id", leadId)
      .in("status", ["scheduled", "pending_approval"]);

    return res.length;
  }

  async listSuppressionEntries(organizationId: string): Promise<SuppressionEntry[]> {
    const client = sb();
    return assertOk(
      await client
        .from("suppression_list")
        .select("*")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false }),
      "listSuppressionEntries"
    ) as SuppressionEntry[];
  }

  async isSuppressed(organizationId: string, email?: string | null, domain?: string | null): Promise<SuppressionEntry | null> {
    const client = sb();
    const cleanEmail = email?.trim().toLowerCase() || null;
    const cleanDomain = domain ? normalizeDomain(domain) : cleanEmail ? cleanEmail.split("@")[1] : null;
    if (cleanEmail) {
      const hit = assertOk(
        await client
          .from("suppression_list")
          .select("*")
          .eq("organization_id", organizationId)
          .ilike("email", cleanEmail)
          .maybeSingle(),
        "isSuppressed email"
      ) as SuppressionEntry | null;
      if (hit) return hit;
    }
    if (cleanDomain) {
      const hit = assertOk(
        await client
          .from("suppression_list")
          .select("*")
          .eq("organization_id", organizationId)
          .ilike("domain", cleanDomain)
          .maybeSingle(),
        "isSuppressed domain"
      ) as SuppressionEntry | null;
      if (hit) return hit;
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
    const existing = await this.isSuppressed(input.organization_id, input.email, input.domain);
    if (existing) return existing;
    const client = sb();
    return assertOk(
      await client
        .from("suppression_list")
        .insert({
          organization_id: input.organization_id,
          email: input.email?.trim().toLowerCase() || null,
          domain: input.domain ? normalizeDomain(input.domain) : null,
          reason: input.reason,
          source: input.source,
          notes: input.notes || "",
          created_by: input.created_by ?? null,
        })
        .select("*")
        .single(),
      "addSuppressionEntry"
    ) as SuppressionEntry;
  }

  async removeSuppressionEntry(organizationId: string, id: string): Promise<boolean> {
    const client = sb();
    assertOk(
      await client.from("suppression_list").delete().eq("organization_id", organizationId).eq("id", id),
      "removeSuppressionEntry"
    );
    return true;
  }

  async listActivityLogs(organizationId: string, leadId?: string, limit = 50): Promise<ActivityLog[]> {
    const client = sb();
    let q = client.from("activity_logs").select("*").eq("organization_id", organizationId);
    if (leadId) q = q.eq("lead_id", leadId);
    return assertOk(
      await q.order("created_at", { ascending: false }).limit(limit),
      "listActivityLogs"
    ) as ActivityLog[];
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
    const client = sb();
    return assertOk(
      await client
        .from("activity_logs")
        .insert({
          organization_id: input.organization_id,
          lead_id: input.lead_id ?? null,
          campaign_id: input.campaign_id ?? null,
          actor_type: input.actor_type,
          actor_id: input.actor_id ?? null,
          action: input.action,
          entity_type: input.entity_type,
          entity_id: input.entity_id ?? null,
          details_json: input.details_json || {},
        })
        .select("*")
        .single(),
      "createActivityLog"
    ) as ActivityLog;
  }

  private async getRawSettings(organizationId: string): Promise<Record<string, unknown>> {
    const client = sb();
    let row = assertOk(
      await client.from("user_settings").select("*").eq("organization_id", organizationId).maybeSingle(),
      "getSettings"
    ) as Record<string, unknown> | null;
    if (!row) {
      await this.ensureDefaultWorkspace();
      row = assertOk(
        await client.from("user_settings").select("*").eq("organization_id", organizationId).maybeSingle(),
        "getSettingsRetry"
      ) as Record<string, unknown> | null;
    }
    return row || {};
  }

  async getResolvedSecrets(organizationId: string): Promise<ResolvedSecrets> {
    const row = await this.getRawSettings(organizationId);
    const envGemini = process.env.GEMINI_API_KEY?.trim() || null;
    const rawDbGemini = row.gemini_api_key_encrypted as string | null;
    const dbGemini = decryptSecret(rawDbGemini);
    const envTavily = process.env.TAVILY_API_KEY?.trim() || null;
    const rawDbTavily = row.tavily_api_key_encrypted as string | null;
    const dbTavily = decryptSecret(rawDbTavily);
    const envEmail =
      process.env.RESEND_API_KEY?.trim() ||
      process.env.GMAIL_REFRESH_TOKEN?.trim() ||
      process.env.SMTP_PASS?.trim() ||
      null;
    const rawDbEmail = row.email_api_key_encrypted as string | null;
    const dbEmail = decryptSecret(rawDbEmail);

    return {
      geminiApiKey: dbGemini || envGemini,
      geminiSource: dbGemini ? "settings" : envGemini ? "env" : "none",
      geminiDecryptFailed: Boolean(rawDbGemini && !dbGemini),
      tavilyApiKey: dbTavily || envTavily,
      tavilySource: dbTavily ? "settings" : envTavily ? "env" : "none",
      tavilyDecryptFailed: Boolean(rawDbTavily && !dbTavily),
      emailApiKey: dbEmail || envEmail,
      emailSource: dbEmail ? "settings" : envEmail ? "env" : "none",
      emailDecryptFailed: Boolean(rawDbEmail && !dbEmail),
    };
  }

  async getSettings(organizationId: string): Promise<UserSettingsPublic> {
    const row = await this.getRawSettings(organizationId);
    const secrets = await this.getResolvedSecrets(organizationId);
    const authEnforced = Boolean(
      process.env.AUTH_REQUIRED === "true" ||
        (process.env.AUTH_ADMIN_EMAIL && process.env.AUTH_ADMIN_PASSWORD)
    );

    return {
      id: String(row.id || ""),
      organization_id: organizationId,
      gemini_model: normalizeGeminiModel(row.gemini_model as string | null),
      default_countries: (row.default_countries as string[]) || [...TARGET_COUNTRIES.slice(0, 6)],
      default_industries: (row.default_industries as string[]) || [...TARGET_INDUSTRIES.slice(0, 7)],
      email_provider: (row.email_provider as EmailProviderType) || "none",
      sender_name: String(row.sender_name || "AURVON TECH"),
      sender_email: String(row.sender_email || ""),
      sender_domain: String(row.sender_domain || "aurvontech.online"),
      daily_sending_limit: Number(row.daily_sending_limit || 25),
      follow_up_intervals_json: (row.follow_up_intervals_json as number[]) || DEFAULT_FOLLOW_UP_INTERVALS,
      spf_verified: Boolean(row.spf_verified),
      dkim_verified: Boolean(row.dkim_verified),
      dmarc_verified: Boolean(row.dmarc_verified),
      require_human_approval: row.require_human_approval === undefined ? true : Boolean(row.require_human_approval),
      compliance_lawful_basis: String(row.compliance_lawful_basis || ""),
      physical_address: String(row.physical_address || ""),
      research_cache_days: Number(row.research_cache_days ?? 7),
      enable_cheap_screening: row.enable_cheap_screening === undefined ? true : Boolean(row.enable_cheap_screening),
      monthly_ai_budget_usd: Number(row.monthly_ai_budget_usd ?? 20),
      updated_at: String(row.updated_at || new Date().toISOString()),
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
        supabase_configured: true,
        database_mode: "supabase",
        auth_mode: authEnforced ? "enforced" : "local_workspace",
      },
    };
  }

  async updateSettings(
    organizationId: string,
    patch: Record<string, unknown>
  ): Promise<UserSettingsPublic> {
    const client = sb();
    assertOk(
      await client.from("user_settings").update(patch).eq("organization_id", organizationId),
      "updateSettings"
    );
    return this.getSettings(organizationId);
  }

  async listProviderConfigs(organizationId: string, category?: ProviderCategory): Promise<ProviderConfigPublic[]> {
    const client = sb();
    await this.ensureSeededProviders(organizationId);
    let q = client.from("provider_configs").select("*").eq("organization_id", organizationId);
    if (category) q = q.eq("category", category);
    const rows = assertOk(
      await q.order("priority_order", { ascending: true }).order("created_at", { ascending: true }),
      "listProviderConfigs"
    ) as Array<Record<string, unknown>>;
    return rows.map((r) => buildPublicProviderFromRow(r, (r.extra_config_json as Record<string, unknown>) || {}));
  }

  async listExecutableProviders(
    organizationId: string,
    category: ProviderCategory,
    preferredProvider?: string
  ): Promise<ExecutableProviderConfig[]> {
    const client = sb();
    await this.ensureSeededProviders(organizationId);
    const rows = assertOk(
      await client
        .from("provider_configs")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("category", category)
        .eq("is_enabled", true)
        .neq("priority_role", "disabled"),
      "listExecutableProviders"
    ) as Array<Record<string, unknown>>;

    const mapped: ExecutableProviderConfig[] = rows
      .map((r) => {
        const pub = buildPublicProviderFromRow(r, (r.extra_config_json as Record<string, unknown>) || {});
        const { apiKey } = resolveProviderSecret(pub.provider_type, r.api_key_encrypted ? String(r.api_key_encrypted) : null);
        return { ...pub, apiKey };
      })
      .filter((p) => Boolean(p.apiKey) || (p.provider_type.startsWith("custom_") && Boolean(p.base_url)));

    return sortExecutableProviders(mapped, preferredProvider);
  }

  async getExecutableProviderById(organizationId: string, id: string): Promise<ExecutableProviderConfig | null> {
    const client = sb();
    await this.ensureSeededProviders(organizationId);
    const row = assertOk(
      await client
        .from("provider_configs")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("id", id)
        .maybeSingle(),
      "getExecutableProviderById"
    ) as Record<string, unknown> | null;
    if (!row) return null;
    const pub = buildPublicProviderFromRow(row, (row.extra_config_json as Record<string, unknown>) || {});
    const { apiKey } = resolveProviderSecret(pub.provider_type, row.api_key_encrypted ? String(row.api_key_encrypted) : null);
    return { ...pub, apiKey };
  }

  async createProviderConfig(input: CreateProviderInput): Promise<ProviderConfigPublic> {
    const client = sb();
    const role = input.priority_role || "secondary";
    if (role === "primary") {
      await client
        .from("provider_configs")
        .update({ priority_role: "fallback" })
        .eq("organization_id", input.organization_id)
        .eq("category", input.category)
        .eq("priority_role", "primary");
    }
    const row = assertOk(
      await client
        .from("provider_configs")
        .insert({
          organization_id: input.organization_id,
          category: input.category,
          provider_type: input.provider_type,
          label: input.label.trim(),
          is_enabled: input.is_enabled ?? true,
          priority_role: role,
          priority_order: input.priority_order ?? (role === "primary" ? 1 : role === "fallback" ? 2 : 10),
          model: input.provider_type === "gemini" ? normalizeGeminiModel(input.model) : input.model || "",
          screening_model: input.screening_model || "",
          base_url: input.base_url || "",
          extra_config_json: input.extra_config_json || {},
          api_key_encrypted: input.api_key_encrypted ?? null,
          monthly_request_limit: input.monthly_request_limit ?? 1000,
          monthly_budget_usd: input.monthly_budget_usd ?? 25,
        })
        .select("*")
        .single(),
      "createProviderConfig"
    ) as Record<string, unknown>;
    return buildPublicProviderFromRow(row, (row.extra_config_json as Record<string, unknown>) || {});
  }

  async updateProviderConfig(
    organizationId: string,
    id: string,
    patch: UpdateProviderPatch
  ): Promise<ProviderConfigPublic | null> {
    const client = sb();
    const existing = assertOk(
      await client
        .from("provider_configs")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("id", id)
        .maybeSingle(),
      "readProviderForUpdate"
    ) as Record<string, unknown> | null;
    if (!existing) return null;

    if (patch.priority_role === "primary") {
      await client
        .from("provider_configs")
        .update({ priority_role: "fallback" })
        .eq("organization_id", organizationId)
        .eq("category", String(existing.category))
        .neq("id", id)
        .eq("priority_role", "primary");
    }

    const updateObj: Record<string, unknown> = { ...patch };
    if (patch.model !== undefined && String(existing.provider_type) === "gemini") {
      updateObj.model = normalizeGeminiModel(patch.model);
    }
    const row = assertOk(
      await client
        .from("provider_configs")
        .update(updateObj)
        .eq("organization_id", organizationId)
        .eq("id", id)
        .select("*")
        .maybeSingle(),
      "updateProviderConfig"
    ) as Record<string, unknown> | null;
    return row ? buildPublicProviderFromRow(row, (row.extra_config_json as Record<string, unknown>) || {}) : null;
  }

  async deleteProviderConfig(organizationId: string, id: string): Promise<boolean> {
    const client = sb();
    assertOk(
      await client.from("provider_configs").delete().eq("organization_id", organizationId).eq("id", id),
      "deleteProviderConfig"
    );
    return true;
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
    const client = sb();
    assertOk(
      await client.from("api_usage_logs").insert({
        organization_id: input.organization_id,
        category: input.category,
        provider_id: input.provider_id ?? null,
        provider_type: input.provider_type,
        model: input.model || "",
        operation: input.operation,
        status: input.status,
        prompt_tokens: input.prompt_tokens ?? 0,
        completion_tokens: input.completion_tokens ?? 0,
        requests_count: input.requests_count ?? 1,
        estimated_cost_usd: input.estimated_cost_usd ?? 0,
        latency_ms: input.latency_ms ?? 0,
        error_message: input.error_message ?? null,
      }),
      "logApiUsage"
    );
  }

  async getMonthlyUsageSummary(organizationId: string): Promise<{
    totalRequests: number;
    totalCostUsd: number;
    byProvider: ProviderUsageSummary[];
    recentLogs: ApiUsageLog[];
  }> {
    const client = sb();
    const since = monthStartIso();
    const rows = assertOk(
      await client
        .from("api_usage_logs")
        .select("*")
        .eq("organization_id", organizationId)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(500),
      "getMonthlyUsageSummary"
    ) as ApiUsageLog[];

    const map = new Map<string, ProviderUsageSummary>();
    for (const r of rows) {
      const key = `${r.provider_id || "none"}:${r.provider_type}:${r.category}`;
      const existing = map.get(key) || {
        provider_id: r.provider_id,
        provider_type: r.provider_type,
        category: r.category,
        requests_this_month: 0,
        successful_requests: 0,
        failed_requests: 0,
        cached_hits: 0,
        prompt_tokens: 0,
        completion_tokens: 0,
        estimated_cost_usd: 0,
      };
      existing.requests_this_month += Number(r.requests_count || 1);
      if (r.status === "success") existing.successful_requests += Number(r.requests_count || 1);
      if (r.status === "failed" || r.status === "rate_limited") {
        existing.failed_requests += Number(r.requests_count || 1);
      }
      if (r.status === "cached_hit") existing.cached_hits += Number(r.requests_count || 1);
      existing.prompt_tokens += Number(r.prompt_tokens || 0);
      existing.completion_tokens += Number(r.completion_tokens || 0);
      existing.estimated_cost_usd += Number(r.estimated_cost_usd || 0);
      map.set(key, existing);
    }

    const byProvider = [...map.values()].map((p) => ({
      ...p,
      estimated_cost_usd: Number(p.estimated_cost_usd.toFixed(4)),
    }));
    const totalRequests = byProvider.reduce((acc, p) => acc + p.requests_this_month, 0);
    const totalCostUsd = Number(byProvider.reduce((acc, p) => acc + p.estimated_cost_usd, 0).toFixed(4));
    return { totalRequests, totalCostUsd, byProvider, recentLogs: rows.slice(0, 25) };
  }

  async getProviderMonthlyUsage(
    organizationId: string,
    providerId: string
  ): Promise<{ requests: number; costUsd: number }> {
    const client = sb();
    const since = monthStartIso();
    const rows = assertOk(
      await client
        .from("api_usage_logs")
        .select("requests_count, estimated_cost_usd")
        .eq("organization_id", organizationId)
        .eq("provider_id", providerId)
        .gte("created_at", since)
        .neq("status", "cached_hit"),
      "getProviderMonthlyUsage"
    ) as Array<{ requests_count: number; estimated_cost_usd: number }>;
    return {
      requests: rows.reduce((acc, r) => acc + Number(r.requests_count || 1), 0),
      costUsd: rows.reduce((acc, r) => acc + Number(r.estimated_cost_usd || 0), 0),
    };
  }

  async createDiscoveryRun(input: {
    organization_id: string;
    country: string;
    industry: string;
    keywords: string;
    target_count: number;
  }): Promise<DiscoveryRun> {
    const client = sb();
    return assertOk(
      await client
        .from("discovery_runs")
        .insert({
          organization_id: input.organization_id,
          country: input.country,
          industry: input.industry,
          keywords: input.keywords,
          target_count: input.target_count,
          stage: "search",
          stages_json: INITIAL_DISCOVERY_STAGES,
          status: "running",
        })
        .select("*")
        .single(),
      "createDiscoveryRun"
    ) as DiscoveryRun;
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
    const client = sb();
    return assertOk(
      await client
        .from("discovery_runs")
        .update(patch)
        .eq("organization_id", organizationId)
        .eq("id", id)
        .select("*")
        .maybeSingle(),
      "updateDiscoveryRun"
    ) as DiscoveryRun | null;
  }

  async listDiscoveryRuns(organizationId: string, limit = 15): Promise<DiscoveryRun[]> {
    const client = sb();
    return assertOk(
      await client
        .from("discovery_runs")
        .select("*")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false })
        .limit(limit),
      "listDiscoveryRuns"
    ) as DiscoveryRun[];
  }

  async listJobs(organizationId: string, limit = 30): Promise<BackgroundJob[]> {
    const client = sb();
    return assertOk(
      await client
        .from("background_jobs")
        .select("*")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false })
        .limit(limit),
      "listJobs"
    ) as BackgroundJob[];
  }

  async enqueueJob(input: {
    organization_id: string;
    job_type: BackgroundJob["job_type"];
    idempotency_key: string;
    payload_json: Record<string, unknown>;
    max_attempts?: number;
    run_after?: string;
  }): Promise<{ job: BackgroundJob; deduplicated: boolean }> {
    const client = sb();
    const existing = assertOk(
      await client
        .from("background_jobs")
        .select("*")
        .eq("idempotency_key", input.idempotency_key)
        .maybeSingle(),
      "checkJobIdempotency"
    ) as BackgroundJob | null;
    if (existing) return { job: existing, deduplicated: true };

    const created = assertOk(
      await client
        .from("background_jobs")
        .insert({
          organization_id: input.organization_id,
          job_type: input.job_type,
          idempotency_key: input.idempotency_key,
          payload_json: input.payload_json,
          max_attempts: input.max_attempts ?? 3,
          run_after: input.run_after || new Date().toISOString(),
        })
        .select("*")
        .single(),
      "enqueueJob"
    ) as BackgroundJob;
    return { job: created, deduplicated: false };
  }

  async claimDueJobs(limit: number): Promise<BackgroundJob[]> {
    const client = sb();
    const now = new Date().toISOString();
    const due = assertOk(
      await client
        .from("background_jobs")
        .select("*")
        .in("status", ["queued", "failed"])
        .lte("run_after", now)
        .order("run_after", { ascending: true })
        .limit(limit),
      "pollJobs"
    ) as BackgroundJob[];

    const claimed: BackgroundJob[] = [];
    for (const j of due) {
      if (j.attempts >= j.max_attempts) continue;
      const updated = assertOk(
        await client
          .from("background_jobs")
          .update({
            status: "running",
            attempts: j.attempts + 1,
            locked_at: now,
          })
          .eq("id", j.id)
          .in("status", ["queued", "failed"])
          .select("*")
          .maybeSingle(),
        "claimJob"
      ) as BackgroundJob | null;
      if (updated) claimed.push(updated);
    }
    return claimed;
  }

  async completeJob(jobId: string, result: Record<string, unknown>): Promise<void> {
    const client = sb();
    assertOk(
      await client
        .from("background_jobs")
        .update({
          status: "completed",
          completed_at: new Date().toISOString(),
          result_json: result,
          last_error: null,
        })
        .eq("id", jobId),
      "completeJob"
    );
  }

  async failJob(jobId: string, errorMessage: string): Promise<void> {
    const client = sb();
    const row = assertOk(
      await client.from("background_jobs").select("attempts, max_attempts").eq("id", jobId).maybeSingle(),
      "failJobRead"
    ) as { attempts: number; max_attempts: number } | null;

    const exhausted = row && row.attempts >= row.max_attempts;
    const backoffSeconds = row ? Math.pow(2, row.attempts) * 30 : 60;
    const nextRun = new Date(Date.now() + backoffSeconds * 1000).toISOString();
    assertOk(
      await client
        .from("background_jobs")
        .update({
          status: exhausted ? "dead_letter" : "failed",
          last_error: errorMessage,
          run_after: nextRun,
        })
        .eq("id", jobId),
      "failJobUpdate"
    );
  }
}
