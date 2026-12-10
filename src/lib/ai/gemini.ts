import { z } from "zod";
import { AURVON_SERVICES, normalizeGeminiModel } from "../constants";
import type { EmailStyle, Lead, LeadResearch, WebsiteSignals } from "../types";
import {
  clampScoreComponents,
  computeContactAvailabilityPoints,
  SCORE_DISCLAIMER,
  type NormalizedScoreResult,
} from "./scoring";

const geminiResearchSchema = z.object({
  business_summary: z.string().min(1),
  industry: z.string().min(1),
  target_customers: z.string().min(1),
  has_website: z.boolean(),
  website_quality_indicators: z.array(z.string()).default([]),
  observed_facts: z.array(z.string()).default([]),
  ai_hypotheses: z.array(z.string()).default([]),
  potential_ux_issues: z.array(z.string()).default([]),
  automation_opportunities: z.array(z.string()).default([]),
  custom_software_requirements: z.array(z.string()).default([]),
  saas_integration_opportunities: z.array(z.string()).default([]),
  relevant_aurvon_services: z.array(z.string()).default([]),
  opportunity_summary: z.string().min(1),
  scoring: z.object({
    industry_relevance_score: z.number().min(0).max(25),
    technology_opportunity_score: z.number().min(0).max(25),
    software_requirement_score: z.number().min(0).max(20),
    growth_signals_score: z.number().min(0).max(15),
    explanation: z.string().min(1),
  }),
});

const geminiEmailSchema = z.object({
  subject: z.string().min(2).max(200),
  body: z.string().min(20).max(5000),
});

export interface AiAnalysisOutput {
  model_used: string;
  analysis_source: "gemini";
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
  opportunity_summary: string;
  full_report_markdown: string;
  raw_response_json: Record<string, unknown>;
  score: NormalizedScoreResult;
}

