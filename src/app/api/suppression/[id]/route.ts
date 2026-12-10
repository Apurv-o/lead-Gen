import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const repo = getRepository();
    await repo.removeSuppressionEntry(auth.user.organizationId, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete suppression entry." },
      { status: 500 }
    );
  }
}
