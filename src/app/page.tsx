"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Award,
  Building2,
  CheckCircle2,
  Cpu,
  Globe,
  Mail,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { LeadDrawer } from "@/components/prospects/LeadDrawer";
import { AcquisitionBarChart, HorizontalDistributionChart } from "@/components/ui/Charts";
import { EmptyState } from "@/components/ui/EmptyState";
import { CardGridSkeleton, TableSkeleton } from "@/components/ui/Skeleton";
import { ScoreBadge, StatusBadge, VerificationBadge } from "@/components/ui/StatusBadge";
import {
  AI_PROVIDER_CATALOG,
  SEARCH_PROVIDER_CATALOG,
  TARGET_COUNTRIES,
  TARGET_INDUSTRIES,
} from "@/lib/constants";
import type { Lead, OverviewStats, VerificationStatus } from "@/lib/types";

interface EnvironmentInfo {
  database_mode: "supabase" | "local_sqlite";
  supabase_configured: boolean;
  gemini_configured: boolean;
  tavily_configured: boolean;
  ai_providers_ready?: number;
  search_providers_ready?: number;
  email_provider: string;
  email_provider_configured: boolean;
  auth_mode: "enforced" | "local_workspace";
}

export default function OverviewPage() {
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [env, setEnv] = useState<EnvironmentInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);

  // Dashboard prospect filters (score, country, industry, provider, verification)
  const [filterMinScore, setFilterMinScore] = useState("80");
  const [filterCountry, setFilterCountry] = useState("all");
  const [filterIndustry, setFilterIndustry] = useState("all");
  const [filterProvider, setFilterProvider] = useState("all");
  const [filterVerification, setFilterVerification] = useState<VerificationStatus | "all">("all");
  const [filteredProspects, setFilteredProspects] = useState<Lead[]>([]);
  const [filtering, setFiltering] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/overview");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load overview.");
      setStats(data.stats);
      setEnv(data.environment);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadFilteredProspects = useCallback(async () => {
    setFiltering(true);
    try {
      const qs = new URLSearchParams();
      if (filterMinScore) qs.set("minScore", filterMinScore);
      if (filterCountry !== "all") qs.set("country", filterCountry);
      if (filterIndustry !== "all") qs.set("industry", filterIndustry);
      if (filterProvider !== "all") qs.set("provider", filterProvider);
      if (filterVerification !== "all") qs.set("verificationStatus", filterVerification);
      qs.set("sortBy", "lead_score");
      qs.set("sortDir", "desc");
      qs.set("limit", "8");
      const res = await fetch(`/api/leads?${qs.toString()}`);
      const data = await res.json();
      if (res.ok) setFilteredProspects(data.leads || []);
    } finally {
      setFiltering(false);
    }
  }, [filterMinScore, filterCountry, filterIndustry, filterProvider, filterVerification]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    loadFilteredProspects();
  }, [loadFilteredProspects]);

  const kpis = stats
    ? [
        {
          label: "Total discovered prospects",
          value: stats.total_discovered_leads,
          icon: Building2,
          sub: `${stats.contactable_leads} contactable`,
        },
        {
          label: "Qualified prospects (80+)",
          value: stats.qualified_leads,
          icon: Award,
          sub: `${stats.excellent_leads} Excellent (90+) · ${stats.high_quality_leads} High quality`,
        },
        {
          label: "Average lead score",
          value: `${stats.average_lead_score}/100`,
          icon: Activity,
          sub: `${stats.potential_leads} Potential · ${stats.unqualified_leads} Unqualified`,
        },
        {
          label: "Verified websites",
          value: stats.verified_websites,
          icon: ShieldCheck,
          sub: `${stats.unverified_prospects} unverified prospects`,
        },
        {
          label: "Discovery success rate",
          value: `${stats.discovery_success_rate}%`,
          icon: TrendingUp,
          sub: `${stats.discovery_runs_count} recorded discovery run(s)`,
        },
        {
          label: "Monthly API usage",
          value: `${stats.monthly_api_requests} reqs`,
          icon: Cpu,
          sub: `$${stats.monthly_estimated_cost_usd.toFixed(4)} est. USD this month`,
        },
        {
          label: "Emails sent & replies",
          value: `${stats.emails_sent} / ${stats.replies_received}`,
          icon: Mail,
          sub: `${stats.positive_replies} positive · ${stats.meetings_booked} meetings`,
        },
        {
          label: "Conversion rate",
          value: `${stats.conversion_rate}%`,
          icon: Target,
          sub: `${stats.active_campaigns_count}/${stats.campaigns_count} active campaigns`,
        },
      ]
    : [];

  const needsProviderSetup =
    env && ((env.search_providers_ready ?? 0) === 0 || (env.ai_providers_ready ?? 0) === 0);

  return (
    <AppShell
      title="Lead Engine Overview"
      subtitle="Live database metrics across verified 80+ qualification, provider health, API spend, and outreach performance."
      actions={
        <>
          <Link
            href="/prospects"
            className="rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-3.5 py-2 text-xs font-medium text-[#172424] hover:bg-white"
          >
            Qualified &amp; All Prospects
          </Link>
          <Link
            href="/discover"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white hover:bg-[#D56332]"
          >
            <Search size={14} /> Discover 80+ Leads
          </Link>
        </>
      }
    >
      {needsProviderSetup && env && (
        <div className="mb-6 rounded-xl border border-[#DDD7C8] bg-[#162828] p-4 text-[#F4F0E5]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold">
                <AlertCircle size={16} className="text-[#E87543]" />
                Provider Configuration Status
              </div>
              <p className="mt-1 text-xs text-[#B7C9C5]">
                Database:{" "}
                <span className="font-mono text-white">
                  {env.database_mode === "supabase" ? "Supabase PostgreSQL" : "Local SQLite"}
                </span>
                {" · "}Active Search Providers:{" "}
                <span className="font-mono text-white">{env.search_providers_ready ?? 0}</span>
                {" · "}Active AI Providers:{" "}
                <span className="font-mono text-white">{env.ai_providers_ready ?? 0}</span>
                {" · "}Email Provider:{" "}
                <span className="font-mono text-white">
                  {env.email_provider_configured ? env.email_provider : "Disabled"}
                </span>
              </p>
            </div>
            <Link
              href="/settings"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E87543] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#D56332]"
            >
              Manage Providers <ArrowRight size={13} />
            </Link>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-6">
          <CardGridSkeleton count={8} />
          <TableSkeleton rows={5} />
        </div>
      ) : stats ? (
        <div className="space-y-6">
          {/* 8 KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {kpis.map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div key={kpi.label} className="surface-card p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#536360]">{kpi.label}</span>
                    <Icon size={16} className="text-[#092B2B]" />
                  </div>
                  <div className="mt-3 font-mono text-2xl font-semibold tracking-tight text-[#092B2B] tabular-nums">
                    {kpi.value}
                  </div>
                  <div className="mt-1 text-[11px] text-[#536360]">{kpi.sub}</div>
                </div>
              );
            })}
          </div>

          {/* Provider Health Strip */}
          <div className="surface-card p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#172424]">Universal Provider Health</h2>
                <p className="text-xs text-[#536360]">
                  Primary &amp; fallback AI/Search routes with live Test Connection verification status.
                </p>
              </div>
              <Link href="/settings" className="text-xs font-semibold text-[#E87543] hover:underline">
                Manage Keys &amp; Fallbacks &rarr;
              </Link>
            </div>
            {stats.provider_health.length === 0 ? (
              <p className="text-xs text-[#536360]">No providers configured yet.</p>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {stats.provider_health.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg border border-[#EAE4D6] bg-[#FCFBF7] px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[#092B2B]">{p.label}</div>
                      <div className="text-[11px] text-[#536360]">
                        {p.category.toUpperCase()} · {p.priority_role} · {p.provider_type}
                      </div>
                    </div>
                    <span
                      className={`ml-2 shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold ${
                        !p.is_enabled
                          ? "bg-stone-200 text-stone-600"
                          : p.last_test_ok === true
                            ? "bg-emerald-100 text-emerald-800"
                            : p.last_test_ok === false
                              ? "bg-red-100 text-red-700"
                              : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {!p.is_enabled
                        ? "Disabled"
                        : p.last_test_ok === true
                          ? "Verified"
                          : p.last_test_ok === false
                            ? "Error"
                            : "Untested"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Charts Row 1 */}
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <AcquisitionBarChart
                title="Lead Acquisition History"
                subtitle="Daily discovered or manually added prospects stored in database"
                series={stats.acquisition_series}
              />
            </div>
            <HorizontalDistributionChart
              title="Strict Quality Distribution"
              subtitle="Excellent (90+) · High Quality (80+) · Potential · Unqualified"
              accentColor="#E87543"
              items={stats.quality_distribution.map((q) => ({
                label: q.tier,
                count: q.count,
              }))}
            />
          </div>

          {/* Industry & Country Performance */}
          <div className="grid gap-5 md:grid-cols-2">
            <div className="surface-card p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[#172424]">Country Performance</h2>
                  <p className="text-xs text-[#536360]">Total leads vs verified 80+ yield &amp; avg score</p>
                </div>
                <Globe size={15} className="text-[#092B2B]" />
              </div>
              {stats.country_distribution.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#536360]">No countries recorded yet.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#EAE4D6] text-[#536360]">
                    <tr>
                      <th className="py-2">Country</th>
                      <th className="py-2 text-right">Total</th>
                      <th className="py-2 text-right">80+ Qualified</th>
                      <th className="py-2 text-right">Avg Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE4D6]">
                    {stats.country_distribution.map((c) => (
                      <tr key={c.name}>
                        <td className="py-2 font-medium text-[#092B2B]">{c.name}</td>
                        <td className="py-2 text-right font-mono">{c.count}</td>
                        <td className="py-2 text-right font-mono text-emerald-700">{c.qualified_count}</td>
                        <td className="py-2 text-right font-mono">{c.avg_score}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="surface-card p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[#172424]">Industry Performance</h2>
                  <p className="text-xs text-[#536360]">Verticals ranked by volume &amp; verified 80+ count</p>
                </div>
                <Target size={15} className="text-[#092B2B]" />
              </div>
              {stats.industry_distribution.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#536360]">No industries recorded yet.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#EAE4D6] text-[#536360]">
                    <tr>
                      <th className="py-2">Industry</th>
                      <th className="py-2 text-right">Total</th>
                      <th className="py-2 text-right">80+ Qualified</th>
                      <th className="py-2 text-right">Avg Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE4D6]">
                    {stats.industry_distribution.map((i) => (
                      <tr key={i.name}>
                        <td className="py-2 font-medium text-[#092B2B]">{i.name}</td>
                        <td className="py-2 text-right font-mono">{i.count}</td>
                        <td className="py-2 text-right font-mono text-emerald-700">{i.qualified_count}</td>
                        <td className="py-2 text-right font-mono">{i.avg_score}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Filterable Prospects Explorer & Recent Activity */}
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="surface-card overflow-hidden lg:col-span-2">
              <div className="border-b border-[#DDD7C8] px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-[#172424]">Prospect Quality Explorer</h2>
                    <p className="text-xs text-[#536360]">
                      Filter live prospects by score threshold, market, provider, and verification status
                    </p>
                  </div>
                  <Link href="/prospects" className="text-xs font-medium text-[#E87543] hover:underline">
                    Full database &rarr;
                  </Link>
                </div>

                <div className="mt-3 grid gap-2 sm:grid-cols-5">
                  <select
                    value={filterMinScore}
                    onChange={(e) => setFilterMinScore(e.target.value)}
                    className="rounded border border-[#DDD7C8] bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="80">Score 80+ (Qualified)</option>
                    <option value="90">Score 90+ (Excellent)</option>
                    <option value="60">Score 60+ (Potential)</option>
                    <option value="">All Scores</option>
                  </select>
                  <select
                    value={filterCountry}
                    onChange={(e) => setFilterCountry(e.target.value)}
                    className="rounded border border-[#DDD7C8] bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="all">All Countries</option>
                    {TARGET_COUNTRIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    value={filterIndustry}
                    onChange={(e) => setFilterIndustry(e.target.value)}
                    className="rounded border border-[#DDD7C8] bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="all">All Industries</option>
                    {TARGET_INDUSTRIES.map((i) => (
                      <option key={i} value={i}>{i}</option>
                    ))}
                  </select>
                  <select
                    value={filterVerification}
                    onChange={(e) => setFilterVerification(e.target.value as VerificationStatus | "all")}
                    className="rounded border border-[#DDD7C8] bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="all">All Verification</option>
                    <option value="verified">Verified</option>
                    <option value="unverified">Unverified</option>
                    <option value="rejected">Rejected</option>
                  </select>
                  <select
                    value={filterProvider}
                    onChange={(e) => setFilterProvider(e.target.value)}
                    className="rounded border border-[#DDD7C8] bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="all">All Providers</option>
                    {[...AI_PROVIDER_CATALOG, ...SEARCH_PROVIDER_CATALOG].map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {filtering ? (
                <div className="p-6 text-center text-xs text-[#536360]">Filtering prospects...</div>
              ) : filteredProspects.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={Sparkles}
                    title="No prospects match current overview filters"
                    description="Try lowering the score filter above or run Discovery to verify high-intent 80+ leads."
                    action={
                      <Link
                        href="/discover"
                        className="rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white hover:bg-[#D56332]"
                      >
                        Discover Leads
                      </Link>
                    }
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#EAE4D6] bg-[#F7F4EC] text-xs text-[#536360]">
                      <tr>
                        <th className="px-5 py-3 font-medium">Company</th>
                        <th className="px-4 py-3 font-medium">Market</th>
                        <th className="px-4 py-3 font-medium">Score / Verification</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAE4D6]">
                      {filteredProspects.map((lead) => (
                        <tr
                          key={lead.id}
                          onClick={() => setSelectedLead(lead)}
                          className="cursor-pointer hover:bg-[#F4F0E5]/70"
                        >
                          <td className="px-5 py-3">
                            <div className="font-medium text-[#092B2B]">{lead.company_name}</div>
                            <div className="font-mono text-xs text-[#536360]">{lead.domain}</div>
                          </td>
                          <td className="px-4 py-3 text-xs text-[#172424]">
                            {lead.country}
                            <div className="text-[#536360]">{lead.industry}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <ScoreBadge score={lead.lead_score} />
                              <VerificationBadge status={lead.verification_status} />
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={lead.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Recent Activity */}
            <div className="surface-card p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#172424]">Recent Activity</h2>
                <CheckCircle2 size={15} className="text-[#092B2B]" />
              </div>
              {stats.recent_activity.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#536360]">
                  No activity logged yet. Discovery runs, research reports, score audits, and outreach events appear here.
                </div>
              ) : (
                <div className="space-y-3">
                  {stats.recent_activity.map((act) => (
                    <div key={act.id} className="border-b border-[#EAE4D6] pb-2.5 last:border-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-medium text-[#092B2B]">
                          {act.action.replace(/_/g, " ")}
                        </span>
                        <span className="text-[10px] text-[#536360]">
                          {new Date(act.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#536360]">
                        {act.entity_type} · by {act.actor_type}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <LeadDrawer
        lead={selectedLead}
        onClose={() => setSelectedLead(null)}
        onUpdated={(updated) => {
          setSelectedLead(updated);
          loadOverview();
          loadFilteredProspects();
        }}
      />
    </AppShell>
  );
}
