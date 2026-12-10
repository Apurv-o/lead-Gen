"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bot, CheckCircle2, HelpCircle, RefreshCw, Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { ScoreBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/ToastProvider";
import type { Lead, LeadResearch } from "@/lib/types";

interface EnrichedReport extends LeadResearch {
  lead: Lead | null;
}

export default function AiResearchPage() {
  const { pushToast } = useToast();
  const [reports, setReports] = useState<EnrichedReport[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [activeReport, setActiveReport] = useState<EnrichedReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [resReports, resLeads] = await Promise.all([
        fetch("/api/research"),
        fetch("/api/leads?limit=200"),
      ]);
      const dataReports = await resReports.json();
      const dataLeads = await resLeads.json();
      const loadedReports = (dataReports.reports || []) as EnrichedReport[];
      const loadedLeads = (dataLeads.leads || []) as Lead[];
      setReports(loadedReports);
      setLeads(loadedLeads);
      if (loadedReports.length > 0 && !activeReport) {
        setActiveReport(loadedReports[0]);
      }
      if (loadedLeads.length > 0 && !selectedLeadId) {
        setSelectedLeadId(loadedLeads[0].id);
      }
    } catch {
      pushToast({ title: "Failed to load research reports", variant: "error" });
    } finally {
      setLoading(false);
    }
  }, [activeReport, selectedLeadId, pushToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function runAnalysis() {
    if (!selectedLeadId) return;
    setRunning(true);
    try {
      const res = await fetch(`/api/leads/${selectedLeadId}/research`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reextractWebsite: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Analysis failed.");
      pushToast({
        title: data.aiUsed ? "Gemini AI Research Complete" : "Observed Website Diagnostics Saved",
        description: data.aiUsed
          ? `Score: ${data.scoreRecord.total_score}/100 (${data.scoreRecord.classification})`
          : "Configure GEMINI_API_KEY in Settings for full AI analysis.",
        variant: data.aiUsed ? "success" : "info",
      });
      await loadAll();
    } catch (err) {
      pushToast({
        title: "Research Error",
        description: err instanceof Error ? err.message : "Failed to run analysis.",
        variant: "error",
      });
    } finally {
      setRunning(false);
    }
  }

  return (
    <AppShell
      title="AI Website Intelligence"
      subtitle="Structured Gemini research distinguishing observed public website facts from AI-generated opportunity hypotheses."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedLeadId}
            onChange={(e) => setSelectedLeadId(e.target.value)}
            className="max-w-xs rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-3 py-2 text-xs"
          >
            {leads.length === 0 ? (
              <option value="">No leads available</option>
            ) : (
              leads.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.company_name} ({l.domain})
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            disabled={running || !selectedLeadId}
            onClick={runAnalysis}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white hover:bg-[#D56332] disabled:opacity-50"
          >
            {running ? <RefreshCw size={14} className="animate-spin" /> : <Sparkles size={14} />}
            {running ? "Analyzing Website..." : "Analyze Selected Prospect"}
          </button>
        </div>
      }
    >
      {loading ? (
        <TableSkeleton rows={6} />
      ) : reports.length === 0 ? (
        <EmptyState
          icon={Bot}
          title="No AI research reports yet"
          description="Select a discovered or manually created prospect above and run website intelligence to generate a structured report."
          action={
            <Link
              href="/discover"
              className="rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white"
            >
              Discover Prospects
            </Link>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Report List */}
          <div className="surface-card overflow-hidden">
            <div className="border-b border-[#DDD7C8] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[#536360]">
              Research Reports ({reports.length})
            </div>
            <div className="max-h-[680px] divide-y divide-[#EAE4D6] overflow-y-auto">
              {reports.map((rep) => {
                const isSelected = activeReport?.id === rep.id;
                return (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => setActiveReport(rep)}
                    className={`w-full px-4 py-3.5 text-left transition-colors ${
                      isSelected ? "bg-[#092B2B] text-[#F4F0E5]" : "hover:bg-[#F4F0E5]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">
                        {rep.lead?.company_name || "Prospect"}
                      </span>
                      <span className="font-mono text-[10px] uppercase opacity-75">
                        {rep.analysis_source === "gemini" ? "Gemini" : "Observed"}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-xs opacity-80">
                      {rep.lead?.domain || rep.industry}
                    </div>
                    <div className="mt-1.5 text-[10px] opacity-70">
                      {new Date(rep.created_at).toLocaleString()}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Report Detail */}
          <div className="lg:col-span-2">
            {activeReport && (
              <div className="surface-card space-y-5 p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EAE4D6] pb-4">
                  <div>
                    <div className="font-mono text-[11px] uppercase tracking-wider text-[#E87543]">
                      {activeReport.analysis_source === "gemini"
                        ? `Gemini AI Report (${activeReport.model_used})`
                        : "Deterministic Observation Report (Gemini Key Not Configured)"}
                    </div>
                    <h2 className="mt-1 text-lg font-semibold text-[#092B2B]">
                      {activeReport.lead?.company_name || activeReport.industry}
                    </h2>
                    <p className="mt-1 text-xs text-[#536360]">{activeReport.business_summary}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {activeReport.lead && <ScoreBadge score={activeReport.lead.lead_score} />}
                    {activeReport.lead && (
                      <Link
                        href={`/prospects/${activeReport.lead.id}`}
                        className="rounded-lg border border-[#DDD7C8] bg-white px-3 py-1.5 text-xs font-medium text-[#092B2B]"
                      >
                        Open Dossier
                      </Link>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-950">
                      <CheckCircle2 size={14} /> Observed Facts (Public Signals)
                    </div>
                    <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs text-emerald-900">
                      {(activeReport.observed_facts.length
                        ? activeReport.observed_facts
                        : ["No public facts recorded."]).map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-950">
                      <HelpCircle size={14} /> AI Hypotheses (Verify Manually)
                    </div>
                    <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs text-amber-900">
                      {(activeReport.ai_hypotheses.length
                        ? activeReport.ai_hypotheses
                        : ["No AI hypotheses generated."]).map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 text-xs">
                  <div className="rounded-lg border border-[#EAE4D6] bg-white p-4">
                    <div className="font-semibold text-[#092B2B]">Target Customers</div>
                    <p className="mt-1 text-[#536360]">{activeReport.target_customers}</p>
                    <div className="mt-3 font-semibold text-[#092B2B]">Website Quality Indicators</div>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-[#536360]">
                      {activeReport.website_quality_indicators.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-lg border border-[#EAE4D6] bg-white p-4">
                    <div className="font-semibold text-[#092B2B]">Potential UX &amp; Workflow Areas</div>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-[#536360]">
                      {[...activeReport.potential_ux_issues, ...activeReport.automation_opportunities].map((x, i) => (
                        <li key={i}>{x}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 text-xs">
                  <div className="rounded-lg border border-[#EAE4D6] bg-white p-4">
                    <div className="font-semibold text-[#092B2B]">Custom Software &amp; SaaS Opportunities</div>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-[#536360]">
                      {[
                        ...activeReport.custom_software_requirements,
                        ...activeReport.saas_integration_opportunities,
                      ].map((x, i) => (
                        <li key={i}>{x}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-lg border border-[#EAE4D6] bg-white p-4">
                    <div className="font-semibold text-[#092B2B]">Recommended Aurvon Tech Services</div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {activeReport.relevant_aurvon_services.map((svc) => (
                        <span
                          key={svc}
                          className="rounded-md bg-[#092B2B] px-2.5 py-1 text-[11px] font-medium text-[#F4F0E5]"
                        >
                          {svc}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
