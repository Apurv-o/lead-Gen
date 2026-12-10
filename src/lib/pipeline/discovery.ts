import {
  analyzeProspectWithGemini,
  buildDeterministicObservationReport,
} from "../ai/gemini";
import { computeDeterministicBaselineScore } from "../ai/scoring";
import { EXCLUDED_DIRECTORY_DOMAINS } from "../constants";
import { normalizeDomain, normalizeUrl, scoreToTier } from "../crypto";
import type { DatabaseRepository } from "../db/repository";
import { extractWebsiteInfo } from "../scraper/website-extractor";
import { getSearchAdapter } from "../search/registry";
import type { Lead, LeadResearch, LeadScoreRecord } from "../types";

export interface DiscoveryRunParams {
  repo: DatabaseRepository;
  organizationId: string;
  actorId: string;
  keywords: string;
  country: string;
  city?: string;
  industry: string;
  businessType?: string;
  companySize?: string;
  websiteAvailability?: "any" | "has_website" | "needs_upgrade";
  minScore?: number;
  techRequirements?: string;
  maxResults: number;
  runAiResearch: boolean;
  searchProvider?: string;
}

export interface DiscoveryRunResult {
  leads: Lead[];
  createdCount: number;
  updatedCount: number;
  duplicatesSkipped: number;
  filteredOut: number;
  aiStatus: "gemini_executed" | "gemini_not_configured" | "skipped_by_request";
  searchProvider: string;
}

function isExcludedDomain(domain: string): boolean {
  return EXCLUDED_DIRECTORY_DOMAINS.some(
    (excluded) => domain === excluded || domain.endsWith(`.${excluded}`)
  );
}

