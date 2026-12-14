"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Bot, Check, Copy, Mail, RefreshCw, Sparkles, X } from "lucide-react";
import { EMAIL_STYLES, LEAD_STATUSES, LEAD_STATUS_LABELS } from "@/lib/constants";
import type { EmailStyle, Lead, LeadStatus } from "@/lib/types";
import { ScoreBadge, StatusBadge, VerificationBadge } from "../ui/StatusBadge";
import { useToast } from "../ui/ToastProvider";

export function LeadDrawer({
  lead,
  onClose,
  onUpdated,
}: {
  lead: Lead | null;
  onClose: () => void;
  onUpdated: (updated: Lead) => void;
}) {
  const { pushToast } = useToast();
  const [statusBusy, setStatusBusy] = useState(false);
  const [researchBusy, setResearchBusy] = useState(false);
  const [draftBusy, setDraftBusy] = useState(false);
  const [style, setStyle] = useState<EmailStyle>("professional");
  const [useAi, setUseAi] = useState(true);
  const [draftSubject, setDraftSubject] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [draftMessageId, setDraftMessageId] = useState<string | null>(null);
  const [notes, setNotes] = useState<string | null>(null);

  if (!lead) return null;
  const activeNotes = notes ?? lead.notes;

  async function updateStatus(nextStatus: LeadStatus) {
    if (!lead) return;
    setStatusBusy(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Status update failed.");
      onUpdated(data.lead);
      pushToast({
        title: "Status updated",
        description: `${lead.company_name} marked ${LEAD_STATUS_LABELS[nextStatus]}.`,
        variant: "success",
      });
    } catch (err) {
      pushToast({
        title: "Error",
        description: err instanceof Error ? err.message : "Could not update status.",
        variant: "error",
      });
    } finally {
      setStatusBusy(false);
    }
  }

  async function saveNotes() {
    if (!lead) return;
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: activeNotes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Notes save failed.");
      onUpdated(data.lead);
      pushToast({ title: "Notes saved", variant: "success" });
    } catch (err) {
      pushToast({
        title: "Error",
        description: err instanceof Error ? err.message : "Save failed.",
        variant: "error",
      });
    }
  }

  async function triggerResearch() {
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
      onUpdated(data.lead);
      pushToast({
        title: data.aiUsed ? "Gemini AI research completed" : "Website signals extracted",
        description: `Updated score: ${data.scoreRecord.total_score}/100 (${data.scoreRecord.classification}).`,
        variant: data.aiUsed ? "success" : "info",
      });
    } catch (err) {
      pushToast({
        title: "Research error",
        description: err instanceof Error ? err.message : "Failed to run research.",
        variant: "error",
      });
    } finally {
      setResearchBusy(false);
    }
  }

  async function generateDraft() {
    if (!lead) return;
    setDraftBusy(true);
    try {
      const res = await fetch("/api/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead_id: lead.id,
          style,
          step_number: 1,
          save_as_draft: true,
          use_ai: useAi,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Draft generation failed.");
      setDraftSubject(data.subject);
      setDraftBody(data.body);
      setDraftMessageId(data.message?.id || null);
      pushToast({
        title: "Outreach draft created",
        description: `Saved to Email Outreach (${data.generatedWith}).`,
        variant: "success",
      });
    } catch (err) {
      pushToast({
        title: "Draft error",
        description: err instanceof Error ? err.message : "Failed to generate email.",
        variant: "error",
      });
    } finally {
      setDraftBusy(false);
    }
  }

  async function saveDraftEdits() {
    if (!draftMessageId) return;
    const res = await fetch(`/api/outreach/${draftMessageId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject: draftSubject, body: draftBody }),
    });
    if (res.ok) {
      pushToast({ title: "Draft edits saved", variant: "success" });
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-[#092B2B]/55" onClick={onClose}>
      <div
        className="h-full w-full max-w-2xl overflow-y-auto border-l border-[#DDD7C8] bg-[#FCFBF7] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#EAE4D6] pb-4">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-widest text-[#E87543]">
              Prospect Dossier
            </div>
            <h2 className="mt-1 text-xl font-semibold text-[#092B2B]">{lead.company_name}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#536360]">
              <a
                href={lead.website}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[#092B2B] underline"
              >
                {lead.domain} <ArrowUpRight size={13} />
              </a>
              <span>·</span>
              <span>{lead.city ? `${lead.city}, ` : ""}{lead.country}</span>
              <span>·</span>
              <span>{lead.industry}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={`/prospects/${lead.id}`}
              className="rounded-lg border border-[#DDD7C8] bg-white px-3 py-1.5 text-xs font-medium text-[#092B2B] hover:bg-[#F4F0E5]"
            >
              Full Profile
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[#536360] hover:bg-[#EAE4D6]"
              aria-label="Close drawer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DDD7C8] bg-[#F4F0E5] p-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <ScoreBadge score={lead.lead_score} />
            <StatusBadge status={lead.status} />
          </div>
          <div className="flex items-center gap-2">
            <select
              disabled={statusBusy}
              value={lead.status}
              onChange={(e) => updateStatus(e.target.value as LeadStatus)}
              className="rounded-lg border border-[#DDD7C8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#172424]"
            >
              {LEAD_STATUSES.map((st) => (
                <option key={st} value={st}>{LEAD_STATUS_LABELS[st]}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={researchBusy}
              onClick={triggerResearch}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#092B2B] px-3 py-1.5 text-xs font-medium text-[#F4F0E5] hover:bg-[#123D3D] disabled:opacity-50"
            >
              {researchBusy ? <RefreshCw size={13} className="animate-spin" /> : <Bot size={13} />}
              {researchBusy ? "Analyzing..." : "Run Research"}
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-[#DDD7C8] bg-white p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#536360]">
              Public Contact Info
            </div>
            <div className="mt-2 space-y-1.5 text-xs text-[#172424]">
              <div>
                <span className="text-[#536360]">Email:</span>{" "}
                <span className="font-mono">{lead.public_email || "Not detected"}</span>
              </div>
              <div>
                <span className="text-[#536360]">Phone:</span>{" "}
                <span className="font-mono">{lead.public_phone || "Not detected"}</span>
              </div>
              <div>
                <span className="text-[#536360]">Contact Page:</span>{" "}
                {lead.contact_page ? (
                  <a href={lead.contact_page} target="_blank" rel="noreferrer" className="underline">
                    View page
                  </a>
                ) : (
                  "Not detected"
                )}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#DDD7C8] bg-white p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#536360]">
              Website Observations
            </div>
            <div className="mt-2 space-y-1.5 text-xs text-[#172424]">
              <div>
                <span className="text-[#536360]">Fetch Status:</span>{" "}
                <span className="font-mono">{lead.website_signals_json?.fetch_status || "not_checked"}</span>
              </div>
              <div>
                <span className="text-[#536360]">HTTPS / Mobile Viewport:</span>{" "}
                {lead.website_signals_json?.fetched
                  ? `${lead.website_signals_json.https ? "HTTPS" : "HTTP"} · ${
                      lead.website_signals_json.has_viewport_meta ? "Viewport OK" : "No Viewport"
                    }`
                  : "Pending inspection"}
              </div>
              <div>
                <span className="text-[#536360]">Observed Stack:</span>{" "}
                {lead.website_signals_json?.detected_cms_or_stack?.length
                  ? lead.website_signals_json.detected_cms_or_stack.join(", ")
                  : "None detected"}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-[#DDD7C8] bg-white p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#536360]">
            Business Summary
          </div>
          <p className="mt-1.5 text-sm leading-6 text-[#172424]">
            {lead.description || "No business description captured yet."}
          </p>
          <div className="mt-3 border-t border-[#EAE4D6] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#E87543]">
                Verified Opportunity &amp; Service Fit
              </div>
              <VerificationBadge status={lead.verification_status} confidence={lead.confidence_level} />
            </div>
            {lead.recommended_service && (
              <div className="mt-1.5 text-xs font-medium text-[#092B2B]">
                Recommended Service: {lead.recommended_service}
              </div>
            )}
            {lead.specific_problem && (
              <div className="mt-1 text-xs text-[#536360]">
                <span className="font-semibold text-[#172424]">Observed Issue:</span> {lead.specific_problem}
              </div>
            )}
            <p className="mt-1.5 text-sm leading-6 text-[#172424]">
              {lead.evidence_summary || lead.opportunity_summary || "Run research to verify website and software fit."}
            </p>
            {(lead.ai_provider_used || lead.last_researched_at) && (
              <div className="mt-2 text-[11px] text-[#536360]">
                Provider: {lead.ai_provider_used || "none"} {lead.ai_model_used ? `(${lead.ai_model_used})` : ""}
                {lead.last_researched_at ? ` · Researched ${lead.last_researched_at.slice(0, 10)}` : ""}
              </div>
            )}
          </div>
        </div>

        {/* Notes */}
        <div className="mt-4 rounded-xl border border-[#DDD7C8] bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#536360]">
              Internal Notes
            </span>
            <button
              type="button"
              onClick={saveNotes}
              className="inline-flex items-center gap-1 rounded-md border border-[#DDD7C8] px-2.5 py-1 text-xs font-medium text-[#092B2B] hover:bg-[#F4F0E5]"
            >
              <Check size={12} /> Save Notes
            </button>
          </div>
          <textarea
            rows={2}
            value={activeNotes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Record discovery context, verified contact notes, or call feedback..."
            className="mt-2 w-full rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-3 py-2 text-xs text-[#172424]"
          />
        </div>

        {/* Quick Email Draft Generator */}
        <div className="mt-4 rounded-xl border border-[#DDD7C8] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#092B2B]">
              <Mail size={16} className="text-[#E87543]" />
              Personalized Outreach Draft
            </div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-[#536360]">
                <input
                  type="checkbox"
                  checked={useAi}
                  onChange={(e) => setUseAi(e.target.checked)}
                  className="accent-[#E87543]"
                />
                Use AI Provider (Auto Fallback)
              </label>
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value as EmailStyle)}
                className="rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-2.5 py-1.5 text-xs"
              >
                {EMAIL_STYLES.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={draftBusy}
                onClick={generateDraft}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E87543] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#D56332] disabled:opacity-50"
              >
                <Sparkles size={13} />
                {draftBusy ? "Generating..." : "Generate Draft"}
              </button>
            </div>
          </div>

          {draftSubject && (
            <div className="mt-4 space-y-2.5 border-t border-[#EAE4D6] pt-3">
              <input
                value={draftSubject}
                onChange={(e) => setDraftSubject(e.target.value)}
                className="w-full rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-3 py-2 text-sm font-medium text-[#172424]"
              />
              <textarea
                rows={9}
                value={draftBody}
                onChange={(e) => setDraftBody(e.target.value)}
                className="w-full rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-3 py-2 text-xs leading-5 text-[#172424]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#536360]">
                  Draft saved for compliance review and human approval in Email Outreach.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(`Subject: ${draftSubject}\n\n${draftBody}`);
                      pushToast({ title: "Copied to clipboard", variant: "info" });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#DDD7C8] px-3 py-1.5 text-xs font-medium hover:bg-[#F4F0E5]"
                  >
                    <Copy size={12} /> Copy
                  </button>
                  {draftMessageId && (
                    <button
                      type="button"
                      onClick={saveDraftEdits}
                      className="rounded-lg bg-[#092B2B] px-3 py-1.5 text-xs font-medium text-[#F4F0E5] hover:bg-[#123D3D]"
                    >
                      Save Edits
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
