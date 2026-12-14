import { z } from "zod";
import { AURVON_SERVICES, normalizeGeminiModel } from "../constants";
import type { DatabaseRepository } from "../db/repository";
import { extractJsonFromText } from "./providers/adapter";
import { getAiProviderAdapter } from "./providers/implementations";
import { executeAiWithFallback } from "../providers/orchestrator";
import type {
  ConfidenceLevel,
  EmailStyle,
  Lead,
  LeadResearch,
  WebsiteSignals,
} from "../types";
import {
  computeInfoCompletenessPoints,
  evaluateAndClampScore,
  SCORE_DISCLAIMER,
  type NormalizedScoreResult,
} from "./scoring";

const screeningSchema = z.object({
  relevant_b2b_business: z.boolean(),
  needs_aurvon_services_likely: z.boolean(),
  estimated_potential: z.enum(["high", "medium", "low"]).default("medium"),
  quick_fit_reason: z.string().min(1).max(300),
});

const aiScoringSubSchema = z
  .object({
    // Strict new 25/25/20/20 criteria
    service_fit_score: z.number().min(0).max(25).optional(),
    verified_problems_score: z.number().min(0).max(25).optional(),
    growth_potential_score: z.number().min(0).max(20).optional(),
    service_need_score: z.number().min(0).max(20).optional(),
    // Legacy aliases accepted seamlessly if returned
    industry_relevance_score: z.number().min(0).max(25).optional(),
    technology_opportunity_score: z.number().min(0).max(25).optional(),
    software_requirement_score: z.number().min(0).max(20).optional(),
    growth_signals_score: z.number().min(0).max(20).optional(),
    explanation: z.string().min(1),
  })
  .transform((s) => ({
    service_fit_score: s.service_fit_score ?? s.industry_relevance_score ?? 0,
    verified_problems_score: s.verified_problems_score ?? s.technology_opportunity_score ?? 0,
    growth_potential_score: s.growth_potential_score ?? s.growth_signals_score ?? 0,
    service_need_score: s.service_need_score ?? s.software_requirement_score ?? 0,
    explanation: s.explanation,
  }));

const aiResearchSchema = z.object({
  business_summary: z.string().min(1),
  industry: z.string().min(1),
  target_customers: z.string().min(1),
  has_website: z.boolean(),
  has_verified_evidence: z.boolean().optional(),
  confidence_level: z.enum(["high", "medium", "low"]).optional(),
  evidence_summary: z.string().optional(),
  specific_problem: z.string().optional(),
  recommended_service: z.string().optional(),
  website_quality_indicators: z.array(z.string()).default([]),
  observed_facts: z.array(z.string()).default([]),
  ai_hypotheses: z.array(z.string()).default([]),
  potential_ux_issues: z.array(z.string()).default([]),
  automation_opportunities: z.array(z.string()).default([]),
  custom_software_requirements: z.array(z.string()).default([]),
  saas_integration_opportunities: z.array(z.string()).default([]),
  relevant_aurvon_services: z.array(z.string()).default([]),
  opportunity_summary: z.string().min(1),
  scoring: aiScoringSubSchema,
});

const aiEmailSchema = z.object({
  subject: z.string().min(2).max(200),
  body: z.string().min(20).max(5000),
});

export interface AiAnalysisOutput {
  provider_used: string;
  model_used: string;
  analysis_source: string;
  business_summary: string;
  industry: string;
  target_customers: string;
  has_website: boolean;
  confidence_level: ConfidenceLevel;
  evidence_summary: string;
  specific_problem: string;
  recommended_service: string;
  website_quality_indicators: string[];
  observed_facts: string[];
  ai_hypotheses: string[];
  potential_ux_issues: string[];
  automation_opportunities: string[];
  custom_software_requirements: string[];
  saas_integration_opportunities: string[];
  relevant_aurvon_services: string[];
  opportunity_summary: string;
  full_report_markdown: string;
  raw_response_json: Record<string, unknown>;
  score: NormalizedScoreResult;
}

export interface ScreeningOutput {
  relevant_b2b_business: boolean;
  needs_aurvon_services_likely: boolean;
  estimated_potential: "high" | "medium" | "low";
  quick_fit_reason: string;
  provider_used: string;
  model_used: string;
}

