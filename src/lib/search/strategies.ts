import { DISCOVERY_STRATEGIES, EXCLUDED_DIRECTORY_DOMAINS } from "../constants";
import type { SearchQuery } from "./adapter";

const IRRELEVANT_PATH_PATTERNS = [
  /\/jobs?(?:\/|$|\?)/i,
  /\/careers?(?:\/|$|\?)/i,
  /\/vacancies/i,
  /\/top-\d+/i,
  /\/best-\d+/i,
  /\/directory\//i,
  /\/listings?\//i,
  /\/news\//i,
  /\/press-release/i,
  /\.pdf$/i,
];

const IRRELEVANT_TITLE_PATTERNS = [
  /\b(top \d+|best \d+|directory|yellow pages|job openings|hiring now|glassdoor|salary)\b/i,
  /\b(wikipedia|crunchbase|linkedin|reddit thread)\b/i,
];

export function isExcludedOrIrrelevantResult(domain: string, url: string, title: string): boolean {
  if (!domain) return true;
  if (
    EXCLUDED_DIRECTORY_DOMAINS.some(
      (excluded) => domain === excluded || domain.endsWith(`.${excluded}`)
    )
  ) {
    return true;
  }
  if (domain.endsWith(".gov") || domain.endsWith(".edu") || domain.endsWith(".ac.uk")) {
    return true;
  }
  if (IRRELEVANT_PATH_PATTERNS.some((re) => re.test(url))) {
    return true;
  }
  if (IRRELEVANT_TITLE_PATTERNS.some((re) => re.test(title))) {
    return true;
  }
  return false;
}

/**
 * Generates targeted multi-angle search queries across industry, country/city, and selected
 * digital-opportunity strategies without blowing API budgets (caps at 3 queries per run).
 */
export function buildMultiStrategyQueries(input: {
  keywords: string;
  country: string;
  city?: string;
  industry: string;
  businessType?: string;
  companySize?: string;
  techRequirements?: string;
  strategies?: string[];
  maxPerQuery: number;
}): Array<{ strategyId: string; strategyLabel: string; query: SearchQuery }> {
  const baseLocation = [input.city?.trim(), input.country.trim()].filter(Boolean).join(" ");
  const selected = (input.strategies || []).filter((id) =>
    DISCOVERY_STRATEGIES.some((s) => s.id === id)
  );

  // Always include the user's direct query first
  const queries: Array<{ strategyId: string; strategyLabel: string; query: SearchQuery }> = [
    {
      strategyId: "direct",
      strategyLabel: "Primary keyword & market query",
      query: {
        keywords: input.keywords,
        country: input.country,
        city: input.city,
        industry: input.industry,
        businessType: input.businessType,
        companySize: input.companySize,
        techRequirements: input.techRequirements,
        maxResults: input.maxPerQuery,
      },
    },
  ];

  // Add up to 2 complementary strategy queries for deeper coverage
  const strategyPool =
    selected.length > 0
      ? DISCOVERY_STRATEGIES.filter((s) => selected.includes(s.id)).slice(0, 2)
      : [DISCOVERY_STRATEGIES[0], DISCOVERY_STRATEGIES[2]]; // outdated websites + missing booking/inquiry

  for (const strat of strategyPool) {
    queries.push({
      strategyId: strat.id,
      strategyLabel: strat.label,
      query: {
        keywords: `${input.industry} ${baseLocation} ${strat.queryHint}`.trim(),
        country: input.country,
        city: input.city,
        industry: input.industry,
        businessType: input.businessType,
        techRequirements: input.techRequirements,
        maxResults: Math.max(4, Math.ceil(input.maxPerQuery / 2)),
      },
    });
  }

  return queries;
}
