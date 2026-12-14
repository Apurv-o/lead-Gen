"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  History,
  Mail,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { CardGridSkeleton } from "@/components/ui/Skeleton";
import { ScoreBadge, StatusBadge, VerificationBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/ToastProvider";
import { LEAD_STATUSES, LEAD_STATUS_LABELS } from "@/lib/constants";
import type {
  ActivityLog,
  Contact,
  EmailEvent,
  Lead,
  LeadResearch,
  LeadScoreRecord,
  LeadStatus,
  OutreachMessage,
} from "@/lib/types";

export default function ProspectProfilePage() {
  const params = useParams<{ id: string }>();
  const { pushToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [lead, setLead] = useState<Lead | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [research, setResearch] = useState<LeadResearch[]>([]);
  const [scores, setScores] = useState<LeadScoreRecord[]>([]);
  const [outreach, setOutreach] = useState<OutreachMessage[]>([]);
  const [events, setEvents] = useState<EmailEvent[]>([]);
  const [activity, setActivity] = useState<ActivityLog[]>([]);

  const [researchBusy, setResearchBusy] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [sServiceFit, setSServiceFit] = useState(15);
  const [sVerifiedProblems, setSVerifiedProblems] = useState(15);
  const [sGrowthPotential, setSGrowthPotential] = useState(12);
  const [sServiceNeed, setSServiceNeed] = useState(12);
  const [sInfoComplete, setSInfoComplete] = useState(6);
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideBusy, setOverrideBusy] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!params?.id) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/leads/${params.id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Prospect not found.");
      setLead(data.lead);
      setContacts(data.contacts || []);
      setResearch(data.research || []);
      setScores(data.scores || []);
      setOutreach(data.outreach || []);
      setEvents(data.events || []);
      setActivity(data.activity || []);
      const latestScore = (data.scores || [])[0] as LeadScoreRecord | undefined;
      if (latestScore) {
        setSServiceFit(latestScore.service_fit_score ?? latestScore.industry_relevance_score);
        setSVerifiedProblems(latestScore.verified_problems_score ?? latestScore.technology_opportunity_score);
        setSGrowthPotential(latestScore.growth_potential_score ?? latestScore.growth_signals_score);
        setSServiceNeed(latestScore.service_need_score ?? latestScore.software_requirement_score);
        setSInfoComplete(latestScore.info_completeness_score ?? latestScore.contact_availability_score);
      }
    } catch (err) {
      pushToast({
        title: "Error loading profile",
        description: err instanceof Error ? err.message : "Failed to load profile.",
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [params?.id, pushToast]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  async function runResearch() {
    if (!lead) return;
    setResearchBusy(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}/research`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reextractWebsite: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Research failed.");
      pushToast({
        title: data.aiUsed ? "Gemini AI analysis completed" : "Website signals extracted",
        description: `Score updated to ${data.scoreRecord.total_score}/100.`,
        variant: "success",
      });
      await loadProfile();
    } catch (err) {
      pushToast({
        title: "Research failed",
        description: err instanceof Error ? err.message : "Could not run analysis.",
        variant: "error",
      });
    } finally {
      setResearchBusy(false);
    }
  }

  async function submitScoreOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!lead) return;
    setOverrideBusy(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}/score`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          service_fit_score: sServiceFit,
          verified_problems_score: sVerifiedProblems,
          growth_potential_score: sGrowthPotential,
          service_need_score: sServiceNeed,
          info_completeness_score: sInfoComplete,
          override_reason: overrideReason,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Override failed.");
      pushToast({
        title: "Score adjusted with audit log",
        description: `New score: ${data.scoreRecord.total_score}/100`,
        variant: "success",
      });
      setOverrideOpen(false);
      setOverrideReason("");
      await loadProfile();
    } catch (err) {
      pushToast({
        title: "Adjustment error",
        description: err instanceof Error ? err.message : "Failed to save override.",
        variant: "error",
      });
    } finally {
      setOverrideBusy(false);
    }
  }

  async function updateStatus(status: LeadStatus) {
    if (!lead) return;
    const res = await fetch(`/api/leads/${lead.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      pushToast({ title: `Status updated to ${LEAD_STATUS_LABELS[status]}`, variant: "success" });
      loadProfile();
    }
  }

  async function logOutcome(eventType: "replied" | "positive_reply" | "meeting_booked" | "bounced" | "unsubscribed") {
    if (!lead) return;
    const res = await fetch("/api/outreach/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lead_id: lead.id, event_type: eventType }),
    });
    const data = await res.json();
    if (res.ok) {
      pushToast({
        title: `Recorded ${eventType.replace(/_/g, " ")}`,
        description: `${data.cancelledFollowUps || 0} pending follow-up(s) stopped automatically.`,
        variant: "success",
      });
      loadProfile();
    }
  }

  const latestResearch = research[0];
  const latestScore = scores[0];

  return (
    <AppShell
      title={lead ? lead.company_name : "Prospect Profile"}
      subtitle={lead ? `${lead.industry} · ${lead.city ? `${lead.city}, ` : ""}${lead.country}` : "Loading prospect record..."}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/prospects"
            className="inline-flex items-center gap-1 rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-3 py-2 text-xs font-medium text-[#172424] hover:bg-white"
          >
            <ArrowLeft size={14} /> Back to Prospects
          </Link>
          {lead && (
            <button
              type="button"
              disabled={researchBusy}
              onClick={runResearch}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#092B2B] px-3.5 py-2 text-xs font-semibold text-[#F4F0E5] hover:bg-[#123D3D] disabled:opacity-50"
            >
              {researchBusy ? <RefreshCw size={14} className="animate-spin" /> : <Bot size={14} />}
              {researchBusy ? "Running Intelligence..." : "Run AI Research"}
            </button>
          )}
        </div>
      }
    >
      {loading ? (
        <CardGridSkeleton count={4} />
      ) : !lead ? (
        <div className="surface-card p-6 text-sm text-[#536360]">Prospect not found.</div>
      ) : (
        <div className="space-y-6">
          {/* Top Profile Bar */}
          <div className="surface-card flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <ScoreBadge score={lead.lead_score} />
                <StatusBadge status={lead.status} />
                <a
                  href={lead.website}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-xs text-[#092B2B] underline"
                >
                  {lead.website} <ArrowUpRight size={13} />
                </a>
              </div>
              <p className="mt-2 max-w-3xl text-xs text-[#536360]">
                {lead.description || "No description available."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={lead.status}
                onChange={(e) => updateStatus(e.target.value as LeadStatus)}
                className="rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs font-medium"
              >
                {LEAD_STATUSES.map((s) => (
                  <option key={s} value={s}>{LEAD_STATUS_LABELS[s]}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => logOutcome("replied")}
                className="rounded-lg border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs font-medium hover:bg-[#F4F0E5]"
              >
                Log Reply
              </button>
              <button
                type="button"
                onClick={() => logOutcome("meeting_booked")}
                className="rounded-lg bg-[#E87543] px-3 py-2 text-xs font-semibold text-white hover:bg-[#D56332]"
              >
                Log Meeting Booked
              </button>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            {/* Left 2 Columns: AI Website Intelligence & Score Breakdown */}
            <div className="space-y-6 lg:col-span-2">
              {/* 5-Factor Lead Score Card */}
              <div className="surface-card p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-[#172424]">
                        Evidence-Based Lead Score ({lead.lead_score}/100)
                      </h2>
                      <VerificationBadge
                        status={lead.verification_status}
                        confidence={lead.confidence_level}
                      />
                    </div>
                    <p className="text-xs text-[#536360]">
                      Strict 25/25/20/20/10 criteria — unverified leads are capped below 80 and never qualified.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOverrideOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD7C8] bg-white px-3 py-1.5 text-xs font-medium text-[#092B2B] hover:bg-[#F4F0E5]"
                  >
                    <SlidersHorizontal size={13} /> Manual Adjustment
                  </button>
                </div>

                {(lead.recommended_service || lead.specific_problem || lead.evidence_summary) && (
                  <div className="mt-4 grid gap-3 rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] p-3.5 text-xs sm:grid-cols-2">
                    <div>
                      <span className="font-semibold text-[#092B2B]">Recommended Aurvon Service:</span>{" "}
                      <span>{lead.recommended_service || "Pending analysis"}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#092B2B]">AI Provider / Research Date:</span>{" "}
                      <span>
                        {lead.ai_provider_used || "none"} {lead.ai_model_used ? `(${lead.ai_model_used})` : ""}
                        {lead.last_researched_at ? ` · ${lead.last_researched_at.slice(0, 10)}` : ""}
                      </span>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="font-semibold text-[#092B2B]">Specific Problem:</span>{" "}
                      <span className="text-[#172424]">{lead.specific_problem || "None verified"}</span>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="font-semibold text-[#092B2B]">Verified Evidence Summary:</span>{" "}
                      <span className="text-[#536360]">
                        {lead.evidence_summary || lead.rejection_reason || lead.opportunity_summary}
                      </span>
                    </div>
                  </div>
                )}

                {latestScore ? (
                  <div className="mt-4 space-y-3">
                    {[
                      ["Service Fit", latestScore.service_fit_score ?? latestScore.industry_relevance_score, 25],
                      ["Verified Tech/Website Problems", latestScore.verified_problems_score ?? latestScore.technology_opportunity_score, 25],
                      ["Business Growth & Potential", latestScore.growth_potential_score ?? latestScore.growth_signals_score, 20],
                      ["Likelihood of Needing Aurvon", latestScore.service_need_score ?? latestScore.software_requirement_score, 20],
                      ["Public Business Info Quality", latestScore.info_completeness_score ?? latestScore.contact_availability_score, 10],
                    ].map(([label, pts, max]) => (
                      <div key={String(label)}>
                        <div className="mb-1 flex justify-between text-xs">
                          <span className="font-medium text-[#172424]">{label}</span>
                          <span className="font-mono text-[#536360]">{pts}/{max}</span>
                        </div>
                        <div className="h-2 rounded-full bg-[#ECE6D8]">
                          <div
                            className="h-full rounded-full bg-[#092B2B]"
                            style={{ width: `${Math.round((Number(pts) / Number(max)) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                    <p className="rounded-lg bg-[#F4F0E5] p-3 text-xs leading-5 text-[#172424]">
                      <span className="font-semibold">
                        Rationale ({latestScore.score_source} · {latestScore.ai_provider || "system"}):
                      </span>{" "}
                      {latestScore.explanation}
                    </p>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-[#536360]">
                    No detailed score breakdown recorded yet. Click Run AI Research or Manual Adjustment.
                  </p>
                )}

                {overrideOpen && (
                  <form onSubmit={submitScoreOverride} className="mt-4 space-y-3 border-t border-[#EAE4D6] pt-4">
                    <div className="grid gap-3 sm:grid-cols-5">
                      {[
                        ["Service Fit (0-25)", sServiceFit, setSServiceFit, 25],
                        ["Verified Problems (0-25)", sVerifiedProblems, setSVerifiedProblems, 25],
                        ["Growth (0-20)", sGrowthPotential, setSGrowthPotential, 20],
                        ["Service Need (0-20)", sServiceNeed, setSServiceNeed, 20],
                        ["Info Quality (0-10)", sInfoComplete, setSInfoComplete, 10],
                      ].map(([label, val, setter, max]: any) => (
                        <label key={label} className="text-[11px] font-medium text-[#536360]">
                          {label}
                          <input
                            type="number"
                            min={0}
                            max={max}
                            value={val}
                            onChange={(e) => setter(Number(e.target.value))}
                            className="mt-1 w-full rounded border border-[#DDD7C8] bg-white px-2 py-1.5 text-xs"
                          />
                        </label>
                      ))}
                    </div>
                    <input
                      required
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Audit reason for score adjustment (required)..."
                      className="w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setOverrideOpen(false)}
                        className="rounded-lg border border-[#DDD7C8] px-3 py-1.5 text-xs"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={overrideBusy}
                        className="rounded-lg bg-[#E87543] px-3.5 py-1.5 text-xs font-semibold text-white"
                      >
                        {overrideBusy ? "Saving..." : `Save Audit (${sServiceFit + sVerifiedProblems + sGrowthPotential + sServiceNeed + sInfoComplete}/100)`}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Structured AI Research Report */}
              <div className="surface-card p-5">
                <div className="flex items-center justify-between border-b border-[#EAE4D6] pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#172424]">AI Website Intelligence Report</h2>
                    <p className="text-xs text-[#536360]">
                      {latestResearch
                        ? `Source: ${latestResearch.analysis_source} (${latestResearch.model_used})`
                        : "Run research to extract observed facts and software opportunities."}
                    </p>
                  </div>
                </div>

                {latestResearch ? (
                  <div className="mt-4 space-y-5 text-xs">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5">
                        <div className="font-semibold text-emerald-950">Observed Public Facts</div>
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-emerald-900">
                          {latestResearch.observed_facts.map((f, i) => (
                            <li key={i}>{f}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3.5">
                        <div className="font-semibold text-amber-950">AI-Generated Hypotheses (Verify Manually)</div>
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-amber-900">
                          {latestResearch.ai_hypotheses.map((h, i) => (
                            <li key={i}>{h}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <div className="font-semibold text-[#092B2B]">Automation Opportunities</div>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#536360]">
                          {(latestResearch.automation_opportunities.length
                            ? latestResearch.automation_opportunities
                            : ["None recorded"]).map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <div className="font-semibold text-[#092B2B]">Custom Software &amp; SaaS Integrations</div>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#536360]">
                          {[
                            ...latestResearch.custom_software_requirements,
                            ...latestResearch.saas_integration_opportunities,
                          ].map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div>
                      <div className="font-semibold text-[#092B2B]">Relevant Aurvon Tech Services</div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {latestResearch.relevant_aurvon_services.map((svc) => (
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
                ) : (
                  <p className="mt-4 text-xs text-[#536360]">No research report saved yet.</p>
                )}
              </div>
            </div>

            {/* Right Column: Contacts, Score Audit History, Outreach & Activity */}
            <div className="space-y-6">
              <div className="surface-card p-5">
                <h3 className="text-sm font-semibold text-[#172424]">Contact Channels</h3>
                <div className="mt-3 space-y-2 text-xs">
                  <div>
                    <span className="text-[#536360]">Primary Email:</span>{" "}
                    <span className="font-mono">{lead.public_email || "Not found"}</span>
                  </div>
                  <div>
                    <span className="text-[#536360]">Phone:</span>{" "}
                    <span className="font-mono">{lead.public_phone || "Not found"}</span>
                  </div>
                  <div>
                    <span className="text-[#536360]">Contact Page:</span>{" "}
                    {lead.contact_page ? (
                      <a href={lead.contact_page} target="_blank" rel="noreferrer" className="underline">
                        {lead.contact_page}
                      </a>
                    ) : (
                      "Not found"
                    )}
                  </div>
                  <div>
                    <span className="text-[#536360]">Source URL:</span>{" "}
                    <span className="break-all font-mono text-[11px]">{lead.source_url || lead.website}</span>
                  </div>
                </div>
                {contacts.length > 0 && (
                  <div className="mt-4 border-t border-[#EAE4D6] pt-3">
                    <div className="text-[11px] font-semibold uppercase text-[#536360]">
                      Contact Records ({contacts.length})
                    </div>
                    {contacts.map((c) => (
                      <div key={c.id} className="mt-2 text-xs">
                        <div className="font-mono">{c.email || c.phone}</div>
                        <div className="text-[11px] text-[#536360]">{c.verification_status}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="surface-card p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#172424]">Outreach Messages</h3>
                  <Mail size={15} className="text-[#E87543]" />
                </div>
                {outreach.length === 0 ? (
                  <p className="mt-3 text-xs text-[#536360]">No emails drafted or sent yet.</p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {outreach.map((m) => (
                      <div key={m.id} className="rounded-lg border border-[#EAE4D6] bg-white p-3 text-xs">
                        <div className="font-medium text-[#092B2B]">{m.subject}</div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-[#536360]">
                          <span>Step {m.step_number} · {m.status}</span>
                          <span>{m.approval_status}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {events.length > 0 && (
                  <div className="mt-3 border-t border-[#EAE4D6] pt-2 text-[11px] text-[#536360]">
                    Events: {events.map((e) => e.event_type).join(", ")}
                  </div>
                )}
              </div>

              <div className="surface-card p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#172424]">Score Audit &amp; Activity</h3>
                  <History size={15} className="text-[#092B2B]" />
                </div>
                <div className="mt-3 space-y-2.5 text-xs">
                  {scores.map((s) => (
                    <div key={s.id} className="flex items-center justify-between rounded bg-[#F4F0E5] px-2.5 py-1.5">
                      <span className="font-mono font-medium">{s.total_score}/100 ({s.score_source})</span>
                      <span className="text-[11px] text-[#536360]">
                        {new Date(s.created_at).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                  {activity.slice(0, 8).map((a) => (
                    <div key={a.id} className="flex items-start gap-2 border-t border-[#EAE4D6] pt-2">
                      <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-[#092B2B]" />
                      <div>
                        <div className="font-mono text-[11px] text-[#172424]">
                          {a.action.replace(/_/g, " ")}
                        </div>
                        <div className="text-[10px] text-[#536360]">
                          {new Date(a.created_at).toLocaleString()}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
