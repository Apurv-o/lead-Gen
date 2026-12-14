import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { normalizeDomain, normalizeUrl } from "@/lib/crypto";
import { getRepository } from "@/lib/db";
import { runResearchForLead } from "@/lib/pipeline/discovery";
import type { LeadStatus, VerificationStatus } from "@/lib/types";
import { createLeadSchema } from "@/lib/validation";

export async function GET(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    const search = url.searchParams.get("search") || undefined;
    const country = url.searchParams.get("country") || undefined;
    const industry = url.searchParams.get("industry") || undefined;
    const status = (url.searchParams.get("status") || undefined) as LeadStatus | "all" | undefined;
    const verificationStatus = (url.searchParams.get("verificationStatus") || undefined) as
      | VerificationStatus
      | "all"
      | undefined;
    const provider = url.searchParams.get("provider") || undefined;
    const qualityView = (url.searchParams.get("qualityView") || undefined) as
      | "qualified_80"
      | "potential"
      | "unqualified"
      | "all"
      | undefined;
    const minScoreParam = url.searchParams.get("minScore");
    const maxScoreParam = url.searchParams.get("maxScore");
    const hasEmail = url.searchParams.get("hasEmail") === "true";
    const campaignId = url.searchParams.get("campaignId") || undefined;
    const sortBy = (url.searchParams.get("sortBy") || "lead_score") as
      | "lead_score"
      | "discovery_date"
      | "company_name"
      | "last_contact_date"
      | "updated_at";
    const sortDir = (url.searchParams.get("sortDir") || "desc") as "asc" | "desc";
    const limit = Number(url.searchParams.get("limit") || 100);
    const offset = Number(url.searchParams.get("offset") || 0);

    const repo = getRepository();
    const result = await repo.listLeads(auth.user.organizationId, {
      search,
      country,
      industry,
      status,
      verificationStatus,
      provider,
      qualityView,
      minScore: minScoreParam ? Number(minScoreParam) : undefined,
      maxScore: maxScoreParam ? Number(maxScoreParam) : undefined,
      hasEmail,
      campaignId,
      sortBy,
      sortDir,
      limit,
      offset,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load leads." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const body = await req.json();
    const parsed = createLeadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid lead payload." },
        { status: 400 }
      );
    }

    const normalizedWebsite = normalizeUrl(parsed.data.website);
    if (!normalizedWebsite) {
      return NextResponse.json({ error: "Enter a valid website URL (e.g. https://company.com)." }, { status: 400 });
    }
    const domain = normalizeDomain(normalizedWebsite);

    const repo = getRepository();
    const existing = await repo.getLeadByDomain(auth.user.organizationId, domain);
    if (existing) {
      return NextResponse.json(
        {
          error: `Duplicate domain detected: ${domain} is already saved under "${existing.company_name}".`,
          existingLeadId: existing.id,
        },
        { status: 409 }
      );
    }

    let lead = await repo.createLead({
      organization_id: auth.user.organizationId,
      company_name: parsed.data.company_name,
      website: normalizedWebsite,
      domain,
      country: parsed.data.country,
      city: parsed.data.city,
      industry: parsed.data.industry,
      business_type: parsed.data.business_type,
      company_size: parsed.data.company_size,
      description: parsed.data.description,
      public_email: parsed.data.public_email || null,
      public_phone: parsed.data.public_phone || null,
      contact_page: parsed.data.contact_page || null,
      source_url: parsed.data.source_url || normalizedWebsite,
      notes: parsed.data.notes,
      status: parsed.data.status,
    });

    if (lead.public_email) {
      await repo.upsertContact({
        organization_id: auth.user.organizationId,
        lead_id: lead.id,
        email: lead.public_email,
        phone: lead.public_phone,
        contact_page: lead.contact_page,
        source_url: lead.source_url,
        is_primary: true,
        verification_status: "syntax_valid",
      });
    }

    await repo.createActivityLog({
      organization_id: auth.user.organizationId,
      lead_id: lead.id,
      actor_type: "user",
      actor_id: auth.user.profileId,
      action: "lead_created_manually",
      entity_type: "lead",
      entity_id: lead.id,
      details_json: { company_name: lead.company_name, domain },
    });

    if (parsed.data.enrichWebsite) {
      const researchOut = await runResearchForLead({
        repo,
        organizationId: auth.user.organizationId,
        lead,
        actorId: auth.user.profileId,
        reextractWebsite: true,
      });
      lead = researchOut.lead;
    }

    return NextResponse.json({ lead }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create lead." },
      { status: 500 }
    );
  }
}
