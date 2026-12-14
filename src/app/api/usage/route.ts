import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";

export async function GET() {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const repo = getRepository();
    const [usage, settings] = await Promise.all([
      repo.getMonthlyUsageSummary(auth.user.organizationId),
      repo.getSettings(auth.user.organizationId),
    ]);

    return NextResponse.json({
      ...usage,
      monthlyBudgetUsd: settings.monthly_ai_budget_usd,
      researchCacheDays: settings.research_cache_days,
      enableCheapScreening: settings.enable_cheap_screening,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load API usage summary." },
      { status: 500 }
    );
  }
}