export function buildDeterministicObservationReport(input: {
  company_name: string;
  website: string;
  country: string;
  industry: string;
  description: string;
  signals: WebsiteSignals;
  public_email: string | null;
  public_phone: string | null;
  contact_page: string | null;
}): Omit<LeadResearch, "id" | "organization_id" | "lead_id" | "created_at" | "updated_at"> {
  const observedFacts: string[] = [];
  const qualityIndicators: string[] = [];

  if (input.signals.fetched) {
    observedFacts.push(
      `Website responded with HTTP ${input.signals.http_status || 200} at ${input.signals.final_url || input.website}${
        input.signals.response_time_ms ? ` (${input.signals.response_time_ms}ms)` : ""
      }.`
    );
    observedFacts.push(input.signals.https ? "HTTPS protocol active." : "Observed non-HTTPS connection.");
    observedFacts.push(
      input.signals.has_viewport_meta
        ? "Responsive viewport meta tag present in HTML."
        : "No viewport meta tag detected in homepage HTML."
    );
    if ((input.signals.legacy_html_indicators || []).length > 0) {
      observedFacts.push(
        `Legacy web indicators detected: ${(input.signals.legacy_html_indicators || []).join(", ")}.`
      );
    }
    if ((input.signals.detected_cms_or_stack || []).length > 0) {
      observedFacts.push(
        `Detected front-end/CMS markers: ${(input.signals.detected_cms_or_stack || []).join(", ")}.`
      );
    }
    observedFacts.push(
      input.signals.has_booking_or_portal_signal
        ? "Booking, quote, or client portal keywords/links observed."
        : "No online booking or client portal detected on homepage."
    );
    if (input.signals.has_manual_process_signal) {
      observedFacts.push("Manual intake indicators detected (PDF form, print/fax, or call-only booking cues).");
    }
    if (input.public_email) observedFacts.push(`Public email listed: ${input.public_email}.`);
    if (input.contact_page) observedFacts.push(`Contact page link detected: ${input.contact_page}.`);

    qualityIndicators.push(input.signals.https ? "HTTPS enabled" : "Missing HTTPS");
    qualityIndicators.push(
      input.signals.has_viewport_meta ? "Viewport meta configured" : "Missing viewport meta tag"
    );
    if (!input.signals.has_booking_or_portal_signal) {
      qualityIndicators.push("No booking/client portal detected");
    }
  } else {
    observedFacts.push(
      `Website fetch status: ${input.signals.fetch_status}${
        input.signals.blocked_reason ? ` (${input.signals.blocked_reason})` : ""
      }.`
    );
    qualityIndicators.push(`Website check status: ${input.signals.fetch_status}`);
  }

  const markdown = [
    `# Observation Summary: ${input.company_name}`,
    `> **Note:** AI opportunity analysis has not run yet (add or enable an AI provider in Settings).`,
    "",
    "## Observed Public Facts",
    ...observedFacts.map((f) => `- ${f}`),
    "",
    "## Business Context",
    `- **Country:** ${input.country}`,
    `- **Industry:** ${input.industry}`,
    `- **Summary:** ${input.description || "Captured from public listing."}`,
  ].join("\n");

  return {
    model_used: "none (deterministic_only)",
    analysis_source: "deterministic_only",
    business_summary:
      input.description || `${input.company_name} operating in ${input.industry} (${input.country}).`,
    industry: input.industry,
    target_customers: "Requires AI analysis or manual review.",
    has_website: input.signals.fetched || Boolean(input.website),
    website_quality_indicators: qualityIndicators,
    observed_facts: observedFacts,
    ai_hypotheses: ["Configure an enabled AI provider in Settings to run deep opportunity analysis."],
    potential_ux_issues: [],
    automation_opportunities: [],
    custom_software_requirements: [],
    saas_integration_opportunities: [],
    relevant_aurvon_services: [],
    full_report_markdown: markdown,
    raw_response_json: { signals: input.signals },
  };
}

