import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { evaluateComplianceGate } from "@/lib/compliance/gate";
import { getRepository } from "@/lib/db";

const updateOutreachSchema = z.object({
  recipient_email: z.string().trim().email().nullable().optional().or(z.literal("")),
  subject: z.string().trim().min(2).max(200).optional(),
  body: z.string().trim().min(10).max(8000).optional(),
  scheduled_for: z.string().nullable().optional(),
  status: z.enum(["draft", "pending_approval", "approved", "scheduled", "cancelled"]).optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const repo = getRepository();
    const message = await repo.getOutreachMessageById(auth.user.organizationId, id);
    if (!message) return NextResponse.json({ error: "Outreach message not found." }, { status: 404 });

    const [lead, settings, secrets] = await Promise.all([
      repo.getLeadById(auth.user.organizationId, message.lead_id),
      repo.getSettings(auth.user.organizationId),
      repo.getResolvedSecrets(auth.user.organizationId),
    ]);

    const compliance = lead
      ? await evaluateComplianceGate({
          repo,
          organizationId: auth.user.organizationId,
          message,
          lead,
          settings,
          emailApiKey: secrets.emailApiKey,
        })
      : null;

    return NextResponse.json({ message, compliance });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to inspect outreach message." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;

    const body = await req.json();
    const parsed = updateOutreachSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid outreach message update." },
        { status: 400 }
      );
    }

    const repo = getRepository();
    const patch: Record<string, unknown> = { ...parsed.data };
    if (patch.recipient_email === "") patch.recipient_email = null;
    const updated = await repo.updateOutreachMessage(auth.user.organizationId, id, patch);
    if (!updated) return NextResponse.json({ error: "Outreach message not found." }, { status: 404 });

    return NextResponse.json({ message: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update message." },
      { status: 500 }
    );
  }
}
