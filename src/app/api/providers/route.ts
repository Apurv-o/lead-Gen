import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { getRepository } from "@/lib/db";
import type { ProviderCategory } from "@/lib/types";
import { providerCreateSchema } from "@/lib/validation";

export async function GET(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    const cat = url.searchParams.get("category") as ProviderCategory | null;
    const repo = getRepository();
    const providers = await repo.listProviderConfigs(
      auth.user.organizationId,
      cat === "ai" || cat === "search" ? cat : undefined
    );
    return NextResponse.json({ providers });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load providers." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const body = await req.json();
    const parsed = providerCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid provider payload." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    if (
      (d.provider_type === "custom_openai" || d.provider_type === "custom_search") &&
      !d.base_url.trim()
    ) {
      return NextResponse.json(
        { error: "Custom compatible endpoints require a Base URL." },
        { status: 400 }
      );
    }

    let apiKeyEncrypted: string | null = null;
    if (d.api_key && d.api_key.trim()) {
      const val = d.api_key.trim();
      if (/^[•*]+$/.test(val) || val.startsWith("••••")) {
        return NextResponse.json(
          { error: "Enter an actual API key rather than masked placeholder characters." },
          { status: 400 }
        );
      }
      apiKeyEncrypted = encryptSecret(val);
    }

    const repo = getRepository();
    const created = await repo.createProviderConfig({
      organization_id: auth.user.organizationId,
      category: d.category,
      provider_type: d.provider_type,
      label: d.label,
      is_enabled: d.is_enabled,
      priority_role: d.priority_role,
      priority_order: d.priority_order,
      model: d.model,
      screening_model: d.screening_model,
      base_url: d.base_url,
      extra_config_json: d.extra_config_json,
      api_key_encrypted: apiKeyEncrypted,
      monthly_request_limit: d.monthly_request_limit,
      monthly_budget_usd: d.monthly_budget_usd,
    });

    await repo.createActivityLog({
      organization_id: auth.user.organizationId,
      actor_type: "user",
      actor_id: auth.user.profileId,
      action: "provider_created",
      entity_type: "provider_config",
      entity_id: created.id,
      details_json: {
        category: created.category,
        provider_type: created.provider_type,
        label: created.label,
        priority_role: created.priority_role,
      },
    });

    return NextResponse.json({ provider: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create provider." },
      { status: 500 }
    );
  }
}
