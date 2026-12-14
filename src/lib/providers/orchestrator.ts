import { AI_PROVIDER_CATALOG } from "../constants";
import type { DatabaseRepository } from "../db/repository";
import {
  estimateAiCostUsd,
  ProviderExecutionError,
  type AiCompletionResponse,
} from "../ai/providers/adapter";
import { getAiProviderAdapter } from "../ai/providers/implementations";
import type { SearchQuery, SearchResultItem } from "../search/adapter";
import {
  getUniversalSearchAdapter,
  SearchProviderError,
} from "../search/providers/implementations";
import type { AiProviderType, ApiUsageLog, ProviderConfigPublic, SearchProviderType } from "../types";

export interface AttemptedProviderNote {
  provider_id: string;
  provider_type: string;
  label: string;
  model?: string;
  ok: boolean;
  error?: string;
}

function defaultAiModelFor(type: AiProviderType, mode: "deep" | "screening"): string {
  const entry = AI_PROVIDER_CATALOG.find((p) => p.id === type);
  if (!entry) return "";
  return mode === "screening" ? entry.defaultScreeningModel : entry.defaultModel;
}

function estimateSearchCostUsd(type: SearchProviderType): number {
  switch (type) {
    case "tavily":
    case "exa":
    case "serpapi":
      return 0.005;
    case "brave":
    case "google_cse":
      return 0.003;
    default:
      return 0;
  }
}

