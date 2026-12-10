import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";

export async function GET(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    const campaignId = url.searchParams.get("campaignId") || undefined;
    const leadId = url.searchParams.get("leadId") || undefined;
    const status = url.searchParams.get("status") || undefined;

    const repo = getRepository();
    const [messages, sentToday, settings] = await Promise.all([
      repo.listOutreachMessages(auth.user.organizationId, { campaignId, leadId, status }),
      repo.countSentToday(auth.user.organizationId),
      repo.getSettings(auth.user.organizationId),
    ]);

    return NextResponse.json({
      messages,
      sentToday,
      dailyLimit: settings.daily_sending_limit,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load outreach messages." },
      { status: 500 }
    );
  }
}
