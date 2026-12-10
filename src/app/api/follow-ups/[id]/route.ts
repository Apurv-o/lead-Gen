import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";

const patchFollowUpSchema = z.object({
  status: z.enum(["scheduled", "paused", "cancelled"]).optional(),
  scheduled_for: z.string().optional(),
  cancellation_reason: z.string().trim().max(300).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchFollowUpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid follow-up update." }, { status: 400 });
    }
    const repo = getRepository();
    const updated = await repo.updateFollowUp(auth.user.organizationId, id, {
      ...parsed.data,
      completed_at: parsed.data.status === "cancelled" ? new Date().toISOString() : undefined,
    });
    if (!updated) return NextResponse.json({ error: "Follow-up not found." }, { status: 404 });
    return NextResponse.json({ followUp: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update follow-up." },
      { status: 500 }
    );
  }
}