export async function executeAiWithFallback(opts: {
  repo: DatabaseRepository;
  organizationId: string;
  prompt: string;
  operation: ApiUsageLog["operation"];
  mode?: "deep" | "screening";
  preferredProvider?: string;
  preferredModel?: string;
  temperature?: number;
  maxOutputTokens?: number;
  jsonMode?: boolean;
}): Promise<{
  response: AiCompletionResponse;
  providerId: string;
  providerLabel: string;
  attemptedProviders: AttemptedProviderNote[];
}> {
  const settings = await opts.repo.getSettings(opts.organizationId);
  if (settings.monthly_ai_budget_usd > 0) {
    const monthly = await opts.repo.getMonthlyUsageSummary(opts.organizationId);
    if (monthly.totalCostUsd >= settings.monthly_ai_budget_usd) {
      throw new ProviderExecutionError(
        `Monthly AI budget cap ($${settings.monthly_ai_budget_usd.toFixed(2)}) reached ($${monthly.totalCostUsd.toFixed(4)} used). Raise monthly budget in Settings to continue.`,
        { statusCode: 429, isRateLimit: true, retryableForFallback: false }
      );
    }
  }

  const candidates = await opts.repo.listExecutableProviders(
    opts.organizationId,
    "ai",
    opts.preferredProvider
  );

  if (candidates.length === 0) {
    throw new ProviderExecutionError(
      "No enabled AI provider with an API key is configured. Add or enable an AI provider in Settings.",
      { statusCode: 400, retryableForFallback: false }
    );
  }

  const mode = opts.mode || "deep";
  const attemptedProviders: AttemptedProviderNote[] = [];

  for (const candidate of candidates) {
    const usage = await opts.repo.getProviderMonthlyUsage(opts.organizationId, candidate.id);
    if (candidate.monthly_request_limit > 0 && usage.requests >= candidate.monthly_request_limit) {
      attemptedProviders.push({
        provider_id: candidate.id,
        provider_type: candidate.provider_type,
        label: candidate.label,
        ok: false,
        error: `Skipped: monthly request limit (${candidate.monthly_request_limit}) reached.`,
      });
      continue;
    }
    if (candidate.monthly_budget_usd > 0 && usage.costUsd >= candidate.monthly_budget_usd) {
      attemptedProviders.push({
        provider_id: candidate.id,
        provider_type: candidate.provider_type,
        label: candidate.label,
        ok: false,
        error: `Skipped: monthly provider budget ($${candidate.monthly_budget_usd.toFixed(2)}) reached.`,
      });
      continue;
    }

    const aiType = candidate.provider_type as AiProviderType;
    const isExplicitPreferred =
      Boolean(opts.preferredProvider && opts.preferredProvider !== "auto") &&
      (candidate.id === opts.preferredProvider || candidate.provider_type === opts.preferredProvider);
    const chosenModel =
      mode === "screening"
        ? candidate.screening_model || candidate.model || defaultAiModelFor(aiType, "screening")
        : (isExplicitPreferred || candidate.priority_role === "primary") && opts.preferredModel
          ? opts.preferredModel
          : candidate.model || defaultAiModelFor(aiType, "deep");

    const adapter = getAiProviderAdapter(aiType);
    const started = Date.now();
    try {
      const response = await adapter.generate({
        prompt: opts.prompt,
        model: chosenModel,
        apiKey: candidate.apiKey || "",
        baseUrl: candidate.base_url || undefined,
        temperature: opts.temperature,
        maxOutputTokens: opts.maxOutputTokens,
        jsonMode: opts.jsonMode,
      });

      const estCost = estimateAiCostUsd(
        aiType,
        response.model,
        response.promptTokens,
        response.completionTokens
      );

      await opts.repo.logApiUsage({
        organization_id: opts.organizationId,
        category: "ai",
        provider_id: candidate.id,
        provider_type: candidate.provider_type,
        model: response.model,
        operation: opts.operation,
        status: "success",
        prompt_tokens: response.promptTokens,
        completion_tokens: response.completionTokens,
        requests_count: 1,
        estimated_cost_usd: estCost,
        latency_ms: response.latencyMs,
      });

      attemptedProviders.push({
        provider_id: candidate.id,
        provider_type: candidate.provider_type,
        label: candidate.label,
        model: response.model,
        ok: true,
      });

      return {
        response,
        providerId: candidate.id,
        providerLabel: candidate.label,
        attemptedProviders,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "AI provider request failed.";
      const isRateLimit = err instanceof ProviderExecutionError ? err.isRateLimit : msg.includes("429");
      await opts.repo.logApiUsage({
        organization_id: opts.organizationId,
        category: "ai",
        provider_id: candidate.id,
        provider_type: candidate.provider_type,
        model: chosenModel,
        operation: opts.operation,
        status: isRateLimit ? "rate_limited" : "failed",
        requests_count: 1,
        estimated_cost_usd: 0,
        latency_ms: Date.now() - started,
        error_message: msg,
      });
      attemptedProviders.push({
        provider_id: candidate.id,
        provider_type: candidate.provider_type,
        label: candidate.label,
        model: chosenModel,
        ok: false,
        error: msg,
      });
    }
  }

  const summary = attemptedProviders
    .map((a) => `${a.label}${a.model ? ` (${a.model})` : ""}: ${a.error}`)
    .join(" | ");
  throw new ProviderExecutionError(`All enabled AI providers failed. ${summary}`, {
    statusCode: 502,
  });
}

export async function executeSearchWithFallback(opts: {
  repo: DatabaseRepository;
  organizationId: string;
  query: SearchQuery;
  preferredProvider?: string;
}): Promise<{
  results: SearchResultItem[];
  providerId: string;
  providerType: SearchProviderType;
  providerLabel: string;
  attemptedProviders: AttemptedProviderNote[];
}> {
  const candidates = await opts.repo.listExecutableProviders(
    opts.organizationId,
    "search",
    opts.preferredProvider
  );

  if (candidates.length === 0) {
    throw new SearchProviderError(
      "No enabled Search provider with an API key is configured. Add or enable Tavily, Brave, SerpAPI, Google CSE, or Exa in Settings.",
      400
    );
  }

  const attemptedProviders: AttemptedProviderNote[] = [];

  for (const candidate of candidates) {
    const usage = await opts.repo.getProviderMonthlyUsage(opts.organizationId, candidate.id);
    if (candidate.monthly_request_limit > 0 && usage.requests >= candidate.monthly_request_limit) {
      attemptedProviders.push({
        provider_id: candidate.id,
        provider_type: candidate.provider_type,
        label: candidate.label,
        ok: false,
        error: `Skipped: monthly request limit (${candidate.monthly_request_limit}) reached.`,
      });
      continue;
    }

    const searchType = candidate.provider_type as SearchProviderType;
    const adapter = getUniversalSearchAdapter(searchType);
    const started = Date.now();
    try {
      const results = await adapter.search({
        query: opts.query,
        apiKey: candidate.apiKey || "",
        baseUrl: candidate.base_url || undefined,
        extraConfig: candidate.extra_config_json,
      });

      const latencyMs = Date.now() - started;
      await opts.repo.logApiUsage({
        organization_id: opts.organizationId,
        category: "search",
        provider_id: candidate.id,
        provider_type: candidate.provider_type,
        model: candidate.model || "search",
        operation: "discovery_search",
        status: "success",
        requests_count: 1,
        estimated_cost_usd: estimateSearchCostUsd(searchType),
        latency_ms: latencyMs,
      });

      attemptedProviders.push({
        provider_id: candidate.id,
        provider_type: candidate.provider_type,
        label: candidate.label,
        ok: true,
      });

      return {
        results,
        providerId: candidate.id,
        providerType: searchType,
        providerLabel: candidate.label,
        attemptedProviders,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Search provider request failed.";
      const isRateLimit = err instanceof SearchProviderError ? err.isRateLimit : msg.includes("429");
      await opts.repo.logApiUsage({
        organization_id: opts.organizationId,
        category: "search",
        provider_id: candidate.id,
        provider_type: candidate.provider_type,
        model: candidate.model || "search",
        operation: "discovery_search",
        status: isRateLimit ? "rate_limited" : "failed",
        requests_count: 1,
        estimated_cost_usd: 0,
        latency_ms: Date.now() - started,
        error_message: msg,
      });
      attemptedProviders.push({
        provider_id: candidate.id,
        provider_type: candidate.provider_type,
        label: candidate.label,
        ok: false,
        error: msg,
      });
    }
  }

  const summary = attemptedProviders.map((a) => `${a.label}: ${a.error}`).join(" | ");
  throw new SearchProviderError(`All enabled search providers failed. ${summary}`, 502);
}

export async function testProviderConfigById(
  repo: DatabaseRepository,
  organizationId: string,
  id: string
): Promise<{
  ok: boolean;
  detail: string;
  latencyMs: number;
  model?: string;
  provider: ProviderConfigPublic;
}> {
  const provider = await repo.getExecutableProviderById(organizationId, id);
  if (!provider) {
    throw new Error("Provider configuration not found.");
  }
  if (provider.decryption_error) {
    const detail = "Stored API key failed decryption under the current encryption secret. Re-enter and save this key.";
    const updated = await repo.updateProviderConfig(organizationId, id, {
      last_tested_at: new Date().toISOString(),
      last_test_ok: false,
      last_test_detail: detail,
    });
    return { ok: false, detail, latencyMs: 0, provider: updated || provider };
  }
  if (!provider.apiKey && !(provider.provider_type.startsWith("custom_") && provider.base_url)) {
    const detail = `No API key configured for ${provider.label}.`;
    const updated = await repo.updateProviderConfig(organizationId, id, {
      last_tested_at: new Date().toISOString(),
      last_test_ok: false,
      last_test_detail: detail,
    });
    return { ok: false, detail, latencyMs: 0, provider: updated || provider };
  }

  const now = new Date().toISOString();
  if (provider.category === "ai") {
    const aiType = provider.provider_type as AiProviderType;
    const adapter = getAiProviderAdapter(aiType);
    const model = provider.model || defaultAiModelFor(aiType, "deep");
    const result = await adapter.testConnection({
      apiKey: provider.apiKey || "",
      model,
      baseUrl: provider.base_url || undefined,
    });
    await repo.logApiUsage({
      organization_id: organizationId,
      category: "ai",
      provider_id: provider.id,
      provider_type: provider.provider_type,
      model: result.model,
      operation: "test_connection",
      status: result.ok ? "success" : "failed",
      requests_count: 1,
      latency_ms: result.latencyMs,
      error_message: result.ok ? null : result.detail,
    });
    const updated = await repo.updateProviderConfig(organizationId, id, {
      last_tested_at: now,
      last_test_ok: result.ok,
      last_test_detail: result.detail,
    });
    return {
      ok: result.ok,
      detail: result.detail,
      latencyMs: result.latencyMs,
      model: result.model,
      provider: updated || provider,
    };
  }

  const searchType = provider.provider_type as SearchProviderType;
  const adapter = getUniversalSearchAdapter(searchType);
  const result = await adapter.testConnection({
    apiKey: provider.apiKey || "",
    baseUrl: provider.base_url || undefined,
    extraConfig: provider.extra_config_json,
  });
  await repo.logApiUsage({
    organization_id: organizationId,
    category: "search",
    provider_id: provider.id,
    provider_type: provider.provider_type,
    model: provider.model || "search",
    operation: "test_connection",
    status: result.ok ? "success" : "failed",
    requests_count: 1,
    latency_ms: result.latencyMs,
    error_message: result.ok ? null : result.detail,
  });
  const updated = await repo.updateProviderConfig(organizationId, id, {
    last_tested_at: now,
    last_test_ok: result.ok,
    last_test_detail: result.detail,
  });
  return {
    ok: result.ok,
    detail: result.detail,
    latencyMs: result.latencyMs,
    provider: updated || provider,
  };
}
