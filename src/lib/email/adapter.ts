import type { EmailProviderType, UserSettingsPublic } from "../types";

export interface EmailSendPayload {
  fromName: string;
  fromEmail: string;
  to: string;
  subject: string;
  text: string;
  headers?: Record<string, string>;
}

export interface EmailSendResult {
  provider: EmailProviderType;
  messageId: string;
  accepted: boolean;
}

export interface EmailProviderAdapter {
  readonly id: EmailProviderType;
  readonly name: string;
  isConfigured(settings: UserSettingsPublic, apiKey: string | null): boolean;
  verifyConnection(settings: UserSettingsPublic, apiKey: string | null): Promise<{ ok: boolean; detail: string }>;
  send(payload: EmailSendPayload, settings: UserSettingsPublic, apiKey: string | null): Promise<EmailSendResult>;
}
