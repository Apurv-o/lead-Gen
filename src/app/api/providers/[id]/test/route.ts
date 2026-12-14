import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";
import { testProviderConfigById } from "@/lib/providers/orchestrator";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;

    const repo = getRepository();
    const result = await testProviderConfigById(repo, auth.user.organizationId, id);
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Provider connection test failed.";
    return NextResponse.json(
      { ok: false, detail: msg },
      { status: msg.includes("not found") ? 404 : 500 }
    );
  }
}