function buildResearchPrompt(input: {
  company_name: string;
  website: string;
  country: string;
  city?: string;
  industry: string;
  description: string;
  signals: WebsiteSignals;
  bodyText: string;
  public_email: string | null;
  public_phone: string | null;
  contact_page: string | null;
}): string {
  return `You are a strict, evidence-first B2B sales intelligence analyst for AURVON TECH (https://aurvontech.online).
AURVON TECH services (ONLY recommend services from this exact list):
${AURVON_SERVICES.map((s) => `- ${s}`).join("\n")}

STRICT EVIDENCE & NO-FABRICATION RULES:
1. Analyze ONLY the supplied verified HTML signals, webpage text, and public business description below.
2. NEVER invent website problems, missing features, revenue, employee numbers, budgets, or purchase intent.
3. Do NOT assume a problem just from the search keywords. Cite concrete observations from Observed HTML Signals or Extracted Webpage Text.
4. Set "has_verified_evidence" to false if the website failed to load (fetch_status != "ok"), is a generic directory/job board/aggregator, or lacks enough public text/HTML signals to verify real software/web opportunities.
5. Do NOT inflate scores. Only score >= 80 overall if there is clear service fit AND verified website/technology gaps AND genuine business potential.
6. Separate verified facts ("observed_facts") from hypotheses ("ai_hypotheses" prefixed with "Hypothesis:").
7. Return ONLY valid JSON matching the exact schema below.

PROSPECT DATA:
- Company: ${input.company_name}
- Website: ${input.website}
- Location: ${input.country}${input.city ? `, ${input.city}` : ""}
- Industry: ${input.industry}
- Public Summary: ${input.description || "None provided"}
- Public Email: ${input.public_email || "None"}
- Public Phone: ${input.public_phone || "None"}
- Contact Page: ${input.contact_page || "None"}
- Observed HTML Signals: ${JSON.stringify(input.signals)}
- Extracted Webpage Text (truncated): ${input.bodyText.slice(0, 5200)}

REQUIRED JSON SCHEMA:
{
  "business_summary": "Factual summary of what this business does.",
  "industry": "Industry category",
  "target_customers": "Customer segments evident from public copy",
  "has_website": true,
  "has_verified_evidence": true,
  "confidence_level": "high" | "medium" | "low",
  "evidence_summary": "Concrete verified signals from HTML/text justifying why this prospect does or does not need help.",
  "specific_problem": "Single sharpest verified web/UX/automation/software problem observed (or 'Insufficient verified evidence').",
  "recommended_service": "Best matching single service from the AURVON TECH list.",
  "website_quality_indicators": ["Factual indicators: HTTPS, viewport tag, stack, load latency, manual PDF/booking state"],
  "observed_facts": ["Directly observed facts from HTML/signals/text"],
  "ai_hypotheses": ["Hypothesis: plausible opportunity to confirm during discovery"],
  "potential_ux_issues": ["Only UX/mobile/performance issues directly supported by observed signals"],
  "automation_opportunities": ["Specific workflow automation opportunities grounded in their business model"],
  "custom_software_requirements": ["Custom web portal, booking, quoting, dashboard, or SaaS opportunities"],
  "saas_integration_opportunities": ["CRM, scheduling, intake, or billing integration opportunities"],
  "relevant_aurvon_services": ["1-3 items strictly from AURVON TECH services list"],
  "opportunity_summary": "2-sentence summary grounded strictly in observed evidence.",
  "scoring": {
    "service_fit_score": 0-25 integer (fit between this business and Aurvon Tech's 7 services),
    "verified_problems_score": 0-25 integer (score > 10 ONLY when real website/UX/manual/booking/infrastructure gaps are observed in signals/text),
    "growth_potential_score": 0-20 integer (operating business maturity, multi-service footprint, growth indicators),
    "service_need_score": 0-20 integer (likelihood they would benefit from website redesign, custom software, portal, or automation),
    "explanation": "Factual scoring rationale referencing verified evidence without claiming purchase intent"
  }
}`;
}

