"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Ban,
  CheckCircle2,
  FileText,
  Mail,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/ToastProvider";
import { AURVON_SERVICES, EMAIL_STYLES } from "@/lib/constants";
import type {
  Campaign,
  EmailStyle,
  EmailTemplate,
  Lead,
  OutreachMessage,
  SuppressionEntry,
} from "@/lib/types";

export default function EmailOutreachPage() {
  const { pushToast } = useToast();
  const [tab, setTab] = useState<"queue" | "compose" | "templates" | "suppression">("queue");
  const [messages, setMessages] = useState<OutreachMessage[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [suppression, setSuppression] = useState<SuppressionEntry[]>([]);
  const [sentToday, setSentToday] = useState(0);
  const [dailyLimit, setDailyLimit] = useState(25);
  const [loading, setLoading] = useState(true);

  // Compose / AI Generator state
  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [selectedCampaignId, setSelectedCampaignId] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [style, setStyle] = useState<EmailStyle>("professional");
  const [stepNumber, setStepNumber] = useState(1);
  const [focusService, setFocusService] = useState("");
  const [useAi, setUseAi] = useState(true);
  const [genBusy, setGenBusy] = useState(false);

  // Active editable message
  const [activeMsg, setActiveMsg] = useState<OutreachMessage | null>(null);
  const [editRecipient, setEditRecipient] = useState("");
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");
  const [complianceReasons, setComplianceReasons] = useState<string[]>([]);
  const [sendConfirmOpen, setSendConfirmOpen] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);

  // New template state
  const [tplName, setTplName] = useState("");
  const [tplStyle, setTplStyle] = useState<EmailStyle>("professional");
  const [tplSubject, setTplSubject] = useState("");
  const [tplBody, setTplBody] = useState("");

  // New suppression state
  const [supEmail, setSupEmail] = useState("");
  const [supDomain, setSupDomain] = useState("");
  const [supReason, setSupReason] = useState<SuppressionEntry["reason"]>("manual_do_not_contact");
  const [supNotes, setSupNotes] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, lRes, cRes, tRes, sRes] = await Promise.all([
        fetch("/api/outreach"),
        fetch("/api/leads?limit=250"),
        fetch("/api/campaigns"),
        fetch("/api/templates"),
        fetch("/api/suppression"),
      ]);
      const [mData, lData, cData, tData, sData] = await Promise.all([
        mRes.json(),
        lRes.json(),
        cRes.json(),
        tRes.json(),
        sRes.json(),
      ]);
      const msgs = (mData.messages || []) as OutreachMessage[];
      setMessages(msgs);
      setSentToday(mData.sentToday || 0);
      setDailyLimit(mData.dailyLimit || 25);
      setLeads(lData.leads || []);
      setCampaigns(cData.campaigns || []);
      setTemplates(tData.templates || []);
      setSuppression(sData.entries || []);
      if ((lData.leads || []).length > 0 && !selectedLeadId) {
        setSelectedLeadId(lData.leads[0].id);
      }
    } catch {
      pushToast({ title: "Failed to load outreach workspace", variant: "error" });
    } finally {
      setLoading(false);
    }
  }, [selectedLeadId, pushToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function inspectMessage(msg: OutreachMessage) {
    setActiveMsg(msg);
    setEditRecipient(msg.recipient_email || "");
    setEditSubject(msg.subject);
    setEditBody(msg.body);
    setComplianceReasons(msg.compliance_notes || []);
    const res = await fetch(`/api/outreach/${msg.id}`);
    if (res.ok) {
      const data = await res.json();
      if (data.compliance) {
        setComplianceReasons(
          data.compliance.passed
            ? [data.compliance.jurisdictionNote]
            : data.compliance.reasons
        );
      }
    }
  }

  async function generateEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLeadId) return;
    setGenBusy(true);
    try {
      const res = await fetch("/api/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead_id: selectedLeadId,
          campaign_id: selectedCampaignId || null,
          template_id: selectedTemplateId || null,
          style,
          step_number: stepNumber,
          focus_service: focusService || undefined,
          save_as_draft: true,
          use_ai: useAi,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Draft generation failed.");
      pushToast({
        title: "Personalized draft generated",
        description: `Created using ${data.generatedWith}. Review & approve before sending.`,
        variant: "success",
      });
      await loadAll();
      if (data.message) {
        setTab("queue");
        await inspectMessage(data.message);
      }
    } catch (err) {
      pushToast({
        title: "Generation error",
        description: err instanceof Error ? err.message : "Could not generate email.",
        variant: "error",
      });
    } finally {
      setGenBusy(false);
    }
  }

  async function saveEdits() {
    if (!activeMsg) return;
    const res = await fetch(`/api/outreach/${activeMsg.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipient_email: editRecipient || null,
        subject: editSubject,
        body: editBody,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      pushToast({ title: "Draft updated", variant: "success" });
      await loadAll();
      if (data.message) await inspectMessage(data.message);
    } else {
      pushToast({ title: "Save failed", description: data.error, variant: "error" });
    }
  }

  async function approveMessage(decision: "approved" | "rejected") {
    if (!activeMsg) return;
    await saveEdits();
    const res = await fetch(`/api/outreach/${activeMsg.id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approval_status: decision }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast({ title: "Approval failed", description: data.error, variant: "error" });
      return;
    }
    pushToast({
      title: decision === "approved" ? "Message approved" : "Message rejected",
      variant: decision === "approved" ? "success" : "info",
    });
    await loadAll();
    if (data.message) await inspectMessage(data.message);
  }

  async function dispatchMessage() {
    if (!activeMsg) return;
    setSendBusy(true);
    try {
      const res = await fetch(`/api/outreach/${activeMsg.id}/send`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setComplianceReasons(data.complianceReasons || [data.error]);
        throw new Error(data.error || "Send blocked by compliance gate.");
      }
      pushToast({
        title: "Email dispatched",
        description: `Sent via ${data.message.provider} (follow-up sequence scheduled).`,
        variant: "success",
      });
      setSendConfirmOpen(false);
      await loadAll();
      await inspectMessage(data.message);
    } catch (err) {
      pushToast({
        title: "Sending blocked",
        description: err instanceof Error ? err.message : "Failed to send.",
        variant: "error",
      });
    } finally {
      setSendBusy(false);
    }
  }

  async function recordEvent(
    msg: OutreachMessage,
    eventType: "replied" | "positive_reply" | "meeting_booked" | "bounced" | "unsubscribed"
  ) {
    const res = await fetch("/api/outreach/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lead_id: msg.lead_id,
        campaign_id: msg.campaign_id,
        outreach_message_id: msg.id,
        event_type: eventType,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      pushToast({
        title: `Event recorded: ${eventType.replace(/_/g, " ")}`,
        description: `${data.cancelledFollowUps || 0} follow-up(s) automatically cancelled.`,
        variant: "success",
      });
      await loadAll();
    }
  }

  async function createTemplate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: tplName,
        style: tplStyle,
        subject_template: tplSubject,
        body_template: tplBody,
      }),
    });
    if (res.ok) {
      pushToast({ title: "Template saved", variant: "success" });
      setTplName("");
      setTplSubject("");
      setTplBody("");
      loadAll();
    }
  }

  async function addSuppression(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/suppression", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: supEmail || null,
        domain: supDomain || null,
        reason: supReason,
        notes: supNotes,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast({ title: "Error", description: data.error, variant: "error" });
      return;
    }
    pushToast({ title: "Added to global suppression list", variant: "success" });
    setSupEmail("");
    setSupDomain("");
    setSupNotes("");
    loadAll();
  }

  return (
    <AppShell
      title="Email Outreach & Compliance"
      subtitle={`Human-reviewed cold email composer, pre-send compliance gate, and suppression controls · Sent today: ${sentToday}/${dailyLimit}`}
      actions={
        <div className="flex flex-wrap gap-1.5">
          {[
            ["queue", `Outreach Queue (${messages.length})`],
            ["compose", "AI Email Composer"],
            ["templates", `Templates (${templates.length})`],
            ["suppression", `Suppression (${suppression.length})`],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id as typeof tab)}
              className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                tab === id
                  ? "bg-[#092B2B] text-[#F4F0E5]"
                  : "border border-[#DDD7C8] bg-[#FCFBF7] text-[#172424] hover:bg-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      {loading ? (
        <TableSkeleton rows={6} />
      ) : tab === "compose" ? (
        <form onSubmit={generateEmail} className="surface-card mx-auto max-w-3xl space-y-4 p-6">
          <div className="border-b border-[#EAE4D6] pb-3">
            <h2 className="text-sm font-semibold text-[#092B2B]">Generate Personalized Outreach Email</h2>
            <p className="text-xs text-[#536360]">
              Grounded strictly in observed website characteristics and research data — never fabricates prior contact.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-medium text-[#536360]">
              Prospect *
              <select
                required
                value={selectedLeadId}
                onChange={(e) => setSelectedLeadId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
              >
                {leads.length === 0 ? (
                  <option value="">No leads found</option>
                ) : (
                  leads.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.company_name} ({l.public_email || "no email"}) — {l.lead_score}/100
                    </option>
                  ))
                )}
              </select>
            </label>

            <label className="text-xs font-medium text-[#536360]">
              Campaign (Optional)
              <select
                value={selectedCampaignId}
                onChange={(e) => setSelectedCampaignId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
              >
                <option value="">Standalone outreach</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="text-xs font-medium text-[#536360]">
              Writing Style
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value as EmailStyle)}
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
              >
                {EMAIL_STYLES.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </label>

            <label className="text-xs font-medium text-[#536360]">
              Base Template (Optional)
              <select
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
              >
                <option value="">Auto-select</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>

            <label className="text-xs font-medium text-[#536360]">
              Aurvon Service Focus
              <select
                value={focusService}
                onChange={(e) => setFocusService(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
              >
                <option value="">From research report</option>
                {AURVON_SERVICES.map((svc) => (
                  <option key={svc} value={svc}>{svc}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#EAE4D6] pt-4">
            <div className="flex items-center gap-4 text-xs">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={useAi}
                  onChange={(e) => setUseAi(e.target.checked)}
                  className="accent-[#E87543]"
                />
                Use Gemini AI personalization (turn off for template-only)
              </label>
              <label className="flex items-center gap-1.5">
                Step:
                <input
                  type="number"
                  min={1}
                  max={4}
                  value={stepNumber}
                  onChange={(e) => setStepNumber(Number(e.target.value))}
                  className="w-12 rounded border border-[#DDD7C8] bg-white px-2 py-1 text-xs"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={genBusy || !selectedLeadId}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white hover:bg-[#D56332] disabled:opacity-50"
            >
              <Sparkles size={14} /> {genBusy ? "Generating..." : "Generate Editable Draft"}
            </button>
          </div>
        </form>
      ) : tab === "templates" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            {templates.map((t) => (
              <div key={t.id} className="surface-card p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-[#092B2B]">{t.name}</div>
                    <div className="font-mono text-[11px] text-[#536360]">
                      {t.style} · {t.category}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch(`/api/templates/${t.id}`, { method: "DELETE" });
                      loadAll();
                    }}
                    className="text-[#536360] hover:text-red-700"
                    title="Delete template"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="mt-2 text-xs font-medium text-[#172424]">Subject: {t.subject_template}</div>
                <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-[#F4F0E5] p-3 font-sans text-xs text-[#536360]">
                  {t.body_template}
                </pre>
              </div>
            ))}
          </div>

          <form onSubmit={createTemplate} className="surface-card h-fit space-y-3 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#092B2B]">
              <FileText size={16} className="text-[#E87543]" />
              Create Email Template
            </div>
            <p className="text-xs text-[#536360]">
              Variables: <code>{"{{company_name}}"}</code>, <code>{"{{website}}"}</code>,{" "}
              <code>{"{{industry}}"}</code>, <code>{"{{country}}"}</code>, <code>{"{{observed_fact}}"}</code>,{" "}
              <code>{"{{opportunity_focus}}"}</code>
            </p>
            <input
              required
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              placeholder="Template name"
              className="w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
            />
            <select
              value={tplStyle}
              onChange={(e) => setTplStyle(e.target.value as EmailStyle)}
              className="w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
            >
              {EMAIL_STYLES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
            <input
              required
              value={tplSubject}
              onChange={(e) => setTplSubject(e.target.value)}
              placeholder="Subject template"
              className="w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
            />
            <textarea
              required
              rows={8}
              value={tplBody}
              onChange={(e) => setTplBody(e.target.value)}
              placeholder="Body template..."
              className="w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#092B2B] px-4 py-2 text-xs font-semibold text-[#F4F0E5]"
            >
              <Plus size={14} /> Save Template
            </button>
          </form>
        </div>
      ) : tab === "suppression" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <form onSubmit={addSuppression} className="surface-card h-fit space-y-3 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#092B2B]">
              <Ban size={16} className="text-red-700" />
              Add Global Suppression Entry
            </div>
            <input
              type="email"
              value={supEmail}
              onChange={(e) => setSupEmail(e.target.value)}
              placeholder="Email address (optional if domain set)"
              className="w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
            />
            <input
              value={supDomain}
              onChange={(e) => setSupDomain(e.target.value)}
              placeholder="Domain e.g. company.com (optional)"
              className="w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
            />
            <select
              value={supReason}
              onChange={(e) => setSupReason(e.target.value as SuppressionEntry["reason"])}
              className="w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
            >
              <option value="manual_do_not_contact">Manual Do Not Contact</option>
              <option value="unsubscribed">Unsubscribed</option>
              <option value="bounced">Hard Bounce</option>
              <option value="complaint">Spam / Complaint</option>
              <option value="legal_request">Legal / GDPR Opt-out</option>
            </select>
            <input
              value={supNotes}
              onChange={(e) => setSupNotes(e.target.value)}
              placeholder="Audit notes..."
              className="w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#092B2B] px-4 py-2 text-xs font-semibold text-[#F4F0E5]"
            >
              Block Email / Domain
            </button>
          </form>

          <div className="surface-card overflow-hidden lg:col-span-2">
            <div className="border-b border-[#DDD7C8] px-5 py-3 text-xs font-semibold uppercase text-[#536360]">
              Global Suppression List ({suppression.length})
            </div>
            {suppression.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#536360]">
                No suppressed emails or domains recorded.
              </div>
            ) : (
              <div className="divide-y divide-[#EAE4D6]">
                {suppression.map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                    <div>
                      <div className="font-mono font-semibold text-[#092B2B]">
                        {entry.email || entry.domain}
                      </div>
                      <div className="text-[#536360]">
                        Reason: {entry.reason} · Source: {entry.source}
                        {entry.notes ? ` · ${entry.notes}` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/api/suppression/${entry.id}`, { method: "DELETE" });
                        loadAll();
                      }}
                      className="text-[#536360] hover:text-red-700"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : messages.length === 0 ? (
        <EmptyState
          icon={Mail}
          title="No outreach drafts yet"
          description="Generate a personalized draft for any prospect using Gemini AI or a reusable template, then review and approve it before sending."
          action={
            <button
              type="button"
              onClick={() => setTab("compose")}
              className="rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white"
            >
              Open AI Email Composer
            </button>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Messages list */}
          <div className="surface-card overflow-hidden">
            <div className="border-b border-[#DDD7C8] px-4 py-3 text-xs font-semibold uppercase text-[#536360]">
              Drafts &amp; Sent Messages ({messages.length})
            </div>
            <div className="max-h-[680px] divide-y divide-[#EAE4D6] overflow-y-auto">
              {messages.map((m) => {
                const selected = activeMsg?.id === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => inspectMessage(m)}
                    className={`w-full px-4 py-3.5 text-left transition-colors ${
                      selected ? "bg-[#092B2B] text-[#F4F0E5]" : "hover:bg-[#F4F0E5]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">
                        {m.lead_company_name || "Prospect"}
                      </span>
                      <span className="rounded bg-black/15 px-1.5 py-0.5 font-mono text-[10px] uppercase">
                        {m.status}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-xs opacity-85">{m.subject}</div>
                    <div className="mt-1 flex justify-between font-mono text-[10px] opacity-70">
                      <span>Step {m.step_number} · {m.approval_status}</span>
                      <span>{m.recipient_email || "No email"}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Message Editor & Compliance Gate */}
          <div className="lg:col-span-2">
            {!activeMsg ? (
              <div className="surface-card p-10 text-center text-xs text-[#536360]">
                Select a message on the left to edit, inspect compliance checks, approve, or send.
              </div>
            ) : (
              <div className="surface-card space-y-4 p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE4D6] pb-3">
                  <div>
                    <div className="text-sm font-semibold text-[#092B2B]">
                      {activeMsg.lead_company_name} · Step {activeMsg.step_number}
                    </div>
                    <div className="text-xs text-[#536360]">
                      Status: <span className="font-mono">{activeMsg.status}</span> · Approval:{" "}
                      <span className="font-mono">{activeMsg.approval_status}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => approveMessage("approved")}
                      disabled={activeMsg.status === "sent"}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#092B2B] px-3 py-1.5 text-xs font-medium text-[#F4F0E5] disabled:opacity-50"
                    >
                      <CheckCircle2 size={13} /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => setSendConfirmOpen(true)}
                      disabled={activeMsg.status === "sent"}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#E87543] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      <Send size={13} /> Send Now
                    </button>
                  </div>
                </div>

                {/* Compliance Gate Output */}
                <div className="rounded-xl border border-[#DDD7C8] bg-[#F4F0E5] p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#092B2B]">
                    <ShieldCheck size={14} className="text-[#E87543]" />
                    Pre-Send Compliance Gate Status
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#172424]">
                    {(complianceReasons.length
                      ? complianceReasons
                      : ["Click Approve or inspect Settings to verify sender DNS, lawful basis, and provider credentials."]).map(
                      (r, i) => (
                        <li key={i}>{r}</li>
                      )
                    )}
                  </ul>
                </div>

                <div className="space-y-3">
                  <label className="block text-xs font-medium text-[#536360]">
                    Recipient Email
                    <input
                      type="email"
                      value={editRecipient}
                      onChange={(e) => setEditRecipient(e.target.value)}
                      placeholder="recipient@company.com"
                      className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#536360]">
                    Subject
                    <input
                      value={editSubject}
                      onChange={(e) => setEditSubject(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm font-medium"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#536360]">
                    Editable Email Body (Unsubscribe link + physical address appended cleanly on send)
                    <textarea
                      rows={11}
                      value={editBody}
                      onChange={(e) => setEditBody(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs leading-5"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EAE4D6] pt-3">
                  <button
                    type="button"
                    onClick={saveEdits}
                    disabled={activeMsg.status === "sent"}
                    className="rounded-lg border border-[#DDD7C8] bg-white px-3.5 py-2 text-xs font-medium text-[#092B2B] disabled:opacity-50"
                  >
                    Save Draft Edits
                  </button>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-[#536360]">Record Outcome:</span>
                    <button
                      type="button"
                      onClick={() => recordEvent(activeMsg, "replied")}
                      className="rounded border border-[#DDD7C8] bg-white px-2.5 py-1 hover:bg-[#F4F0E5]"
                    >
                      Replied
                    </button>
                    <button
                      type="button"
                      onClick={() => recordEvent(activeMsg, "positive_reply")}
                      className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-emerald-900"
                    >
                      Positive Reply
                    </button>
                    <button
                      type="button"
                      onClick={() => recordEvent(activeMsg, "meeting_booked")}
                      className="rounded bg-[#092B2B] px-2.5 py-1 text-[#F4F0E5]"
                    >
                      Meeting Booked
                    </button>
                    <button
                      type="button"
                      onClick={() => recordEvent(activeMsg, "bounced")}
                      className="rounded border border-red-200 bg-red-50 px-2.5 py-1 text-red-800"
                    >
                      Bounced
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={sendConfirmOpen}
        title="Dispatch outreach email?"
        description={`This will send "${editSubject}" to ${editRecipient || "(missing email)"} via your configured email provider after running the full compliance gate.`}
        confirmLabel="Confirm & Send"
        busy={sendBusy}
        onCancel={() => setSendConfirmOpen(false)}
        onConfirm={dispatchMessage}
      />
    </AppShell>
  );
}
