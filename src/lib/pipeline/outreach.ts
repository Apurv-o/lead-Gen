import { ensureComplianceFooter, evaluateComplianceGate } from "../compliance/gate";
import type { DatabaseRepository } from "../db/repository";
import { getEmailAdapter } from "../email/registry";
import type { EmailEvent, OutreachMessage } from "../types";

export async function dispatchOutreachMessage(input: {
  repo: DatabaseRepository;
  organizationId: string;
  messageId: string;
  actorId: string;
  actorType: "user" | "worker";
}): Promise<{
  sent: boolean;
  message: OutreachMessage;
  complianceReasons: string[];
}> {
  const { repo, organizationId, messageId, actorId, actorType } = input;
  const message = await repo.getOutreachMessageById(organizationId, messageId);
  if (!message) throw new Error("Outreach message not found.");

  const lead = await repo.getLeadById(organizationId, message.lead_id);
  if (!lead) throw new Error("Associated lead not found.");

  const settings = await repo.getSettings(organizationId);
  const secrets = await repo.getResolvedSecrets(organizationId);
  const campaign = message.campaign_id
    ? await repo.getCampaignById(organizationId, message.campaign_id)
    : null;

  if (campaign && campaign.status === "paused") {
    return {
      sent: false,
      message,
      complianceReasons: ["Campaign is paused."],
    };
  }

  const gate = await evaluateComplianceGate({
    repo,
    organizationId,
    message,
    lead,
    settings,
    emailApiKey: secrets.emailApiKey,
    campaign,
  });

  if (!gate.passed) {
    const updated =
      (await repo.updateOutreachMessage(organizationId, message.id, {
        compliance_passed: false,
        compliance_notes: gate.reasons,
      })) || message;

    await repo.createActivityLog({
      organization_id: organizationId,
      lead_id: lead.id,
      campaign_id: message.campaign_id,
      actor_type: actorType,
      actor_id: actorId,
      action: "outreach_blocked_by_compliance",
      entity_type: "outreach_message",
      entity_id: message.id,
      details_json: { reasons: gate.reasons },
    });

    return { sent: false, message: updated, complianceReasons: gate.reasons };
  }

  const recipientEmail = (message.recipient_email || lead.public_email || "").trim().toLowerCase();
  const bodyWithCompliance = ensureComplianceFooter(
    message.body,
    gate.unsubscribeUrl,
    settings.physical_address
  );

  const adapter = getEmailAdapter(settings.email_provider);
  const sendResult = await adapter.send(
    {
      fromName: settings.sender_name,
      fromEmail: settings.sender_email,
      to: recipientEmail,
      subject: message.subject,
      text: bodyWithCompliance,
      headers: {
        "List-Unsubscribe": `<${gate.unsubscribeUrl}>`,
      },
    },
    settings,
    secrets.emailApiKey
  );

  const now = new Date().toISOString();
  const updatedMessage =
    (await repo.updateOutreachMessage(organizationId, message.id, {
      recipient_email: recipientEmail,
      body: bodyWithCompliance,
      status: "sent",
      compliance_passed: true,
      compliance_notes: [gate.jurisdictionNote],
      provider: sendResult.provider,
      provider_message_id: sendResult.messageId,
      sent_at: now,
      error_message: null,
    })) || message;

  await repo.createEmailEvent({
    organization_id: organizationId,
    outreach_message_id: message.id,
    campaign_id: message.campaign_id,
    lead_id: lead.id,
    event_type: "sent",
    provider_event_id: sendResult.messageId,
    metadata_json: { provider: sendResult.provider, recipientEmail },
  });

  // Schedule next follow-up if applicable
  const intervals = campaign?.follow_up_intervals_json || settings.follow_up_intervals_json || [1, 4, 8, 14];
  const nextIntervalIndex = message.step_number; // step 1 -> index 1 (e.g. Day 4)
  let nextFollowUpIso: string | null = null;

  if (nextIntervalIndex < intervals.length) {
    const daysOffset = intervals[nextIntervalIndex] - (intervals[nextIntervalIndex - 1] || 1);
    const delayDays = Math.max(1, daysOffset);
    nextFollowUpIso = new Date(Date.now() + delayDays * 24 * 60 * 60 * 1000).toISOString();

    await repo.createFollowUp({
      organization_id: organizationId,
      campaign_id: message.campaign_id,
      lead_id: lead.id,
      outreach_message_id: message.id,
      step_number: message.step_number + 1,
      scheduled_for: nextFollowUpIso,
      status: "scheduled",
    });
  }

  await repo.updateLead(organizationId, lead.id, {
    status: lead.status === "new" || lead.status === "qualified" || lead.status === "researching" ? "contacted" : lead.status,
    last_contact_date: now,
    next_follow_up_date: nextFollowUpIso,
  });

  if (message.campaign_id) {
    await repo.updateCampaignLeadStatus(organizationId, message.campaign_id, lead.id, {
      status: nextFollowUpIso ? "in_progress" : "completed",
      current_step: message.step_number,
      last_sent_at: now,
      next_send_at: nextFollowUpIso,
    });
  }

  await repo.createActivityLog({
    organization_id: organizationId,
    lead_id: lead.id,
    campaign_id: message.campaign_id,
    actor_type: actorType,
    actor_id: actorId,
    action: "outreach_sent",
    entity_type: "outreach_message",
    entity_id: message.id,
    details_json: {
      provider: sendResult.provider,
      messageId: sendResult.messageId,
      step: message.step_number,
    },
  });

  return { sent: true, message: updatedMessage, complianceReasons: [] };
}