function finalizeResearchAnalysis(
  rawJson: unknown,
  input: {
    providerUsed: string;
    modelUsed: string;
    company_name: string;
    website: string;
    description: string;
    signals: WebsiteSignals;
    bodyText: string;
    public_email: string | null;
    public_phone: string | null;
    contact_page: string | null;
  }
): AiAnalysisOutput {
  const parsed = aiResearchSchema.parse(rawJson);

  const infoPts = computeInfoCompletenessPoints({
    websiteFetched: input.signals.fetched,
    description: input.description || parsed.business_summary,
    publicEmail: input.public_email,
    publicPhone: input.public_phone,
    contactPage: input.contact_page,
    hasContactForm: input.signals.has_contact_form,
  });

  const siteHasSubstantiveContent = Boolean(
    input.signals.fetched &&
      ((input.signals.text_length ?? 0) >= 80 ||
        input.bodyText.trim().length >= 80 ||
        Boolean(input.signals.title))
  );
  const aiVerifiedFlag = parsed.has_verified_evidence ?? true;
  const hasVerifiedEvidence = siteHasSubstantiveContent && aiVerifiedFlag;

  const confidence: ConfidenceLevel = hasVerifiedEvidence
    ? parsed.confidence_level || (input.signals.fetched && infoPts >= 6 ? "high" : "medium")
    : "low";

  const normalizedScore = evaluateAndClampScore({
    raw: {
      service_fit_score: parsed.scoring.service_fit_score,
      verified_problems_score: parsed.scoring.verified_problems_score,
      growth_potential_score: parsed.scoring.growth_potential_score,
      service_need_score: parsed.scoring.service_need_score,
      info_completeness_score: infoPts,
    },
    explanation: `${parsed.scoring.explanation} Public info completeness scored ${infoPts}/10. ${SCORE_DISCLAIMER}`,
    hasVerifiedEvidence,
    confidenceLevel: confidence,
    insufficientReason: !input.signals.fetched
      ? `Website could not be verified (${input.signals.fetch_status}${
          input.signals.blocked_reason ? `: ${input.signals.blocked_reason}` : ""
        }).`
      : !aiVerifiedFlag
        ? "AI found insufficient verified software/website opportunity evidence."
        : "Website HTML/text content was too sparse to verify opportunity evidence.",
  });

  const recommendedService =
    parsed.recommended_service?.trim() ||
    parsed.relevant_aurvon_services[0] ||
    AURVON_SERVICES[0];

  const evidenceSummary =
    parsed.evidence_summary?.trim() ||
    (parsed.observed_facts.slice(0, 3).join(" ") || parsed.opportunity_summary);

  const specificProblem =
    parsed.specific_problem?.trim() ||
    (parsed.potential_ux_issues[0] ||
      parsed.automation_opportunities[0] ||
      (hasVerifiedEvidence ? parsed.opportunity_summary : "Insufficient verified evidence"));

  const fullMarkdown = [
    `# AI Research Report — ${input.company_name}`,
    `**Provider:** ${input.providerUsed} (${input.modelUsed}) · **Score:** ${normalizedScore.total_score}/100 (${normalizedScore.classification}) · **Verification:** ${normalizedScore.verification_status} (${normalizedScore.confidence_level} confidence)`,
    "",
    "## 1. Business Overview",
    `- **What they do:** ${parsed.business_summary}`,
    `- **Industry:** ${parsed.industry}`,
    `- **Target Customers:** ${parsed.target_customers}`,
    `- **Website Present:** ${parsed.has_website ? "Yes" : "No"}`,
    `- **Recommended Aurvon Service:** ${recommendedService}`,
    `- **Specific Problem Identified:** ${specificProblem}`,
    "",
    "## 2. Evidence Summary",
    evidenceSummary,
    "",
    "## 3. Observed Facts (Verified from Public Signals)",
    ...parsed.observed_facts.map((f) => `- ${f}`),
    "",
    "## 4. Website Quality Indicators",
    ...parsed.website_quality_indicators.map((i) => `- ${i}`),
    "",
    "## 5. AI-Generated Hypotheses (Verify Manually)",
    ...parsed.ai_hypotheses.map((h) => `- ${h}`),
    "",
    "## 6. UX, Software & Automation Opportunities",
    "### Potential UX Areas",
    ...(parsed.potential_ux_issues.length
      ? parsed.potential_ux_issues
      : ["None observed / inspect manually"]
    ).map((x) => `- ${x}`),
    "### Automation Opportunities",
    ...(parsed.automation_opportunities.length
      ? parsed.automation_opportunities
      : ["None identified"]
    ).map((x) => `- ${x}`),
    "### Custom Software Requirements",
    ...(parsed.custom_software_requirements.length
      ? parsed.custom_software_requirements
      : ["None identified"]
    ).map((x) => `- ${x}`),
    "### SaaS Integration Opportunities",
    ...(parsed.saas_integration_opportunities.length
      ? parsed.saas_integration_opportunities
      : ["None identified"]
    ).map((x) => `- ${x}`),
    "",
    "## 7. Recommended Aurvon Tech Services",
    ...parsed.relevant_aurvon_services.map((s) => `- ${s}`),
    "",
    `> *${SCORE_DISCLAIMER}*`,
  ].join("\n");

  return {
    provider_used: input.providerUsed,
    model_used: input.modelUsed,
    analysis_source: input.providerUsed,
    business_summary: parsed.business_summary,
    industry: parsed.industry,
    target_customers: parsed.target_customers,
    has_website: parsed.has_website,
    confidence_level: normalizedScore.confidence_level,
    evidence_summary: evidenceSummary,
    specific_problem: specificProblem,
    recommended_service: recommendedService,
    website_quality_indicators: parsed.website_quality_indicators,
    observed_facts: parsed.observed_facts,
    ai_hypotheses: parsed.ai_hypotheses,
    potential_ux_issues: parsed.potential_ux_issues,
    automation_opportunities: parsed.automation_opportunities,
    custom_software_requirements: parsed.custom_software_requirements,
    saas_integration_opportunities: parsed.saas_integration_opportunities,
    relevant_aurvon_services: parsed.relevant_aurvon_services,
    opportunity_summary: parsed.opportunity_summary,
    full_report_markdown: fullMarkdown,
    raw_response_json: rawJson as Record<string, unknown>,
    score: normalizedScore,
  };
}

