import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/lib/db";
import { recordOutreachOutcome } from "@/lib/pipeline/outreach";

const unsubSchema = z.object({
  token: z.string().trim().min(10).max(200),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = unsubSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid unsubscribe token." }, { status: 400 });
    }

    const repo = getRepository();
    const msg = await repo.getOutreachMessageByUnsubscribeToken(parsed.data.token);
    if (!msg) {
      return NextResponse.json({ error: "Unsubscribe token not recognized." }, { status: 404 });
    }

    await recordOutreachOutcome({
      repo,
      organizationId: msg.organization_id,
      leadId: msg.lead_id,
      campaignId: msg.campaign_id,
      outreachMessageId: msg.id,
      eventType: "unsubscribed",
      actorType: "recipient",
      metadata: { via: "public_unsubscribe_page", recipient_email: msg.recipient_email },
    });

    return NextResponse.json({
      ok: true,
      company: msg.lead_company_name || "your organization",
      email: msg.recipient_email,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unsubscribe failed." },
      { status: 500 }
    );
  }
}
