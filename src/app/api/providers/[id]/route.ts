import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { getRepository } from "@/lib/db";
import type { UpdateProviderPatch } from "@/lib/db/repository";
import { providerUpdateSchema } from "@/lib/validation";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;

    const body = await req.json();
    const parsed = providerUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid provider update payload." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const patch: UpdateProviderPatch = {};
    if (d.label !== undefined) patch.label = d.label;
    if (d.is_enabled !== undefined) patch.is_enabled = d.is_enabled;
    if (d.priority_role !== undefined) patch.priority_role = d.priority_role;
    if (d.priority_order !== undefined) patch.priority_order = d.priority_order;
    if (d.model !== undefined) patch.model = d.model;
    if (d.screening_model !== undefined) patch.screening_model = d.screening_model;
    if (d.base_url !== undefined) patch.base_url = d.base_url;
    if (d.extra_config_json !== undefined) patch.extra_config_json = d.extra_config_json;
    if (d.monthly_request_limit !== undefined) patch.monthly_request_limit = d.monthly_request_limit;
    if (d.monthly_budget_usd !== undefined) patch.monthly_budget_usd = d.monthly_budget_usd;

    if (d.clear_api_key) {
      patch.api_key_encrypted = null;
    } else if (d.api_key && d.api_key.trim()) {
      const val = d.api_key.trim();
      if (/^[•*]+$/.test(val) || val.startsWith("••••")) {
        return NextResponse.json(
          { error: "Enter an actual API key rather than masked placeholder characters." },
          { status: 400 }
        );
      }
      patch.api_key_encrypted = encryptSecret(val);
    }

    const repo = getRepository();
    const updated = await repo.updateProviderConfig(auth.user.organizationId, id, patch);
    if (!updated) {
      return NextResponse.json({ error: "Provider not found." }, { status: 404 });
    }

    return NextResponse.json({ provider: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update provider." },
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
    const deleted = await repo.deleteProviderConfig(auth.user.organizationId, id);
    if (!deleted) {
      return NextResponse.json({ error: "Provider not found." }, { status: 404 });
    }
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete provider." },
      { status: 500 }
    );
  }
}
