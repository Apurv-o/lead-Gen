import { NextResponse } from "next/server";
import { getRepository } from "@/lib/db";
import { isSupabaseConfigured } from "@/lib/supabase";

export async function GET() {
  try {
    const repo = getRepository();
    const ws = await repo.ensureDefaultWorkspace();
    return NextResponse.json({
      ok: true,
      service: "aurvon-lead-engine",
      databaseMode: repo.mode,
      supabaseConfigured: isSupabaseConfigured(),
      organization: ws.organizationName,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Health check failed" },
      { status: 500 }
    );
  }
}
