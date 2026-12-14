import { QUALIFIED_MINIMUM_SCORE, TARGET_INDUSTRIES } from "../constants";
import { scoreToClassification, scoreToTier } from "../format";
import type {
  ConfidenceLevel,
  Lead,
  ScoreBreakdown,
  ScoreClassification,
  ScoreTier,
  VerificationStatus,
  WebsiteSignals,
} from "../types";

export interface NormalizedScoreResult extends ScoreBreakdown {
  total_score: number;
  classification: ScoreClassification;
  score_tier: ScoreTier;
  verification_status: VerificationStatus;
  confidence_level: ConfidenceLevel;
  rejection_reason: string;
  explanation: string;
}

export const SCORE_DISCLAIMER =
  "A lead score is an evidence-based prioritization signal grounded in verified public business signals, not proof of purchase intent.";

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function computeInfoCompletenessPoints(input: {
  websiteFetched: boolean;
  description?: string | null;
  publicEmail?: string | null;
  publicPhone?: string | null;
  contactPage?: string | null;
  hasContactForm?: boolean;
}): number {
  let pts = 0;
  if (input.websiteFetched) pts += 3;
  if (input.description && input.description.trim().length >= 50) pts += 2;
  if (input.publicEmail) pts += 3;
  if (input.contactPage || input.hasContactForm) pts += 1;
  if (input.publicPhone) pts += 1;
  return clamp(pts, 0, 10);
}

/**
 * Strict evidence-based clamping and qualification gate:
 * - Service fit: 0-25
 * - Verified website/tech problems: 0-25
 * - Business growth & potential: 0-20
 * - Likelihood of needing Aurvon services: 0-20
 * - Quality & completeness of public business info: 0-10
 *
 * If evidence is insufficient (website unreachable or very thin public evidence),
 * the lead is marked 'unverified', capped strictly below 80, and NOT qualified.
 */
export function evaluateAndClampScore(input: {
  raw: Partial<ScoreBreakdown>;
  explanation: string;
  hasVerifiedEvidence: boolean;
  confidenceLevel: ConfidenceLevel;
  insufficientReason?: string;
}): NormalizedScoreResult {
  const service_fit_score = clamp(input.raw.service_fit_score ?? 0, 0, 25);
  let verified_problems_score = clamp(input.raw.verified_problems_score ?? 0, 0, 25);
  const growth_potential_score = clamp(input.raw.growth_potential_score ?? 0, 0, 20);
  let service_need_score = clamp(input.raw.service_need_score ?? 0, 0, 20);
  const info_completeness_score = clamp(input.raw.info_completeness_score ?? 0, 0, 10);

  let verification_status: VerificationStatus = input.hasVerifiedEvidence ? "verified" : "unverified";
  let confidence_level: ConfidenceLevel = input.hasVerifiedEvidence ? input.confidenceLevel : "low";
  let rejection_reason = "";

  // Never manufacture problems or inflate scores when evidence is missing
  if (!input.hasVerifiedEvidence) {
    verified_problems_score = Math.min(verified_problems_score, 6);
    service_need_score = Math.min(service_need_score, 8);
    rejection_reason =
      input.insufficientReason ||
      "Insufficient verified website or public business evidence to qualify.";
  }

  let total_score =
    service_fit_score +
    verified_problems_score +
    growth_potential_score +
    service_need_score +
    info_completeness_score;

  // Hard cap: unverified leads cannot qualify at 80+
  if (!input.hasVerifiedEvidence && total_score >= QUALIFIED_MINIMUM_SCORE) {
    total_score = 59;
  }

  if (verification_status === "verified" && total_score < QUALIFIED_MINIMUM_SCORE) {
    if (total_score < 60) {
      verification_status = "rejected";
      rejection_reason =
        rejection_reason ||
        `Scored ${total_score}/100 (below 60 Unqualified threshold) based on verified evidence.`;
    } else {
      rejection_reason =
        rejection_reason ||
        `Scored ${total_score}/100 (Potential 60-79; below strict ${QUALIFIED_MINIMUM_SCORE}+ qualification threshold).`;
    }
  }

  return {
    service_fit_score,
    verified_problems_score,
    growth_potential_score,
    service_need_score,
    info_completeness_score,
    total_score,
    classification: scoreToClassification(total_score),
    score_tier: scoreToTier(total_score),
    verification_status,
    confidence_level,
    rejection_reason,
    explanation: input.explanation.trim(),
  };
}

