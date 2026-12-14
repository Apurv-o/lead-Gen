import {
  analyzeProspectWithAi,
  buildDeterministicObservationReport,
  screenProspectWithAi,
} from "../ai/gemini";
import { computeDeterministicBaselineScore } from "../ai/scoring";
import { QUALIFIED_MINIMUM_SCORE } from "../constants";
import { normalizeDomain, normalizeUrl, scoreToTier } from "../crypto";
import type { DatabaseRepository } from "../db/repository";
import { INITIAL_DISCOVERY_STAGES } from "../providers/helpers";
import { executeSearchWithFallback } from "../providers/orchestrator";
import { extractWebsiteInfo, type ExtractedWebsiteData } from "../scraper/website-extractor";
import type { SearchResultItem } from "../search/adapter";
import { buildMultiStrategyQueries, isExcludedOrIrrelevantResult } from "../search/strategies";
import type { DiscoveryRun, Lead, LeadResearch, LeadScoreRecord } from "../types";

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
  strategies?: string[];
  targetCount?: number;
  maxResults?: number;
  runAiResearch: boolean;
  useCheapScreening?: boolean;
  forceRefresh?: boolean;
  searchProvider?: string;
  onProgress?: (run: DiscoveryRun) => void;
}

export interface DiscoveryRunResult {
  runId: string;
  targetCount: number;
  qualifiedCount: number;
  potentialCount: number;
  unqualifiedCount: number;
  leads: Lead[]; // Strictly qualified leads matching threshold (default 80+ verified)
  potentialLeads: Lead[];
  rejectedLeads: Lead[];
  createdCount: number;
  updatedCount: number;
  duplicatesSkipped: number;
  filteredOut: number;
  verifiedWebsitesCount: number;
  cachedHits: number;
  aiStatus: "ai_executed" | "ai_not_configured" | "skipped_by_request";
  searchProvidersUsed: string[];
  aiProvidersUsed: string[];
  searchProvider: string;
  shortfallNote: string | null;
  stages: DiscoveryRun["stages_json"];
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

function isFreshCache(lastResearchedAt: string | null, cacheDays: number): boolean {
  if (!lastResearchedAt || cacheDays <= 0) return false;
  const ts = Date.parse(lastResearchedAt);
  if (!Number.isFinite(ts)) return false;
  const ageDays = (Date.now() - ts) / 86_400_000;
  return ageDays >= 0 && ageDays < cacheDays;
}

function updateStages(
  stages: DiscoveryRun["stages_json"],
  stageId: string,
  status: "pending" | "running" | "done" | "error",
  detail?: string
): DiscoveryRun["stages_json"] {
  return stages.map((s) => (s.stage === stageId ? { ...s, status, detail: detail ?? s.detail } : s));
}

export async function runResearchForLead(input: {
  repo: DatabaseRepository;
  organizationId: string;
  lead: Lead;
  actorId: string;
  reextractWebsite?: boolean;
  forceRefresh?: boolean;
  preferredAiProvider?: string;
  extractedData?: ExtractedWebsiteData;
}): Promise<{
  lead: Lead;
  research: LeadResearch;
  scoreRecord: LeadScoreRecord;
  aiUsed: boolean;
  cached: boolean;
}> {
  const { repo, organizationId, lead, actorId } = input;
  const settings = await repo.getSettings(organizationId);

  // Cache hit check to minimize repeated API costs on recently analyzed companies
  if (
    !input.forceRefresh &&
    !input.reextractWebsite &&
    lead.ai_provider_used &&
    isFreshCache(lead.last_researched_at, settings.research_cache_days)
  ) {
    const [existingResearch, existingScores] = await Promise.all([
      repo.listLeadResearch(organizationId, lead.id),
      repo.listLeadScores(organizationId, lead.id),
    ]);
    if (existingResearch[0] && existingScores[0]) {
      await repo.logApiUsage({
        organization_id: organizationId,
        category: "ai",
        provider_type: lead.ai_provider_used || "cache",
        model: lead.ai_model_used || "cached",
        operation: "deep_research",
        status: "cached_hit",
        requests_count: 0,
        estimated_cost_usd: 0,
      });
      return {
        lead,
        research: existingResearch[0],
        scoreRecord: existingScores[0],
        aiUsed: true,
        cached: true,
      };
    }
  }

  let signals = lead.website_signals_json;
  let bodyText = "";
  let publicEmail = lead.public_email;
  let publicPhone = lead.public_phone;
  let contactPage = lead.contact_page;

  if (input.extractedData) {
    signals = input.extractedData.signals;
    bodyText = input.extractedData.bodyText;
    if (input.extractedData.primaryEmail && !publicEmail) publicEmail = input.extractedData.primaryEmail;
    if (input.extractedData.primaryPhone && !publicPhone) publicPhone = input.extractedData.primaryPhone;
    if (input.extractedData.contactPageUrl && !contactPage) contactPage = input.extractedData.contactPageUrl;
  } else if (input.reextractWebsite || !signals?.fetched) {
    const extracted = await extractWebsiteInfo(lead.website);
    signals = extracted.signals;
    bodyText = extracted.bodyText;
    if (extracted.primaryEmail && !publicEmail) publicEmail = extracted.primaryEmail;
    if (extracted.primaryPhone && !publicPhone) publicPhone = extracted.primaryPhone;
    if (extracted.contactPageUrl && !contactPage) contactPage = extracted.contactPageUrl;
  }

  const aiProviders = await repo.listExecutableProviders(
    organizationId,
    "ai",
    input.preferredAiProvider
  );

  let research: LeadResearch;
  let scoreRecord: LeadScoreRecord;
  let opportunitySummary = lead.opportunity_summary;
  let updatedDescription = lead.description;
  let verificationStatus = lead.verification_status;
  let confidenceLevel = lead.confidence_level;
  let evidenceSummary = lead.evidence_summary;
  let specificProblem = lead.specific_problem;
  let recommendedService = lead.recommended_service;
  let rejectionReason = lead.rejection_reason;
  let aiProviderUsed = lead.ai_provider_used;
  let aiModelUsed = lead.ai_model_used;
  let breakdownJson = lead.score_breakdown_json;
  let aiUsed = false;

  if (aiProviders.length > 0) {
    const aiOut = await analyzeProspectWithAi({
      repo,
      organizationId,
      preferredProvider: input.preferredAiProvider,
      preferredModel: settings.gemini_model,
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
    updatedDescription = lead.description || aiOut.business_summary;
    verificationStatus = aiOut.score.verification_status;
    confidenceLevel = aiOut.score.confidence_level;
    evidenceSummary = aiOut.evidence_summary;
    specificProblem = aiOut.specific_problem;
    recommendedService = aiOut.recommended_service;
    rejectionReason = aiOut.score.rejection_reason;
    aiProviderUsed = aiOut.provider_used;
    aiModelUsed = aiOut.model_used;
    breakdownJson = {
      service_fit_score: aiOut.score.service_fit_score,
      verified_problems_score: aiOut.score.verified_problems_score,
      growth_potential_score: aiOut.score.growth_potential_score,
      service_need_score: aiOut.score.service_need_score,
      info_completeness_score: aiOut.score.info_completeness_score,
    };

    research = await repo.createLeadResearch({
      organization_id: organizationId,
      lead_id: lead.id,
      model_used: aiOut.model_used,
      analysis_source: aiOut.analysis_source,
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
      industry_relevance_score: aiOut.score.service_fit_score,
      technology_opportunity_score: aiOut.score.verified_problems_score,
      software_requirement_score: aiOut.score.service_need_score,
      growth_signals_score: aiOut.score.growth_potential_score,
      contact_availability_score: aiOut.score.info_completeness_score,
      service_fit_score: aiOut.score.service_fit_score,
      verified_problems_score: aiOut.score.verified_problems_score,
      growth_potential_score: aiOut.score.growth_potential_score,
      service_need_score: aiOut.score.service_need_score,
      info_completeness_score: aiOut.score.info_completeness_score,
      confidence_level: aiOut.score.confidence_level,
      ai_provider: aiOut.provider_used,
      ai_model: aiOut.model_used,
      is_verified_evidence: aiOut.score.verification_status === "verified",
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
      "Observed website signals captured. Add/enable an AI provider in Settings for deep opportunity analysis.";
    verificationStatus = baseline.verification_status;
    confidenceLevel = baseline.confidence_level;
    evidenceSummary = detReport.observed_facts.slice(0, 3).join(" ");
    specificProblem = detReport.website_quality_indicators[0] || baseline.rejection_reason || "";
    recommendedService = recommendedService || "Website Development and Redesign";
    rejectionReason = baseline.rejection_reason;
    aiProviderUsed = "heuristic_baseline";
    aiModelUsed = "none";
    breakdownJson = {
      service_fit_score: baseline.service_fit_score,
      verified_problems_score: baseline.verified_problems_score,
      growth_potential_score: baseline.growth_potential_score,
      service_need_score: baseline.service_need_score,
      info_completeness_score: baseline.info_completeness_score,
    };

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
      industry_relevance_score: baseline.service_fit_score,
      technology_opportunity_score: baseline.verified_problems_score,
      software_requirement_score: baseline.service_need_score,
      growth_signals_score: baseline.growth_potential_score,
      contact_availability_score: baseline.info_completeness_score,
      service_fit_score: baseline.service_fit_score,
      verified_problems_score: baseline.verified_problems_score,
      growth_potential_score: baseline.growth_potential_score,
      service_need_score: baseline.service_need_score,
      info_completeness_score: baseline.info_completeness_score,
      confidence_level: baseline.confidence_level,
      ai_provider: "heuristic_baseline",
      ai_model: "none",
      is_verified_evidence: baseline.verification_status === "verified",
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

  // Strict qualification: only verified 80+ prospects get promoted to 'qualified'
  const isStrictlyQualified =
    scoreRecord.total_score >= QUALIFIED_MINIMUM_SCORE && verificationStatus === "verified";
  const nextStatus =
    lead.status === "new" || lead.status === "researching"
      ? isStrictlyQualified
        ? "qualified"
        : verificationStatus === "rejected" || scoreRecord.total_score < 60
          ? "disqualified"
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
      verification_status: verificationStatus,
      confidence_level: confidenceLevel,
      evidence_summary: evidenceSummary,
      specific_problem: specificProblem,
      recommended_service: recommendedService,
      score_breakdown_json: breakdownJson,
      ai_provider_used: aiProviderUsed,
      ai_model_used: aiModelUsed,
      last_researched_at: new Date().toISOString(),
      rejection_reason: rejectionReason,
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
      verification_status: verificationStatus,
      confidence_level: confidenceLevel,
      ai_provider: aiProviderUsed,
      ai_model: aiModelUsed,
      ai_used: aiUsed,
    },
  });

  return { lead: updatedLead, research, scoreRecord, aiUsed, cached: false };
}

export async function runDiscoveryPipeline(params: DiscoveryRunParams): Promise<DiscoveryRunResult> {
  const { repo, organizationId, actorId } = params;
  const targetCount = params.targetCount ?? params.maxResults ?? 6;
  const minQualifiedScore = Math.max(params.minScore ?? QUALIFIED_MINIMUM_SCORE, QUALIFIED_MINIMUM_SCORE);

  const settings = await repo.getSettings(organizationId);
  const run = await repo.createDiscoveryRun({
    organization_id: organizationId,
    country: params.country,
    industry: params.industry,
    keywords: params.keywords,
    target_count: targetCount,
  });

  let stages = [...INITIAL_DISCOVERY_STAGES];
  const syncRun = async (patch: Parameters<DatabaseRepository["updateDiscoveryRun"]>[2]) => {
    const updated = await repo.updateDiscoveryRun(organizationId, run.id, { ...patch, stages_json: stages });
    if (updated && params.onProgress) params.onProgress(updated);
  };

  try {
    // Stage 1: Multi-strategy business search with fallback support
    stages = updateStages(stages, "search", "running", "Querying search providers...");
    await syncRun({ stage: "search" });

    const maxPerQuery = Math.min(Math.max(Math.ceil((targetCount * 3) / 2), 6), 12);
    const queryPlans = buildMultiStrategyQueries({
      keywords: params.keywords,
      country: params.country,
      city: params.city,
      industry: params.industry,
      businessType: params.businessType,
      companySize: params.companySize,
      techRequirements: params.techRequirements,
      strategies: params.strategies,
      maxPerQuery,
    });

    const rawItems: SearchResultItem[] = [];
    const searchProvidersUsed = new Set<string>();
    const candidateCap = Math.min(targetCount * 3, 25);

    for (const plan of queryPlans) {
      if (rawItems.length >= candidateCap) break;
      const searchRes = await executeSearchWithFallback({
        repo,
        organizationId,
        query: plan.query,
        preferredProvider: params.searchProvider,
      });
      searchProvidersUsed.add(`${searchRes.providerLabel} (${searchRes.providerType})`);
      rawItems.push(...searchRes.results);
    }

    stages = updateStages(
      stages,
      "search",
      "done",
      `${rawItems.length} raw results via ${[...searchProvidersUsed].join(", ") || "search"}`
    );
    await syncRun({
      stage: "verify",
      discovered_raw_count: rawItems.length,
    });

    // Stage 2: Official website verification, irrelevant/directory filtering & duplicate removal
    stages = updateStages(stages, "verify", "running", "Filtering directories & verifying official domains...");
    await syncRun({ stage: "verify" });

    const seenBatchDomains = new Set<string>();
    const qualifiedLeads: Lead[] = [];
    const potentialLeads: Lead[] = [];
    const rejectedLeads: Lead[] = [];
    const aiProvidersUsed = new Set<string>();

    let createdCount = 0;
    let updatedCount = 0;
    let duplicatesSkipped = 0;
    let filteredOut = 0;
    let verifiedWebsitesCount = 0;
    let cachedHits = 0;

    const aiProvidersAvailable = await repo.listExecutableProviders(organizationId, "ai");
    const aiStatus: DiscoveryRunResult["aiStatus"] = !params.runAiResearch
      ? "skipped_by_request"
      : aiProvidersAvailable.length > 0
        ? "ai_executed"
        : "ai_not_configured";

    const useCheapScreening =
      params.runAiResearch &&
      aiProvidersAvailable.length > 0 &&
      (params.useCheapScreening ?? settings.enable_cheap_screening);

    for (const item of rawItems) {
      if (qualifiedLeads.length >= targetCount) break;

      const normalizedUrl = normalizeUrl(item.url);
      if (!normalizedUrl) {
        filteredOut += 1;
        continue;
      }

      const domain = normalizeDomain(normalizedUrl);
      if (!domain || isExcludedOrIrrelevantResult(domain, normalizedUrl, item.title)) {
        filteredOut += 1;
        continue;
      }

      if (seenBatchDomains.has(domain)) {
        duplicatesSkipped += 1;
        continue;
      }
      seenBatchDomains.add(domain);

      const existing = await repo.getLeadByDomain(organizationId, domain);

      // Avoid scraping and calling AI again when fresh cached research exists
      if (
        !params.forceRefresh &&
        existing &&
        existing.ai_provider_used &&
        isFreshCache(existing.last_researched_at, settings.research_cache_days)
      ) {
        cachedHits += 1;
        await repo.logApiUsage({
          organization_id: organizationId,
          category: "ai",
          provider_type: existing.ai_provider_used,
          model: existing.ai_model_used || "cached",
          operation: "deep_research",
          status: "cached_hit",
          requests_count: 0,
          estimated_cost_usd: 0,
        });
        if (existing.lead_score >= minQualifiedScore && existing.verification_status === "verified") {
          qualifiedLeads.push(existing);
        } else if (existing.lead_score >= 60 && existing.verification_status !== "rejected") {
          potentialLeads.push(existing);
        } else {
          rejectedLeads.push(existing);
        }
        continue;
      }

      const extracted = await extractWebsiteInfo(normalizedUrl);
      if (extracted.signals.fetched) verifiedWebsitesCount += 1;

      if (params.websiteAvailability === "has_website" && !extracted.signals.fetched) {
        filteredOut += 1;
        // Store unverified prospect cleanly instead of dropping audit visibility if useful, or track filtered
      }

      if (
        params.websiteAvailability === "needs_upgrade" &&
        extracted.signals.fetched &&
        extracted.signals.https &&
        extracted.signals.has_viewport_meta &&
        extracted.signals.has_booking_or_portal_signal &&
        !extracted.signals.has_manual_process_signal
      ) {
        filteredOut += 1;
        continue;
      }

      const companyName = inferCompanyName(item.title, domain);

      // Stage 3 (per candidate): Cheap AI Screening before deep research
      if (useCheapScreening && extracted.signals.fetched) {
        stages = updateStages(stages, "screen", "running", `Screening ${companyName}...`);
        try {
          const screen = await screenProspectWithAi({
            repo,
            organizationId,
            company_name: existing?.company_name || companyName,
            website: normalizedUrl,
            country: params.country,
            industry: params.industry,
            description: item.snippet.slice(0, 800),
            signals: extracted.signals,
            bodyText: extracted.bodyText,
          });
          aiProvidersUsed.add(`${screen.provider_used}:${screen.model_used}`);

          if (!screen.relevant_b2b_business || !screen.needs_aurvon_services_likely) {
            const { lead: rejLead, created } = await repo.upsertLeadByDomain({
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
              status: "disqualified",
              verification_status: "rejected",
              confidence_level: "medium",
              lead_score: 35,
              ai_provider_used: screen.provider_used,
              ai_model_used: screen.model_used,
              discovery_provider: item.provider || [...searchProvidersUsed][0] || "search",
              last_researched_at: new Date().toISOString(),
              rejection_reason: `Filtered at screening: ${screen.quick_fit_reason}`,
              website_signals_json: extracted.signals,
            });
            if (created) createdCount += 1;
            else updatedCount += 1;
            rejectedLeads.push(rejLead);
            filteredOut += 1;
            continue;
          }
        } catch {
          // Screening failure should never block deep verification
        }
      }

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
        discovery_provider: item.provider || [...searchProvidersUsed][0] || "search",
        website_signals_json: extracted.signals,
      });

      if (created) createdCount += 1;
      else updatedCount += 1;

      let finalLead = lead;
      if (params.runAiResearch) {
        stages = updateStages(stages, "research", "running", `Analyzing ${companyName}...`);
        try {
          const res = await runResearchForLead({
            repo,
            organizationId,
            lead,
            actorId,
            reextractWebsite: false,
            forceRefresh: params.forceRefresh,
            extractedData: extracted,
          });
          finalLead = res.lead;
          if (finalLead.ai_provider_used) {
            aiProvidersUsed.add(`${finalLead.ai_provider_used}:${finalLead.ai_model_used}`);
          }
        } catch (err) {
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

      if (
        finalLead.lead_score >= minQualifiedScore &&
        finalLead.verification_status === "verified" &&
        finalLead.status !== "disqualified"
      ) {
        qualifiedLeads.push(finalLead);
      } else if (finalLead.lead_score >= 60 && finalLead.verification_status !== "rejected") {
        potentialLeads.push(finalLead);
      } else {
        rejectedLeads.push(finalLead);
      }
    }

    stages = updateStages(stages, "verify", "done", `${verifiedWebsitesCount} verified websites`);
    stages = updateStages(
      stages,
      "screen",
      "done",
      useCheapScreening ? "Screening completed" : "Screening skipped / direct mode"
    );
    stages = updateStages(
      stages,
      "research",
      "done",
      `Analyzed with ${[...aiProvidersUsed].join(", ") || "deterministic checks"}`
    );
    stages = updateStages(
      stages,
      "score",
      "done",
      `${qualifiedLeads.length} qualified (80+), ${potentialLeads.length} potential, ${rejectedLeads.length} rejected/unqualified`
    );
    stages = updateStages(
      stages,
      "save",
      "done",
      `${createdCount} new + ${updatedCount} updated (${duplicatesSkipped} duplicates skipped)`
    );

    await syncRun({
      stage: "save",
      status: "completed",
      verified_websites_count: verifiedWebsitesCount,
      qualified_count: qualifiedLeads.length,
      unqualified_count: potentialLeads.length + rejectedLeads.length,
      duplicates_skipped: duplicatesSkipped,
      providers_used_json: {
        search: [...searchProvidersUsed],
        ai: [...aiProvidersUsed],
      },
    });

    await repo.createActivityLog({
      organization_id: organizationId,
      actor_type: "user",
      actor_id: actorId,
      action: "discovery_run_completed",
      entity_type: "discovery",
      details_json: {
        runId: run.id,
        keywords: params.keywords,
        country: params.country,
        industry: params.industry,
        targetCount,
        qualifiedCount: qualifiedLeads.length,
        potentialCount: potentialLeads.length,
        unqualifiedCount: rejectedLeads.length,
        duplicatesSkipped,
        filteredOut,
        cachedHits,
        aiStatus,
        searchProvidersUsed: [...searchProvidersUsed],
        aiProvidersUsed: [...aiProvidersUsed],
      },
    });

    const shortfallNote =
      qualifiedLeads.length < targetCount
        ? `Found ${qualifiedLeads.length} verified ${minQualifiedScore}+ qualified leads (target was ${targetCount}). Score threshold (${minQualifiedScore}/100) was NOT lowered; review Potential (60-79) or Unqualified cohorts if desired.`
        : null;

    return {
      runId: run.id,
      targetCount,
      qualifiedCount: qualifiedLeads.length,
      potentialCount: potentialLeads.length,
      unqualifiedCount: rejectedLeads.length,
      leads: qualifiedLeads,
      potentialLeads,
      rejectedLeads,
      createdCount,
      updatedCount,
      duplicatesSkipped,
      filteredOut,
      verifiedWebsitesCount,
      cachedHits,
      aiStatus,
      searchProvidersUsed: [...searchProvidersUsed],
      aiProvidersUsed: [...aiProvidersUsed],
      searchProvider: [...searchProvidersUsed][0] || "Search Fallback",
      shortfallNote,
      stages,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Discovery run failed.";
    stages = updateStages(stages, "search", "error", msg);
    await syncRun({
      status: "failed",
      error_message: msg,
    });
    throw err;
  }
}
