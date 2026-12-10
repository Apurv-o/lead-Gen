import { EXCLUDED_DIRECTORY_DOMAINS } from "../constants";
import { buildBusinessSearchQuery, type SearchProviderAdapter, type SearchQuery, type SearchResultItem } from "./adapter";

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class TavilySearchAdapter implements SearchProviderAdapter {
  readonly id = "tavily";
  readonly name = "Tavily Search API";

  async search(query: SearchQuery, apiKey: string): Promise<SearchResultItem[]> {
    if (!apiKey || !apiKey.trim()) {
      throw new Error("TAVILY_API_KEY is not configured. Add it in Settings or .env.local.");
    }

    const searchString = buildBusinessSearchQuery(query);
    const maxResults = Math.min(Math.max(query.maxResults || 6, 1), 12);

    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= 2; attempt++) {
      try {
        const res = await fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            api_key: apiKey.trim(),
            query: searchString,
            search_depth: "advanced",
            topic: "general",
            max_results: maxResults,
            include_answer: false,
            exclude_domains: EXCLUDED_DIRECTORY_DOMAINS.slice(0, 20),
          }),
        });

        if (res.status === 401 || res.status === 403) {
          throw new Error("Tavily API key was rejected (401/403). Verify TAVILY_API_KEY.");
        }
        if (res.status === 429 || res.status >= 500) {
          lastError = new Error(`Tavily temporary error (${res.status}).`);
          if (attempt < 2) {
            await sleep(750 * (attempt + 1));
            continue;
          }
          throw lastError;
        }
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`Tavily request failed (${res.status}): ${text.slice(0, 200)}`);
        }

        const data = (await res.json()) as {
          results?: Array<{ title?: string; url?: string; content?: string; score?: number }>;
        };
        const rows = Array.isArray(data.results) ? data.results : [];
        return rows
          .filter((r) => Boolean(r.url))
          .map((r) => ({
            title: String(r.title || "").trim(),
            url: String(r.url || "").trim(),
            snippet: String(r.content || "").trim(),
            rawScore: typeof r.score === "number" ? r.score : undefined,
            provider: this.id,
          }));
      } catch (err) {
        lastError = err instanceof Error ? err : new Error("Tavily search failed.");
        if (attempt < 2 && /timeout|abort|temporary|network/i.test(lastError.message)) {
          await sleep(750 * (attempt + 1));
          continue;
        }
        throw lastError;
      }
    }

    throw lastError || new Error("Tavily search failed.");
  }
}
