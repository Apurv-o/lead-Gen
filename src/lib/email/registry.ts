import type { EmailProviderType, UserSettingsPublic } from "../types";
import type { EmailProviderAdapter } from "./adapter";
import { GmailEmailAdapter } from "./gmail";
import { ResendEmailAdapter } from "./resend";
import { SmtpEmailAdapter } from "./smtp";

class DisabledEmailAdapter implements EmailProviderAdapter {
  readonly id = "none" as const;
  readonly name = "No Email Provider Configured";

  isConfigured(): boolean {
    return false;
  }

  async verifyConnection() {
    return {
      ok: false,
      detail: "No outbound email provider is selected. Choose Gmail API, Resend, or SMTP in Settings.",
    };
  }

  async send(): Promise<never> {
    throw new Error(
      "Outbound email sending is disabled because no compliant email provider is configured."
    );
  }
}

const registry: Record<EmailProviderType, EmailProviderAdapter> = {
  none: new DisabledEmailAdapter(),
  gmail: new GmailEmailAdapter(),
  resend: new ResendEmailAdapter(),
  smtp: new SmtpEmailAdapter(),
};

export function getEmailAdapter(provider: EmailProviderType): EmailProviderAdapter {
  return registry[provider] || registry.none;
}

export function isProviderReady(settings: UserSettingsPublic, apiKey: string | null): boolean {
  return getEmailAdapter(settings.email_provider).isConfigured(settings, apiKey);
}
