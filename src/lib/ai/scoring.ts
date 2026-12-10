import { TARGET_INDUSTRIES } from "../constants";
import { scoreToClassification, scoreToTier } from "../crypto";
import type { Lead, ScoreClassification, ScoreTier, WebsiteSignals } from "../types";

export interface ScoreComponents {
  industry_relevance_score: number; // 0 - 25
  technology_opportunity_score: number; // 0 - 25
  software_requirement_score: number; // 0 - 20
  growth_signals_score: number; // 0 - 15
  contact_availability_score: number; // 0 - 15
}

export interface NormalizedScoreResult extends ScoreComponents {
  total_score: number;
  classification: ScoreClassification;
  score_tier: ScoreTier;
  explanation: string;
}

export const SCORE_DISCLAIMER =
  "A lead score is a prioritization signal based on public fit indicators, not proof of purchase intent.";

export function clampScoreComponents(raw: Partial<ScoreComponents>, explanation: string): NormalizedScoreResult {
  const industry_relevance_score = clamp(raw.industry_relevance_score ?? 0, 0, 25);
  const technology_opportunity_score = clamp(raw.technology_opportunity_score ?? 0, 0, 25);
  const software_requirement_score = clamp(raw.software_requirement_score ?? 0, 0, 20);
  const growth_signals_score = clamp(raw.growth_signals_score ?? 0, 0, 15);
  const contact_availability_score = clamp(raw.contact_availability_score ?? 0, 0, 15);

  const total_score =
    industry_relevance_score +
    technology_opportunity_score +
    software_requirement_score +
    growth_signals_score +
    contact_availability_score;

  return {
    industry_relevance_score,
    technology_opportunity_score,
    software_requirement_score,
    growth_signals_score,
    contact_availability_score,
    total_score,
    classification: scoreToClassification(total_score),
    score_tier: scoreToTier(total_score),
    explanation: explanation.trim(),
  };
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function computeContactAvailabilityPoints(input: {
  publicEmail?: string | null;
  publicPhone?: string | null;
  contactPage?: string | null;
  hasContactForm?: boolean;
}): number {
  let pts = 0;
  if (input.publicEmail) pts += 8;
  if (input.contactPage) pts += 4;
  if (input.publicPhone) pts += 2;
  if (input.hasContactForm) pts += 1;
  return clamp(pts, 0, 15);
}

/**
 * Computes a transparent heuristic baseline purely from observed website signals and metadata
 * when Gemini AI is not configured or hasn't run yet. Clearly tagged score_source='heuristic_baseline'.
 */
export function computeDeterministicBaselineScore(input: {
  industry: string;
  description: string;
  publicEmail?: string | null;
  publicPhone?: string | null;
  contactPage?: string | null;
  signals: WebsiteSignals;
}): NormalizedScoreResult {
  const isTargetIndustry = TARGET_INDUSTRIES.some(
    (t) => t.toLowerCase() === input.industry.toLowerCase()
  );
  const industryPts = isTargetIndustry ? 18 : 11;

  let techPts = 8;
  const reasons: string[] = [];
  if (!input.signals.fetched) {
    techPts = 10;
    reasons.push(`Website fetch status: ${input.signals.fetch_status} (requires manual verification)`);
  } else {
    if (input.signals.https === false) {
      techPts += 6;
      reasons.push("Website observed over HTTP instead of HTTPS");
    }
    if (input.signals.has_viewport_meta === false) {
      techPts += 5;
      reasons.push("No viewport meta tag detected in homepage HTML");
    }
    if ((input.signals.detected_cms_or_stack || []).some((s) => /wordpress|wix|jquery|bootstrap/i.test(s))) {
      techPts += 4;
      reasons.push(`Detected stack: ${(input.signals.detected_cms_or_stack || []).join(", ")}`);
    }
  }

  let softwarePts = 8;
  if (input.signals.fetched && !input.signals.has_booking_or_portal_signal) {
    softwarePts += 5;
    reasons.push("No public booking or client portal link detected on homepage");
  }
  if (input.signals.fetched && !input.signals.has_contact_form) {
    softwarePts += 2;
    reasons.push("No HTML contact form observed on homepage");
  }

  const growthPts = input.description && input.description.length > 80 ? 8 : 5;
  const contactPts = computeContactAvailabilityPoints({
    publicEmail: input.publicEmail,
    publicPhone: input.publicPhone,
    contactPage: input.contactPage,
    hasContactForm: input.signals.has_contact_form,
  });

  const explanation = [
    "Deterministic baseline from observed public signals (Gemini AI analysis not yet run).",
    ...reasons,
    SCORE_DISCLAIMER,
  ].join(" ");

  return clampScoreComponents(
    {
      industry_relevance_score: industryPts,
      technology_opportunity_score: techPts,
      software_requirement_score: softwarePts,
      growth_signals_score: growthPts,
      contact_availability_score: contactPts,
    },
    explanation
  );
}

export function formatScoreReportLine(lead: Pick<Lead, "lead_score">): string {
  return `${lead.lead_score}/100 (${scoreToClassification(lead.lead_score)})`;
}
