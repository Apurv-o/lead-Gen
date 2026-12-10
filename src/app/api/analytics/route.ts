import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";

export async function GET() {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const repo = getRepository();
    const summary = await repo.getAnalyticsSummary(auth.user.organizationId);
    return NextResponse.json(summary);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load analytics." },
      { status: 500 }
    );
  }
}
