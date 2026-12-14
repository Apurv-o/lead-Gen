import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";
import { runResearchForLead } from "@/lib/pipeline/discovery";

export const maxDuration = 60;

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;

    const body = await req.json().catch(() => ({}));
    const reextractWebsite = body?.reextractWebsite !== false;
    const queueOnly = body?.queue === true;

    const repo = getRepository();
    const lead = await repo.getLeadById(auth.user.organizationId, id);
    if (!lead) {
      return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
    }

    if (queueOnly) {
      const enqueued = await repo.enqueueJob({
        organization_id: auth.user.organizationId,
        job_type: "enrich_and_research_lead",
        idempotency_key: `research:${id}:${new Date().toISOString().slice(0, 16)}`,
        payload_json: {
          lead_id: id,
          actor_id: auth.user.profileId,
          reextract_website: reextractWebsite,
        },
      });
      return NextResponse.json({ queued: true, job: enqueued.job });
    }

    const result = await runResearchForLead({
      repo,
      organizationId: auth.user.organizationId,
      lead,
      actorId: auth.user.profileId,
      reextractWebsite,
      forceRefresh: body?.forceRefresh !== false,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "AI research failed." },
      { status: 500 }
    );
  }
}
