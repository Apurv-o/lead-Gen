import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";
import { updateLeadSchema } from "@/lib/validation";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const repo = getRepository();

    const lead = await repo.getLeadById(auth.user.organizationId, id);
    if (!lead) {
      return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
    }

    const [contacts, research, scores, outreach, events, followUps, activity] = await Promise.all([
      repo.listContactsForLead(auth.user.organizationId, id),
      repo.listLeadResearch(auth.user.organizationId, id),
      repo.listLeadScores(auth.user.organizationId, id),
      repo.listOutreachMessages(auth.user.organizationId, { leadId: id }),
      repo.listEmailEvents(auth.user.organizationId, id),
      repo.listFollowUps(auth.user.organizationId),
      repo.listActivityLogs(auth.user.organizationId, id, 40),
    ]);

    return NextResponse.json({
      lead,
      contacts,
      research,
      scores,
      outreach,
      events,
      followUps: followUps.filter((f) => f.lead_id === id),
      activity,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load prospect profile." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;

    const body = await req.json();
    const parsed = updateLeadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload." },
        { status: 400 }
      );
    }

    const repo = getRepository();
    const existing = await repo.getLeadById(auth.user.organizationId, id);
    if (!existing) {
      return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
    }

    const patch: Record<string, unknown> = { ...parsed.data };
    if (patch.public_email === "") patch.public_email = null;
    if (patch.public_phone === "") patch.public_phone = null;
    if (patch.contact_page === "") patch.contact_page = null;

    const updated = await repo.updateLead(auth.user.organizationId, id, patch);

    // Automatically stop pending follow-ups and add to suppression if moved to Do Not Contact
    if (parsed.data.status === "do_not_contact") {
      await repo.cancelPendingFollowUpsForLead(
        auth.user.organizationId,
        id,
        "Lead marked Do Not Contact"
      );
      await repo.addSuppressionEntry({
        organization_id: auth.user.organizationId,
        email: existing.public_email,
        domain: existing.domain,
        reason: "manual_do_not_contact",
        source: "user",
        notes: `Marked Do Not Contact from prospect profile`,
        created_by: auth.user.profileId,
      });
    } else if (
      parsed.data.status &&
      ["replied", "interested", "not_interested", "converted", "disqualified"].includes(parsed.data.status)
    ) {
      await repo.cancelPendingFollowUpsForLead(
        auth.user.organizationId,
        id,
        `Lead status changed to ${parsed.data.status}`
      );
    }

    await repo.createActivityLog({
      organization_id: auth.user.organizationId,
      lead_id: id,
      actor_type: "user",
      actor_id: auth.user.profileId,
      action: "lead_updated",
      entity_type: "lead",
      entity_id: id,
      details_json: { updatedFields: Object.keys(parsed.data) },
    });

    return NextResponse.json({ lead: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update lead." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const repo = getRepository();
    const deleted = await repo.deleteLead(auth.user.organizationId, id);
    if (!deleted) {
      return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete lead." },
      { status: 500 }
    );
  }
}
