import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";
import { dispatchOutreachMessage } from "@/lib/pipeline/outreach";
import { checkRateLimit, getClientKey } from "@/lib/rate-limit";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const rl = checkRateLimit(getClientKey(req, `send:${auth.user.organizationId}`), 20, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Outbound send rate limit reached. Wait briefly." }, { status: 429 });
    }

    const { id } = await context.params;
    const repo = getRepository();

    const result = await dispatchOutreachMessage({
      repo,
      organizationId: auth.user.organizationId,
      messageId: id,
      actorId: auth.user.profileId,
      actorType: "user",
    });

    if (!result.sent) {
      return NextResponse.json(
        {
          sent: false,
          message: result.message,
          complianceReasons: result.complianceReasons,
          error: result.complianceReasons[0] || "Blocked by compliance gate.",
        },
        { status: 422 }
      );
    }

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to send outreach email." },
      { status: 500 }
    );
  }
}