/**
 * Records a verified email/engagement outcome and enforces automatic stop rules:
 * immediately stops follow-ups on reply, positive_reply, unsubscribe, or bounce.
 */
export async function recordOutreachOutcome(input: {
  repo: DatabaseRepository;
  organizationId: string;
  leadId: string;
  campaignId?: string | null;
  outreachMessageId?: string | null;
  eventType: EmailEvent["event_type"];
  actorType: "user" | "system" | "worker" | "recipient";
  actorId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<{ cancelledFollowUps: number }> {
  const { repo, organizationId, leadId, campaignId, outreachMessageId, eventType, actorType, actorId, metadata } = input;
  const lead = await repo.getLeadById(organizationId, leadId);
  if (!lead) throw new Error("Lead not found.");

  await repo.createEmailEvent({
    organization_id: organizationId,
    outreach_message_id: outreachMessageId ?? null,
    campaign_id: campaignId ?? lead.assigned_campaign_id,
    lead_id: leadId,
    event_type: eventType,
    metadata_json: metadata || {},
  });

  let cancelledFollowUps = 0;
  const now = new Date().toISOString();

  if (eventType === "replied" || eventType === "positive_reply" || eventType === "meeting_booked") {
    cancelledFollowUps = await repo.cancelPendingFollowUpsForLead(
      organizationId,
      leadId,
      `Stopped automatically after ${eventType}`
    );
    await repo.updateLead(organizationId, leadId, {
      status: eventType === "positive_reply" || eventType === "meeting_booked" ? "interested" : "replied",
      next_follow_up_date: null,
    });
    if (outreachMessageId && eventType !== "meeting_booked") {
      await repo.updateOutreachMessage(organizationId, outreachMessageId, { status: "replied" });
    }
    const targetCampaign = campaignId ?? lead.assigned_campaign_id;
    if (targetCampaign) {
      await repo.updateCampaignLeadStatus(organizationId, targetCampaign, leadId, {
        status: "replied",
        replied_at: now,
        next_send_at: null,
      });
    }
  } else if (eventType === "unsubscribed" || eventType === "complained") {
    cancelledFollowUps = await repo.cancelPendingFollowUpsForLead(
      organizationId,
      leadId,
      `Stopped automatically after ${eventType}`
    );
    await repo.addSuppressionEntry({
      organization_id: organizationId,
      email: lead.public_email,
      domain: lead.domain,
      reason: eventType === "complained" ? "complaint" : "unsubscribed",
      source: actorType,
      notes: `Recorded via ${eventType} event`,
      created_by: actorId ?? null,
    });
    await repo.updateLead(organizationId, leadId, {
      status: "do_not_contact",
      next_follow_up_date: null,
    });
    const targetCampaign = campaignId ?? lead.assigned_campaign_id;
    if (targetCampaign) {
      await repo.updateCampaignLeadStatus(organizationId, targetCampaign, leadId, {
        status: "unsubscribed",
        unsubscribed_at: now,
        next_send_at: null,
      });
    }
  } else if (eventType === "bounced") {
    cancelledFollowUps = await repo.cancelPendingFollowUpsForLead(
      organizationId,
      leadId,
      "Stopped automatically due to email bounce"
    );
    if (lead.public_email) {
      await repo.addSuppressionEntry({
        organization_id: organizationId,
        email: lead.public_email,
        reason: "bounced",
        source: actorType,
        notes: "Hard bounce recorded",
        created_by: actorId ?? null,
      });
    }
    if (outreachMessageId) {
      await repo.updateOutreachMessage(organizationId, outreachMessageId, { status: "bounced" });
    }
    const targetCampaign = campaignId ?? lead.assigned_campaign_id;
    if (targetCampaign) {
      await repo.updateCampaignLeadStatus(organizationId, targetCampaign, leadId, {
        status: "bounced",
        bounced_at: now,
        next_send_at: null,
      });
    }
  }

  await repo.createActivityLog({
    organization_id: organizationId,
    lead_id: leadId,
    campaign_id: campaignId ?? lead.assigned_campaign_id,
    actor_type: actorType,
    actor_id: actorId ?? null,
    action: `email_event_${eventType}`,
    entity_type: "lead",
    entity_id: leadId,
    details_json: { cancelledFollowUps, ...(metadata || {}) },
  });

  return { cancelledFollowUps };
}