async function callGeminiJson(
  apiKey: string,
  model: string,
  prompt: string,
  temperature = 0.2
): Promise<unknown> {
  const effectiveModel = normalizeGeminiModel(model);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(effectiveModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature,
        responseMimeType: "application/json",
      },
    }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error(`Gemini API key was rejected (HTTP ${res.status}) for model "${effectiveModel}". Verify GEMINI_API_KEY.`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Gemini request failed (HTTP ${res.status}) for model "${effectiveModel}": ${text.slice(0, 220)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) {
    throw new Error("Gemini returned an empty response.");
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Gemini returned non-JSON output.");
  }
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
    observedFacts.push(`Website responded with HTTP ${input.signals.http_status || 200} at ${input.signals.final_url || input.website}.`);
    observedFacts.push(input.signals.https ? "HTTPS protocol active." : "Observed non-HTTPS connection.");
    observedFacts.push(
      input.signals.has_viewport_meta
        ? "Responsive viewport meta tag present in HTML."
        : "No viewport meta tag detected in homepage HTML."
    );
    if ((input.signals.detected_cms_or_stack || []).length > 0) {
      observedFacts.push(`Detected front-end/CMS markers: ${(input.signals.detected_cms_or_stack || []).join(", ")}.`);
    }
    observedFacts.push(
      input.signals.has_contact_form
        ? "HTML form detected on homepage."
        : "No HTML form observed on homepage."
    );
    if (input.public_email) observedFacts.push(`Public email listed: ${input.public_email}.`);
    if (input.contact_page) observedFacts.push(`Contact page link detected: ${input.contact_page}.`);

    qualityIndicators.push(input.signals.https ? "HTTPS enabled" : "Missing HTTPS");
    qualityIndicators.push(input.signals.has_viewport_meta ? "Viewport meta configured" : "Missing viewport meta tag");
  } else {
    observedFacts.push(
      `Website fetch status: ${input.signals.fetch_status}${input.signals.blocked_reason ? ` (${input.signals.blocked_reason})` : ""}.`
    );
    qualityIndicators.push(`Website check status: ${input.signals.fetch_status}`);
  }

  const markdown = [
    `# Observation Summary: ${input.company_name}`,
    `> **Note:** Gemini AI analysis has not been run yet (configure \`GEMINI_API_KEY\` to generate AI opportunity analysis).`,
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
    business_summary: input.description || `${input.company_name} operating in ${input.industry} (${input.country}).`,
    industry: input.industry,
    target_customers: "Requires AI analysis or manual review.",
    has_website: input.signals.fetched || Boolean(input.website),
    website_quality_indicators: qualityIndicators,
    observed_facts: observedFacts,
    ai_hypotheses: ["Configure GEMINI_API_KEY and click Run AI Research to generate structured hypotheses."],
    potential_ux_issues: [],
    automation_opportunities: [],
    custom_software_requirements: [],
    saas_integration_opportunities: [],
    relevant_aurvon_services: [],
    full_report_markdown: markdown,
    raw_response_json: { signals: input.signals },
  };
}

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
  const prompt = `You are a senior B2B technology and sales intelligence analyst for AURVON TECH (https://aurvontech.online).
Aurvon Tech's services: ${AURVON_SERVICES.join(", ")}.

CRITICAL GROUNDING RULES:
1. Analyze ONLY the supplied public facts, HTML metadata signals, and extracted webpage text below.
2. NEVER invent website problems, revenue figures, employee counts, budgets, existing tech stacks not seen in signals/text, or purchase intent.
3. Explicitly separate directly observed facts ("observed_facts") from AI-generated hypotheses ("ai_hypotheses" — prefix hypotheses with "Hypothesis:" or phrase as possibilities to verify manually).
4. If the website could not be fetched (fetch_status != "ok"), state that clearly in observed_facts and keep UX/software ideas conservative.
5. Return ONLY valid JSON matching the exact schema below.

PROSPECT INPUT:
- Company: ${input.company_name}
- Website: ${input.website}
- Country / City: ${input.country}${input.city ? `, ${input.city}` : ""}
- Industry: ${input.industry}
- Search Description: ${input.description || "None provided"}
- Public Email Found: ${input.public_email || "None"}
- Public Phone Found: ${input.public_phone || "None"}
- Contact Page: ${input.contact_page || "None"}
- Observed HTML Signals: ${JSON.stringify(input.signals)}
- Extracted Webpage Text (truncated): ${input.bodyText.slice(0, 4800)}

REQUIRED JSON SCHEMA:
{
  "business_summary": "Concise factual description of what the business does.",
  "industry": "Best matching industry category",
  "target_customers": "Who their customers appear to be based on public copy",
  "has_website": true,
  "website_quality_indicators": ["Factual indicators like HTTPS, viewport tag, title/meta completeness, stack markers"],
  "observed_facts": ["Strictly factual observations from the HTML/signals/text"],
  "ai_hypotheses": ["Hypothesis: plausible improvement areas to verify manually"],
  "potential_ux_issues": ["Only issues supported by observed signals or clearly framed as areas to inspect"],
  "automation_opportunities": ["Specific workflow automation possibilities fitting their business model"],
  "custom_software_requirements": ["Custom web portal, booking, quoting, or internal tool opportunities"],
  "saas_integration_opportunities": ["CRM, scheduling, billing, or SaaS integration opportunities"],
  "relevant_aurvon_services": ["Choose only from: ${AURVON_SERVICES.join(", ")}"],
  "opportunity_summary": "2-sentence summary of the most relevant value Aurvon Tech could explore with them",
  "scoring": {
    "industry_relevance_score": 0-25 integer (fit for Aurvon Tech services),
    "technology_opportunity_score": 0-25 integer (web/UX/modernization potential observed),
    "software_requirement_score": 0-20 integer (custom app/automation/SaaS potential),
    "growth_signals_score": 0-15 integer (multi-service, active offerings, market presence),
    "explanation": "Concise breakdown explaining each sub-score factually without claiming purchase intent"
  }
}`;

  const effectiveModel = normalizeGeminiModel(input.model);
  const rawJson = await callGeminiJson(input.apiKey, effectiveModel, prompt, 0.2);
  const parsed = geminiResearchSchema.parse(rawJson);

  const contactPts = computeContactAvailabilityPoints({
    publicEmail: input.public_email,
    publicPhone: input.public_phone,
    contactPage: input.contact_page,
    hasContactForm: input.signals.has_contact_form,
  });

  const normalizedScore = clampScoreComponents(
    {
      industry_relevance_score: parsed.scoring.industry_relevance_score,
      technology_opportunity_score: parsed.scoring.technology_opportunity_score,
      software_requirement_score: parsed.scoring.software_requirement_score,
      growth_signals_score: parsed.scoring.growth_signals_score,
      contact_availability_score: contactPts,
    },
    `${parsed.scoring.explanation} Contact availability scored ${contactPts}/15 from observed public channels. ${SCORE_DISCLAIMER}`
  );

  const fullMarkdown = [
    `# AI Research Report — ${input.company_name}`,
    `**Model:** ${effectiveModel} · **Score:** ${normalizedScore.total_score}/100 (${normalizedScore.classification})`,
    "",
    "## 1. Business Overview",
    `- **What they do:** ${parsed.business_summary}`,
    `- **Industry:** ${parsed.industry}`,
    `- **Target Customers:** ${parsed.target_customers}`,
    `- **Website Present:** ${parsed.has_website ? "Yes" : "No"}`,
    "",
    "## 2. Observed Facts (Verified from Public Signals)",
    ...parsed.observed_facts.map((f) => `- ${f}`),
    "",
    "## 3. Website Quality Indicators",
    ...parsed.website_quality_indicators.map((i) => `- ${i}`),
    "",
    "## 4. AI-Generated Hypotheses (Verify Manually)",
    ...parsed.ai_hypotheses.map((h) => `- ${h}`),
    "",
    "## 5. UX, Software & Automation Opportunities",
    "### Potential UX Areas",
    ...(parsed.potential_ux_issues.length ? parsed.potential_ux_issues : ["None observed / inspect manually"]).map((x) => `- ${x}`),
    "### Automation Opportunities",
    ...(parsed.automation_opportunities.length ? parsed.automation_opportunities : ["None identified"]).map((x) => `- ${x}`),
    "### Custom Software Requirements",
    ...(parsed.custom_software_requirements.length ? parsed.custom_software_requirements : ["None identified"]).map((x) => `- ${x}`),
    "### SaaS Integration Opportunities",
    ...(parsed.saas_integration_opportunities.length ? parsed.saas_integration_opportunities : ["None identified"]).map((x) => `- ${x}`),
    "",
    "## 6. Recommended Aurvon Tech Services",
    ...parsed.relevant_aurvon_services.map((s) => `- ${s}`),
    "",
    `> *${SCORE_DISCLAIMER}*`,
  ].join("\n");

  return {
    model_used: effectiveModel,
    analysis_source: "gemini",
    business_summary: parsed.business_summary,
    industry: parsed.industry,
    target_customers: parsed.target_customers,
    has_website: parsed.has_website,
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
  const styleInstructions: Record<EmailStyle, string> = {
    professional: "Executive, measured, respectful B2B tone. Clear business value.",
    friendly: "Warm, approachable, conversational yet professional.",
    short_direct: "Under 110 words. Crisp, direct, zero fluff.",
    consultative: "Insight-led, advisory tone framing a helpful technical perspective.",
  };

  const observedFacts = input.research?.observed_facts?.slice(0, 4).join(" | ") || input.lead.description;
  const relevantServices =
    input.focusService ||
    input.research?.relevant_aurvon_services?.slice(0, 2).join(", ") ||
    "Website Development & Business Automation";

  const prompt = `Write a personalized B2B outreach email from ${input.senderName} at AURVON TECH (Website: https://aurvontech.online).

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
- Observed Website Characteristics: ${observedFacts}
- AI-Identified Opportunity: ${input.lead.opportunity_summary}

Return ONLY valid JSON: {"subject": "...", "body": "..."}`;

  const raw = await callGeminiJson(input.apiKey, normalizeGeminiModel(input.model), prompt, 0.4);
  const parsed = geminiEmailSchema.parse(raw);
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
    input.research?.relevant_aurvon_services?.[0] || "custom web development and workflow automation";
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
