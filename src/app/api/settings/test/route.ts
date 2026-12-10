import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { normalizeGeminiModel } from "@/lib/constants";
import { getRepository } from "@/lib/db";
import { getEmailAdapter } from "@/lib/email/registry";
import { getSupabaseAdmin } from "@/lib/supabase";

const testSchema = z.object({
  service: z.enum(["gemini", "tavily", "supabase", "email"]),
  model: z.string().trim().min(3).max(80).optional(),
});

export async function POST(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const body = await req.json();
    const parsed = testSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Select a valid service to test." }, { status: 400 });
    }

    const repo = getRepository();
    const settings = await repo.getSettings(auth.user.organizationId);
    const secrets = await repo.getResolvedSecrets(auth.user.organizationId);

    if (parsed.data.service === "supabase") {
      const sb = getSupabaseAdmin();
      if (!sb) {
        return NextResponse.json({
          ok: false,
          detail: "Supabase environment variables (NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY) are not configured. Currently using local SQLite development database.",
        });
      }
      const { error } = await sb.from("organizations").select("id").limit(1);
      if (error) {
        return NextResponse.json({
          ok: false,
          detail: `Supabase connected, but schema query returned: ${error.message}. Run supabase/migrations/0001_initial_schema.sql and 0002_rls_and_jobs.sql.`,
        });
      }
      return NextResponse.json({ ok: true, detail: "Supabase PostgreSQL connection and schema verified." });
    }

    if (parsed.data.service === "tavily") {
      if (secrets.tavilyDecryptFailed && !secrets.tavilyApiKey) {
        return NextResponse.json({
          ok: false,
          detail:
            "Stored Tavily API key could not be decrypted with the current encryption secret. Re-enter and save your Tavily API key.",
        });
      }
      if (!secrets.tavilyApiKey) {
        return NextResponse.json({
          ok: false,
          detail:
            "TAVILY_API_KEY is not configured. Enter your Tavily API key, click Save Key (or Save Configuration), or set TAVILY_API_KEY in .env.local.",
        });
      }
      const res = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          api_key: secrets.tavilyApiKey,
          query: "Aurvon Tech",
          max_results: 1,
        }),
      });
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => null)) as
          | { detail?: { error?: string } | string; error?: string; message?: string }
          | null;
        const reason =
          (typeof errPayload?.detail === "string"
            ? errPayload.detail
            : errPayload?.detail?.error) ||
          errPayload?.error ||
          errPayload?.message ||
          "Verify your Tavily API key.";
        return NextResponse.json({
          ok: false,
          detail: `Tavily rejected the key (HTTP ${res.status}): ${reason}`,
        });
      }
      return NextResponse.json({
        ok: true,
        detail: `Tavily Search API key verified successfully (source: ${secrets.tavilySource}).`,
      });
    }

    if (parsed.data.service === "gemini") {
      if (secrets.geminiDecryptFailed && !secrets.geminiApiKey) {
        return NextResponse.json({
          ok: false,
          detail:
            "Stored Gemini API key could not be decrypted with the current encryption secret. Re-enter and save your Gemini API key.",
        });
      }
      if (!secrets.geminiApiKey) {
        return NextResponse.json({
          ok: false,
          detail:
            "GEMINI_API_KEY is not configured. Enter your Gemini API key and save it, or set GEMINI_API_KEY in .env.local.",
        });
      }
      const modelToTest = normalizeGeminiModel(parsed.data.model || settings.gemini_model);
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelToTest)}:generateContent?key=${encodeURIComponent(secrets.geminiApiKey)}`;
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            contents: [{ parts: [{ text: 'Reply with JSON {"status":"ok"}' }] }],
            generationConfig: { responseMimeType: "application/json", maxOutputTokens: 20 },
          }),
        });
        if (!res.ok) {
          const errPayload = (await res.json().catch(() => null)) as
            | { error?: { message?: string; status?: string } }
            | null;
          const reason = errPayload?.error?.message || "Verify model ID and API key.";
          return NextResponse.json({
            ok: false,
            model: modelToTest,
            detail: `Gemini API returned HTTP ${res.status} for model "${modelToTest}": ${reason}`,
          });
        }
        return NextResponse.json({
          ok: true,
          model: modelToTest,
          detail: `Gemini API verified successfully using model "${modelToTest}" (key source: ${secrets.geminiSource}).`,
        });
      } catch (geminiErr) {
        const msg = geminiErr instanceof Error ? geminiErr.message : "Request failed.";
        return NextResponse.json({
          ok: false,
          model: modelToTest,
          detail: `Gemini API check failed for model "${modelToTest}": ${msg}`,
        });
      }
    }

    const adapter = getEmailAdapter(settings.email_provider);
    const emailRes = await adapter.verifyConnection(settings, secrets.emailApiKey);
    return NextResponse.json(emailRes);
  } catch (err) {
    return NextResponse.json(
      { ok: false, detail: err instanceof Error ? err.message : "Service test failed." },
      { status: 500 }
    );
  }
}