/**
 * Low-cost initial prospect screening via configured screening model (fallback-safe).
 */
export async function screenProspectWithAi(input: {
  repo: DatabaseRepository;
  organizationId: string;
  company_name: string;
  website: string;
  country: string;
  industry: string;
  description: string;
  signals: WebsiteSignals;
  bodyText: string;
  preferredProvider?: string;
}): Promise<ScreeningOutput> {
  const prompt = `Screen this B2B prospect quickly for AURVON TECH (web development, custom software, SaaS apps, UI/UX, workflow automation, CRM/dashboards).
Return ONLY JSON:
{
  "relevant_b2b_business": true/false (false if directory, job board, government agency, news article, or non-commercial blog),
  "needs_aurvon_services_likely": true/false (true if business operates a real site that could benefit from web/UX/booking/automation/software services),
  "estimated_potential": "high" | "medium" | "low",
  "quick_fit_reason": "1 concise factual sentence"
}

Company: ${input.company_name} (${input.website})
Country / Industry: ${input.country} / ${input.industry}
Summary: ${input.description.slice(0, 400)}
Signals: fetched=${input.signals.fetched}, https=${input.signals.https}, viewport=${input.signals.has_viewport_meta}, booking_or_portal=${input.signals.has_booking_or_portal_signal}, manual_cues=${input.signals.has_manual_process_signal}
Text Sample: ${input.bodyText.slice(0, 1200)}`;

  const { response } = await executeAiWithFallback({
    repo: input.repo,
    organizationId: input.organizationId,
    prompt,
    operation: "screening",
    mode: "screening",
    preferredProvider: input.preferredProvider,
    temperature: 0.1,
    maxOutputTokens: 256,
    jsonMode: true,
  });

  const rawJson = extractJsonFromText(response.text);
  const parsed = screeningSchema.parse(rawJson);
  return {
    ...parsed,
    provider_used: response.provider,
    model_used: response.model,
  };
}

/**
 * Deep evidence-based prospect research & scoring through the universal AI orchestrator.
 */
