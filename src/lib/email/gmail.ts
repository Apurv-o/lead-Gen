import type { UserSettingsPublic } from "../types";
import type { EmailProviderAdapter, EmailSendPayload, EmailSendResult } from "./adapter";

interface GmailCreds {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

function parseGmailCreds(apiKey: string | null): GmailCreds | null {
  const envClientId = process.env.GMAIL_CLIENT_ID?.trim() || "";
  const envClientSecret = process.env.GMAIL_CLIENT_SECRET?.trim() || "";
  const envRefresh = process.env.GMAIL_REFRESH_TOKEN?.trim() || "";

  if (apiKey && apiKey.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(apiKey) as Partial<GmailCreds>;
      if (parsed.clientId && parsed.clientSecret && parsed.refreshToken) {
        return {
          clientId: parsed.clientId,
          clientSecret: parsed.clientSecret,
          refreshToken: parsed.refreshToken,
        };
      }
    } catch {
      // fall through
    }
  }

  const refreshToken = apiKey?.trim() || envRefresh;
  if (envClientId && envClientSecret && refreshToken) {
    return { clientId: envClientId, clientSecret: envClientSecret, refreshToken };
  }
  return null;
}

async function fetchAccessToken(creds: GmailCreds): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      refresh_token: creds.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new Error(`Gmail OAuth2 token refresh failed (${res.status}): ${err.slice(0, 150)}`);
  }
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error("Gmail OAuth2 response missing access_token.");
  return json.access_token;
}

function encodeRfc2822(payload: EmailSendPayload): string {
  const lines = [
    `From: "${payload.fromName.replace(/"/g, "")}" <${payload.fromEmail}>`,
    `To: ${payload.to}`,
    `Subject: ${payload.subject}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    ...(payload.headers
      ? Object.entries(payload.headers).map(([k, v]) => `${k}: ${v}`)
      : []),
    "",
    payload.text,
  ];
  return Buffer.from(lines.join("\r\n")).toString("base64url");
}

export class GmailEmailAdapter implements EmailProviderAdapter {
  readonly id = "gmail" as const;
  readonly name = "Gmail API (OAuth2)";

  isConfigured(settings: UserSettingsPublic, apiKey: string | null): boolean {
    return Boolean(settings.sender_email && parseGmailCreds(apiKey));
  }

  async verifyConnection(settings: UserSettingsPublic, apiKey: string | null) {
    const creds = parseGmailCreds(apiKey);
    if (!creds) {
      return {
        ok: false,
        detail: "Missing GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, or GMAIL_REFRESH_TOKEN (or JSON credential bundle in Settings).",
      };
    }
    const token = await fetchAccessToken(creds);
    const profileRes = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!profileRes.ok) {
      return { ok: false, detail: `Gmail profile verification failed (${profileRes.status}).` };
    }
    const profile = (await profileRes.json()) as { emailAddress?: string };
    return {
      ok: true,
      detail: `Connected to Gmail account ${profile.emailAddress || settings.sender_email}.`,
    };
  }

  async send(
    payload: EmailSendPayload,
    _settings: UserSettingsPublic,
    apiKey: string | null
  ): Promise<EmailSendResult> {
    const creds = parseGmailCreds(apiKey);
    if (!creds) {
      throw new Error("Gmail OAuth2 credentials are not configured.");
    }
    const token = await fetchAccessToken(creds);
    const raw = encodeRfc2822(payload);
    const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ raw }),
    });
    if (!res.ok) {
      const err = await res.text().catch(() => "");
      throw new Error(`Gmail send failed (${res.status}): ${err.slice(0, 200)}`);
    }
    const data = (await res.json()) as { id?: string };
    return {
      provider: "gmail",
      messageId: data.id || `gmail-${Date.now()}`,
      accepted: true,
    };
  }
}

export async function fetchRecentGmailSenders(apiKey: string | null): Promise<string[]> {
  const creds = parseGmailCreds(apiKey);
  if (!creds) return [];
  const token = await fetchAccessToken(creds);
  const listRes = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages?q=in:inbox+newer_than:7d&maxResults=20",
    { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12000) }
  );
  if (!listRes.ok) return [];
  const listData = (await listRes.json()) as { messages?: Array<{ id: string }> };
  const senders: string[] = [];
  for (const m of (listData.messages || []).slice(0, 15)) {
    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=From`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) }
    );
    if (!msgRes.ok) continue;
    const msgData = (await msgRes.json()) as {
      payload?: { headers?: Array<{ name: string; value: string }> };
    };
    const fromHeader = msgData.payload?.headers?.find((h) => h.name.toLowerCase() === "from")?.value || "";
    const match = fromHeader.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    if (match) senders.push(match[0].toLowerCase());
  }
  return [...new Set(senders)];
}
