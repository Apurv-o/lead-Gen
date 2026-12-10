"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Award,
  Building2,
  CheckCircle2,
  Mail,
  Megaphone,
  MessageSquareReply,
  Percent,
  PhoneCall,
  Search,
  Sparkles,
  Target,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { LeadDrawer } from "@/components/prospects/LeadDrawer";
import { AcquisitionBarChart, HorizontalDistributionChart } from "@/components/ui/Charts";
import { EmptyState } from "@/components/ui/EmptyState";
import { CardGridSkeleton, TableSkeleton } from "@/components/ui/Skeleton";
import { ScoreBadge, StatusBadge } from "@/components/ui/StatusBadge";
import type { Lead, OverviewStats } from "@/lib/types";

interface EnvironmentInfo {
  database_mode: "supabase" | "local_sqlite";
  supabase_configured: boolean;
  gemini_configured: boolean;
  tavily_configured: boolean;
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

  async function loadOverview() {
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
  }

  useEffect(() => {
    loadOverview();
  }, []);

  const kpis = stats
    ? [
        { label: "Total discovered leads", value: stats.total_discovered_leads, icon: Building2, sub: "Persisted in database" },
        { label: "Qualified leads", value: stats.qualified_leads, icon: Target, sub: "Score 65+" },
        { label: "High-quality leads", value: stats.high_quality_leads, icon: Award, sub: "Score 80+" },
        { label: "Contactable leads", value: stats.contactable_leads, icon: PhoneCall, sub: "Email, phone, or contact page" },
        { label: "Campaigns", value: stats.campaigns_count, icon: Megaphone, sub: `${stats.active_campaigns_count} active` },
        { label: "Emails sent", value: stats.emails_sent, icon: Mail, sub: "Verified outbound deliveries" },
        { label: "Replies received", value: stats.replies_received, icon: MessageSquareReply, sub: `${stats.positive_replies} positive` },
        { label: "Conversion rate", value: `${stats.conversion_rate}%`, icon: Percent, sub: `${stats.meetings_booked} meetings booked` },
        { label: "Average lead score", value: `${stats.average_lead_score}/100`, icon: Activity, sub: "Prioritization signal" },
      ]
    : [];

  return (
    <AppShell
      title="Lead Engine Overview"
      subtitle="Live database metrics across discovery, qualification, outreach, and conversions."
      actions={
        <>
          <Link
            href="/prospects"
            className="rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-3.5 py-2 text-xs font-medium text-[#172424] hover:bg-white"
          >
            View All Prospects
          </Link>
          <Link
            href="/discover"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white hover:bg-[#D56332]"
          >
            <Search size={14} /> Discover Leads
          </Link>
        </>
      }
    >
      {/* Honest Environment & Integration Banner */}
      {env && (!env.tavily_configured || !env.gemini_configured || !env.supabase_configured) && (
        <div className="mb-6 rounded-xl border border-[#DDD7C8] bg-[#162828] p-4 text-[#F4F0E5]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold">
                <AlertCircle size={16} className="text-[#E87543]" />
                Integration Configuration Status
              </div>
              <p className="mt-1 text-xs text-[#B7C9C5]">
                Database: <span className="font-mono text-white">{env.database_mode === "supabase" ? "Supabase PostgreSQL" : "Local SQLite (configure Supabase for cloud persistence)"}</span>
                {" · "}Tavily Search: <span className="font-mono text-white">{env.tavily_configured ? "Configured" : "Not configured"}</span>
                {" · "}Gemini AI: <span className="font-mono text-white">{env.gemini_configured ? "Configured" : "Not configured"}</span>
                {" · "}Email Provider: <span className="font-mono text-white">{env.email_provider_configured ? env.email_provider : "Disabled"}</span>
              </p>
            </div>
            <Link
              href="/settings"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E87543] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#D56332]"
            >
              Configure in Settings <ArrowRight size={13} />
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
          {/* 9 Live KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
              title="Lead Quality Distribution"
              subtitle="Classification bands (0–100)"
              accentColor="#E87543"
              items={stats.quality_distribution.map((q) => ({
                label: q.tier,
                count: q.count,
              }))}
            />
          </div>

          {/* Charts Row 2 */}
          <div className="grid gap-5 md:grid-cols-2">
            <HorizontalDistributionChart
              title="Country Distribution"
              subtitle="Prospects by target market"
              items={stats.country_distribution.map((c) => ({
                label: c.name,
                count: c.count,
              }))}
              emptyLabel="No countries recorded yet."
            />
            <HorizontalDistributionChart
              title="Industry Distribution"
              subtitle="Prospects by industry vertical"
              items={stats.industry_distribution.map((i) => ({
                label: i.name,
                count: i.count,
              }))}
              emptyLabel="No industries recorded yet."
            />
          </div>

          {/* Top Prospects & Recent Activity */}
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="surface-card overflow-hidden lg:col-span-2">
              <div className="flex items-center justify-between border-b border-[#DDD7C8] px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-[#172424]">Top Prospects</h2>
                  <p className="text-xs text-[#536360]">Highest scoring leads sorted by database score</p>
                </div>
                <Link href="/prospects" className="text-xs font-medium text-[#E87543] hover:underline">
                  All prospects
                </Link>
              </div>

              {stats.top_prospects.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={Sparkles}
                    title="No prospects stored yet"
                    description="Start by discovering international businesses via Tavily or adding your first prospect manually."
                    action={
                      <div className="flex flex-wrap justify-center gap-2">
                        <Link
                          href="/discover"
                          className="rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white hover:bg-[#D56332]"
                        >
                          Discover Leads
                        </Link>
                        <Link
                          href="/prospects"
                          className="rounded-lg border border-[#DDD7C8] bg-white px-4 py-2 text-xs font-medium text-[#172424] hover:bg-[#F4F0E5]"
                        >
                          Add Lead Manually
                        </Link>
                      </div>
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
                        <th className="px-4 py-3 font-medium">Score</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAE4D6]">
                      {stats.top_prospects.map((lead) => (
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
                            <ScoreBadge score={lead.lead_score} />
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
        }}
      />
    </AppShell>
  );
}
