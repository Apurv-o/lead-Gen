import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evaluateComplianceGate } from "../src/lib/compliance/gate";
import { SqliteRepository } from "../src/lib/db/sqlite-repo";
import { recordOutreachOutcome } from "../src/lib/pipeline/outreach";

describe("SQLite repository, compliance gate & stop rules", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aurvon-test-"));
  const dbFile = path.join(tmpDir, "test.db");
  let repo: SqliteRepository;
  let orgId: string;
  let profileId: string;

  beforeAll(async () => {
    process.env.LOCAL_SQLITE_PATH = dbFile;
    process.env.RESEND_API_KEY = "re_test_key_12345";
    repo = new SqliteRepository();
    const ws = await repo.ensureDefaultWorkspace();
    orgId = ws.organizationId;
    profileId = ws.profileId;
  });

  afterAll(() => {
    delete process.env.LOCAL_SQLITE_PATH;
    delete process.env.RESEND_API_KEY;
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Windows SQLite WAL handle may stay open in process
    }
  });

  it("enforces domain uniqueness, audit scoring, and suppression compliance gate", async () => {
    const lead = await repo.createLead({
      organization_id: orgId,
      company_name: "Harbor Accounting",
      website: "https://harboraccounting.example",
      domain: "harboraccounting.example",
      country: "United States",
      city: "Austin",
      industry: "Professional Services",
      description: "Tax and advisory firm.",
      public_email: "partner@harboraccounting.example",
      lead_score: 82,
      status: "qualified",
    });

    await expect(
      repo.createLead({
        organization_id: orgId,
        company_name: "Harbor Duplicate",
        website: "https://www.harboraccounting.example",
        domain: "harboraccounting.example",
        country: "United States",
        industry: "Professional Services",
      })
    ).rejects.toThrow();

    await repo.createLeadScore({
      organization_id: orgId,
      lead_id: lead.id,
      total_score: 77,
      classification: "Potential",
      industry_relevance_score: 20,
      technology_opportunity_score: 18,
      software_requirement_score: 15,
      growth_signals_score: 14,
      contact_availability_score: 10,
      service_fit_score: 20,
      verified_problems_score: 18,
      growth_potential_score: 14,
      service_need_score: 15,
      info_completeness_score: 10,
      confidence_level: "medium",
      ai_provider: "manual_override",
      ai_model: "manual",
      is_verified_evidence: true,
      explanation: "Manual audit adjustment test",
      score_source: "manual_override",
      is_manual_override: true,
      override_reason: "Verified annual tax workflow need",
      adjusted_by: profileId,
    });

    const refreshedLead = await repo.getLeadById(orgId, lead.id);
    expect(refreshedLead?.lead_score).toBe(77);

    // Configure sender compliance settings
    const settings = await repo.updateSettings(orgId, {
      email_provider: "resend",
      sender_name: "AURVON TECH",
      sender_email: "outreach@aurvontech.online",
      sender_domain: "aurvontech.online",
      spf_verified: true,
      dkim_verified: true,
      dmarc_verified: true,
      compliance_lawful_basis: "B2B Legitimate Interest",
      physical_address: "Aurvon Tech, Suite 400, Austin, TX",
      require_human_approval: true,
    });

    const draft = await repo.createOutreachMessage({
      organization_id: orgId,
      lead_id: lead.id,
      step_number: 1,
      style: "professional",
      recipient_email: "partner@harboraccounting.example",
      subject: "Workflow automation for Harbor Accounting",
      body: "Hello team...",
      status: "draft",
      approval_status: "pending",
    });

    // Unapproved message must fail compliance gate
    const secrets = await repo.getResolvedSecrets(orgId);
    const gatePending = await evaluateComplianceGate({
      repo,
      organizationId: orgId,
      message: draft,
      lead: refreshedLead!,
      settings,
      emailApiKey: secrets.emailApiKey,
    });
    expect(gatePending.passed).toBe(false);
    expect(gatePending.reasons.some((r) => r.includes("Human approval"))).toBe(true);

    // Approved message passes compliance gate
    const approved = (await repo.updateOutreachMessage(orgId, draft.id, {
      approval_status: "approved",
      status: "approved",
    }))!;
    const gatePassed = await evaluateComplianceGate({
      repo,
      organizationId: orgId,
      message: approved,
      lead: refreshedLead!,
      settings,
      emailApiKey: secrets.emailApiKey,
    });
    expect(gatePassed.passed).toBe(true);

    // Scheduled follow-ups must cancel immediately upon reply or unsubscribe
    const fu = await repo.createFollowUp({
      organization_id: orgId,
      lead_id: lead.id,
      outreach_message_id: approved.id,
      step_number: 2,
      scheduled_for: new Date(Date.now() + 86400_000).toISOString(),
    });
    expect(fu.status).toBe("scheduled");

    const outcome = await recordOutreachOutcome({
      repo,
      organizationId: orgId,
      leadId: lead.id,
      outreachMessageId: approved.id,
      eventType: "unsubscribed",
      actorType: "recipient",
    });
    expect(outcome.cancelledFollowUps).toBe(1);

    const postLead = await repo.getLeadById(orgId, lead.id);
    expect(postLead?.status).toBe("do_not_contact");
    const suppressed = await repo.isSuppressed(orgId, "partner@harboraccounting.example", "harboraccounting.example");
    expect(suppressed).not.toBeNull();

    // Subsequent compliance check must block suppressed domain
    const gateSuppressed = await evaluateComplianceGate({
      repo,
      organizationId: orgId,
      message: approved,
      lead: postLead!,
      settings,
      emailApiKey: secrets.emailApiKey,
    });
    expect(gateSuppressed.passed).toBe(false);
    expect(gateSuppressed.reasons.some((r) => r.includes("suppression"))).toBe(true);
  });

  it("computes real overview metrics strictly from database rows", async () => {
    const overview = await repo.getOverviewStats(orgId);
    expect(overview.total_discovered_leads).toBe(1);
    expect(overview.emails_sent).toBe(0);
    expect(overview.average_lead_score).toBe(77);
  });
});
