import type { SearchProviderAdapter } from "./adapter";
import { TavilySearchAdapter } from "./tavily";

const adapters: Record<string, SearchProviderAdapter> = {
  tavily: new TavilySearchAdapter(),
};

export function getSearchAdapter(id = "tavily"): SearchProviderAdapter {
  const adapter = adapters[id];
  if (!adapter) {
    throw new Error(`Unsupported search provider adapter: ${id}`);
  }
  return adapter;
}

export function listSearchAdapters(): Array<{ id: string; name: string }> {
  return Object.values(adapters).map((a) => ({ id: a.id, name: a.name }));
}
