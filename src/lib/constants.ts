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
  "Website Development",
  "Custom Web Applications",
  "SaaS Development",
  "Software Development",
  "UI/UX Design",
  "Business Automation",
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

export const DEFAULT_FOLLOW_UP_INTERVALS = [1, 4, 8, 14];

export const SCORE_BANDS = {
  HIGH_PRIORITY_MIN: 80,
  QUALIFIED_MIN: 65,
  POTENTIAL_MIN: 40,
} as const;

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
];

export const JURISDICTION_COMPLIANCE_NOTES: Record<string, string> = {
  "United States": "CAN-SPAM Act: Accurate headers, truthful subject lines, physical postal address, clear opt-out honored within 10 business days.",
  "United Kingdom": "UK GDPR & PECR: B2B corporate subscribers allowed with legitimate interest assessment, clear sender identity, and immediate opt-out.",
  "European Union": "GDPR & ePrivacy: Documented B2B legitimate interest or prior consent depending on member state (e.g. Germany UWG requires strict opt-in/presumed consent review).",
  "Canada": "CASL: Express or narrowly defined implied consent (e.g., conspicuous B2B publication relevant to recipient role), sender identification, and working unsubscribe.",
  "Australia": "Spam Act 2003: Consent (express or inferred from conspicuous business publication), accurate sender identity, and functional unsubscribe.",
  "Mexico": "LFPDPPP: Privacy notice disclosure, lawful processing purpose, and straightforward opt-out / ARCO rights compliance.",
};
