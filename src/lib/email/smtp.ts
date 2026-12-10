import nodemailer from "nodemailer";
import type { UserSettingsPublic } from "../types";
import type { EmailProviderAdapter, EmailSendPayload, EmailSendResult } from "./adapter";

interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
}

function resolveSmtpConfig(apiKey: string | null): SmtpConfig | null {
  if (apiKey && apiKey.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(apiKey) as Partial<SmtpConfig>;
      if (parsed.host && parsed.user && parsed.pass) {
        return {
          host: parsed.host,
          port: Number(parsed.port || 587),
          user: parsed.user,
          pass: parsed.pass,
        };
      }
    } catch {
      // ignore
    }
  }
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = apiKey?.trim() || process.env.SMTP_PASS?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  if (host && user && pass) {
    return { host, port, user, pass };
  }
  return null;
}

export class SmtpEmailAdapter implements EmailProviderAdapter {
  readonly id = "smtp" as const;
  readonly name = "Custom SMTP";

  isConfigured(settings: UserSettingsPublic, apiKey: string | null): boolean {
    return Boolean(settings.sender_email && resolveSmtpConfig(apiKey));
  }

  async verifyConnection(_settings: UserSettingsPublic, apiKey: string | null) {
    const cfg = resolveSmtpConfig(apiKey);
    if (!cfg) {
      return {
        ok: false,
        detail: "Missing SMTP_HOST, SMTP_USER, or SMTP_PASS (or JSON config in Settings).",
      };
    }
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.port === 465,
      auth: { user: cfg.user, pass: cfg.pass },
      connectionTimeout: 8000,
    });
    await transporter.verify();
    return { ok: true, detail: `SMTP connection verified (${cfg.host}:${cfg.port}).` };
  }

  async send(
    payload: EmailSendPayload,
    _settings: UserSettingsPublic,
    apiKey: string | null
  ): Promise<EmailSendResult> {
    const cfg = resolveSmtpConfig(apiKey);
    if (!cfg) throw new Error("SMTP credentials are not configured.");
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.port === 465,
      auth: { user: cfg.user, pass: cfg.pass },
      connectionTimeout: 10000,
    });
    const info = await transporter.sendMail({
      from: `"${payload.fromName}" <${payload.fromEmail}>`,
      to: payload.to,
      subject: payload.subject,
      text: payload.text,
      headers: payload.headers,
    });
    return {
      provider: "smtp",
      messageId: info.messageId || `smtp-${Date.now()}`,
      accepted: info.accepted.length > 0,
    };
  }
}