/**
 * Deterministic evidence-only baseline when no AI provider is enabled or reachable.
 * Never inflates scores to 80+ without verified multi-factor evidence.
 */
export function computeDeterministicBaselineScore(input: {
  industry: string;
  description: string;
  publicEmail?: string | null;
  publicPhone?: string | null;
  contactPage?: string | null;
  signals: WebsiteSignals;
}): NormalizedScoreResult {
  const hasVerifiedEvidence = Boolean(
    input.signals.fetched && (input.signals.text_length ?? 0) >= 180
  );

  const isTargetIndustry = TARGET_INDUSTRIES.some(
    (t) => t.toLowerCase() === input.industry.toLowerCase()
  );
  const serviceFit = isTargetIndustry ? 18 : 11;

  let problemsPts = 0;
  let needPts = 6;
  const reasons: string[] = [];

  if (!input.signals.fetched) {
    reasons.push(`Website unreachable or restricted (${input.signals.fetch_status})`);
  } else {
    if (input.signals.https === false) {
      problemsPts += 7;
      needPts += 4;
      reasons.push("Site served over insecure HTTP instead of HTTPS");
    }
    if (input.signals.has_viewport_meta === false) {
      problemsPts += 6;
      needPts += 3;
      reasons.push("Missing responsive mobile viewport meta tag");
    }
    if ((input.signals.legacy_html_indicators || []).length > 0) {
      problemsPts += 5;
      needPts += 3;
      reasons.push(`Legacy indicators: ${(input.signals.legacy_html_indicators || []).join(", ")}`);
    }
    if ((input.signals.response_time_ms || 0) > 2500) {
      problemsPts += 4;
      reasons.push(`Slow initial HTML response (${input.signals.response_time_ms}ms)`);
    }
    if (!input.signals.has_booking_or_portal_signal) {
      problemsPts += 3;
      needPts += 3;
      reasons.push("No online booking or client portal detected on homepage");
    }
    if (input.signals.has_manual_process_signal) {
      problemsPts += 4;
      needPts += 4;
      reasons.push("Manual intake cues observed (PDF/print/fax/call-only workflow)");
    }
  }

  const growthPts = input.description && input.description.length > 100 ? 11 : 6;
  const infoPts = computeInfoCompletenessPoints({
    websiteFetched: input.signals.fetched,
    description: input.description,
    publicEmail: input.publicEmail,
    publicPhone: input.publicPhone,
    contactPage: input.contactPage,
    hasContactForm: input.signals.has_contact_form,
  });

  const explanation = [
    "Deterministic baseline from observed public signals (AI deep analysis not run).",
    ...reasons,
    SCORE_DISCLAIMER,
  ].join(" ");

  return evaluateAndClampScore({
    raw: {
      service_fit_score: serviceFit,
      verified_problems_score: problemsPts,
      growth_potential_score: growthPts,
      service_need_score: needPts,
      info_completeness_score: infoPts,
    },
    explanation,
    hasVerifiedEvidence,
    confidenceLevel: hasVerifiedEvidence ? "medium" : "low",
    insufficientReason: hasVerifiedEvidence
      ? undefined
      : `Website fetch status: ${input.signals.fetch_status} (${input.signals.blocked_reason || "insufficient verified text"})`,
  });
}

export function formatScoreReportLine(lead: Pick<Lead, "lead_score">): string {
  return `${lead.lead_score}/100 (${scoreToClassification(lead.lead_score)})`;
}
