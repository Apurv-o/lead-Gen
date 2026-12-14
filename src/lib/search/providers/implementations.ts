import { EXCLUDED_DIRECTORY_DOMAINS } from "../../constants";
import type { SearchProviderType } from "../../types";
import { buildBusinessSearchQuery, type SearchQuery, type SearchResultItem } from "../adapter";

export interface UniversalSearchRequest {
  query: SearchQuery;
  apiKey: string;
  baseUrl?: string;
  extraConfig?: Record<string, unknown>;
}

export interface UniversalSearchAdapter {
  readonly id: SearchProviderType;
  readonly name: string;
  search(req: UniversalSearchRequest): Promise<SearchResultItem[]>;
  testConnection(req: {
    apiKey: string;
    baseUrl?: string;
    extraConfig?: Record<string, unknown>;
  }): Promise<{ ok: boolean; detail: string; latencyMs: number }>;
}

export class SearchProviderError extends Error {
  readonly statusCode: number;
  readonly isRateLimit: boolean;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = "SearchProviderError";
    this.statusCode = statusCode;
    this.isRateLimit = statusCode === 429;
  }
}

class TavilyAdapter implements UniversalSearchAdapter {
  readonly id = "tavily" as const;
  readonly name = "Tavily Search";

  async search(req: UniversalSearchRequest): Promise<SearchResultItem[]> {
    const endpoint = (req.baseUrl || "https://api.tavily.com/search").trim();
    const searchString = buildBusinessSearchQuery(req.query);
    const maxResults = Math.min(Math.max(req.query.maxResults || 8, 1), 15);

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        api_key: req.apiKey.trim(),
        query: searchString,
        search_depth: "advanced",
        topic: "general",
        max_results: maxResults,
        include_answer: false,
        exclude_domains: EXCLUDED_DIRECTORY_DOMAINS.slice(0, 20),
      }),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as
        | { detail?: { error?: string } | string; error?: string; message?: string }
        | null;
      const msg =
        (typeof errJson?.detail === "string" ? errJson.detail : errJson?.detail?.error) ||
        errJson?.error ||
        errJson?.message ||
        `HTTP ${res.status}`;
      throw new SearchProviderError(`Tavily Search error (HTTP ${res.status}): ${msg}`, res.status);
    }

    const data = (await res.json()) as {
      results?: Array<{ title?: string; url?: string; content?: string; score?: number }>;
    };
    return (Array.isArray(data.results) ? data.results : [])
      .filter((r) => Boolean(r.url))
      .map((r) => ({
        title: String(r.title || "").trim(),
        url: String(r.url || "").trim(),
        snippet: String(r.content || "").trim(),
        rawScore: typeof r.score === "number" ? r.score : undefined,
        provider: "tavily",
      }));
  }

  async testConnection(req: { apiKey: string; baseUrl?: string }) {
    const started = Date.now();
    try {
      const items = await this.search({
        apiKey: req.apiKey,
        baseUrl: req.baseUrl,
        query: {
          keywords: "Aurvon Tech",
          country: "United States",
          industry: "Software",
          maxResults: 1,
        },
      });
      const ms = Date.now() - started;
      return {
        ok: true,
        detail: `Tavily Search verified (${items.length} result returned in ${ms}ms).`,
        latencyMs: ms,
      };
    } catch (err) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : "Tavily connection test failed.",
        latencyMs: Date.now() - started,
      };
    }
  }
}

class BraveAdapter implements UniversalSearchAdapter {
  readonly id = "brave" as const;
  readonly name = "Brave Search";

  async search(req: UniversalSearchRequest): Promise<SearchResultItem[]> {
    const base = (req.baseUrl || "https://api.search.brave.com/res/v1/web/search").trim();
    const searchString = buildBusinessSearchQuery(req.query);
    const count = Math.min(Math.max(req.query.maxResults || 8, 1), 20);
    const url = `${base}?q=${encodeURIComponent(searchString)}&count=${count}`;

    const res = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "X-Subscription-Token": req.apiKey.trim(),
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new SearchProviderError(`Brave Search error (HTTP ${res.status}): ${text.slice(0, 180)}`, res.status);
    }

    const data = (await res.json()) as {
      web?: { results?: Array<{ title?: string; url?: string; description?: string }> };
    };
    return (data.web?.results || [])
      .filter((r) => Boolean(r.url))
      .map((r) => ({
        title: String(r.title || "").trim(),
        url: String(r.url || "").trim(),
        snippet: String(r.description || "").trim(),
        provider: "brave",
      }));
  }

  async testConnection(req: { apiKey: string; baseUrl?: string }) {
    const started = Date.now();
    try {
      const items = await this.search({
        apiKey: req.apiKey,
        baseUrl: req.baseUrl,
        query: { keywords: "Aurvon Tech", country: "United States", industry: "Software", maxResults: 1 },
      });
      const ms = Date.now() - started;
      return {
        ok: true,
        detail: `Brave Search verified (${items.length} result returned in ${ms}ms).`,
        latencyMs: ms,
      };
    } catch (err) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : "Brave Search test failed.",
        latencyMs: Date.now() - started,
      };
    }
  }
}

