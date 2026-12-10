import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { LEAD_STATUSES } from "@/lib/constants";
import { getRepository } from "@/lib/db";

const bulkSchema = z.object({
  leadIds: z.array(z.string().uuid()).min(1).max(200),
  action: z.enum(["update_status", "assign_campaign", "queue_research", "delete"]),
  status: z.enum(LEAD_STATUSES).optional(),
  campaignId: z.string().uuid().optional(),
});

export async function POST(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const body = await req.json();
    const parsed = bulkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid bulk action." },
        { status: 400 }
      );
    }

    const repo = getRepository();
    const { leadIds, action, status, campaignId } = parsed.data;
    let affected = 0;

    if (action === "update_status") {
      if (!status) return NextResponse.json({ error: "Target status is required." }, { status: 400 });
      for (const id of leadIds) {
        const updated = await repo.updateLead(auth.user.organizationId, id, { status });
        if (updated) {
          affected += 1;
          if (status === "do_not_contact") {
            await repo.cancelPendingFollowUpsForLead(auth.user.organizationId, id, "Bulk marked Do Not Contact");
            await repo.addSuppressionEntry({
              organization_id: auth.user.organizationId,
              email: updated.public_email,
              domain: updated.domain,
              reason: "manual_do_not_contact",
              source: "user",
              created_by: auth.user.profileId,
            });
          }
        }
      }
    } else if (action === "assign_campaign") {
      if (!campaignId) return NextResponse.json({ error: "Target campaignId is required." }, { status: 400 });
      const res = await repo.enrollLeadsInCampaign(auth.user.organizationId, campaignId, leadIds);
      affected = res.enrolled;
    } else if (action === "queue_research") {
      for (const id of leadIds) {
        await repo.enqueueJob({
          organization_id: auth.user.organizationId,
          job_type: "enrich_and_research_lead",
          idempotency_key: `bulk-research:${id}:${new Date().toISOString().slice(0, 13)}`,
          payload_json: { lead_id: id, actor_id: auth.user.profileId, reextract_website: true },
        });
        affected += 1;
      }
    } else if (action === "delete") {
      for (const id of leadIds) {
        if (await repo.deleteLead(auth.user.organizationId, id)) affected += 1;
      }
    }

    await repo.createActivityLog({
      organization_id: auth.user.organizationId,
      actor_type: "user",
      actor_id: auth.user.profileId,
      action: `bulk_${action}`,
      entity_type: "lead",
      details_json: { count: affected, status, campaignId },
    });

    return NextResponse.json({ ok: true, affected });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Bulk operation failed." },
      { status: 500 }
    );
  }
}
