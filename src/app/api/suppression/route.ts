import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { normalizeDomain } from "@/lib/crypto";
import { getRepository } from "@/lib/db";
import { suppressionCreateSchema } from "@/lib/validation";

export async function GET() {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const repo = getRepository();
    const entries = await repo.listSuppressionEntries(auth.user.organizationId);
    return NextResponse.json({ entries });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load suppression list." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const body = await req.json();
    const parsed = suppressionCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid suppression entry." },
        { status: 400 }
      );
    }

    const email = parsed.data.email?.trim() || null;
    const domain = parsed.data.domain?.trim() ? normalizeDomain(parsed.data.domain) : null;
    if (!email && !domain) {
      return NextResponse.json({ error: "Provide an email address or a domain." }, { status: 400 });
    }

    const repo = getRepository();
    const entry = await repo.addSuppressionEntry({
      organization_id: auth.user.organizationId,
      email,
      domain,
      reason: parsed.data.reason,
      source: "user",
      notes: parsed.data.notes,
      created_by: auth.user.profileId,
    });

    if (domain) {
      const existingLead = await repo.getLeadByDomain(auth.user.organizationId, domain);
      if (existingLead) {
        await repo.cancelPendingFollowUpsForLead(
          auth.user.organizationId,
          existingLead.id,
          `Added to global suppression list (${parsed.data.reason})`
        );
        await repo.updateLead(auth.user.organizationId, existingLead.id, {
          status: "do_not_contact",
          next_follow_up_date: null,
        });
      }
    }

    await repo.createActivityLog({
      organization_id: auth.user.organizationId,
      actor_type: "user",
      actor_id: auth.user.profileId,
      action: "suppression_added",
      entity_type: "suppression_list",
      entity_id: entry.id,
      details_json: { email, domain, reason: parsed.data.reason },
    });

    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to add suppression entry." },
      { status: 500 }
    );
  }
}
