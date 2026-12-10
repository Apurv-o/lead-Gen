"use client";

import { useCallback, useEffect, useState } from "react";
import { Megaphone, Pause, Play, Plus, Users } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { EmptyState } from "@/components/ui/EmptyState";
import { CardGridSkeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/ToastProvider";
import { EMAIL_STYLES, TARGET_COUNTRIES, TARGET_INDUSTRIES } from "@/lib/constants";
import type { Campaign, EmailStyle, EmailTemplate, Lead } from "@/lib/types";

export default function CampaignsPage() {
  const { pushToast } = useToast();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [qualifiedLeads, setQualifiedLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [countries, setCountries] = useState<string[]>(["United States", "United Kingdom"]);
  const [industries, setIndustries] = useState<string[]>(["Professional Services", "Healthcare"]);
  const [templateId, setTemplateId] = useState("");
  const [emailStyle, setEmailStyle] = useState<EmailStyle>("professional");
  const [dailyLimit, setDailyLimit] = useState(25);
  const [intervalsText, setIntervalsText] = useState("1, 4, 8, 14");
  const [requireApproval, setRequireApproval] = useState(true);
  const [creating, setCreating] = useState(false);

  // Enrollment modal state
  const [enrollingCampaign, setEnrollingCampaign] = useState<Campaign | null>(null);
  const [selectedEnrollIds, setSelectedEnrollIds] = useState<string[]>([]);
  const [enrollingBusy, setEnrollingBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, tRes, lRes] = await Promise.all([
        fetch("/api/campaigns"),
        fetch("/api/templates"),
        fetch("/api/leads?minScore=40&limit=200"),
      ]);
      const [cData, tData, lData] = await Promise.all([cRes.json(), tRes.json(), lRes.json()]);
      setCampaigns(cData.campaigns || []);
      setTemplates(tData.templates || []);
      setQualifiedLeads(lData.leads || []);
    } catch {
      pushToast({ title: "Failed to load campaigns", variant: "error" });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const intervals = intervalsText
        .split(",")
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isFinite(n) && n >= 1);

      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description,
          target_countries: countries,
          target_industries: industries,
          email_template_id: templateId || null,
          email_style: emailStyle,
          daily_limit: dailyLimit,
          follow_up_intervals_json: intervals.length ? intervals : [1, 4, 8, 14],
          require_human_approval: requireApproval,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create campaign.");
      pushToast({ title: "Campaign created", description: data.campaign.name, variant: "success" });
      setShowCreate(false);
      setName("");
      setDescription("");
      await loadAll();
    } catch (err) {
      pushToast({
        title: "Campaign error",
        description: err instanceof Error ? err.message : "Failed to save campaign.",
        variant: "error",
      });
    } finally {
      setCreating(false);
    }
  }

  async function toggleStatus(c: Campaign) {
    const nextStatus = c.status === "active" ? "paused" : "active";
    const res = await fetch(`/api/campaigns/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      pushToast({ title: `Campaign ${nextStatus}`, description: c.name, variant: "success" });
      loadAll();
    }
  }

  async function enrollSelected() {
    if (!enrollingCampaign || selectedEnrollIds.length === 0) return;
    setEnrollingBusy(true);
    try {
      const res = await fetch(`/api/campaigns/${enrollingCampaign.id}/enroll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadIds: selectedEnrollIds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Enrollment failed.");
      pushToast({
        title: "Prospects enrolled",
        description: `${data.enrolled} enrolled, ${data.skipped} skipped (duplicate/suppressed).`,
        variant: "success",
      });
      setEnrollingCampaign(null);
      setSelectedEnrollIds([]);
      await loadAll();
    } catch (err) {
      pushToast({
        title: "Enrollment failed",
        description: err instanceof Error ? err.message : "Error enrolling prospects.",
        variant: "error",
      });
    } finally {
      setEnrollingBusy(false);
    }
  }

  function toggleChip(list: string[], setter: (v: string[]) => void, item: string) {
    setter(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  }

  return (
    <AppShell
      title="Campaign Manager"
      subtitle="Organize international outbound campaigns, assign qualified leads, and track genuine performance metrics."
      actions={
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white hover:bg-[#D56332]"
        >
          <Plus size={14} /> New Campaign
        </button>
      }
    >
      {showCreate && (
        <form onSubmit={handleCreate} className="surface-card mb-6 space-y-4 p-6">
          <div className="border-b border-[#EAE4D6] pb-3">
            <h2 className="text-sm font-semibold text-[#172424]">Create Outbound Campaign</h2>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="text-xs font-medium text-[#536360]">
              Campaign Name *
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. UK Healthcare Web Modernization Q2"
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-[#536360]">
              Description
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Targeting clinics needing online appointment booking & modern UX"
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm"
              />
            </label>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <div className="mb-1.5 text-xs font-medium text-[#536360]">Target Countries</div>
              <div className="flex flex-wrap gap-1.5">
                {TARGET_COUNTRIES.slice(0, 8).map((c) => {
                  const active = countries.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => toggleChip(countries, setCountries, c)}
                      className={`rounded-md border px-2.5 py-1 text-xs ${
                        active
                          ? "border-[#092B2B] bg-[#092B2B] text-[#F4F0E5]"
                          : "border-[#DDD7C8] bg-white text-[#172424]"
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-medium text-[#536360]">Target Industries</div>
              <div className="flex flex-wrap gap-1.5">
                {TARGET_INDUSTRIES.slice(0, 8).map((ind) => {
                  const active = industries.includes(ind);
                  return (
                    <button
                      key={ind}
                      type="button"
                      onClick={() => toggleChip(industries, setIndustries, ind)}
                      className={`rounded-md border px-2.5 py-1 text-xs ${
                        active
                          ? "border-[#E87543] bg-[#E87543] text-white"
                          : "border-[#DDD7C8] bg-white text-[#172424]"
                      }`}
                    >
                      {ind}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <label className="text-xs font-medium text-[#536360]">
              Email Template
              <select
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
              >
                <option value="">Default style prompt</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-[#536360]">
              Writing Style
              <select
                value={emailStyle}
                onChange={(e) => setEmailStyle(e.target.value as EmailStyle)}
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
              >
                {EMAIL_STYLES.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-[#536360]">
              Daily Sending Cap
              <input
                type="number"
                min={1}
                max={200}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
              />
            </label>
            <label className="text-xs font-medium text-[#536360]">
              Follow-up Day Sequence
              <input
                value={intervalsText}
                onChange={(e) => setIntervalsText(e.target.value)}
                placeholder="1, 4, 8, 14"
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EAE4D6] pt-3">
            <label className="flex items-center gap-2 text-xs text-[#172424]">
              <input
                type="checkbox"
                checked={requireApproval}
                onChange={(e) => setRequireApproval(e.target.checked)}
                className="accent-[#E87543]"
              />
              Require human review &amp; approval before sending messages
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-[#DDD7C8] bg-white px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="rounded-lg bg-[#092B2B] px-4 py-2 text-xs font-semibold text-[#F4F0E5]"
              >
                {creating ? "Creating..." : "Create Campaign"}
              </button>
            </div>
          </div>
        </form>
      )}

      {loading ? (
        <CardGridSkeleton count={3} />
      ) : campaigns.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No campaigns created yet"
          description="Create your first outreach campaign to group qualified leads, assign email sequences, and enforce daily sending caps."
          action={
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white"
            >
              Create First Campaign
            </button>
          }
        />
      ) : (
        <div className="space-y-4">
          {campaigns.map((c) => {
            const m = c.metrics;
            return (
              <div key={c.id} className="surface-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-base font-semibold text-[#092B2B]">{c.name}</h3>
                      <span
                        className={`rounded-md px-2 py-0.5 font-mono text-[11px] uppercase ${
                          c.status === "active"
                            ? "bg-emerald-100 text-emerald-900"
                            : c.status === "paused"
                              ? "bg-amber-100 text-amber-900"
                              : "bg-stone-200 text-stone-700"
                        }`}
                      >
                        {c.status}
                      </span>
                      <span className="font-mono text-[11px] text-[#536360]">
                        Cap: {c.daily_limit}/day · Days: [{c.follow_up_intervals_json.join(", ")}]
                      </span>
                    </div>
                    {c.description && <p className="mt-1 text-xs text-[#536360]">{c.description}</p>}
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-[#536360]">
                      <span>Markets: {c.target_countries.join(", ") || "Any"}</span>
                      <span>·</span>
                      <span>Industries: {c.target_industries.join(", ") || "Any"}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEnrollingCampaign(c);
                        setSelectedEnrollIds([]);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD7C8] bg-white px-3 py-1.5 text-xs font-medium text-[#092B2B] hover:bg-[#F4F0E5]"
                    >
                      <Users size={13} /> Enroll Prospects
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleStatus(c)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        c.status === "active"
                          ? "border border-amber-300 bg-amber-50 text-amber-900"
                          : "bg-[#092B2B] text-[#F4F0E5]"
                      }`}
                    >
                      {c.status === "active" ? <Pause size={13} /> : <Play size={13} />}
                      {c.status === "active" ? "Pause" : "Activate"}
                    </button>
                  </div>
                </div>

                {/* Real Campaign Metrics Row */}
                <div className="mt-4 grid grid-cols-3 gap-2.5 border-t border-[#EAE4D6] pt-4 sm:grid-cols-5 lg:grid-cols-9">
                  {[
                    ["Prospects", m?.total_prospects ?? 0],
                    ["Sent", m?.emails_sent ?? 0],
                    ["Delivered", m?.delivered_emails ?? 0],
                    ["Bounces", m?.bounces ?? 0],
                    ["Replies", m?.replies ?? 0],
                    ["Positive", m?.positive_replies ?? 0],
                    ["Unsubs", m?.unsubscribes ?? 0],
                    ["Meetings", m?.meetings_booked ?? 0],
                    ["Conv %", `${m?.conversion_rate ?? 0}%`],
                  ].map(([label, val]) => (
                    <div key={String(label)} className="rounded-lg bg-[#F4F0E5] p-2.5">
                      <div className="text-[10px] text-[#536360]">{label}</div>
                      <div className="mt-0.5 font-mono text-sm font-semibold text-[#092B2B] tabular-nums">
                        {val}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Enroll Modal */}
      {enrollingCampaign && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#092B2B]/60 p-4"
          onClick={() => setEnrollingCampaign(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#DDD7C8] bg-[#FCFBF7] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-[#092B2B]">
              Enroll Qualified Leads into {enrollingCampaign.name}
            </h3>
            <p className="mt-1 text-xs text-[#536360]">
              Showing leads with score 40+. Suppressed and Do-Not-Contact prospects are filtered automatically.
            </p>

            <div className="mt-4 max-h-80 divide-y divide-[#EAE4D6] overflow-y-auto rounded-lg border border-[#DDD7C8] bg-white">
              {qualifiedLeads.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#536360]">
                  No qualified prospects available yet.
                </div>
              ) : (
                qualifiedLeads.map((l) => {
                  const checked = selectedEnrollIds.includes(l.id);
                  return (
                    <label
                      key={l.id}
                      className="flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-[#F4F0E5]"
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedEnrollIds((prev) =>
                              checked ? prev.filter((x) => x !== l.id) : [...prev, l.id]
                            )
                          }
                          className="accent-[#E87543]"
                        />
                        <div>
                          <div className="font-medium text-[#092B2B]">{l.company_name}</div>
                          <div className="text-[11px] text-[#536360]">
                            {l.country} · {l.industry} · {l.public_email || "No email"}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono font-semibold text-[#092B2B]">{l.lead_score}/100</span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEnrollingCampaign(null)}
                className="rounded-lg border border-[#DDD7C8] bg-white px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={enrollingBusy || selectedEnrollIds.length === 0}
                onClick={enrollSelected}
                className="rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {enrollingBusy ? "Enrolling..." : `Enroll ${selectedEnrollIds.length} Lead(s)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
