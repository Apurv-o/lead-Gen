import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";

const updateCampaignSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional(),
  status: z.enum(["draft", "active", "paused", "completed", "archived"]).optional(),
  daily_limit: z.coerce.number().int().min(1).max(500).optional(),
  require_human_approval: z.boolean().optional(),
  follow_up_intervals_json: z.array(z.coerce.number().int().min(1).max(60)).min(1).max(6).optional(),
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

    const campaign = await repo.getCampaignById(auth.user.organizationId, id);
    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
    }
    const [leads, messages] = await Promise.all([
      repo.listCampaignLeads(auth.user.organizationId, id),
      repo.listOutreachMessages(auth.user.organizationId, { campaignId: id }),
    ]);

    return NextResponse.json({ campaign, campaignLeads: leads, messages });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load campaign." },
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
    const parsed = updateCampaignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid campaign update." }, { status: 400 });
    }

    const repo = getRepository();
    if (parsed.data.status === "active") {
      const settings = await repo.getSettings(auth.user.organizationId);
      if (settings.email_provider === "none") {
        // Allow activating campaign for draft preparation & compliance staging, or report clearly
        // Note: compliance gate will still block actual sending until provider & DNS are configured
      }
    }

    const updated = await repo.updateCampaign(auth.user.organizationId, id, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
    }

    await repo.createActivityLog({
      organization_id: auth.user.organizationId,
      campaign_id: id,
      actor_type: "user",
      actor_id: auth.user.profileId,
      action: parsed.data.status ? `campaign_${parsed.data.status}` : "campaign_updated",
      entity_type: "campaign",
      entity_id: id,
      details_json: parsed.data,
    });

    return NextResponse.json({ campaign: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update campaign." },
      { status: 500 }
    );
  }
}