class SerpApiAdapter implements UniversalSearchAdapter {
  readonly id = "serpapi" as const;
  readonly name = "SerpAPI";

  async search(req: UniversalSearchRequest): Promise<SearchResultItem[]> {
    const base = (req.baseUrl || "https://serpapi.com/search.json").trim();
    const searchString = buildBusinessSearchQuery(req.query);
    const num = Math.min(Math.max(req.query.maxResults || 8, 1), 15);
    const url = `${base}?engine=google&q=${encodeURIComponent(searchString)}&num=${num}&api_key=${encodeURIComponent(req.apiKey.trim())}`;

    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new SearchProviderError(`SerpAPI error (HTTP ${res.status}): ${text.slice(0, 180)}`, res.status);
    }

    const data = (await res.json()) as {
      error?: string;
      organic_results?: Array<{ title?: string; link?: string; snippet?: string }>;
    };
    if (data.error) throw new SearchProviderError(`SerpAPI error: ${data.error}`, 400);

    return (data.organic_results || [])
      .filter((r) => Boolean(r.link))
      .map((r) => ({
        title: String(r.title || "").trim(),
        url: String(r.link || "").trim(),
        snippet: String(r.snippet || "").trim(),
        provider: "serpapi",
      }));
  }

  async testConnection(req: { apiKey: string; baseUrl?: string }) {
    const started = Date.now();
    try {
      const items = await this.search({
        apiKey: req.apiKey,
        baseUrl: req.baseUrl,
        query: { keywords: "Aurvon Tech", country: "United States", industry: "Software", maxResults: 1 },
      });
      const ms = Date.now() - started;
      return {
        ok: true,
        detail: `SerpAPI verified (${items.length} result returned in ${ms}ms).`,
        latencyMs: ms,
      };
    } catch (err) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : "SerpAPI test failed.",
        latencyMs: Date.now() - started,
      };
    }
  }
}

class GoogleCseAdapter implements UniversalSearchAdapter {
  readonly id = "google_cse" as const;
  readonly name = "Google Custom Search";

  async search(req: UniversalSearchRequest): Promise<SearchResultItem[]> {
    const cx = String(req.extraConfig?.cx || process.env.GOOGLE_CSE_CX || "").trim();
    if (!cx) {
      throw new SearchProviderError(
        "Google Custom Search requires Search Engine ID (cx) in provider settings.",
        400
      );
    }
    const base = (req.baseUrl || "https://www.googleapis.com/customsearch/v1").trim();
    const searchString = buildBusinessSearchQuery(req.query);
    const num = Math.min(Math.max(req.query.maxResults || 8, 1), 10);
    const url = `${base}?key=${encodeURIComponent(req.apiKey.trim())}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(searchString)}&num=${num}`;

    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new SearchProviderError(
        `Google Custom Search error (HTTP ${res.status}): ${errJson?.error?.message || "Check API key and cx"}`,
        res.status
      );
    }

    const data = (await res.json()) as {
      items?: Array<{ title?: string; link?: string; snippet?: string }>;
    };
    return (data.items || [])
      .filter((r) => Boolean(r.link))
      .map((r) => ({
        title: String(r.title || "").trim(),
        url: String(r.link || "").trim(),
        snippet: String(r.snippet || "").trim(),
        provider: "google_cse",
      }));
  }

  async testConnection(req: { apiKey: string; baseUrl?: string; extraConfig?: Record<string, unknown> }) {
    const started = Date.now();
    try {
      const items = await this.search({
        apiKey: req.apiKey,
        baseUrl: req.baseUrl,
        extraConfig: req.extraConfig,
        query: { keywords: "Aurvon Tech", country: "United States", industry: "Software", maxResults: 1 },
      });
      const ms = Date.now() - started;
      return {
        ok: true,
        detail: `Google Custom Search verified (${items.length} result returned in ${ms}ms).`,
        latencyMs: ms,
      };
    } catch (err) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : "Google Custom Search test failed.",
        latencyMs: Date.now() - started,
      };
    }
  }
}

class ExaAdapter implements UniversalSearchAdapter {
  readonly id = "exa" as const;
  readonly name = "Exa Search";

