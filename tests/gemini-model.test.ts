import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
  }),
}));

import { POST as postDraft } from "../src/app/api/draft/route";
import { POST as postLeads } from "../src/app/api/leads/route";
import { POST as postLeadResearch } from "../src/app/api/leads/[id]/research/route";
import { GET as getSettings, PUT as putSettings } from "../src/app/api/settings/route";
import { POST as testSettings } from "../src/app/api/settings/test/route";
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODELS,
  normalizeGeminiModel,
} from "../src/lib/constants";
import { SqliteRepository } from "../src/lib/db/sqlite-repo";

describe("Gemini model configuration, persistence & propagation", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aurvon-gemini-"));
  const dbFile = path.join(tmpDir, "gemini.db");
  const originalGeminiEnv = process.env.GEMINI_API_KEY;
  const originalGeminiModelEnv = process.env.GEMINI_MODEL;

  beforeAll(() => {
    process.env.LOCAL_SQLITE_PATH = dbFile;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    delete process.env.AUTH_REQUIRED;
    delete process.env.AUTH_ADMIN_PASSWORD;
  });

  afterAll(() => {
    vi.unstubAllGlobals();
    delete process.env.LOCAL_SQLITE_PATH;
    if (originalGeminiEnv !== undefined) process.env.GEMINI_API_KEY = originalGeminiEnv;
    else delete process.env.GEMINI_API_KEY;
    if (originalGeminiModelEnv !== undefined) process.env.GEMINI_MODEL = originalGeminiModelEnv;
    else delete process.env.GEMINI_MODEL;
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore WAL handle on Windows
    }
  });

  it("defaults to gemini-3.8-flash and migrates retired models", async () => {
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.8-flash");
    expect(GEMINI_MODELS).not.toContain("gemini-2.0-flash");
    expect(GEMINI_MODELS).not.toContain("gemini-2.5-flash");
    expect(GEMINI_MODELS).not.toContain("gemini-1.5-pro");
    expect(normalizeGeminiModel("gemini-2.0-flash")).toBe("gemini-3.8-flash");
    expect(normalizeGeminiModel("gemini-2.5-flash")).toBe("gemini-3.8-flash");
    expect(normalizeGeminiModel("gemini-3.7-flash")).toBe("gemini-3.7-flash");

    const res = await getSettings();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.settings.gemini_model).toBe("gemini-3.8-flash");
  });

  it("persists selected model across restarts and passes it to Test, Research, Scoring & Drafting", async () => {
    // Save encrypted Gemini key + selected supported model
    const saveRes = await putSettings(
      new Request("http://localhost/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gemini_api_key: "AIzaSyTestKeyModelPropagation_4321",
          gemini_model: "gemini-3.7-flash",
        }),
      })
    );
    expect(saveRes.status).toBe(200);
    const saveJson = await saveRes.json();
    expect(saveJson.settings.gemini_model).toBe("gemini-3.7-flash");
    expect(saveJson.settings.secrets.gemini.configured).toBe(true);
    expect(saveJson.settings.secrets.gemini.maskedHint).toBe("••••4321");

    // Simulate application restart using a fresh repository instance reading the same DB
    const restartedRepo = new SqliteRepository();
    const ws = await restartedRepo.ensureDefaultWorkspace();
    const restartedSettings = await restartedRepo.getSettings(ws.organizationId);
    expect(restartedSettings.gemini_model).toBe("gemini-3.7-flash");
    const resolvedSecrets = await restartedRepo.getResolvedSecrets(ws.organizationId);
    expect(resolvedSecrets.geminiApiKey).toBe("AIzaSyTestKeyModelPropagation_4321");

    const calledUrls: string[] = [];
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);

      if (url.includes("generateContent")) {
        if (url.includes("gemini-3.5-flash-missing")) {
          return new Response(
            JSON.stringify({
              error: { message: "models/gemini-3.5-flash-missing is not found for API version v1beta" },
            }),
            { status: 404, headers: { "Content-Type": "application/json" } }
          );
        }

        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        status: "ok",
                        business_summary: "Accounting firm serving SMBs.",
                        industry: "Professional Services",
                        target_customers: "Small businesses",
                        has_website: true,
                        website_quality_indicators: ["HTTPS active"],
                        observed_facts: ["HTTPS observed"],
                        ai_hypotheses: ["Hypothesis: client portal opportunity"],
                        potential_ux_issues: [],
                        automation_opportunities: ["Client onboarding automation"],
                        custom_software_requirements: ["Document intake portal"],
                        saas_integration_opportunities: ["Xero integration"],
                        relevant_aurvon_services: ["Custom Web Applications"],
                        opportunity_summary: "Client onboarding portal.",
                        scoring: {
                          industry_relevance_score: 20,
                          technology_opportunity_score: 18,
                          software_requirement_score: 16,
                          growth_signals_score: 10,
                          explanation: "Strong fit indicators.",
                        },
                        subject: "Client onboarding portal for Acme",
                        body: "Hello Acme team, we noticed your accounting site and build client portals.\n\nAURVON TECH\nWebsite: https://aurvontech.online",
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response("", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    // 1. Test Gemini uses saved model gemini-3.7-flash
    const testRes = await testSettings(
      new Request("http://localhost/api/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service: "gemini" }),
      })
    );
    const testJson = await testRes.json();
    expect(testJson.ok).toBe(true);
    expect(testJson.model).toBe("gemini-3.7-flash");
    expect(calledUrls[0]).toContain("/models/gemini-3.7-flash:generateContent");

    // 2. Test explicit error reporting includes the actual model ID on 404
    const errTestRes = await testSettings(
      new Request("http://localhost/api/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service: "gemini", model: "gemini-3.5-flash-missing" }),
      })
    );
    const errTestJson = await errTestRes.json();
    expect(errTestJson.ok).toBe(false);
    expect(errTestJson.detail).toContain("HTTP 404");
    expect(errTestJson.detail).toContain('model "gemini-3.5-flash-missing"');

    // 3. Create lead and run AI research + scoring using saved gemini-3.7-flash
    const leadRes = await postLeads(
      new Request("http://localhost/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: "Acme Accounting",
          website: "https://acmeaccounting.example",
          country: "United States",
          industry: "Professional Services",
          public_email: "hello@acmeaccounting.example",
          enrichWebsite: false,
        }),
      })
    );
    const { lead } = await leadRes.json();

    const researchRes = await postLeadResearch(
      new Request(`http://localhost/api/leads/${lead.id}/research`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reextractWebsite: false }),
      }),
      { params: Promise.resolve({ id: lead.id }) }
    );
    expect(researchRes.status).toBe(200);
    const researchJson = await researchRes.json();
    expect(researchJson.aiUsed).toBe(true);
    expect(researchJson.research.model_used).toBe("gemini-3.7-flash");
    expect(calledUrls[calledUrls.length - 1]).toContain("/models/gemini-3.7-flash:generateContent");

    // 4. Generate AI email draft using saved gemini-3.7-flash
    const draftRes = await postDraft(
      new Request("http://localhost/api/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead_id: lead.id,
          style: "professional",
          use_ai: true,
          save_as_draft: true,
        }),
      })
    );
    expect(draftRes.status).toBe(200);
    expect(calledUrls[calledUrls.length - 1]).toContain("/models/gemini-3.7-flash:generateContent");

    // Verify encrypted Gemini key stayed preserved across model update & usage
    const finalSettings = await (await getSettings()).json();
    expect(finalSettings.settings.secrets.gemini.configured).toBe(true);
    expect(finalSettings.settings.secrets.gemini.maskedHint).toBe("••••4321");
    expect(finalSettings.settings.gemini_model).toBe("gemini-3.7-flash");
  });
});
