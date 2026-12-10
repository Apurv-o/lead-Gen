import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";

export async function GET(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const url = new URL(req.url);
    const status = url.searchParams.get("status") || undefined;
    const repo = getRepository();
    const followUps = await repo.listFollowUps(auth.user.organizationId, status);
    return NextResponse.json({ followUps });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load follow-ups." },
      { status: 500 }
    );
  }
}
