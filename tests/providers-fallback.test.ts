import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
  }),
}));

import { GET as getProviders, POST as postProvider } from "../src/app/api/providers/route";
import { DELETE as deleteProvider, PATCH as patchProvider } from "../src/app/api/providers/[id]/route";
import { POST as postTestProvider } from "../src/app/api/providers/[id]/test/route";
import { GET as getUsage } from "../src/app/api/usage/route";
import { getAiProviderAdapter } from "../src/lib/ai/providers/implementations";
import { SqliteRepository } from "../src/lib/db/sqlite-repo";
import { executeAiWithFallback, executeSearchWithFallback } from "../src/lib/providers/orchestrator";
import { getUniversalSearchAdapter } from "../src/lib/search/providers/implementations";

describe("Universal providers, adapters, smart fallback & cost tracking", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aurvon-providers-"));
  const dbFile = path.join(tmpDir, "providers.db");

  beforeAll(() => {
    process.env.LOCAL_SQLITE_PATH = dbFile;
    delete process.env.GEMINI_API_KEY;
    delete process.env.TAVILY_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.BRAVE_SEARCH_API_KEY;
    delete process.env.AUTH_REQUIRED;
    delete process.env.AUTH_ADMIN_PASSWORD;
  });

  afterAll(() => {
    vi.unstubAllGlobals();
    delete process.env.LOCAL_SQLITE_PATH;
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Windows WAL cleanup
    }
  });

  it("supports encrypted CRUD, never exposes keys, and executes real fallback on 429 rate limits", async () => {
    const repo = new SqliteRepository();
    const ws = await repo.ensureDefaultWorkspace();

    // Create Primary OpenAI and Secondary Anthropic + Fallback Brave Search via API
    const createOpenAi = await postProvider(
      new Request("http://localhost/api/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "ai",
          provider_type: "openai",
          label: "OpenAI Primary",
          priority_role: "primary",
          model: "gpt-4o",
          screening_model: "gpt-4o-mini",
          api_key: "sk-openai-secret-key-9988",
        }),
      })
    );
    expect(createOpenAi.status).toBe(201);
    const openAiJson = await createOpenAi.json();
    expect(JSON.stringify(openAiJson)).not.toContain("sk-openai-secret-key-9988");
    expect(openAiJson.provider.has_key).toBe(true);
    expect(openAiJson.provider.masked_hint).toBe("••••9988");

    const createClaude = await postProvider(
      new Request("http://localhost/api/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "ai",
          provider_type: "anthropic",
          label: "Claude Fallback",
          priority_role: "fallback",
          model: "claude-3-7-sonnet-latest",
          screening_model: "claude-3-5-haiku-latest",
          api_key: "sk-ant-secret-key-5544",
        }),
      })
    );
    expect(createClaude.status).toBe(201);
    const claudeJson = await createClaude.json();

    const createBrave = await postProvider(
      new Request("http://localhost/api/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "search",
          provider_type: "brave",
          label: "Brave Primary",
          priority_role: "primary",
          api_key: "BSA-brave-secret-7766",
        }),
      })
    );
    expect(createBrave.status).toBe(201);
    const braveJson = await createBrave.json();

    const calledEndpoints: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calledEndpoints.push(url);

        if (url.includes("api.openai.com")) {
          // Simulate primary OpenAI rate limit (429) on deep calls, OK on test? No, test Claude first!
          return new Response(
            JSON.stringify({ error: { message: "Rate limit exceeded on OpenAI" } }),
            { status: 429, headers: { "Content-Type": "application/json" } }
          );
        }

        if (url.includes("api.anthropic.com/v1/messages")) {
          const headers = init?.headers as Record<string, string>;
          expect(headers["x-api-key"]).toBe("sk-ant-secret-key-5544");
          return new Response(
            JSON.stringify({
              content: [{ type: "text", text: '{"status":"ok","verified":true}' }],
              usage: { input_tokens: 120, output_tokens: 45 },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        if (url.includes("api.search.brave.com")) {
          return new Response(
            JSON.stringify({
              web: {
                results: [
                  {
                    title: "Northstar Clinic",
                    url: "https://northstarclinic.com",
                    description: "Healthcare clinic needing online booking.",
                  },
                ],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        return new Response("", { status: 404 });
      })
    );

    // Execute AI with automatic fallback: OpenAI fails 429 -> seamlessly routes to Claude Fallback
    const aiResult = await executeAiWithFallback({
      repo,
      organizationId: ws.organizationId,
      prompt: 'Return JSON {"status":"ok"}',
      operation: "deep_research",
      mode: "deep",
    });

    expect(aiResult.response.provider).toBe("anthropic");
    expect(aiResult.attemptedProviders.length).toBe(2);
    expect(aiResult.attemptedProviders[0].ok).toBe(false);
    expect(aiResult.attemptedProviders[1].ok).toBe(true);

    // Test Brave Search provider connection via API endpoint & verify persisted test result
    const braveTestRes = await postTestProvider(
      new Request(`http://localhost/api/providers/${braveJson.provider.id}/test`, { method: "POST" }),
      { params: Promise.resolve({ id: braveJson.provider.id }) }
    );
    expect(braveTestRes.status).toBe(200);
    const braveTestData = await braveTestRes.json();
    expect(braveTestData.ok).toBe(true);

    // Search execution logs usage and returns normalized items
    const searchRes = await executeSearchWithFallback({
      repo,
      organizationId: ws.organizationId,
      query: { keywords: "clinic", country: "United Kingdom", industry: "Healthcare", maxResults: 5 },
    });
    expect(searchRes.providerType).toBe("brave");
    expect(searchRes.results.length).toBe(1);

    // Verify usage logs captured rate_limited OpenAI + success Anthropic + Brave test/search
    const usageRes = await getUsage();
    expect(usageRes.status).toBe(200);
    const usageJson = await usageRes.json();
    expect(usageJson.totalRequests).toBeGreaterThanOrEqual(4);
    expect(usageJson.byProvider.some((p: { provider_type: string }) => p.provider_type === "anthropic")).toBe(true);

    // Disable & delete Claude fallback works cleanly
    const patchRes = await patchProvider(
      new Request(`http://localhost/api/providers/${claudeJson.provider.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_enabled: false }),
      }),
      { params: Promise.resolve({ id: claudeJson.provider.id }) }
    );
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).provider.is_enabled).toBe(false);

    const delRes = await deleteProvider(
      new Request(`http://localhost/api/providers/${openAiJson.provider.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: openAiJson.provider.id }) }
    );
    expect(delRes.status).toBe(200);

    const listRes = await getProviders(new Request("http://localhost/api/providers"));
    const listJson = await listRes.json();
    expect(JSON.stringify(listJson)).not.toContain("sk-ant-secret-key-5544");
    expect(JSON.stringify(listJson)).not.toContain("BSA-brave-secret-7766");
  });

  it("formats requests accurately for DeepSeek, OpenRouter, Groq, Mistral, SerpAPI, Google CSE, Exa, and Custom endpoints", async () => {
    const urlsSeen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        urlsSeen.push(url);

        if (url.includes("serpapi.com")) {
          return new Response(
            JSON.stringify({ organic_results: [{ title: "Acme Co", link: "https://acme.co", snippet: "Co" }] }),
            { status: 200 }
          );
        }
        if (url.includes("googleapis.com/customsearch")) {
          return new Response(
            JSON.stringify({ items: [{ title: "GCSE Co", link: "https://gcse.co", snippet: "GCSE" }] }),
            { status: 200 }
          );
        }
        if (url.includes("api.exa.ai")) {
          return new Response(
            JSON.stringify({ results: [{ title: "Exa Co", url: "https://exa.co", text: "Exa" }] }),
            { status: 200 }
          );
        }
        if (url.includes("custom-search.local")) {
          return new Response(
            JSON.stringify({ results: [{ title: "Custom Co", url: "https://custom.co", snippet: "Custom" }] }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"ok":true}' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          { status: 200 }
        );
      })
    );

    for (const aiType of ["deepseek", "openrouter", "groq", "mistral", "custom_openai"] as const) {
      const out = await getAiProviderAdapter(aiType).generate({
        apiKey: "test-key",
        model: "test-model",
        prompt: "hi",
        baseUrl: aiType === "custom_openai" ? "https://custom-llm.local/v1" : undefined,
      });
      expect(out.provider).toBe(aiType);
    }

    const q = { keywords: "software", country: "United States", industry: "SaaS", maxResults: 3 };
    expect((await getUniversalSearchAdapter("serpapi").search({ query: q, apiKey: "k" })).length).toBe(1);
    expect(
      (await getUniversalSearchAdapter("google_cse").search({ query: q, apiKey: "k", extraConfig: { cx: "cx123" } }))
        .length
    ).toBe(1);
    expect((await getUniversalSearchAdapter("exa").search({ query: q, apiKey: "k" })).length).toBe(1);
    expect(
      (await getUniversalSearchAdapter("custom_search").search({ query: q, apiKey: "k", baseUrl: "https://custom-search.local/search" }))
        .length
    ).toBe(1);

    expect(urlsSeen.some((u) => u.includes("api.deepseek.com"))).toBe(true);
    expect(urlsSeen.some((u) => u.includes("openrouter.ai"))).toBe(true);
    expect(urlsSeen.some((u) => u.includes("api.groq.com"))).toBe(true);
    expect(urlsSeen.some((u) => u.includes("api.mistral.ai"))).toBe(true);
    expect(urlsSeen.some((u) => u.includes("custom-llm.local"))).toBe(true);
    expect(urlsSeen.some((u) => u.includes("cx=cx123"))).toBe(true);
  });
});
