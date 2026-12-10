import { generateEmailWithGemini, renderTemplateDraft } from "../ai/gemini";
import type { DatabaseRepository } from "../db/repository";
import { fetchRecentGmailSenders } from "../email/gmail";
import { dispatchOutreachMessage, recordOutreachOutcome } from "../pipeline/outreach";
import { runResearchForLead } from "../pipeline/discovery";
import type { BackgroundJob } from "../types";

export interface JobBatchSummary {
  claimed: number;
  completed: number;
  failed: number;
  results: Array<{ jobId: string; jobType: string; status: "completed" | "failed"; detail: unknown }>;
}

async function executeJob(repo: DatabaseRepository, job: BackgroundJob): Promise<Record<string, unknown>> {
  const orgId = job.organization_id;

  if (job.job_type === "enrich_and_research_lead") {
    const leadId = String(job.payload_json.lead_id || "");
    if (!leadId) throw new Error("Missing payload.lead_id");
    const lead = await repo.getLeadById(orgId, leadId);
    if (!lead) throw new Error(`Lead ${leadId} not found`);
    const out = await runResearchForLead({
      repo,
      organizationId: orgId,
      lead,
      actorId: String(job.payload_json.actor_id || "worker"),
      reextractWebsite: Boolean(job.payload_json.reextract_website ?? true),
    });
    return {
      lead_id: out.lead.id,
      score: out.scoreRecord.total_score,
      ai_used: out.aiUsed,
    };
  }

  if (job.job_type === "process_scheduled_outreach") {
    const messages = await repo.listOutreachMessages(orgId, { status: "scheduled" });
    const now = new Date().toISOString();
    let sentCount = 0;
    let blockedCount = 0;

    for (const msg of messages) {
      if (msg.scheduled_for && msg.scheduled_for > now) continue;
      const res = await dispatchOutreachMessage({
        repo,
        organizationId: orgId,
        messageId: msg.id,
        actorId: "worker",
        actorType: "worker",
      });
      if (res.sent) sentCount += 1;
      else blockedCount += 1;
    }

    return { checked: messages.length, sent: sentCount, blocked: blockedCount };
  }

  if (job.job_type === "schedule_due_follow_ups") {
    const followUps = await repo.listFollowUps(orgId, "scheduled");
    const now = new Date().toISOString();
    const settings = await repo.getSettings(orgId);
    const secrets = await repo.getResolvedSecrets(orgId);
    const templates = await repo.listEmailTemplates(orgId);
    const followUpTpl = templates.find((t) => t.category === "follow_up") || templates[0];

    let processed = 0;
    let cancelled = 0;

    for (const fu of followUps) {
      if (fu.scheduled_for > now) continue;
      const lead = await repo.getLeadById(orgId, fu.lead_id);
      if (
        !lead ||
        ["replied", "interested", "not_interested", "converted", "disqualified", "do_not_contact"].includes(
          lead.status
        )
      ) {
        await repo.updateFollowUp(orgId, fu.id, {
          status: "cancelled",
          cancellation_reason: "Lead status no longer eligible for follow-up",
          completed_at: now,
        });
        cancelled += 1;
        continue;
      }

      const suppressed = await repo.isSuppressed(orgId, lead.public_email, lead.domain);
      if (suppressed) {
        await repo.updateFollowUp(orgId, fu.id, {
          status: "cancelled",
          cancellation_reason: `Suppressed (${suppressed.reason})`,
          completed_at: now,
        });
        cancelled += 1;
        continue;
      }

      const campaign = fu.campaign_id ? await repo.getCampaignById(orgId, fu.campaign_id) : null;
      if (campaign && campaign.status === "paused") {
        continue;
      }

      const research = (await repo.listLeadResearch(orgId, lead.id))[0] ?? null;
      const style = campaign?.email_style || "friendly";
      let subject = `Following up — ${lead.company_name}`;
      let body = "";

      if (secrets.geminiApiKey) {
        const draft = await generateEmailWithGemini({
          apiKey: secrets.geminiApiKey,
          model: settings.gemini_model,
          lead,
          research,
          style,
          stepNumber: fu.step_number,
          senderName: settings.sender_name,
        });
        subject = draft.subject;
        body = draft.body;
      } else if (followUpTpl) {
        const rendered = renderTemplateDraft({
          subjectTemplate: followUpTpl.subject_template,
          bodyTemplate: followUpTpl.body_template,
          lead,
          research,
          senderName: settings.sender_name,
        });
        subject = rendered.subject;
        body = rendered.body;
      } else {
        body = `Hi ${lead.company_name} team,\n\nFollowing up briefly on my previous note regarding ${lead.opportunity_summary || "your digital workflow"}.\n\nAURVON TECH\nWebsite: https://aurvontech.online`;
      }

      const requireApproval = campaign?.require_human_approval ?? settings.require_human_approval;
      await repo.createOutreachMessage({
        organization_id: orgId,
        campaign_id: fu.campaign_id,
        lead_id: lead.id,
        step_number: fu.step_number,
        style,
        recipient_email: lead.public_email,
        subject,
        body,
        status: requireApproval ? "pending_approval" : "scheduled",
        approval_status: requireApproval ? "pending" : "approved",
        scheduled_for: now,
      });

      await repo.updateFollowUp(orgId, fu.id, {
        status: "queued",
        completed_at: now,
      });
      processed += 1;
    }

    return { due_checked: followUps.length, drafted_or_queued: processed, cancelled };
  }

  if (job.job_type === "sync_provider_replies") {
    const settings = await repo.getSettings(orgId);
    const secrets = await repo.getResolvedSecrets(orgId);
    if (settings.email_provider !== "gmail") {
      return { synced: 0, note: "Inbox reply polling currently supports Gmail API OAuth2." };
    }
    const senders = await fetchRecentGmailSenders(secrets.emailApiKey);
    if (senders.length === 0) return { synced: 0, senders_checked: 0 };

    const { leads } = await repo.listLeads(orgId, { status: "contacted", limit: 300 });
    let matched = 0;
    for (const lead of leads) {
      if (lead.public_email && senders.includes(lead.public_email.toLowerCase())) {
        await recordOutreachOutcome({
          repo,
          organizationId: orgId,
          leadId: lead.id,
          eventType: "replied",
          actorType: "worker",
          metadata: { source: "gmail_inbox_sync", sender: lead.public_email },
        });
        matched += 1;
      }
    }
    return { senders_checked: senders.length, replies_detected: matched };
  }

  throw new Error(`Unsupported job_type: ${job.job_type}`);
}

export async function processDueBackgroundJobs(repo: DatabaseRepository, limit = 10): Promise<JobBatchSummary> {
  const claimed = await repo.claimDueJobs(limit);
  let completed = 0;
  let failed = 0;
  const results: JobBatchSummary["results"] = [];

  for (const job of claimed) {
    try {
      const out = await executeJob(repo, job);
      await repo.completeJob(job.id, out);
      completed += 1;
      results.push({ jobId: job.id, jobType: job.job_type, status: "completed", detail: out });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Job execution error";
      await repo.failJob(job.id, msg);
      failed += 1;
      results.push({ jobId: job.id, jobType: job.job_type, status: "failed", detail: msg });
    }
  }

  return { claimed: claimed.length, completed, failed, results };
}