function inferCompanyName(title: string, domain: string): string {
  const cleanedTitle = title
    .split(/\s[|\-–—:]\s/)[0]
    .replace(/\b(Home|Welcome|Official Site)\b/gi, "")
    .trim();
  if (cleanedTitle && cleanedTitle.length >= 2 && cleanedTitle.length <= 70) {
    return cleanedTitle;
  }
  return domain
    .split(".")[0]
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function runResearchForLead(input: {
  repo: DatabaseRepository;
  organizationId: string;
  lead: Lead;
  actorId: string;
  reextractWebsite?: boolean;
}): Promise<{
  lead: Lead;
  research: LeadResearch;
  scoreRecord: LeadScoreRecord;
  aiUsed: boolean;
}> {
  const { repo, organizationId, lead, actorId } = input;
  const secrets = await repo.getResolvedSecrets(organizationId);
  const settings = await repo.getSettings(organizationId);

  let signals = lead.website_signals_json;
  let bodyText = "";
  let publicEmail = lead.public_email;
  let publicPhone = lead.public_phone;
  let contactPage = lead.contact_page;

  if (input.reextractWebsite || !signals?.fetched) {
    const extracted = await extractWebsiteInfo(lead.website);
    signals = extracted.signals;
    bodyText = extracted.bodyText;
    if (extracted.primaryEmail && !publicEmail) publicEmail = extracted.primaryEmail;
    if (extracted.primaryPhone && !publicPhone) publicPhone = extracted.primaryPhone;
    if (extracted.contactPageUrl && !contactPage) contactPage = extracted.contactPageUrl;
  }

  let research: LeadResearch;
  let scoreRecord: LeadScoreRecord;
  let opportunitySummary = lead.opportunity_summary;
  let updatedDescription = lead.description;
  let aiUsed = false;

  if (secrets.geminiApiKey) {
    const aiOut = await analyzeProspectWithGemini({
      apiKey: secrets.geminiApiKey,
      model: settings.gemini_model,
      company_name: lead.company_name,
      website: lead.website,
      country: lead.country,
      city: lead.city,
      industry: lead.industry,
      description: lead.description,
      signals,
      bodyText,
      public_email: publicEmail,
      public_phone: publicPhone,
      contact_page: contactPage,
    });
    aiUsed = true;
    opportunitySummary = aiOut.opportunity_summary;
    if (!updatedDescription || updatedDescription.length < 25) {
      updatedDescription = aiOut.business_summary;
    }

    research = await repo.createLeadResearch({
      organization_id: organizationId,
      lead_id: lead.id,
      model_used: aiOut.model_used,
      analysis_source: "gemini",
      business_summary: aiOut.business_summary,
      industry: aiOut.industry,
      target_customers: aiOut.target_customers,
      has_website: aiOut.has_website,
      website_quality_indicators: aiOut.website_quality_indicators,
      observed_facts: aiOut.observed_facts,
      ai_hypotheses: aiOut.ai_hypotheses,
      potential_ux_issues: aiOut.potential_ux_issues,
      automation_opportunities: aiOut.automation_opportunities,
      custom_software_requirements: aiOut.custom_software_requirements,
      saas_integration_opportunities: aiOut.saas_integration_opportunities,
      relevant_aurvon_services: aiOut.relevant_aurvon_services,
      full_report_markdown: aiOut.full_report_markdown,
      raw_response_json: aiOut.raw_response_json,
    });

    scoreRecord = await repo.createLeadScore({
      organization_id: organizationId,
      lead_id: lead.id,
      total_score: aiOut.score.total_score,
      classification: aiOut.score.classification,
      industry_relevance_score: aiOut.score.industry_relevance_score,
      technology_opportunity_score: aiOut.score.technology_opportunity_score,
      software_requirement_score: aiOut.score.software_requirement_score,
      growth_signals_score: aiOut.score.growth_signals_score,
      contact_availability_score: aiOut.score.contact_availability_score,
      explanation: aiOut.score.explanation,
      score_source: "ai",
      is_manual_override: false,
      override_reason: null,
      adjusted_by: actorId,
    });
  } else {
    const detReport = buildDeterministicObservationReport({
      company_name: lead.company_name,
      website: lead.website,
      country: lead.country,
      industry: lead.industry,
      description: lead.description,
      signals,
      public_email: publicEmail,
      public_phone: publicPhone,
      contact_page: contactPage,
    });
    const baseline = computeDeterministicBaselineScore({
      industry: lead.industry,
      description: lead.description,
      publicEmail,
      publicPhone,
      contactPage,
      signals,
    });
    opportunitySummary =
      opportunitySummary ||
      "Observed website signals captured. Configure GEMINI_API_KEY for AI software opportunity analysis.";

    research = await repo.createLeadResearch({
      ...detReport,
      organization_id: organizationId,
      lead_id: lead.id,
    });

    scoreRecord = await repo.createLeadScore({
      organization_id: organizationId,
      lead_id: lead.id,
      total_score: baseline.total_score,
      classification: baseline.classification,
      industry_relevance_score: baseline.industry_relevance_score,
      technology_opportunity_score: baseline.technology_opportunity_score,
      software_requirement_score: baseline.software_requirement_score,
      growth_signals_score: baseline.growth_signals_score,
      contact_availability_score: baseline.contact_availability_score,
      explanation: baseline.explanation,
      score_source: "heuristic_baseline",
      is_manual_override: false,
      override_reason: null,
      adjusted_by: actorId,
    });
  }

  if (publicEmail) {
    await repo.upsertContact({
      organization_id: organizationId,
      lead_id: lead.id,
      email: publicEmail,
      phone: publicPhone,
      contact_page: contactPage,
      source_url: lead.source_url || lead.website,
      is_primary: true,
      verification_status: "syntax_valid",
    });
  }

  const nextStatus =
    lead.status === "new" || lead.status === "researching"
      ? scoreRecord.total_score >= 65
        ? "qualified"
        : "new"
      : lead.status;

  const updatedLead =
    (await repo.updateLead(organizationId, lead.id, {
      description: updatedDescription,
      public_email: publicEmail,
      public_phone: publicPhone,
      contact_page: contactPage,
      opportunity_summary: opportunitySummary,
      lead_score: scoreRecord.total_score,
      score_tier: scoreToTier(scoreRecord.total_score),
      status: nextStatus,
      website_signals_json: signals,
    })) || lead;

  await repo.createActivityLog({
    organization_id: organizationId,
    lead_id: lead.id,
    actor_type: aiUsed ? "ai" : "system",
    actor_id: actorId,
    action: aiUsed ? "ai_research_completed" : "website_signals_extracted",
    entity_type: "lead",
    entity_id: lead.id,
    details_json: {
      score: scoreRecord.total_score,
      classification: scoreRecord.classification,
      ai_used: aiUsed,
    },
  });

  return { lead: updatedLead, research, scoreRecord, aiUsed };
}

export async function runDiscoveryPipeline(params: DiscoveryRunParams): Promise<DiscoveryRunResult> {
  const { repo, organizationId, actorId } = params;
  const secrets = await repo.getResolvedSecrets(organizationId);
  if (!secrets.tavilyApiKey) {
    throw new Error("TAVILY_API_KEY is required for live business discovery. Add it in Settings or .env.local.");
  }

  const adapter = getSearchAdapter(params.searchProvider || "tavily");
  const rawResults = await adapter.search(
    {
      keywords: params.keywords,
      country: params.country,
      city: params.city,
      industry: params.industry,
      businessType: params.businessType,
      companySize: params.companySize,
      techRequirements: params.techRequirements,
      maxResults: params.maxResults,
    },
    secrets.tavilyApiKey
  );

  const seenBatchDomains = new Set<string>();
  let createdCount = 0;
  let updatedCount = 0;
  let duplicatesSkipped = 0;
  let filteredOut = 0;
  let aiStatus: DiscoveryRunResult["aiStatus"] = params.runAiResearch
    ? secrets.geminiApiKey
      ? "gemini_executed"
      : "gemini_not_configured"
    : "skipped_by_request";

  const discoveredLeads: Lead[] = [];

  for (const item of rawResults) {
    const normalizedUrl = normalizeUrl(item.url);
    if (!normalizedUrl) {
      filteredOut += 1;
      continue;
    }

    const domain = normalizeDomain(normalizedUrl);
    if (!domain || isExcludedDomain(domain)) {
      filteredOut += 1;
      continue;
    }

    if (seenBatchDomains.has(domain)) {
      duplicatesSkipped += 1;
      continue;
    }
    seenBatchDomains.add(domain);

    // Check existing record before scraping heavily
    const existing = await repo.getLeadByDomain(organizationId, domain);
    const extracted = await extractWebsiteInfo(normalizedUrl);

    if (params.websiteAvailability === "has_website" && !extracted.signals.fetched) {
      filteredOut += 1;
      continue;
    }
    if (
      params.websiteAvailability === "needs_upgrade" &&
      extracted.signals.fetched &&
      extracted.signals.https &&
      extracted.signals.has_viewport_meta &&
      extracted.signals.has_booking_or_portal_signal
    ) {
      filteredOut += 1;
      continue;
    }

    const companyName = inferCompanyName(item.title, domain);
    const { lead, created } = await repo.upsertLeadByDomain({
      organization_id: organizationId,
      company_name: existing?.company_name || companyName,
      website: normalizedUrl,
      domain,
      country: params.country,
      city: params.city || existing?.city || "",
      industry: params.industry,
      business_type: params.businessType || existing?.business_type || "",
      company_size: params.companySize || existing?.company_size || "",
      description: item.snippet.slice(0, 1200) || existing?.description || "",
      public_email: extracted.primaryEmail || existing?.public_email || null,
      public_phone: extracted.primaryPhone || existing?.public_phone || null,
      contact_page: extracted.contactPageUrl || existing?.contact_page || null,
      source_url: normalizedUrl,
      status: existing?.status || (params.runAiResearch ? "researching" : "new"),
      website_signals_json: extracted.signals,
    });

    if (created) createdCount += 1;
    else updatedCount += 1;

    let finalLead = lead;
    if (params.runAiResearch) {
      try {
        const res = await runResearchForLead({
          repo,
          organizationId,
          lead,
          actorId,
          reextractWebsite: false,
        });
        finalLead = res.lead;
      } catch (err) {
        // Record error honestly without halting rest of discovery batch
        await repo.createActivityLog({
          organization_id: organizationId,
          lead_id: lead.id,
          actor_type: "system",
          actor_id: actorId,
          action: "ai_research_error",
          entity_type: "lead",
          entity_id: lead.id,
          details_json: { error: err instanceof Error ? err.message : "AI research error" },
        });
      }
    }

    if (typeof params.minScore === "number" && params.minScore > 0 && finalLead.lead_score < params.minScore) {
      filteredOut += 1;
      continue;
    }

    discoveredLeads.push(finalLead);
  }

  await repo.createActivityLog({
    organization_id: organizationId,
    actor_type: "user",
    actor_id: actorId,
    action: "discovery_run_completed",
    entity_type: "discovery",
    details_json: {
      keywords: params.keywords,
      country: params.country,
      industry: params.industry,
      createdCount,
      updatedCount,
      duplicatesSkipped,
      filteredOut,
      aiStatus,
    },
  });

  return {
    leads: discoveredLeads,
    createdCount,
    updatedCount,
    duplicatesSkipped,
    filteredOut,
    aiStatus,
    searchProvider: adapter.name,
  };
}
