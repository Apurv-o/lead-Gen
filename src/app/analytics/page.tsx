"use client";

import { useEffect, useState } from "react";
import { BarChart3 } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { HorizontalDistributionChart } from "@/components/ui/Charts";
import { EmptyState } from "@/components/ui/EmptyState";
import { CardGridSkeleton } from "@/components/ui/Skeleton";
import type { AnalyticsSummary } from "@/lib/db";

export default function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/analytics")
      .then((r) => r.json())
      .then((d) => setData(d))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AppShell
      title="Analytics & Pipeline Attribution"
      subtitle="Live SQL-backed conversion funnel, regional yields, and campaign outcome metrics."
    >
      {loading ? (
        <CardGridSkeleton count={4} />
      ) : !data ? (
        <EmptyState
          icon={BarChart3}
          title="Analytics unavailable"
          description="Could not load analytics data."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-5 lg:grid-cols-2">
            <HorizontalDistributionChart
              title="Sales Intelligence Funnel"
              subtitle="Progression from discovery through booked meetings and conversions"
              accentColor="#092B2B"
              items={data.funnel.map((f) => ({ label: f.stage, count: f.count }))}
            />
            <HorizontalDistributionChart
              title="Lead Score Classification"
              subtitle="Quality tier distribution across active database"
              accentColor="#E87543"
              items={data.score_distribution.map((s) => ({ label: s.label, count: s.count }))}
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="surface-card overflow-hidden">
              <div className="border-b border-[#DDD7C8] px-5 py-3.5 text-sm font-semibold text-[#172424]">
                Country Breakdown
              </div>
              {data.country_breakdown.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#536360]">No country records yet.</div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#EAE4D6] bg-[#F7F4EC] text-[#536360]">
                    <tr>
                      <th className="px-4 py-2.5">Country</th>
                      <th className="px-4 py-2.5">Leads</th>
                      <th className="px-4 py-2.5">Qualified (80+ Verified)</th>
                      <th className="px-4 py-2.5">Contacted+</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE4D6]">
                    {data.country_breakdown.map((r) => (
                      <tr key={r.country}>
                        <td className="px-4 py-2.5 font-medium text-[#092B2B]">{r.country}</td>
                        <td className="px-4 py-2.5 font-mono">{r.leads}</td>
                        <td className="px-4 py-2.5 font-mono">{r.qualified}</td>
                        <td className="px-4 py-2.5 font-mono">{r.contacted}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="surface-card overflow-hidden">
              <div className="border-b border-[#DDD7C8] px-5 py-3.5 text-sm font-semibold text-[#172424]">
                Industry Breakdown
              </div>
              {data.industry_breakdown.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#536360]">No industry records yet.</div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#EAE4D6] bg-[#F7F4EC] text-[#536360]">
                    <tr>
                      <th className="px-4 py-2.5">Industry</th>
                      <th className="px-4 py-2.5">Leads</th>
                      <th className="px-4 py-2.5">Avg Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE4D6]">
                    {data.industry_breakdown.map((r) => (
                      <tr key={r.industry}>
                        <td className="px-4 py-2.5 font-medium text-[#092B2B]">{r.industry}</td>
                        <td className="px-4 py-2.5 font-mono">{r.leads}</td>
                        <td className="px-4 py-2.5 font-mono">{r.avg_score}/100</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div className="surface-card overflow-hidden">
            <div className="border-b border-[#DDD7C8] px-5 py-3.5 text-sm font-semibold text-[#172424]">
              Campaign Performance Comparison
            </div>
            {data.campaign_performance.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#536360]">
                No campaigns created yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="border-b border-[#EAE4D6] bg-[#F7F4EC] text-[#536360]">
                    <tr>
                      <th className="px-4 py-2.5">Campaign</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Prospects</th>
                      <th className="px-4 py-2.5">Sent</th>
                      <th className="px-4 py-2.5">Delivered</th>
                      <th className="px-4 py-2.5">Bounces</th>
                      <th className="px-4 py-2.5">Replies</th>
                      <th className="px-4 py-2.5">Meetings</th>
                      <th className="px-4 py-2.5">Conv %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE4D6]">
                    {data.campaign_performance.map((c) => (
                      <tr key={c.campaign_id}>
                        <td className="px-4 py-2.5 font-semibold text-[#092B2B]">{c.name}</td>
                        <td className="px-4 py-2.5 font-mono uppercase">{c.status}</td>
                        <td className="px-4 py-2.5 font-mono">{c.total_prospects}</td>
                        <td className="px-4 py-2.5 font-mono">{c.emails_sent}</td>
                        <td className="px-4 py-2.5 font-mono">{c.delivered_emails}</td>
                        <td className="px-4 py-2.5 font-mono">{c.bounces}</td>
                        <td className="px-4 py-2.5 font-mono">{c.replies}</td>
                        <td className="px-4 py-2.5 font-mono">{c.meetings_booked}</td>
                        <td className="px-4 py-2.5 font-mono">{c.conversion_rate}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
