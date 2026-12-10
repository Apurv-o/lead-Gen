import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";
import { recordOutreachOutcome } from "@/lib/pipeline/outreach";

const eventSchema = z.object({
  lead_id: z.string().uuid(),
  campaign_id: z.string().uuid().nullable().optional(),
  outreach_message_id: z.string().uuid().nullable().optional(),
  event_type: z.enum([
    "delivered",
    "replied",
    "positive_reply",
    "meeting_booked",
    "bounced",
    "unsubscribed",
    "complained",
  ]),
  note: z.string().trim().max(500).optional(),
});

export async function GET(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const url = new URL(req.url);
    const leadId = url.searchParams.get("leadId") || undefined;
    const repo = getRepository();
    const events = await repo.listEmailEvents(auth.user.organizationId, leadId);
    return NextResponse.json({ events });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load email events." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const body = await req.json();
    const parsed = eventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid event." }, { status: 400 });
    }

    const repo = getRepository();
    const res = await recordOutreachOutcome({
      repo,
      organizationId: auth.user.organizationId,
      leadId: parsed.data.lead_id,
      campaignId: parsed.data.campaign_id,
      outreachMessageId: parsed.data.outreach_message_id,
      eventType: parsed.data.event_type,
      actorType: "user",
      actorId: auth.user.profileId,
      metadata: parsed.data.note ? { note: parsed.data.note } : {},
    });

    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to record event." },
      { status: 500 }
    );
  }
}
