import type { UserSettingsPublic } from "../types";
import type { EmailProviderAdapter, EmailSendPayload, EmailSendResult } from "./adapter";

export class ResendEmailAdapter implements EmailProviderAdapter {
  readonly id = "resend" as const;
  readonly name = "Resend API";

  isConfigured(settings: UserSettingsPublic, apiKey: string | null): boolean {
    const key = apiKey || process.env.RESEND_API_KEY?.trim() || null;
    return Boolean(settings.sender_email && key);
  }

  async verifyConnection(settings: UserSettingsPublic, apiKey: string | null) {
    const key = apiKey || process.env.RESEND_API_KEY?.trim() || null;
    if (!key) return { ok: false, detail: "RESEND_API_KEY is missing." };
    const res = await fetch("https://api.resend.com/domains", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      return { ok: false, detail: `Resend verification failed (${res.status}). Check RESEND_API_KEY.` };
    }
    return {
      ok: true,
      detail: `Resend API authenticated. Sender email: ${settings.sender_email || "not set"}.`,
    };
  }

  async send(
    payload: EmailSendPayload,
    _settings: UserSettingsPublic,
    apiKey: string | null
  ): Promise<EmailSendResult> {
    const key = apiKey || process.env.RESEND_API_KEY?.trim() || null;
    if (!key) throw new Error("RESEND_API_KEY is not configured.");

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        from: `${payload.fromName} <${payload.fromEmail}>`,
        to: [payload.to],
        subject: payload.subject,
        text: payload.text,
        headers: payload.headers,
      }),
    });

    if (!res.ok) {
      const err = await res.text().catch(() => "");
      throw new Error(`Resend send failed (${res.status}): ${err.slice(0, 200)}`);
    }

    const data = (await res.json()) as { id?: string };
    return {
      provider: "resend",
      messageId: data.id || `resend-${Date.now()}`,
      accepted: true,
    };
  }
}
