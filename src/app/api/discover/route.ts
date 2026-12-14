import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";
import { runDiscoveryPipeline } from "@/lib/pipeline/discovery";
import { checkRateLimit, getClientKey } from "@/lib/rate-limit";
import { discoverInputSchema } from "@/lib/validation";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const rl = checkRateLimit(getClientKey(req, `discover:${auth.user.organizationId}`), 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Discovery rate limit reached. Please wait a minute before running another search." },
        { status: 429 }
      );
    }

    const body = await req.json();
    const parsed = discoverInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid discovery search filters." },
        { status: 400 }
      );
    }

    const repo = getRepository();
    const result = await runDiscoveryPipeline({
      repo,
      organizationId: auth.user.organizationId,
      actorId: auth.user.profileId,
      ...parsed.data,
    });

    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Discovery failed.";
    const status =
      msg.includes("No enabled Search provider") || msg.includes("TAVILY_API_KEY") ? 400 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
