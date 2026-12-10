import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";

export async function GET() {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const repo = getRepository();
    const [reports, leadsRes] = await Promise.all([
      repo.listLeadResearch(auth.user.organizationId),
      repo.listLeads(auth.user.organizationId, { limit: 300 }),
    ]);

    const leadMap = new Map(leadsRes.leads.map((l) => [l.id, l]));
    const enrichedReports = reports.map((r) => ({
      ...r,
      lead: leadMap.get(r.lead_id) || null,
    }));

    return NextResponse.json({ reports: enrichedReports });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load research reports." },
      { status: 500 }
    );
  }
}