export async function analyzeProspectWithAi(input: {
  repo: DatabaseRepository;
  organizationId: string;
  preferredProvider?: string;
  preferredModel?: string;
  company_name: string;
  website: string;
  country: string;
  city?: string;
  industry: string;
  description: string;
  signals: WebsiteSignals;
  bodyText: string;
  public_email: string | null;
  public_phone: string | null;
  contact_page: string | null;
}): Promise<AiAnalysisOutput> {
  const prompt = buildResearchPrompt(input);
  const { response } = await executeAiWithFallback({
    repo: input.repo,
    organizationId: input.organizationId,
    prompt,
    operation: "deep_research",
    mode: "deep",
    preferredProvider: input.preferredProvider,
    preferredModel: input.preferredModel,
    temperature: 0.2,
    jsonMode: true,
  });

  const rawJson = extractJsonFromText(response.text);
  return finalizeResearchAnalysis(rawJson, {
    providerUsed: response.provider,
    modelUsed: response.model,
    company_name: input.company_name,
    website: input.website,
    description: input.description,
    signals: input.signals,
    bodyText: input.bodyText,
    public_email: input.public_email,
    public_phone: input.public_phone,
    contact_page: input.contact_page,
  });
}

/**
 * Legacy direct-key Gemini research helper preserved for direct calls/tests.
 */
export async function analyzeProspectWithGemini(input: {
  apiKey: string;
  model: string;
  company_name: string;
  website: string;
  country: string;
  city?: string;
  industry: string;
  description: string;
  signals: WebsiteSignals;
  bodyText: string;
  public_email: string | null;
  public_phone: string | null;
  contact_page: string | null;
}): Promise<AiAnalysisOutput> {
  const prompt = buildResearchPrompt(input);
  const effectiveModel = normalizeGeminiModel(input.model);
  const adapter = getAiProviderAdapter("gemini");
  const response = await adapter.generate({
    prompt,
    model: effectiveModel,
    apiKey: input.apiKey,
    temperature: 0.2,
    jsonMode: true,
  });
  const rawJson = extractJsonFromText(response.text);
  return finalizeResearchAnalysis(rawJson, {
    providerUsed: "gemini",
    modelUsed: response.model,
    company_name: input.company_name,
    website: input.website,
    description: input.description,
    signals: input.signals,
    bodyText: input.bodyText,
    public_email: input.public_email,
    public_phone: input.public_phone,
    contact_page: input.contact_page,
  });
}

