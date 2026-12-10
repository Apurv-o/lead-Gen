import { NextResponse } from "next/server";
import { clampScoreComponents, SCORE_DISCLAIMER } from "@/lib/ai/scoring";
import { requireApiSession } from "@/lib/auth";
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
    const normalized = clampScoreComponents(
      parsed.data,
      `Manual override by ${auth.user.profileEmail}: ${parsed.data.override_reason}. ${SCORE_DISCLAIMER}`
    );

    const scoreRecord = await repo.createLeadScore({
      organization_id: auth.user.organizationId,
      lead_id: id,
      total_score: normalized.total_score,
      classification: normalized.classification,
      industry_relevance_score: normalized.industry_relevance_score,
      technology_opportunity_score: normalized.technology_opportunity_score,
      software_requirement_score: normalized.software_requirement_score,
      growth_signals_score: normalized.growth_signals_score,
      contact_availability_score: normalized.contact_availability_score,
      explanation: normalized.explanation,
      score_source: "manual_override",
      is_manual_override: true,
      override_reason: parsed.data.override_reason,
      adjusted_by: auth.user.profileId,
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
