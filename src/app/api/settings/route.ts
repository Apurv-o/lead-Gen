import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { getRepository } from "@/lib/db";
import { settingsUpdateSchema } from "@/lib/validation";

export async function GET() {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const repo = getRepository();
    const settings = await repo.getSettings(auth.user.organizationId);
    return NextResponse.json({ settings });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load settings." },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const body = await req.json();
    const parsed = settingsUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid settings payload." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const patch: Record<string, unknown> = {};
    if (d.gemini_model !== undefined) patch.gemini_model = d.gemini_model;
    if (d.default_countries !== undefined) patch.default_countries = d.default_countries;
    if (d.default_industries !== undefined) patch.default_industries = d.default_industries;
    if (d.email_provider !== undefined) patch.email_provider = d.email_provider;
    if (d.sender_name !== undefined) patch.sender_name = d.sender_name;
    if (d.sender_email !== undefined) patch.sender_email = d.sender_email;
    if (d.sender_domain !== undefined) patch.sender_domain = d.sender_domain;
    if (d.daily_sending_limit !== undefined) patch.daily_sending_limit = d.daily_sending_limit;
    if (d.follow_up_intervals_json !== undefined) patch.follow_up_intervals_json = d.follow_up_intervals_json;
    if (d.spf_verified !== undefined) patch.spf_verified = d.spf_verified;
    if (d.dkim_verified !== undefined) patch.dkim_verified = d.dkim_verified;
    if (d.dmarc_verified !== undefined) patch.dmarc_verified = d.dmarc_verified;
    if (d.require_human_approval !== undefined) patch.require_human_approval = d.require_human_approval;
    if (d.compliance_lawful_basis !== undefined) patch.compliance_lawful_basis = d.compliance_lawful_basis;
    if (d.physical_address !== undefined) patch.physical_address = d.physical_address;
    if (d.research_cache_days !== undefined) patch.research_cache_days = d.research_cache_days;
    if (d.enable_cheap_screening !== undefined) patch.enable_cheap_screening = d.enable_cheap_screening;
    if (d.monthly_ai_budget_usd !== undefined) patch.monthly_ai_budget_usd = d.monthly_ai_budget_usd;

    if (d.clear_gemini_api_key) patch.gemini_api_key_encrypted = null;
    else if (d.gemini_api_key && d.gemini_api_key.trim()) {
      const val = d.gemini_api_key.trim();
      if (/^[•*]+$/.test(val) || val.startsWith("••••")) {
        return NextResponse.json(
          { error: "Enter an actual Gemini API key rather than masked placeholder characters." },
          { status: 400 }
        );
      }
      patch.gemini_api_key_encrypted = encryptSecret(val);
    }

    if (d.clear_tavily_api_key) patch.tavily_api_key_encrypted = null;
    else if (d.tavily_api_key && d.tavily_api_key.trim()) {
      const val = d.tavily_api_key.trim();
      if (/^[•*]+$/.test(val) || val.startsWith("••••")) {
        return NextResponse.json(
          { error: "Enter an actual Tavily API key rather than masked placeholder characters." },
          { status: 400 }
        );
      }
      patch.tavily_api_key_encrypted = encryptSecret(val);
    }

    if (d.clear_email_api_key) patch.email_api_key_encrypted = null;
    else if (d.email_api_key && d.email_api_key.trim()) {
      const val = d.email_api_key.trim();
      if (/^[•*]+$/.test(val) || val.startsWith("••••")) {
        return NextResponse.json(
          { error: "Enter actual email provider credentials rather than masked placeholder characters." },
          { status: 400 }
        );
      }
      patch.email_api_key_encrypted = encryptSecret(val);
    }

    const repo = getRepository();
    const updated = await repo.updateSettings(auth.user.organizationId, patch);

    await repo.createActivityLog({
      organization_id: auth.user.organizationId,
      actor_type: "user",
      actor_id: auth.user.profileId,
      action: "settings_updated",
      entity_type: "user_settings",
      entity_id: updated.id,
      details_json: { fieldsUpdated: Object.keys(patch).filter((k) => !k.includes("encrypted")) },
    });

    return NextResponse.json({ settings: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save settings." },
      { status: 500 }
    );
  }
}
