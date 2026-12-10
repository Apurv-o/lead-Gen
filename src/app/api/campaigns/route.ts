import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";
import { campaignCreateSchema } from "@/lib/validation";

export async function GET() {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const repo = getRepository();
    const campaigns = await repo.listCampaigns(auth.user.organizationId);
    return NextResponse.json({ campaigns });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load campaigns." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const body = await req.json();
    const parsed = campaignCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid campaign payload." },
        { status: 400 }
      );
    }

    const repo = getRepository();
    const settings = await repo.getSettings(auth.user.organizationId);
    const complianceVerified = Boolean(
      settings.spf_verified &&
        settings.dkim_verified &&
        settings.dmarc_verified &&
        settings.compliance_lawful_basis.trim() &&
        settings.physical_address.trim()
    );

    const campaign = await repo.createCampaign({
      organization_id: auth.user.organizationId,
      ...parsed.data,
      compliance_verified: complianceVerified,
      created_by: auth.user.profileId,
    });

    await repo.createActivityLog({
      organization_id: auth.user.organizationId,
      campaign_id: campaign.id,
      actor_type: "user",
      actor_id: auth.user.profileId,
      action: "campaign_created",
      entity_type: "campaign",
      entity_id: campaign.id,
      details_json: { name: campaign.name },
    });

    return NextResponse.json({ campaign }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create campaign." },
      { status: 500 }
    );
  }
}