  async search(req: UniversalSearchRequest): Promise<SearchResultItem[]> {
    const endpoint = (req.baseUrl || "https://api.exa.ai/search").trim();
    const searchString = buildBusinessSearchQuery(req.query);
    const numResults = Math.min(Math.max(req.query.maxResults || 8, 1), 15);

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": req.apiKey.trim(),
      },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        query: searchString,
        numResults,
        type: "auto",
        excludeDomains: EXCLUDED_DIRECTORY_DOMAINS.slice(0, 20),
        contents: { text: { maxCharacters: 900 } },
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new SearchProviderError(`Exa Search error (HTTP ${res.status}): ${text.slice(0, 180)}`, res.status);
    }

    const data = (await res.json()) as {
      results?: Array<{ title?: string; url?: string; text?: string; score?: number }>;
    };
    return (data.results || [])
      .filter((r) => Boolean(r.url))
      .map((r) => ({
        title: String(r.title || "").trim(),
        url: String(r.url || "").trim(),
        snippet: String(r.text || "").trim(),
        rawScore: typeof r.score === "number" ? r.score : undefined,
        provider: "exa",
      }));
  }

  async testConnection(req: { apiKey: string; baseUrl?: string }) {
    const started = Date.now();
    try {
      const items = await this.search({
        apiKey: req.apiKey,
        baseUrl: req.baseUrl,
        query: { keywords: "Aurvon Tech", country: "United States", industry: "Software", maxResults: 1 },
      });
      const ms = Date.now() - started;
      return {
        ok: true,
        detail: `Exa Search verified (${items.length} result returned in ${ms}ms).`,
        latencyMs: ms,
      };
    } catch (err) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : "Exa Search test failed.",
        latencyMs: Date.now() - started,
      };
    }
  }
}

class CustomSearchAdapter implements UniversalSearchAdapter {
  readonly id = "custom_search" as const;
  readonly name = "Custom Search Endpoint";

  async search(req: UniversalSearchRequest): Promise<SearchResultItem[]> {
    const endpoint = (req.baseUrl || "").trim();
    if (!endpoint) {
      throw new SearchProviderError("Custom search provider requires a Base URL.", 400);
    }
    const headerName = String(req.extraConfig?.headerName || "Authorization").trim();
    const headerVal =
      headerName.toLowerCase() === "authorization"
        ? `Bearer ${req.apiKey.trim()}`
        : req.apiKey.trim();

    const searchString = buildBusinessSearchQuery(req.query);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [headerName]: headerVal,
      },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        query: searchString,
        max_results: req.query.maxResults || 8,
        country: req.query.country,
        industry: req.query.industry,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new SearchProviderError(`Custom Search error (HTTP ${res.status}): ${text.slice(0, 180)}`, res.status);
    }

    const data = (await res.json()) as {
      results?: Array<{ title?: string; url?: string; link?: string; snippet?: string; content?: string; description?: string }>;
      items?: Array<{ title?: string; url?: string; link?: string; snippet?: string }>;
    };
    const rows = data.results || data.items || [];
    return rows
      .filter((r) => Boolean(r.url || r.link))
      .map((r) => ({
        title: String(r.title || "").trim(),
        url: String(r.url || r.link || "").trim(),
        snippet: String(r.snippet || (r as { content?: string }).content || (r as { description?: string }).description || "").trim(),
        provider: "custom_search",
      }));
  }

  async testConnection(req: { apiKey: string; baseUrl?: string; extraConfig?: Record<string, unknown> }) {
    const started = Date.now();
    try {
      const items = await this.search({
        apiKey: req.apiKey,
        baseUrl: req.baseUrl,
        extraConfig: req.extraConfig,
        query: { keywords: "Aurvon Tech", country: "United States", industry: "Software", maxResults: 1 },
      });
      const ms = Date.now() - started;
      return {
        ok: true,
        detail: `Custom search endpoint verified (${items.length} result returned in ${ms}ms).`,
        latencyMs: ms,
      };
    } catch (err) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : "Custom search connection test failed.",
        latencyMs: Date.now() - started,
      };
    }
  }
}

const SEARCH_ADAPTERS: Record<SearchProviderType, UniversalSearchAdapter> = {
  tavily: new TavilyAdapter(),
  brave: new BraveAdapter(),
  serpapi: new SerpApiAdapter(),
  google_cse: new GoogleCseAdapter(),
  exa: new ExaAdapter(),
  custom_search: new CustomSearchAdapter(),
};

export function getUniversalSearchAdapter(type: SearchProviderType): UniversalSearchAdapter {
  const adapter = SEARCH_ADAPTERS[type];
  if (!adapter) {
    throw new Error(`Unsupported search provider type: ${type}`);
  }
  return adapter;
}
