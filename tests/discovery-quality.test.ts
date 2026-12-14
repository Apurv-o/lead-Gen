import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
  }),
}));

import { GET as getLeads } from "../src/app/api/leads/route";
import { encryptSecret } from "../src/lib/crypto";
import { SqliteRepository } from "../src/lib/db/sqlite-repo";
import { runDiscoveryPipeline } from "../src/lib/pipeline/discovery";
import { isExcludedOrIrrelevantResult } from "../src/lib/search/strategies";

describe("Strict 80+ lead quality filtering, deduplication & honest target reporting", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aurvon-quality-"));
  const dbFile = path.join(tmpDir, "quality.db");

  beforeAll(() => {
    process.env.LOCAL_SQLITE_PATH = dbFile;
    delete process.env.GEMINI_API_KEY;
    delete process.env.TAVILY_API_KEY;
    delete process.env.AUTH_REQUIRED;
    delete process.env.AUTH_ADMIN_PASSWORD;
  });

  afterAll(() => {
    vi.unstubAllGlobals();
    delete process.env.LOCAL_SQLITE_PATH;
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore WAL lock on Windows
    }
  });

  it("excludes directories, social media, job listings, gov sites, and PDFs", () => {
    expect(isExcludedOrIrrelevantResult("yelp.com", "https://yelp.com/biz/acme", "Acme on Yelp")).toBe(true);
    expect(isExcludedOrIrrelevantResult("acme.com", "https://acme.com/careers/engineer", "Open Roles")).toBe(true);
    expect(isExcludedOrIrrelevantResult("agency.gov", "https://agency.gov/services", "Gov Site")).toBe(true);
    expect(isExcludedOrIrrelevantResult("acme.com", "https://acme.com/top-10-firms", "Top 10 Accounting Firms")).toBe(true);
    expect(isExcludedOrIrrelevantResult("harborcpa.com", "https://harborcpa.com", "Harbor CPA & Advisory")).toBe(false);
  });

  it("deduplicates domains, keeps unverified <80, separates qualified_80 view, and never inflates to reach targetCount", async () => {
    const repo = new SqliteRepository();
    const ws = await repo.ensureDefaultWorkspace();

    await repo.createProviderConfig({
      organization_id: ws.organizationId,
      category: "search",
      provider_type: "tavily",
      label: "Tavily Quality Test",
      priority_role: "primary",
      api_key_encrypted: encryptSecret("tvly-test-key"),
    });
    await repo.createProviderConfig({
      organization_id: ws.organizationId,
      category: "ai",
      provider_type: "openai",
      label: "OpenAI Quality Test",
      priority_role: "primary",
      model: "gpt-4o",
      screening_model: "gpt-4o-mini",
      api_key_encrypted: encryptSecret("sk-test-openai-key"),
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);

        if (url.includes("api.tavily.com/search")) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  title: "Top 10 Accounting Firms - Yelp",
                  url: "https://www.yelp.com/biz/top-accounting",
                  content: "Directory listing.",
                },
                {
                  title: "Harbor Careers Page",
                  url: "https://harbortax.example/careers",
                  content: "Join our team.",
                },
                {
                  title: "Beacon Accounting LLC",
                  url: "http://beaconaccounting.com",
                  content: "Small accounting and tax advisory firm in Austin serving SMBs.",
                },
                {
                  title: "Beacon Accounting Duplicate",
                  url: "https://www.beaconaccounting.com/about",
                  content: "Duplicate domain check.",
                },
                {
                  title: "Broken Site Consulting",
                  url: "https://brokenconsulting.com",
                  content: "Consulting site that times out.",
                },
              ],
            }),
            { status: 200 }
          );
        }

        if (url.includes("beaconaccounting.com/robots.txt")) {
          return new Response("User-agent: *\nAllow: /", { status: 200 });
        }
        if (url.includes("beaconaccounting.com")) {
          return new Response(
            `<html><head><title>Beacon Accounting LLC</title></head>
             <body>
               <h1>Beacon Accounting & Tax Advisory</h1>
               <p>Download PDF intake form and fax signed tax questionnaires to our Austin office.</p>
               <a href="/contact">Contact Us</a>
               <a href="mailto:hello@beaconaccounting.com">hello@beaconaccounting.com</a>
             </body></html>`,
            { status: 200, headers: { "Content-Type": "text/html" } }
          );
        }
        if (url.includes("brokenconsulting.com")) {
          return new Response("Service Unavailable", { status: 503 });
        }

        if (url.includes("api.openai.com/v1/chat/completions")) {
          const rawBody = String(init?.body || "");
          const isScreening = rawBody.includes("Screen this B2B prospect");
          if (isScreening) {
            return new Response(
              JSON.stringify({
                choices: [
                  {
                    message: {
                      content: JSON.stringify({
                        relevant_b2b_business: true,
                        needs_aurvon_services_likely: true,
                        estimated_potential: "high",
                        quick_fit_reason: "Active accounting firm with non-HTTPS and manual PDF intake.",
                      }),
                    },
                  },
                ],
                usage: { prompt_tokens: 150, completion_tokens: 40 },
              }),
              { status: 200 }
            );
          }

          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      business_summary: "Small accounting & tax firm in Austin.",
                      industry: "Professional Services",
                      target_customers: "Local SMBs",
                      has_website: true,
                      has_verified_evidence: rawBody.includes("beaconaccounting.com"),
                      confidence_level: rawBody.includes("beaconaccounting.com") ? "high" : "low",
                      evidence_summary:
                        "Homepage served without viewport tag and uses downloadable PDF/fax intake forms instead of a client portal.",
                      specific_problem: "Manual PDF/fax tax intake and missing mobile viewport tag",
                      recommended_service: "Website Development and Redesign",
                      website_quality_indicators: ["Missing viewport meta", "Manual PDF form cue"],
                      observed_facts: ["No viewport meta tag detected", "PDF/fax intake text observed"],
                      ai_hypotheses: ["Hypothesis: Client intake portal could replace faxed forms"],
                      potential_ux_issues: ["No responsive viewport meta tag"],
                      automation_opportunities: ["Digital client tax intake workflow"],
                      custom_software_requirements: ["Secure tax document upload portal"],
                      saas_integration_opportunities: ["CRM & accounting software sync"],
                      relevant_aurvon_services: [
                        "Website Development and Redesign",
                        "Business Workflow Automation",
                      ],
                      opportunity_summary: "Replace PDF/fax workflow and modernize non-responsive website.",
                      scoring: {
                        service_fit_score: 23,
                        verified_problems_score: 22,
                        growth_potential_score: 16,
                        service_need_score: 18,
                        explanation: "Strong fit backed by verified HTML and manual workflow cues.",
                      },
                    }),
                  },
                },
              ],
              usage: { prompt_tokens: 600, completion_tokens: 220 },
            }),
            { status: 200 }
          );
        }

        return new Response("", { status: 404 });
      })
    );

    const runResult = await runDiscoveryPipeline({
      repo,
      organizationId: ws.organizationId,
      actorId: ws.profileId,
      keywords: "accounting firms Austin",
      country: "United States",
      industry: "Professional Services",
      websiteAvailability: "any",
      targetCount: 5,
      minScore: 80,
      runAiResearch: true,
      useCheapScreening: true,
    });

    // Only beaconaccounting.com meets strict 80+ + verified evidence
    expect(runResult.qualifiedCount).toBe(1);
    expect(runResult.leads[0].domain).toBe("beaconaccounting.com");
    expect(runResult.leads[0].lead_score).toBeGreaterThanOrEqual(80);
    expect(runResult.leads[0].verification_status).toBe("verified");
    expect(runResult.duplicatesSkipped).toBeGreaterThanOrEqual(1);
    expect(runResult.filteredOut).toBeGreaterThanOrEqual(2);
    expect(runResult.shortfallNote).toContain("Found 1 verified 80+ qualified leads (target was 5)");

    // brokenconsulting.com could not load -> never qualified, capped <80, marked unverified
    const brokenLead = await repo.getLeadByDomain(ws.organizationId, "brokenconsulting.com");
    expect(brokenLead).not.toBeNull();
    expect(brokenLead!.lead_score).toBeLessThan(80);
    expect(brokenLead!.verification_status).toBe("unverified");

    // Verify Qualified Leads API view strictly excludes unverified & <80 leads
    const qualRes = await getLeads(new Request("http://localhost/api/leads?qualityView=qualified_80"));
    const qualJson = await qualRes.json();
    expect(qualJson.leads.map((l: { domain: string }) => l.domain)).toEqual(["beaconaccounting.com"]);

    const unqualRes = await getLeads(new Request("http://localhost/api/leads?qualityView=unqualified"));
    const unqualJson = await unqualRes.json();
    expect(unqualJson.leads.some((l: { domain: string }) => l.domain === "brokenconsulting.com")).toBe(true);
  });
});
