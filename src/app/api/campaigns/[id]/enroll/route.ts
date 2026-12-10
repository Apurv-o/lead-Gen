import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";

const enrollSchema = z.object({
  leadIds: z.array(z.string().uuid()).min(1).max(200),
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
    const parsed = enrollSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Select at least one prospect to enroll." }, { status: 400 });
    }

    const repo = getRepository();
    const campaign = await repo.getCampaignById(auth.user.organizationId, id);
    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
    }

    const result = await repo.enrollLeadsInCampaign(
      auth.user.organizationId,
      id,
      parsed.data.leadIds
    );

    await repo.createActivityLog({
      organization_id: auth.user.organizationId,
      campaign_id: id,
      actor_type: "user",
      actor_id: auth.user.profileId,
      action: "campaign_leads_enrolled",
      entity_type: "campaign",
      entity_id: id,
      details_json: result,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to enroll prospects." },
      { status: 500 }
    );
  }
}
