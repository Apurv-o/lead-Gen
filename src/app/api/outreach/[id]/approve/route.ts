import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { evaluateComplianceGate } from "@/lib/compliance/gate";
import { getRepository } from "@/lib/db";

const approveSchema = z.object({
  approval_status: z.enum(["approved", "rejected"]),
  scheduled_for: z.string().nullable().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;

    const body = await req.json();
    const parsed = approveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid approval decision." }, { status: 400 });
    }

    const repo = getRepository();
    const existing = await repo.getOutreachMessageById(auth.user.organizationId, id);
    if (!existing) return NextResponse.json({ error: "Outreach message not found." }, { status: 404 });

    const now = new Date().toISOString();
    let updated = await repo.updateOutreachMessage(auth.user.organizationId, id, {
      approval_status: parsed.data.approval_status,
      approved_by: auth.user.profileId,
      approved_at: now,
      status:
        parsed.data.approval_status === "approved"
          ? parsed.data.scheduled_for
            ? "scheduled"
            : "approved"
          : "cancelled",
      scheduled_for: parsed.data.scheduled_for ?? existing.scheduled_for,
    });

    const lead = await repo.getLeadById(auth.user.organizationId, existing.lead_id);
    const settings = await repo.getSettings(auth.user.organizationId);
    const secrets = await repo.getResolvedSecrets(auth.user.organizationId);
    let compliance = null;
    if (lead && updated) {
      compliance = await evaluateComplianceGate({
        repo,
        organizationId: auth.user.organizationId,
        message: updated,
        lead,
        settings,
        emailApiKey: secrets.emailApiKey,
      });
      updated = await repo.updateOutreachMessage(auth.user.organizationId, id, {
        compliance_passed: compliance.passed,
        compliance_notes: compliance.passed ? [compliance.jurisdictionNote] : compliance.reasons,
      });
    }

    await repo.createActivityLog({
      organization_id: auth.user.organizationId,
      lead_id: existing.lead_id,
      campaign_id: existing.campaign_id,
      actor_type: "user",
      actor_id: auth.user.profileId,
      action: `outreach_${parsed.data.approval_status}`,
      entity_type: "outreach_message",
      entity_id: id,
    });

    return NextResponse.json({ message: updated, compliance });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Approval failed." },
      { status: 500 }
    );
  }
}
