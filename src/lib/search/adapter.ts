export interface SearchQuery {
  keywords: string;
  country: string;
  city?: string;
  industry: string;
  businessType?: string;
  companySize?: string;
  techRequirements?: string;
  maxResults: number;
}

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
  rawScore?: number;
  provider: string;
}

export interface SearchProviderAdapter {
  readonly id: string;
  readonly name: string;
  search(query: SearchQuery, apiKey: string): Promise<SearchResultItem[]>;
}

export function buildBusinessSearchQuery(q: SearchQuery): string {
  const parts = [q.keywords.trim()];
  if (q.businessType?.trim()) parts.push(q.businessType.trim());
  if (q.industry.trim()) parts.push(q.industry.trim());
  if (q.city?.trim()) parts.push(q.city.trim());
  if (q.country.trim()) parts.push(q.country.trim());
  if (q.techRequirements?.trim()) parts.push(q.techRequirements.trim());
  parts.push("official website");
  return parts.join(" ");
}
