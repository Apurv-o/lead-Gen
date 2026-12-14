"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  CircleDot,
  Globe2,
  Loader2,
  Search,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { LeadDrawer } from "@/components/prospects/LeadDrawer";
import { EmptyState } from "@/components/ui/EmptyState";
import { ScoreBadge, StatusBadge, VerificationBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/ToastProvider";
import {
  BUSINESS_TYPES,
  COMPANY_SIZES,
  DISCOVERY_STRATEGIES,
  TARGET_COUNTRIES,
  TARGET_INDUSTRIES,
} from "@/lib/constants";
import type { DiscoveryRun, Lead, ProviderConfigPublic } from "@/lib/types";

const PRESET_QUERIES = [
  {
    label: "Accounting firms in Texas needing modern websites",
    keywords: "Small accounting firms that need modern websites",
    country: "United States",
    city: "Austin",
    industry: "Professional Services",
    businessType: "Small Business",
    techRequirements: "modern website, client portal",
    strategies: ["outdated_websites", "no_customer_portal"],
  },
  {
    label: "Healthcare clinics in London needing online booking",
    keywords: "Private healthcare clinics and medical practices",
    country: "United Kingdom",
    city: "London",
    industry: "Healthcare",
    businessType: "Multi-Location Practice",
    techRequirements: "online booking, modern UX",
    strategies: ["no_online_booking", "poor_mobile"],
  },
  {
    label: "Logistics operators in Sydney needing workflow automation",
    keywords: "Freight and logistics companies",
    country: "Australia",
    city: "Sydney",
    industry: "Logistics",
    businessType: "Growing Mid-Market",
    techRequirements: "dispatch portal, workflow automation",
    strategies: ["manual_processes", "custom_dashboards"],
  },
];

const INITIAL_STAGE_DISPLAY: DiscoveryRun["stages_json"] = [
  { stage: "search", label: "Searching business directories & web", status: "pending" },
  { stage: "verify", label: "Verifying official websites", status: "pending" },
  { stage: "screen", label: "Cost-control screening", status: "pending" },
  { stage: "research", label: "Deep AI research & evidence check", status: "pending" },
  { stage: "score", label: "Strict 80+ lead scoring & deduplication", status: "pending" },
  { stage: "save", label: "Saving qualified & rejected cohorts", status: "pending" },
];

export default function DiscoverLeadsPage() {
  const { pushToast } = useToast();
  const [keywords, setKeywords] = useState("Small accounting firms that need modern websites");
  const [country, setCountry] = useState("United States");
  const [city, setCity] = useState("");
  const [industry, setIndustry] = useState("Professional Services");
  const [businessType, setBusinessType] = useState("");
  const [companySize, setCompanySize] = useState("");
  const [websiteAvailability, setWebsiteAvailability] = useState<"any" | "has_website" | "needs_upgrade">("has_website");
  const [techRequirements, setTechRequirements] = useState("");
  const [selectedStrategies, setSelectedStrategies] = useState<string[]>([
    "outdated_websites",
    "no_online_booking",
  ]);
  const [targetCount, setTargetCount] = useState(6);
  const [searchProvider, setSearchProvider] = useState("auto");
  const [runAiResearch, setRunAiResearch] = useState(true);
  const [useCheapScreening, setUseCheapScreening] = useState(true);
  const [forceRefresh, setForceRefresh] = useState(false);

  const [searchProviders, setSearchProviders] = useState<ProviderConfigPublic[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stages, setStages] = useState<DiscoveryRun["stages_json"]>(INITIAL_STAGE_DISPLAY);

  const [qualifiedLeads, setQualifiedLeads] = useState<Lead[]>([]);
  const [potentialLeads, setPotentialLeads] = useState<Lead[]>([]);
  const [rejectedLeads, setRejectedLeads] = useState<Lead[]>([]);
  const [activeCohort, setActiveCohort] = useState<"qualified" | "potential" | "rejected">("qualified");

  const [summary, setSummary] = useState<{
    targetCount: number;
    qualifiedCount: number;
    potentialCount: number;
    unqualifiedCount: number;
    duplicatesSkipped: number;
    verifiedWebsitesCount: number;
    cachedHits: number;
    searchProvidersUsed: string[];
    aiProvidersUsed: string[];
    shortfallNote: string | null;
  } | null>(null);

  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);

  useEffect(() => {
    fetch("/api/providers?category=search")
      .then((r) => r.json())
      .then((d) => setSearchProviders(d.providers || []))
      .catch(() => {});
  }, []);

  function toggleStrategy(id: string) {
    setSelectedStrategies((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id].slice(0, 4)
    );
  }

  async function runDiscovery(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSummary(null);
    setStages(
      INITIAL_STAGE_DISPLAY.map((s, idx) => ({
        ...s,
        status: idx === 0 ? "running" : "pending",
      }))
    );

    const pollTimer = setInterval(async () => {
      try {
        const res = await fetch("/api/discover/runs");
        const data = await res.json();
        const latest = data.runs?.[0] as DiscoveryRun | undefined;
        if (latest && latest.status === "running" && latest.stages_json?.length) {
          setStages(latest.stages_json);
        }
      } catch {
        // ignore transient poll hiccups
      }
    }, 1500);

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
          minScore: 80,
          techRequirements,
          strategies: selectedStrategies,
          targetCount,
          runAiResearch,
          useCheapScreening,
          forceRefresh,
          searchProvider,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Discovery failed.");
      }

      if (data.stages?.length) setStages(data.stages);
      setQualifiedLeads(data.leads || []);
      setPotentialLeads(data.potentialLeads || []);
      setRejectedLeads(data.rejectedLeads || []);
      setActiveCohort(
        (data.leads || []).length > 0
          ? "qualified"
          : (data.potentialLeads || []).length > 0
            ? "potential"
            : "rejected"
      );
      setSummary({
        targetCount: data.targetCount ?? targetCount,
        qualifiedCount: data.qualifiedCount ?? (data.leads || []).length,
        potentialCount: data.potentialCount ?? (data.potentialLeads || []).length,
        unqualifiedCount: data.unqualifiedCount ?? 0,
        duplicatesSkipped: data.duplicatesSkipped ?? 0,
        verifiedWebsitesCount: data.verifiedWebsitesCount ?? 0,
        cachedHits: data.cachedHits ?? 0,
        searchProvidersUsed: data.searchProvidersUsed || [],
        aiProvidersUsed: data.aiProvidersUsed || [],
        shortfallNote: data.shortfallNote || null,
      });

      pushToast({
        title: "Discovery run completed",
        description: `${data.qualifiedCount || 0} verified 80+ qualified leads found (target ${targetCount}).`,
        variant: (data.qualifiedCount || 0) > 0 ? "success" : "info",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Discovery failed.";
      setError(msg);
      setStages((prev) =>
        prev.map((s) => (s.status === "running" ? { ...s, status: "error", detail: msg } : s))
      );
      pushToast({ title: "Discovery error", description: msg, variant: "error" });
    } finally {
      clearInterval(pollTimer);
      setBusy(false);
    }
  }

  const displayedLeads =
    activeCohort === "qualified"
      ? qualifiedLeads
      : activeCohort === "potential"
        ? potentialLeads
        : rejectedLeads;

  function updateLeadInCohorts(u: Lead) {
    setSelectedLead(u);
    setQualifiedLeads((prev) => prev.map((r) => (r.id === u.id ? u : r)));
    setPotentialLeads((prev) => prev.map((r) => (r.id === u.id ? u : r)));
    setRejectedLeads((prev) => prev.map((r) => (r.id === u.id ? u : r)));
  }

  return (
    <AppShell
      title="Discover Verified 80+ Leads"
      subtitle="Multi-strategy business search, official site verification, low-cost screening, and strict 80+ evidence-based qualification."
      actions={
        <Link
          href="/prospects"
          className="rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-3.5 py-2 text-xs font-medium text-[#172424] hover:bg-white"
        >
          Open Qualified &amp; Prospect Views
        </Link>
      }
    >
      {/* Presets */}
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
              setSelectedStrategies(p.strategies);
            }}
            className="rounded-full border border-[#DDD7C8] bg-[#FCFBF7] px-3 py-1 text-xs text-[#092B2B] hover:border-[#E87543]"
          >
            {p.label}
          </button>
        ))}
      </div>

      <form onSubmit={runDiscovery} className="surface-card p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE4D6] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-[#092B2B] p-2 text-[#E87543]">
              <Globe2 size={18} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#172424]">High-Intent Lead Discovery Workflow</h2>
              <p className="text-xs text-[#536360]">
                Filters out directories &amp; job listings, checks robots.txt, and never inflates scores below 80.
              </p>
            </div>
          </div>
          <span className="rounded-full border border-[#092B2B]/20 bg-[#092B2B]/5 px-3 py-1 text-xs font-semibold text-[#092B2B]">
            Strict Gate: Verified &ge; 80/100
          </span>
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
              placeholder="e.g. online booking, portal, workflow automation"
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
            Website Requirement
            <select
              value={websiteAvailability}
              onChange={(e) =>
                setWebsiteAvailability(e.target.value as "any" | "has_website" | "needs_upgrade")
              }
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm"
            >
              <option value="has_website">Verified official websites only</option>
              <option value="needs_upgrade">Clear upgrade signals (HTTP/no mobile/no portal)</option>
              <option value="any">Any public site</option>
            </select>
          </label>

          <label className="text-xs font-medium text-[#536360]">
            Target Qualified Leads
            <select
              value={targetCount}
              onChange={(e) => setTargetCount(Number(e.target.value))}
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm"
            >
              <option value={3}>3 verified leads (low cost)</option>
              <option value={6}>6 verified leads (balanced)</option>
              <option value={10}>10 verified leads (deep)</option>
              <option value={15}>15 verified leads</option>
            </select>
          </label>

          <label className="text-xs font-medium text-[#536360]">
            Search Provider Routing
            <select
              value={searchProvider}
              onChange={(e) => setSearchProvider(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm"
            >
              <option value="auto">Auto (Primary &rarr; Fallback Chain)</option>
              {searchProviders
                .filter((p) => p.is_enabled && p.has_key)
                .map((p) => (
                  <option key={p.id} value={p.provider_type}>
                    {p.label} ({p.provider_type})
                  </option>
                ))}
            </select>
          </label>
        </div>

        {/* Multi-strategy search angles */}
        <div className="mt-5 border-t border-[#EAE4D6] pt-4">
          <div className="mb-2 text-xs font-medium text-[#536360]">
            Multi-Strategy Opportunity Angles (select up to 4 — runner issues targeted queries &amp; verifies on site):
          </div>
          <div className="flex flex-wrap gap-2">
            {DISCOVERY_STRATEGIES.map((s) => {
              const active = selectedStrategies.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggleStrategy(s.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs transition ${
                    active
                      ? "border-[#092B2B] bg-[#092B2B] text-[#F4F0E5]"
                      : "border-[#DDD7C8] bg-white text-[#172424] hover:border-[#E87543]"
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#EAE4D6] pt-4">
          <div className="flex flex-wrap items-center gap-5 text-xs text-[#172424]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={runAiResearch}
                onChange={(e) => setRunAiResearch(e.target.checked)}
                className="h-4 w-4 accent-[#E87543]"
              />
              Run Universal AI Intelligence &amp; Strict Scoring
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={useCheapScreening}
                onChange={(e) => setUseCheapScreening(e.target.checked)}
                disabled={!runAiResearch}
                className="h-4 w-4 accent-[#E87543]"
              />
              Use low-cost screening model first (Cost Control)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={forceRefresh}
                onChange={(e) => setForceRefresh(e.target.checked)}
                className="h-4 w-4 accent-[#E87543]"
              />
              Bypass research cache
            </label>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg bg-[#E87543] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#D56332] disabled:opacity-50"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
            {busy ? "Running Multi-Stage Discovery..." : "Run Qualified Discovery"}
          </button>
        </div>

        {error && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
            <span className="flex items-center gap-2">
              <ShieldAlert size={15} />
              {error}
            </span>
            <Link href="/settings" className="font-semibold underline">
              Configure Providers in Settings
            </Link>
          </div>
        )}
      </form>

      {/* Multi-Stage Workflow Progress */}
      {(busy || summary) && (
        <div className="surface-card mt-5 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#536360]">
              Discovery Workflow Stages
            </h3>
            {summary && (
              <span className="text-xs text-[#536360]">
                Search: {summary.searchProvidersUsed.join(", ") || "None"} · AI:{" "}
                {summary.aiProvidersUsed.join(", ") || "Deterministic"}
              </span>
            )}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
            {stages.map((st, idx) => (
              <div
                key={st.stage}
                className={`rounded-lg border p-3 text-xs ${
                  st.status === "done"
                    ? "border-emerald-200 bg-emerald-50/60"
                    : st.status === "running"
                      ? "border-[#E87543] bg-[#E87543]/5"
                      : st.status === "error"
                        ? "border-red-200 bg-red-50"
                        : "border-[#EAE4D6] bg-[#FCFBF7]"
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold text-[#172424]">
                  {st.status === "done" ? (
                    <CheckCircle2 size={14} className="text-emerald-700" />
                  ) : st.status === "running" ? (
                    <Loader2 size={14} className="animate-spin text-[#E87543]" />
                  ) : (
                    <CircleDot size={14} className="text-[#94A39E]" />
                  )}
                  <span>{idx + 1}. {st.label.split(" ")[0]}</span>
                </div>
                <div className="mt-1 text-[11px] text-[#536360]">{st.detail || st.label}</div>
              </div>
            ))}
          </div>

          {summary?.shortfallNote && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-700" />
              <span>{summary.shortfallNote}</span>
            </div>
          )}
        </div>
      )}

      {summary && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["Qualified (80+ Verified)", summary.qualifiedCount],
            ["Potential (60–79)", summary.potentialCount],
            ["Rejected / Unverified", summary.unqualifiedCount],
            ["Verified Websites", summary.verifiedWebsitesCount],
            ["Duplicates Skipped", summary.duplicatesSkipped],
            ["Cache Hits Saved", summary.cachedHits],
          ].map(([label, val]) => (
            <div key={String(label)} className="surface-card p-3.5">
              <div className="text-[11px] text-[#536360]">{label}</div>
              <div className="mt-1 font-mono text-lg font-semibold text-[#092B2B]">{val}</div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-6">
        {!summary && resultsEmpty(qualifiedLeads, potentialLeads, rejectedLeads) ? (
          <EmptyState
            icon={Sparkles}
            title="Ready to discover verified 80+ leads"
            description="Configure at least one Search provider and AI provider in Settings, then launch discovery above."
          />
        ) : (
          <div className="surface-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD7C8] px-5 py-3.5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setActiveCohort("qualified")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    activeCohort === "qualified"
                      ? "bg-[#092B2B] text-[#F4F0E5]"
                      : "bg-[#F4F0E5] text-[#536360]"
                  }`}
                >
                  Qualified Leads 80+ ({qualifiedLeads.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveCohort("potential")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    activeCohort === "potential"
                      ? "bg-amber-700 text-white"
                      : "bg-[#F4F0E5] text-[#536360]"
                  }`}
                >
                  Potential 60–79 ({potentialLeads.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveCohort("rejected")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    activeCohort === "rejected"
                      ? "bg-stone-700 text-white"
                      : "bg-[#F4F0E5] text-[#536360]"
                  }`}
                >
                  Rejected / Unverified ({rejectedLeads.length})
                </button>
              </div>
              <Link href="/prospects" className="text-xs font-semibold text-[#E87543] hover:underline">
                View All Saved Leads &rarr;
              </Link>
            </div>

            {displayedLeads.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#536360]">
                No prospects in this cohort for the last discovery run.
              </div>
            ) : (
              <div className="divide-y divide-[#EAE4D6]">
                {displayedLeads.map((lead) => (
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
                        <VerificationBadge
                          status={lead.verification_status}
                          confidence={lead.confidence_level}
                        />
                      </div>
                      {lead.recommended_service && (
                        <div className="mt-1 text-xs font-medium text-[#092B2B]">
                          Recommended: {lead.recommended_service}
                          {lead.specific_problem ? ` · Problem: ${lead.specific_problem}` : ""}
                        </div>
                      )}
                      <p className="mt-1 line-clamp-2 text-xs text-[#536360]">
                        {lead.evidence_summary || lead.rejection_reason || lead.opportunity_summary || lead.description}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[#536360]">
                        <span>Email: {lead.public_email || "Not found"}</span>
                        <span>Search: {lead.discovery_provider || "search"}</span>
                        <span>
                          AI: {lead.ai_provider_used || "none"} {lead.ai_model_used ? `(${lead.ai_model_used})` : ""}
                        </span>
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
            )}
          </div>
        )}
      </div>

      <LeadDrawer
        lead={selectedLead}
        onClose={() => setSelectedLead(null)}
        onUpdated={updateLeadInCohorts}
      />
    </AppShell>
  );
}

function resultsEmpty(a: Lead[], b: Lead[], c: Lead[]): boolean {
  return a.length === 0 && b.length === 0 && c.length === 0;
}
