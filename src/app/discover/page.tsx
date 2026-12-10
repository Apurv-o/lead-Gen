"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Bot, CheckCircle2, Globe2, Search, ShieldAlert, Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { LeadDrawer } from "@/components/prospects/LeadDrawer";
import { EmptyState } from "@/components/ui/EmptyState";
import { ScoreBadge, StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/ToastProvider";
import { BUSINESS_TYPES, COMPANY_SIZES, TARGET_COUNTRIES, TARGET_INDUSTRIES } from "@/lib/constants";
import type { Lead } from "@/lib/types";

const PRESET_QUERIES = [
  {
    label: "Accounting firms in Texas needing modern websites",
    keywords: "Small accounting firms that need modern websites",
    country: "United States",
    city: "Austin",
    industry: "Professional Services",
    businessType: "Small Business",
    techRequirements: "modern website, client portal",
  },
  {
    label: "Healthcare businesses in London with outdated websites",
    keywords: "Private healthcare clinics and medical practices",
    country: "United Kingdom",
    city: "London",
    industry: "Healthcare",
    businessType: "Multi-Location Practice",
    techRequirements: "online booking, modern UX",
  },
  {
    label: "Logistics operators in Sydney needing workflow automation",
    keywords: "Freight and logistics companies",
    country: "Australia",
    city: "Sydney",
    industry: "Logistics",
    businessType: "Growing Mid-Market",
    techRequirements: "dispatch portal, workflow automation",
  },
];

export default function DiscoverLeadsPage() {
  const { pushToast } = useToast();
  const [keywords, setKeywords] = useState("Small accounting firms that need modern websites");
  const [country, setCountry] = useState("United States");
  const [city, setCity] = useState("");
  const [industry, setIndustry] = useState("Professional Services");
  const [businessType, setBusinessType] = useState("");
  const [companySize, setCompanySize] = useState("");
  const [websiteAvailability, setWebsiteAvailability] = useState<"any" | "has_website" | "needs_upgrade">("any");
  const [minScore, setMinScore] = useState(0);
  const [techRequirements, setTechRequirements] = useState("");
  const [maxResults, setMaxResults] = useState(6);
  const [runAiResearch, setRunAiResearch] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<{
    createdCount: number;
    updatedCount: number;
    duplicatesSkipped: number;
    filteredOut: number;
    aiStatus: string;
    searchProvider: string;
  } | null>(null);
  const [results, setResults] = useState<Lead[]>([]);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);

  async function runDiscovery(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSummary(null);

    try {
      const res = await fetch("/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          keywords,
          country,
          city,
          industry,
          businessType,
          companySize,
          websiteAvailability,
          minScore,
          techRequirements,
          maxResults,
          runAiResearch,
          searchProvider: "tavily",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Discovery failed.");
      }

      setResults(data.leads || []);
      setSummary({
        createdCount: data.createdCount,
        updatedCount: data.updatedCount,
        duplicatesSkipped: data.duplicatesSkipped,
        filteredOut: data.filteredOut,
        aiStatus: data.aiStatus,
        searchProvider: data.searchProvider,
      });

      pushToast({
        title: "Discovery run completed",
        description: `${data.leads?.length || 0} matching businesses processed.`,
        variant: "success",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Discovery failed.";
      setError(msg);
      pushToast({ title: "Discovery error", description: msg, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      title="Discover International Leads"
      subtitle="Search public businesses, filter directories, extract website signals respectfully, and score opportunities."
      actions={
        <Link
          href="/prospects"
          className="rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-3.5 py-2 text-xs font-medium text-[#172424] hover:bg-white"
        >
          Open Prospect Database
        </Link>
      }
    >
      {/* Preset examples */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-[#536360]">Examples:</span>
        {PRESET_QUERIES.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => {
              setKeywords(p.keywords);
              setCountry(p.country);
              setCity(p.city);
              setIndustry(p.industry);
              setBusinessType(p.businessType);
              setTechRequirements(p.techRequirements);
            }}
            className="rounded-full border border-[#DDD7C8] bg-[#FCFBF7] px-3 py-1 text-xs text-[#092B2B] hover:border-[#E87543]"
          >
            {p.label}
          </button>
        ))}
      </div>

      <form onSubmit={runDiscovery} className="surface-card p-6">
        <div className="mb-5 flex items-center justify-between border-b border-[#EAE4D6] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-[#092B2B] p-2 text-[#E87543]">
              <Globe2 size={18} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#172424]">Prospect Discovery Criteria</h2>
              <p className="text-xs text-[#536360]">
                Excludes social networks and business directories automatically. Respects robots.txt and access gates.
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <label className="text-xs font-medium text-[#536360] md:col-span-2">
            Search Keywords *
            <input
              required
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="e.g. Small accounting firms in Texas needing client portals"
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm text-[#172424] outline-none focus:border-[#E87543]"
            />
          </label>
          <label className="text-xs font-medium text-[#536360]">
            Technology Requirements
            <input
              value={techRequirements}
              onChange={(e) => setTechRequirements(e.target.value)}
              placeholder="e.g. booking system, modern UX, SaaS"
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm text-[#172424] outline-none focus:border-[#E87543]"
            />
          </label>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-medium text-[#536360]">
            Country
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm"
            >
              {TARGET_COUNTRIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>

          <label className="text-xs font-medium text-[#536360]">
            City / Region
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. London, Austin, Toronto"
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm"
            />
          </label>

          <label className="text-xs font-medium text-[#536360]">
            Industry
            <select
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm"
            >
              {TARGET_INDUSTRIES.map((i) => (
                <option key={i} value={i}>{i}</option>
              ))}
            </select>
          </label>

          <label className="text-xs font-medium text-[#536360]">
            Business Type
            <select
              value={businessType}
              onChange={(e) => setBusinessType(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm"
            >
              <option value="">Any business type</option>
              {BUSINESS_TYPES.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-medium text-[#536360]">
            Company Size
            <select
              value={companySize}
              onChange={(e) => setCompanySize(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm"
            >
              <option value="">Any size</option>
              {COMPANY_SIZES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>

          <label className="text-xs font-medium text-[#536360]">
            Website Availability
            <select
              value={websiteAvailability}
              onChange={(e) =>
                setWebsiteAvailability(e.target.value as "any" | "has_website" | "needs_upgrade")
              }
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm"
            >
              <option value="any">Any public site</option>
              <option value="has_website">Reachable official website only</option>
              <option value="needs_upgrade">Missing HTTPS, viewport, or portal</option>
            </select>
          </label>

          <label className="text-xs font-medium text-[#536360]">
            Min Lead Score ({minScore})
            <input
              type="range"
              min={0}
              max={90}
              step={5}
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
              className="mt-3 w-full accent-[#E87543]"
            />
          </label>

          <label className="text-xs font-medium text-[#536360]">
            Max Results per Run
            <select
              value={maxResults}
              onChange={(e) => setMaxResults(Number(e.target.value))}
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm"
            >
              <option value={3}>3 prospects (fast)</option>
              <option value={6}>6 prospects (balanced)</option>
              <option value={10}>10 prospects (deep)</option>
              <option value={12}>12 prospects (max cap)</option>
            </select>
          </label>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#EAE4D6] pt-4">
          <label className="flex items-center gap-2 text-xs text-[#172424]">
            <input
              type="checkbox"
              checked={runAiResearch}
              onChange={(e) => setRunAiResearch(e.target.checked)}
              className="h-4 w-4 accent-[#E87543]"
            />
            Run Gemini AI Website Intelligence &amp; 5-factor scoring automatically
          </label>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg bg-[#E87543] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#D56332] disabled:opacity-50"
          >
            <Search size={16} />
            {busy ? "Searching & Extracting..." : "Discover & Analyze Prospects"}
          </button>
        </div>

        {error && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
            <span className="flex items-center gap-2">
              <ShieldAlert size={15} />
              {error}
            </span>
            <Link href="/settings" className="font-semibold underline">
              Open Settings
            </Link>
          </div>
        )}
      </form>

      {summary && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            ["New Leads Saved", summary.createdCount],
            ["Existing Updated", summary.updatedCount],
            ["Duplicates Skipped", summary.duplicatesSkipped],
            ["Directories / Filtered", summary.filteredOut],
            ["AI Analysis", summary.aiStatus === "gemini_executed" ? "Gemini Ran" : summary.aiStatus === "gemini_not_configured" ? "Gemini Key Missing" : "Skipped"],
          ].map(([label, val]) => (
            <div key={String(label)} className="surface-card p-3.5">
              <div className="text-[11px] text-[#536360]">{label}</div>
              <div className="mt-1 font-mono text-lg font-semibold text-[#092B2B]">{val}</div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-6">
        {results.length === 0 ? (
          <EmptyState
            icon={Sparkles}
            title="Ready to discover qualified businesses"
            description="Configure TAVILY_API_KEY (and GEMINI_API_KEY for AI analysis) in Settings, then run a targeted search above."
          />
        ) : (
          <div className="surface-card overflow-hidden">
            <div className="border-b border-[#DDD7C8] px-5 py-4">
              <h3 className="text-sm font-semibold text-[#172424]">
                Discovered Prospects ({results.length})
              </h3>
            </div>
            <div className="divide-y divide-[#EAE4D6]">
              {results.map((lead) => (
                <div
                  key={lead.id}
                  onClick={() => setSelectedLead(lead)}
                  className="flex cursor-pointer flex-wrap items-center justify-between gap-4 px-5 py-4 hover:bg-[#F4F0E5]/70"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#092B2B]">{lead.company_name}</span>
                      <a
                        href={lead.website}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-0.5 font-mono text-xs text-[#536360] hover:text-[#E87543]"
                      >
                        {lead.domain} <ArrowUpRight size={12} />
                      </a>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-[#536360]">
                      {lead.opportunity_summary || lead.description}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[#536360]">
                      <span className="flex items-center gap-1">
                        <CheckCircle2 size={12} className="text-emerald-700" />
                        {lead.website_signals_json?.fetch_status || "checked"}
                      </span>
                      <span>Email: {lead.public_email || "Not found"}</span>
                      <span>Stack: {lead.website_signals_json?.detected_cms_or_stack?.join(", ") || "Undetected"}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <ScoreBadge score={lead.lead_score} />
                    <StatusBadge status={lead.status} />
                    <Link
                      href={`/prospects/${lead.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#DDD7C8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#092B2B] hover:bg-[#F4F0E5]"
                    >
                      <Bot size={13} /> Dossier
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <LeadDrawer
        lead={selectedLead}
        onClose={() => setSelectedLead(null)}
        onUpdated={(u) => {
          setSelectedLead(u);
          setResults((prev) => prev.map((r) => (r.id === u.id ? u : r)));
        }}
      />
    </AppShell>
  );
}
