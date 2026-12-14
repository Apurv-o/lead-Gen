export const TARGET_COUNTRIES = [
  "United States",
  "United Kingdom",
  "Germany",
  "France",
  "Netherlands",
  "Spain",
  "Italy",
  "Ireland",
  "Sweden",
  "Switzerland",
  "Australia",
  "Canada",
  "Mexico",
] as const;

export const TARGET_INDUSTRIES = [
  "Professional Services",
  "Healthcare",
  "Retail",
  "Manufacturing",
  "Logistics",
  "Hospitality",
  "Real Estate",
  "Technology Startups",
  "Small Business",
] as const;

export const BUSINESS_TYPES = [
  "Small Business",
  "Startup",
  "Growing Mid-Market",
  "Multi-Location Practice",
  "Service Agency / Firm",
  "E-commerce / Retail Brand",
  "B2B Operator",
] as const;

export const COMPANY_SIZES = [
  "1-10 employees",
  "11-50 employees",
  "51-200 employees",
  "201-500 employees",
  "Unknown",
] as const;

export const AURVON_SERVICES = [
  "Website Development and Redesign",
  "Custom Software Development",
  "SaaS Development",
  "Web Application Development",
  "UI/UX Design",
  "Business Workflow Automation",
  "CRM and Dashboard Development",
] as const;

export const DISCOVERY_STRATEGIES = [
  {
    id: "outdated_websites",
    label: "Outdated websites",
    queryHint: "website redesign legacy site",
  },
  {
    id: "poor_mobile",
    label: "Poor mobile experience",
    queryHint: "non-responsive mobile experience",
  },
  {
    id: "no_online_booking",
    label: "Missing online booking or inquiry system",
    queryHint: "appointments call to book inquiry form",
  },
  {
    id: "manual_processes",
    label: "Manual business processes",
    queryHint: "download pdf form fax manual quote",
  },
  {
    id: "no_customer_portal",
    label: "No customer or client portal",
    queryHint: "client services document intake onboarding",
  },
  {
    id: "poor_performance",
    label: "Poor website performance",
    queryHint: "slow website legacy CMS",
  },
  {
    id: "custom_dashboards",
    label: "Needs custom dashboards & CRM",
    queryHint: "reporting operations scheduling management",
  },
  {
    id: "outdated_infrastructure",
    label: "Outdated digital infrastructure",
    queryHint: "legacy digital system http wordpress",
  },
  {
    id: "growing_saas_needs",
    label: "Growing companies needing SaaS / custom apps",
    queryHint: "growing team multi-location scaling operations",
  },
] as const;

export const LEAD_STATUSES = [
  "new",
  "researching",
  "qualified",
  "contacted",
  "replied",
  "interested",
  "not_interested",
  "converted",
  "disqualified",
  "do_not_contact",
] as const;

export const LEAD_STATUS_LABELS: Record<(typeof LEAD_STATUSES)[number], string> = {
  new: "New",
  researching: "Researching",
  qualified: "Qualified",
  contacted: "Contacted",
  replied: "Replied",
  interested: "Interested",
  not_interested: "Not Interested",
  converted: "Converted",
  disqualified: "Disqualified",
  do_not_contact: "Do Not Contact",
};

export const EMAIL_STYLES = [
  { value: "professional", label: "Professional" },
  { value: "friendly", label: "Friendly" },
  { value: "short_direct", label: "Short and direct" },
  { value: "consultative", label: "Consultative" },
] as const;

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";

export const GEMINI_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.1-pro-preview",
  "gemini-flash-latest",
  "gemini-pro-latest",
] as const;

export const DEPRECATED_GEMINI_MODELS = new Set([
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-pro",
  "gemini-2.0-flash",
  "gemini-2.0-flash-exp",
  "gemini-2.0-flash-lite",
  "gemini-1.5-flash",
  "gemini-1.5-pro",
]);

export function normalizeGeminiModel(raw?: string | null): string {
  const candidate = (raw || "").trim();
  if (candidate && !DEPRECATED_GEMINI_MODELS.has(candidate)) {
    return candidate;
  }
  const envModel = (process.env.GEMINI_MODEL || "").trim();
  if (envModel && !DEPRECATED_GEMINI_MODELS.has(envModel)) {
    return envModel;
  }
  return DEFAULT_GEMINI_MODEL;
}

