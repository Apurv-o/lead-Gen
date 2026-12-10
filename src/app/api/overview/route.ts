import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";

export async function GET() {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const repo = getRepository();
    const [stats, settings] = await Promise.all([
      repo.getOverviewStats(auth.user.organizationId),
      repo.getSettings(auth.user.organizationId),
    ]);

    return NextResponse.json({
      stats,
      environment: {
        database_mode: settings.secrets.database_mode,
        supabase_configured: settings.secrets.supabase_configured,
        gemini_configured: settings.secrets.gemini.configured,
        tavily_configured: settings.secrets.tavily.configured,
        email_provider: settings.email_provider,
        email_provider_configured: settings.secrets.email_provider_key.configured,
        auth_mode: settings.secrets.auth_mode,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load overview." },
      { status: 500 }
    );
  }
}
