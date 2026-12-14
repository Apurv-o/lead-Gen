import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Mock next/headers cookies() so requireApiSession() runs cleanly outside Next runtime
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
  }),
}));

import { GET as getHealth } from "../src/app/api/health/route";
import { GET as getOverview } from "../src/app/api/overview/route";
import { GET as getLeads, POST as postLeads } from "../src/app/api/leads/route";
import { PATCH as patchScore } from "../src/app/api/leads/[id]/score/route";
import { POST as postDiscover } from "../src/app/api/discover/route";
import { POST as postDraft } from "../src/app/api/draft/route";
import { POST as postCampaign } from "../src/app/api/campaigns/route";
import { POST as postEnroll } from "../src/app/api/campaigns/[id]/enroll/route";
import { POST as postApprove } from "../src/app/api/outreach/[id]/approve/route";
import { POST as postSend } from "../src/app/api/outreach/[id]/send/route";
import { POST as postUnsubscribe } from "../src/app/api/unsubscribe/route";
import { POST as postProcessJobs } from "../src/app/api/jobs/process/route";

describe("Next.js API route integration tests", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aurvon-api-"));
  const dbFile = path.join(tmpDir, "api.db");

  beforeAll(() => {
    process.env.LOCAL_SQLITE_PATH = dbFile;
    delete process.env.TAVILY_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.RESEND_API_KEY;
    delete process.env.AUTH_REQUIRED;
    delete process.env.AUTH_ADMIN_PASSWORD;
  });

  afterAll(() => {
    delete process.env.LOCAL_SQLITE_PATH;
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore locked WAL cleanup on Windows
    }
  });

  it("reports healthy local SQLite mode and zero fake overview data initially", async () => {
    const hRes = await getHealth();
    expect(hRes.status).toBe(200);
    const hJson = await hRes.json();
    expect(hJson.ok).toBe(true);
    expect(hJson.databaseMode).toBe("local_sqlite");

    const oRes = await getOverview();
    expect(oRes.status).toBe(200);
    const oJson = await oRes.json();
    expect(oJson.stats.total_discovered_leads).toBe(0);
    expect(oJson.stats.emails_sent).toBe(0);
  });

  it("refuses to fake discovery or AI drafts when provider keys are unconfigured", async () => {
    const discRes = await postDiscover(
      new Request("http://localhost/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          keywords: "accounting firms",
          country: "United States",
          industry: "Professional Services",
        }),
      })
    );
    expect(discRes.status).toBe(400);
    const discJson = await discRes.json();
    expect(discJson.error).toContain("Search provider");
  });

  it("executes full prospect -> score audit -> campaign -> template draft -> compliance gate -> unsubscribe flow", async () => {
    // 1. Create prospect manually
    const createRes = await postLeads(
      new Request("http://localhost/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: "Summit Logistics Ltd",
          website: "https://summitlogistics.example",
          country: "United Kingdom",
          city: "London",
          industry: "Logistics",
          public_email: "ops@summitlogistics.example",
          description: "Regional freight operator.",
          enrichWebsite: false,
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const { lead } = await createRes.json();
    expect(lead.domain).toBe("summitlogistics.example");

    // 2. Duplicate domain rejected with 409
    const dupRes = await postLeads(
      new Request("http://localhost/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: "Summit Logistics Copy",
          website: "https://www.summitlogistics.example/home",
          country: "United Kingdom",
          industry: "Logistics",
          enrichWebsite: false,
        }),
      })
    );
    expect(dupRes.status).toBe(409);

    // 3. Manual score audit (strict 25/25/20/20/10 criteria)
    const scoreRes = await patchScore(
      new Request(`http://localhost/api/leads/${lead.id}/score`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          service_fit_score: 22,
          verified_problems_score: 21,
          growth_potential_score: 16,
          service_need_score: 16,
          info_completeness_score: 8,
          override_reason: "Confirmed portal opportunity during manual review",
        }),
      }),
      { params: Promise.resolve({ id: lead.id }) }
    );
    expect(scoreRes.status).toBe(200);
    const scoreJson = await scoreRes.json();
    expect(scoreJson.lead.lead_score).toBe(83);
    expect(scoreJson.scoreRecord.classification).toBe("High quality");

    // 4. Create campaign & enroll lead
    const campRes = await postCampaign(
      new Request("http://localhost/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "UK Logistics Outreach",
          target_countries: ["United Kingdom"],
          target_industries: ["Logistics"],
          email_style: "professional",
          daily_limit: 20,
          require_human_approval: true,
        }),
      })
    );
    expect(campRes.status).toBe(201);
    const { campaign } = await campRes.json();

    const enrollRes = await postEnroll(
      new Request(`http://localhost/api/campaigns/${campaign.id}/enroll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadIds: [lead.id] }),
      }),
      { params: Promise.resolve({ id: campaign.id }) }
    );
    expect(enrollRes.status).toBe(200);
    expect((await enrollRes.json()).enrolled).toBe(1);

    // 5. AI draft refuses honestly without GEMINI_API_KEY, template draft succeeds
    const aiDraftRes = await postDraft(
      new Request("http://localhost/api/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead_id: lead.id, use_ai: true }),
      })
    );
    expect(aiDraftRes.status).toBe(400);

    const tplDraftRes = await postDraft(
      new Request("http://localhost/api/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead_id: lead.id,
          campaign_id: campaign.id,
          style: "professional",
          use_ai: false,
          save_as_draft: true,
        }),
      })
    );
    expect(tplDraftRes.status).toBe(200);
    const tplDraftJson = await tplDraftRes.json();
    expect(tplDraftJson.body).toContain("https://aurvontech.online");
    const msgId = tplDraftJson.message.id;
    const unsubToken = tplDraftJson.message.unsubscribe_token;

    // 6. Approve and attempt send (must be blocked 422 because email provider is 'none')
    const appRes = await postApprove(
      new Request(`http://localhost/api/outreach/${msgId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approval_status: "approved" }),
      }),
      { params: Promise.resolve({ id: msgId }) }
    );
    expect(appRes.status).toBe(200);

    const sendRes = await postSend(
      new Request(`http://localhost/api/outreach/${msgId}/send`, { method: "POST" }),
      { params: Promise.resolve({ id: msgId }) }
    );
    expect(sendRes.status).toBe(422);

    // 7. Unsubscribe token works and moves lead to do_not_contact
    const unsubRes = await postUnsubscribe(
      new Request("http://localhost/api/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: unsubToken }),
      })
    );
    expect(unsubRes.status).toBe(200);

    const listRes = await getLeads(new Request("http://localhost/api/leads?status=do_not_contact"));
    const listJson = await listRes.json();
    expect(listJson.leads).toHaveLength(1);
    expect(listJson.leads[0].id).toBe(lead.id);

    // 8. Background job runner executes cleanly
    const workerRes = await postProcessJobs(
      new Request("http://localhost/api/jobs/process", { method: "POST" })
    );
    expect(workerRes.status).toBe(200);
    const workerJson = await workerRes.json();
    expect(workerJson.ok).toBe(true);
    expect(workerJson.failed).toBe(0);
  });
});
