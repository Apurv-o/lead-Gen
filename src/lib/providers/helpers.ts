import type {
  AiProviderType,
  DiscoveryRun,
  ProviderCategory,
  ProviderConfigPublic,
  ProviderPriorityRole,
  SearchProviderType,
} from "../types";
import { decryptSecret, maskSecret } from "../crypto";
import { normalizeGeminiModel } from "../constants";
import type { ExecutableProviderConfig } from "../db/repository";

export function getEnvKeyForProvider(providerType: string): string | null {
  switch (providerType) {
    case "gemini":
      return process.env.GEMINI_API_KEY?.trim() || null;
    case "openai":
      return process.env.OPENAI_API_KEY?.trim() || null;
    case "anthropic":
      return process.env.ANTHROPIC_API_KEY?.trim() || null;
    case "deepseek":
      return process.env.DEEPSEEK_API_KEY?.trim() || null;
    case "openrouter":
      return process.env.OPENROUTER_API_KEY?.trim() || null;
    case "groq":
      return process.env.GROQ_API_KEY?.trim() || null;
    case "mistral":
      return process.env.MISTRAL_API_KEY?.trim() || null;
    case "custom_openai":
      return process.env.CUSTOM_AI_API_KEY?.trim() || null;
    case "tavily":
      return process.env.TAVILY_API_KEY?.trim() || null;
    case "brave":
      return process.env.BRAVE_SEARCH_API_KEY?.trim() || null;
    case "serpapi":
      return process.env.SERPAPI_API_KEY?.trim() || null;
    case "google_cse":
      return process.env.GOOGLE_CSE_API_KEY?.trim() || null;
    case "exa":
      return process.env.EXA_API_KEY?.trim() || null;
    case "custom_search":
      return process.env.CUSTOM_SEARCH_API_KEY?.trim() || null;
    default:
      return null;
  }
}

export function monthStartIso(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0)).toISOString();
}

export function resolveProviderSecret(providerType: string, encryptedKey: string | null | undefined): {
  apiKey: string | null;
  keySource: "settings" | "env" | "none";
  decryptionError: boolean;
} {
  const rawEnc = encryptedKey ? String(encryptedKey) : null;
  const dbKey = decryptSecret(rawEnc);
  const envKey = getEnvKeyForProvider(providerType);
  const decryptionError = Boolean(rawEnc && !dbKey);
  const apiKey = dbKey || envKey;
  const keySource: "settings" | "env" | "none" = dbKey ? "settings" : envKey ? "env" : "none";
  return { apiKey, keySource, decryptionError };
}

export function roleRank(role: ProviderPriorityRole): number {
  if (role === "primary") return 0;
  if (role === "fallback") return 1;
  if (role === "secondary") return 2;
  return 99;
}

export function sortExecutableProviders(
  providers: ExecutableProviderConfig[],
  preferredProvider?: string
): ExecutableProviderConfig[] {
  return [...providers].sort((a, b) => {
    if (preferredProvider && preferredProvider !== "auto") {
      const aPref = a.id === preferredProvider || a.provider_type === preferredProvider ? 0 : 1;
      const bPref = b.id === preferredProvider || b.provider_type === preferredProvider ? 0 : 1;
      if (aPref !== bPref) return aPref - bPref;
    }
    const rankDiff = roleRank(a.priority_role) - roleRank(b.priority_role);
    if (rankDiff !== 0) return rankDiff;
    if (a.priority_order !== b.priority_order) return a.priority_order - b.priority_order;
    return a.created_at.localeCompare(b.created_at);
  });
}

export function buildPublicProviderFromRow(
  row: Record<string, unknown>,
  extraJson: Record<string, unknown>
): ProviderConfigPublic {
  const providerType = String(row.provider_type) as AiProviderType | SearchProviderType;
  const { apiKey, keySource, decryptionError } = resolveProviderSecret(
    providerType,
    row.api_key_encrypted ? String(row.api_key_encrypted) : null
  );
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    category: String(row.category) as ProviderCategory,
    provider_type: providerType,
    label: String(row.label),
    is_enabled: Boolean(typeof row.is_enabled === "boolean" ? row.is_enabled : Number(row.is_enabled)),
    priority_role: String(row.priority_role || "secondary") as ProviderPriorityRole,
    priority_order: Number(row.priority_order ?? 10),
    model:
      providerType === "gemini"
        ? normalizeGeminiModel(String(row.model || ""))
        : String(row.model || ""),
    screening_model: String(row.screening_model || ""),
    base_url: String(row.base_url || ""),
    extra_config_json: extraJson,
    has_key: Boolean(apiKey),
    key_source: keySource,
    masked_hint: maskSecret(apiKey),
    decryption_error: decryptionError,
    monthly_request_limit: Number(row.monthly_request_limit ?? 1000),
    monthly_budget_usd: Number(row.monthly_budget_usd ?? 25),
    last_tested_at: row.last_tested_at ? String(row.last_tested_at) : null,
    last_test_ok:
      row.last_test_ok === null || row.last_test_ok === undefined
        ? null
        : typeof row.last_test_ok === "boolean"
          ? row.last_test_ok
          : Boolean(Number(row.last_test_ok)),
    last_test_detail: String(row.last_test_detail || ""),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export const INITIAL_DISCOVERY_STAGES: DiscoveryRun["stages_json"] = [
  { stage: "search", label: "Searching business directories & web", status: "pending" },
  { stage: "verify", label: "Verifying official websites", status: "pending" },
  { stage: "screen", label: "Cost-control screening", status: "pending" },
  { stage: "research", label: "Deep AI research & opportunity evidence", status: "pending" },
  { stage: "score", label: "Strict 80+ lead scoring & deduplication", status: "pending" },
  { stage: "save", label: "Saving qualified & unverified cohorts", status: "pending" },
];
