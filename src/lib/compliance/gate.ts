import { JURISDICTION_COMPLIANCE_NOTES } from "../constants";
import type { DatabaseRepository } from "../db/repository";
import { getEmailAdapter } from "../email/registry";
import type { Campaign, Lead, OutreachMessage, UserSettingsPublic } from "../types";

export interface ComplianceCheckResult {
  passed: boolean;
  reasons: string[];
  warnings: string[];
  jurisdictionNote: string;
  unsubscribeUrl: string;
}

export function buildUnsubscribeUrl(token: string): string {
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${baseUrl}/unsubscribe?token=${encodeURIComponent(token)}`;
}

export function ensureComplianceFooter(
  body: string,
  unsubscribeUrl: string,
  physicalAddress: string
): string {
  const parts = [body.trim()];
  if (!body.includes(unsubscribeUrl) && !body.includes("/unsubscribe?token=")) {
    parts.push(`---\nTo opt out of future messages from AURVON TECH, unsubscribe here: ${unsubscribeUrl}`);
  }
  if (physicalAddress.trim() && !body.includes(physicalAddress.trim())) {
    parts.push(`Mailing address: ${physicalAddress.trim()}`);
  }
  return parts.join("\n");
}

export function getJurisdictionNote(country: string): string {
  const normalized = country.trim();
  if (JURISDICTION_COMPLIANCE_NOTES[normalized]) {
    return JURISDICTION_COMPLIANCE_NOTES[normalized];
  }
  const euCountries = ["Germany", "France", "Netherlands", "Spain", "Italy", "Ireland", "Sweden", "Switzerland"];
  if (euCountries.includes(normalized)) {
    return JURISDICTION_COMPLIANCE_NOTES["European Union"];
  }
  return "Verify local electronic marketing and B2B privacy laws prior to sending.";
}

export async function evaluateComplianceGate(input: {
  repo: DatabaseRepository;
  organizationId: string;
  message: OutreachMessage;
  lead: Lead;
  settings: UserSettingsPublic;
  emailApiKey: string | null;
  campaign?: Campaign | null;
}): Promise<ComplianceCheckResult> {
  const { repo, organizationId, message, lead, settings, emailApiKey, campaign } = input;
  const reasons: string[] = [];
  const warnings: string[] = [];

  const recipientEmail = (message.recipient_email || lead.public_email || "").trim().toLowerCase();
  if (!recipientEmail || !recipientEmail.includes("@")) {
    reasons.push("Missing valid recipient email address.");
  }

  // 1. Provider check
  const adapter = getEmailAdapter(settings.email_provider);
  if (settings.email_provider === "none" || !adapter.isConfigured(settings, emailApiKey)) {
    reasons.push(
      `Email provider (${settings.email_provider}) is not configured with active credentials and sender identity.`
    );
  }

  // 2. Sender identity & authentication check
  if (!settings.sender_email?.trim() || !settings.sender_name?.trim()) {
    reasons.push("Sender identity (sender_name and sender_email) must be configured in Settings.");
  }
  if (!settings.spf_verified || !settings.dkim_verified || !settings.dmarc_verified) {
    reasons.push(
      "Sender authentication incomplete: verify SPF, DKIM, and DMARC records in Settings before sending."
    );
  }

  // 3. Lawful basis & physical address
  if (!settings.compliance_lawful_basis?.trim()) {
    reasons.push("Lawful basis / consent framework documentation is missing in Settings.");
  }
  if (!settings.physical_address?.trim()) {
    reasons.push("Sender physical mailing address is required in Settings for commercial email compliance.");
  }

  // 4. Human approval requirement
  const approvalRequired = campaign?.require_human_approval ?? settings.require_human_approval;
  if (approvalRequired && message.approval_status !== "approved") {
    reasons.push("Human approval is required before sending this message.");
  }

  // 5. Lead status safeguards
  if (["do_not_contact", "disqualified", "not_interested", "replied", "converted"].includes(lead.status)) {
    reasons.push(`Lead status '${lead.status}' blocks outbound sending.`);
  }

  // 6. Global suppression list check
  if (recipientEmail) {
    const suppressed = await repo.isSuppressed(organizationId, recipientEmail, lead.domain);
    if (suppressed) {
      reasons.push(
        `Recipient or domain is on the global suppression list (reason: ${suppressed.reason}).`
      );
    }
  }

  // 7. Duplicate recipient protection
  if (recipientEmail) {
    const duplicate = await repo.hasDuplicateOutreach(
      organizationId,
      lead.id,
      recipientEmail,
      message.step_number
    );
    if (duplicate) {
      reasons.push(
        `Duplicate protection: step ${message.step_number} was already sent or scheduled for this prospect/recipient.`
      );
    }
  }

  // 8. Daily sending limits
  const sentToday = await repo.countSentToday(organizationId);
  const effectiveLimit = campaign
    ? Math.min(settings.daily_sending_limit, campaign.daily_limit)
    : settings.daily_sending_limit;
  if (sentToday >= effectiveLimit) {
    reasons.push(
      `Daily sending limit reached (${sentToday}/${effectiveLimit} sent today).`
    );
  }

  const jurisdictionNote = getJurisdictionNote(lead.country);
  if (["Germany", "Canada", "Australia"].includes(lead.country)) {
    warnings.push(jurisdictionNote);
  }

  return {
    passed: reasons.length === 0,
    reasons,
    warnings,
    jurisdictionNote,
    unsubscribeUrl: buildUnsubscribeUrl(message.unsubscribe_token),
  };
}