export const AI_PROVIDER_CATALOG = [
  {
    id: "gemini",
    name: "Google Gemini",
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    defaultModel: "gemini-3.8-flash",
    defaultScreeningModel: "gemini-3.1-flash-lite",
    models: [...GEMINI_MODELS],
    requiresBaseUrl: false,
  },
  {
    id: "openai",
    name: "OpenAI",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o",
    defaultScreeningModel: "gpt-4o-mini",
    models: ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini", "gpt-4.1-nano"],
    requiresBaseUrl: false,
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-3-7-sonnet-latest",
    defaultScreeningModel: "claude-3-5-haiku-latest",
    models: ["claude-3-7-sonnet-latest", "claude-3-5-sonnet-latest", "claude-3-5-haiku-latest"],
    requiresBaseUrl: false,
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    defaultBaseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    defaultScreeningModel: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner"],
    requiresBaseUrl: false,
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "google/gemini-2.5-flash",
    defaultScreeningModel: "meta-llama/llama-3.1-8b-instruct",
    models: [
      "google/gemini-2.5-flash",
      "openai/gpt-4o-mini",
      "anthropic/claude-3.5-haiku",
      "deepseek/deepseek-chat",
      "meta-llama/llama-3.1-8b-instruct",
    ],
    requiresBaseUrl: false,
  },
  {
    id: "groq",
    name: "Groq",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    defaultScreeningModel: "llama-3.1-8b-instant",
    models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "mixtral-8x7b-32768"],
    requiresBaseUrl: false,
  },
  {
    id: "mistral",
    name: "Mistral",
    defaultBaseUrl: "https://api.mistral.ai/v1",
    defaultModel: "mistral-large-latest",
    defaultScreeningModel: "mistral-small-latest",
    models: ["mistral-large-latest", "mistral-medium-latest", "mistral-small-latest"],
    requiresBaseUrl: false,
  },
  {
    id: "custom_openai",
    name: "Custom OpenAI-Compatible",
    defaultBaseUrl: "",
    defaultModel: "gpt-4o-mini",
    defaultScreeningModel: "gpt-4o-mini",
    models: [],
    requiresBaseUrl: true,
  },
] as const;

export const SEARCH_PROVIDER_CATALOG = [
  {
    id: "tavily",
    name: "Tavily Search",
    defaultBaseUrl: "https://api.tavily.com/search",
    requiresBaseUrl: false,
    extraFieldLabel: null,
  },
  {
    id: "brave",
    name: "Brave Search",
    defaultBaseUrl: "https://api.search.brave.com/res/v1/web/search",
    requiresBaseUrl: false,
    extraFieldLabel: null,
  },
  {
    id: "serpapi",
    name: "SerpAPI",
    defaultBaseUrl: "https://serpapi.com/search.json",
    requiresBaseUrl: false,
    extraFieldLabel: null,
  },
  {
    id: "google_cse",
    name: "Google Custom Search",
    defaultBaseUrl: "https://www.googleapis.com/customsearch/v1",
    requiresBaseUrl: false,
    extraFieldLabel: "Search Engine ID (cx)",
  },
  {
    id: "exa",
    name: "Exa Search",
    defaultBaseUrl: "https://api.exa.ai/search",
    requiresBaseUrl: false,
    extraFieldLabel: null,
  },
  {
    id: "custom_search",
    name: "Custom Search Endpoint",
    defaultBaseUrl: "",
    requiresBaseUrl: true,
    extraFieldLabel: "Header Name (optional, default Authorization)",
  },
] as const;

export const DEFAULT_FOLLOW_UP_INTERVALS = [1, 4, 8, 14];

export const SCORE_BANDS = {
  EXCELLENT_MIN: 90,
  HIGH_QUALITY_MIN: 80,
  POTENTIAL_MIN: 60,
  // Legacy aliases kept for backwards compatibility
  HIGH_PRIORITY_MIN: 90,
  QUALIFIED_MIN: 80,
} as const;

export const QUALIFIED_MINIMUM_SCORE = 80;

export const EXCLUDED_DIRECTORY_DOMAINS = [
  "linkedin.com",
  "facebook.com",
  "instagram.com",
  "twitter.com",
  "x.com",
  "youtube.com",
  "tiktok.com",
  "pinterest.com",
  "wikipedia.org",
  "crunchbase.com",
  "yelp.com",
  "yellowpages.com",
  "clutch.co",
  "g2.com",
  "capterra.com",
  "trustpilot.com",
  "glassdoor.com",
  "indeed.com",
  "ziprecruiter.com",
  "monster.com",
  "bbb.org",
  "bloomberg.com",
  "zoominfo.com",
  "dnb.com",
  "apollo.io",
  "reddit.com",
  "medium.com",
  "quora.com",
  "github.com",
  "mapquest.com",
  "foursquare.com",
  "tripadvisor.com",
  "angi.com",
  "thumbtack.com",
  "houzz.com",
  "healthgrades.com",
  "zocdoc.com",
  "forbes.com",
  "businessinsider.com",
  "bark.com",
  "expertise.com",
  "upcity.com",
  "designrush.com",
  "goodfirms.co",
  "sortlist.com",
  "kompass.com",
  "manta.com",
  "hotfrog.com",
  "alignable.com",
  "chamberofcommerce.com",
  "lever.co",
  "greenhouse.io",
  "myworkdayjobs.com",
];

export const JURISDICTION_COMPLIANCE_NOTES: Record<string, string> = {
  "United States": "CAN-SPAM Act: Accurate headers, truthful subject lines, physical postal address, clear opt-out honored within 10 business days.",
  "United Kingdom": "UK GDPR & PECR: B2B corporate subscribers allowed with legitimate interest assessment, clear sender identity, and immediate opt-out.",
  "European Union": "GDPR & ePrivacy: Documented B2B legitimate interest or prior consent depending on member state (e.g. Germany UWG requires strict opt-in/presumed consent review).",
  "Canada": "CASL: Express or narrowly defined implied consent (e.g., conspicuous B2B publication relevant to recipient role), sender identification, and working unsubscribe.",
  "Australia": "Spam Act 2003: Consent (express or inferred from conspicuous business publication), accurate sender identity, and functional unsubscribe.",
  "Mexico": "LFPDPPP: Privacy notice disclosure, lawful processing purpose, and straightforward opt-out / ARCO rights compliance.",
};
