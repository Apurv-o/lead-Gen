import { NextResponse } from "next/server";
import { evaluateAndClampScore, SCORE_DISCLAIMER } from "@/lib/ai/scoring";
import { requireApiSession } from "@/lib/auth";
import { QUALIFIED_MINIMUM_SCORE } from "@/lib/constants";
import { getRepository } from "@/lib/db";
import { manualScoreOverrideSchema } from "@/lib/validation";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;

    const body = await req.json();
    const parsed = manualScoreOverrideSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid score adjustment payload." },
        { status: 400 }
      );
    }

    const repo = getRepository();
    const lead = await repo.getLeadById(auth.user.organizationId, id);
    if (!lead) {
      return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
    }

    const previousScore = lead.lead_score;
    const normalized = evaluateAndClampScore({
      raw: parsed.data,
      explanation: `Manual override by ${auth.user.profileEmail}: ${parsed.data.override_reason}. ${SCORE_DISCLAIMER}`,
      hasVerifiedEvidence: true,
      confidenceLevel: lead.confidence_level || "medium",
    });

    const scoreRecord = await repo.createLeadScore({
      organization_id: auth.user.organizationId,
      lead_id: id,
      total_score: normalized.total_score,
      classification: normalized.classification,
      industry_relevance_score: normalized.service_fit_score,
      technology_opportunity_score: normalized.verified_problems_score,
      software_requirement_score: normalized.service_need_score,
      growth_signals_score: normalized.growth_potential_score,
      contact_availability_score: normalized.info_completeness_score,
      service_fit_score: normalized.service_fit_score,
      verified_problems_score: normalized.verified_problems_score,
      growth_potential_score: normalized.growth_potential_score,
      service_need_score: normalized.service_need_score,
      info_completeness_score: normalized.info_completeness_score,
      confidence_level: normalized.confidence_level,
      ai_provider: "manual_override",
      ai_model: "manual",
      is_verified_evidence: true,
      explanation: normalized.explanation,
      score_source: "manual_override",
      is_manual_override: true,
      override_reason: parsed.data.override_reason,
      adjusted_by: auth.user.profileId,
    });

    await repo.updateLead(auth.user.organizationId, id, {
      lead_score: normalized.total_score,
      score_tier: normalized.score_tier,
      verification_status: normalized.total_score >= QUALIFIED_MINIMUM_SCORE ? "verified" : normalized.verification_status,
      score_breakdown_json: {
        service_fit_score: normalized.service_fit_score,
        verified_problems_score: normalized.verified_problems_score,
        growth_potential_score: normalized.growth_potential_score,
        service_need_score: normalized.service_need_score,
        info_completeness_score: normalized.info_completeness_score,
      },
      rejection_reason: normalized.rejection_reason,
    });

    await repo.createActivityLog({
      organization_id: auth.user.organizationId,
      lead_id: id,
      actor_type: "user",
      actor_id: auth.user.profileId,
      action: "lead_score_manual_override",
      entity_type: "lead_score",
      entity_id: scoreRecord.id,
      details_json: {
        previous_score: previousScore,
        new_score: normalized.total_score,
        classification: normalized.classification,
        reason: parsed.data.override_reason,
      },
    });

    const updatedLead = await repo.getLeadById(auth.user.organizationId, id);
    return NextResponse.json({ lead: updatedLead, scoreRecord });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update score." },
      { status: 500 }
    );
  }
}