function buildEmailPrompt(input: {
  lead: Lead;
  research?: LeadResearch | null;
  style: EmailStyle;
  stepNumber: number;
  senderName: string;
  focusService?: string;
  templateHint?: string;
}): string {
  const styleInstructions: Record<EmailStyle, string> = {
    professional: "Executive, measured, respectful B2B tone. Clear business value.",
    friendly: "Warm, approachable, conversational yet professional.",
    short_direct: "Under 110 words. Crisp, direct, zero fluff.",
    consultative: "Insight-led, advisory tone framing a helpful technical perspective.",
  };

  const observedFacts =
    input.research?.observed_facts?.slice(0, 4).join(" | ") ||
    input.lead.evidence_summary ||
    input.lead.description;
  const relevantServices =
    input.focusService ||
    input.lead.recommended_service ||
    input.research?.relevant_aurvon_services?.slice(0, 2).join(", ") ||
    "Website Development and Redesign & Business Workflow Automation";

  return `Write a personalized B2B outreach email from ${input.senderName} at AURVON TECH (Website: https://aurvontech.online).

STRICT TRUTHFULNESS RULES:
- Use ONLY the verified prospect facts supplied below.
- NEVER fabricate prior meetings, referrals, previous emails (unless step_number > 1), case study metrics, or unverified problems.
- Do not use deceptive "Re:" subjects on step 1.
- Structure:
  1. Personalized introduction
  2. Problem/opportunity observation grounded in supplied facts
  3. Relevant service proposal (${relevantServices})
  4. Soft, low-pressure call to action
  5. Exact signature:
AURVON TECH
Website: https://aurvontech.online

Style: ${input.style} (${styleInstructions[input.style]})
Sequence step: ${input.stepNumber} (${input.stepNumber === 1 ? "Initial outreach" : `Follow-up #${input.stepNumber - 1}`})
${input.templateHint ? `Template guidance:\n${input.templateHint}` : ""}

PROSPECT FACTS:
- Company: ${input.lead.company_name}
- Website: ${input.lead.website}
- Country: ${input.lead.country}
- Industry: ${input.lead.industry}
- Business Description: ${input.lead.description}
- Specific Observed Issue: ${input.lead.specific_problem || "None specified"}
- Observed Website Characteristics: ${observedFacts}
- AI-Identified Opportunity: ${input.lead.opportunity_summary}

Return ONLY valid JSON: {"subject": "...", "body": "..."}`;
}

export async function generateEmailWithAi(input: {
  repo: DatabaseRepository;
  organizationId: string;
  lead: Lead;
  research?: LeadResearch | null;
  style: EmailStyle;
  stepNumber: number;
  senderName: string;
  focusService?: string;
  templateHint?: string;
  preferredProvider?: string;
}): Promise<{ subject: string; body: string; provider_used: string; model_used: string }> {
  const prompt = buildEmailPrompt(input);
  const { response } = await executeAiWithFallback({
    repo: input.repo,
    organizationId: input.organizationId,
    prompt,
    operation: "email_draft",
    mode: "deep",
    preferredProvider: input.preferredProvider,
    temperature: 0.4,
    jsonMode: true,
  });
  const parsed = aiEmailSchema.parse(extractJsonFromText(response.text));
  let body = parsed.body.trim();
  if (!body.includes("https://aurvontech.online")) {
    body += "\n\nAURVON TECH\nWebsite: https://aurvontech.online";
  }
  return {
    subject: parsed.subject.trim(),
    body,
    provider_used: response.provider,
    model_used: response.model,
  };
}

export async function generateEmailWithGemini(input: {
  apiKey: string;
  model: string;
  lead: Lead;
  research?: LeadResearch | null;
  style: EmailStyle;
  stepNumber: number;
  senderName: string;
  focusService?: string;
  templateHint?: string;
}): Promise<{ subject: string; body: string }> {
  const prompt = buildEmailPrompt(input);
  const adapter = getAiProviderAdapter("gemini");
  const response = await adapter.generate({
    prompt,
    model: normalizeGeminiModel(input.model),
    apiKey: input.apiKey,
    temperature: 0.4,
    jsonMode: true,
  });
  const parsed = aiEmailSchema.parse(extractJsonFromText(response.text));
  let body = parsed.body.trim();
  if (!body.includes("https://aurvontech.online")) {
    body += "\n\nAURVON TECH\nWebsite: https://aurvontech.online";
  }
  return { subject: parsed.subject.trim(), body };
}

export function renderTemplateDraft(input: {
  subjectTemplate: string;
  bodyTemplate: string;
  lead: Lead;
  research?: LeadResearch | null;
  senderName: string;
}): { subject: string; body: string } {
  const observedFact =
    input.research?.observed_facts?.[0] ||
    (input.lead.website_signals_json?.fetched
      ? `I reviewed ${input.lead.website} and noted your public presence in ${input.lead.industry}.`
      : `I noted your business profile in ${input.lead.industry}.`);
  const aurvonService =
    input.lead.recommended_service ||
    input.research?.relevant_aurvon_services?.[0] ||
    "custom web development and workflow automation";
  const opportunityFocus = input.lead.opportunity_summary || "streamlining digital operations";

  const replaceVars = (tpl: string) =>
    tpl
      .replace(/\{\{company_name\}\}/g, input.lead.company_name)
      .replace(/\{\{website\}\}/g, input.lead.website)
      .replace(/\{\{country\}\}/g, input.lead.country)
      .replace(/\{\{industry\}\}/g, input.lead.industry)
      .replace(/\{\{observed_fact\}\}/g, observedFact)
      .replace(/\{\{aurvon_service\}\}/g, aurvonService)
      .replace(/\{\{opportunity_focus\}\}/g, opportunityFocus)
      .replace(/\{\{sender_name\}\}/g, input.senderName || "Aurvon Tech Team");

  return {
    subject: replaceVars(input.subjectTemplate),
    body: replaceVars(input.bodyTemplate),
  };
}
