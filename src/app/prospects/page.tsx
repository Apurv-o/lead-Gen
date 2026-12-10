"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine,
  Building2,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { AddLeadModal } from "@/components/prospects/AddLeadModal";
import { LeadDrawer } from "@/components/prospects/LeadDrawer";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { ScoreBadge, StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/ToastProvider";
import { LEAD_STATUSES, LEAD_STATUS_LABELS, TARGET_COUNTRIES, TARGET_INDUSTRIES } from "@/lib/constants";
import type { Campaign, Lead, LeadStatus } from "@/lib/types";

export default function AllProspectsPage() {
  const { pushToast } = useToast();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);

  // Filters
  const [search, setSearch] = useState("");
  const [country, setCountry] = useState("all");
  const [industry, setIndustry] = useState("all");
  const [status, setStatus] = useState<LeadStatus | "all">("all");
  const [minScore, setMinScore] = useState("");
  const [hasEmail, setHasEmail] = useState(false);
  const [sortBy, setSortBy] = useState<"lead_score" | "discovery_date" | "company_name">("lead_score");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  // Selection & modals
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkCampaignId, setBulkCampaignId] = useState("");
  const [bulkStatus, setBulkStatus] = useState<LeadStatus>("qualified");
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [drawerLead, setDrawerLead] = useState<Lead | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (country !== "all") qs.set("country", country);
      if (industry !== "all") qs.set("industry", industry);
      if (status !== "all") qs.set("status", status);
      if (minScore) qs.set("minScore", minScore);
      if (hasEmail) qs.set("hasEmail", "true");
      qs.set("sortBy", sortBy);
      qs.set("sortDir", sortDir);
      qs.set("limit", "250");

      const [leadsRes, campRes] = await Promise.all([
        fetch(`/api/leads?${qs.toString()}`),
        fetch("/api/campaigns"),
      ]);
      const leadsData = await leadsRes.json();
      const campData = await campRes.json();
      if (!leadsRes.ok) throw new Error(leadsData.error || "Failed to load leads.");
      setLeads(leadsData.leads || []);
      setTotal(leadsData.total ?? (leadsData.leads || []).length);
      setCampaigns(campData.campaigns || []);
    } catch (err) {
      pushToast({
        title: "Error loading prospects",
        description: err instanceof Error ? err.message : "Database query failed.",
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [search, country, industry, status, minScore, hasEmail, sortBy, sortDir, pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const allSelected = useMemo(
    () => leads.length > 0 && selectedIds.length === leads.length,
    [leads, selectedIds]
  );

  function toggleAll() {
    if (allSelected) setSelectedIds([]);
    else setSelectedIds(leads.map((l) => l.id));
  }

  function toggleOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function exportCsv() {
    const subset = selectedIds.length > 0 ? leads.filter((l) => selectedIds.includes(l.id)) : leads;
    const headers = [
      "Company Name",
      "Website",
      "Domain",
      "Country",
      "City",
      "Industry",
      "Public Email",
      "Public Phone",
      "Contact Page",
      "Lead Score",
      "Status",
      "Opportunity Summary",
      "Discovery Date",
      "Source URL",
    ];
    const rows = [
      headers,
      ...subset.map((l) => [
        l.company_name,
        l.website,
        l.domain,
        l.country,
        l.city,
        l.industry,
        l.public_email || "",
        l.public_phone || "",
        l.contact_page || "",
        String(l.lead_score),
        l.status,
        l.opportunity_summary,
        l.discovery_date,
        l.source_url || "",
      ]),
    ];
    const csv = rows
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aurvon-prospects-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ title: `Exported ${subset.length} prospect(s) to CSV`, variant: "success" });
  }

  async function runBulk(
    action: "update_status" | "assign_campaign" | "queue_research" | "delete"
  ) {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/leads/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadIds: selectedIds,
          action,
          status: action === "update_status" ? bulkStatus : undefined,
          campaignId: action === "assign_campaign" ? bulkCampaignId : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Bulk action failed.");
      pushToast({
        title: "Bulk update complete",
        description: `${data.affected} prospect(s) updated.`,
        variant: "success",
      });
      setSelectedIds([]);
      setConfirmDeleteOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        title: "Bulk error",
        description: err instanceof Error ? err.message : "Action failed.",
        variant: "error",
      });
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <AppShell
      title="All Prospects"
      subtitle={`${total} persisted prospect record(s) with duplicate domain protection and audit tracking.`}
      actions={
        <>
          <button
            type="button"
            onClick={exportCsv}
            disabled={leads.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-3.5 py-2 text-xs font-medium text-[#172424] hover:bg-white disabled:opacity-50"
          >
            <ArrowDownToLine size={14} /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white hover:bg-[#D56332]"
          >
            <Plus size={14} /> Add Prospect
          </button>
        </>
      }
    >
      {/* Filters Bar */}
      <div className="surface-card mb-5 p-4">
        <div className="grid gap-3 md:grid-cols-6">
          <div className="relative md:col-span-2">
            <Search size={14} className="absolute left-3 top-3 text-[#536360]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search company, domain, city, email..."
              className="w-full rounded-lg border border-[#DDD7C8] bg-white py-2 pl-8 pr-3 text-xs text-[#172424] outline-none focus:border-[#E87543]"
            />
          </div>

          <select
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="rounded-lg border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
          >
            <option value="all">All Countries</option>
            {TARGET_COUNTRIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
            className="rounded-lg border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
          >
            <option value="all">All Industries</option>
            {TARGET_INDUSTRIES.map((i) => (
              <option key={i} value={i}>{i}</option>
            ))}
          </select>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as LeadStatus | "all")}
            className="rounded-lg border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
          >
            <option value="all">All Statuses</option>
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>{LEAD_STATUS_LABELS[s]}</option>
            ))}
          </select>

          <select
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [sb, sd] = e.target.value.split(":") as [typeof sortBy, typeof sortDir];
              setSortBy(sb);
              setSortDir(sd);
            }}
            className="rounded-lg border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
          >
            <option value="lead_score:desc">Sort: Highest Score</option>
            <option value="lead_score:asc">Sort: Lowest Score</option>
            <option value="discovery_date:desc">Sort: Newest Discovered</option>
            <option value="company_name:asc">Sort: Name (A–Z)</option>
          </select>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-[#536360]">
          <label className="flex items-center gap-1.5">
            <span>Min Score:</span>
            <input
              type="number"
              min={0}
              max={100}
              value={minScore}
              onChange={(e) => setMinScore(e.target.value)}
              placeholder="0"
              className="w-16 rounded border border-[#DDD7C8] bg-white px-2 py-1 text-xs"
            />
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={hasEmail}
              onChange={(e) => setHasEmail(e.target.checked)}
              className="accent-[#E87543]"
            />
            Has public email address
          </label>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#092B2B] px-4 py-3 text-xs text-[#F4F0E5]">
          <span className="font-semibold">{selectedIds.length} prospect(s) selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value as LeadStatus)}
              className="rounded border border-[#245353] bg-[#062020] px-2 py-1 text-xs text-white"
            >
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>{LEAD_STATUS_LABELS[s]}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk("update_status")}
              className="rounded bg-[#184B4B] px-2.5 py-1 font-medium hover:bg-[#235F5F]"
            >
              Set Status
            </button>

            {campaigns.length > 0 && (
              <>
                <select
                  value={bulkCampaignId}
                  onChange={(e) => setBulkCampaignId(e.target.value)}
                  className="rounded border border-[#245353] bg-[#062020] px-2 py-1 text-xs text-white"
                >
                  <option value="">Select campaign...</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={bulkBusy || !bulkCampaignId}
                  onClick={() => runBulk("assign_campaign")}
                  className="rounded bg-[#E87543] px-2.5 py-1 font-semibold text-white disabled:opacity-50"
                >
                  Assign Campaign
                </button>
              </>
            )}

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulk("queue_research")}
              className="rounded border border-[#2B5E5E] px-2.5 py-1 hover:bg-[#123D3D]"
            >
              Queue AI Research
            </button>

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setConfirmDeleteOpen(true)}
              className="inline-flex items-center gap-1 rounded bg-red-800 px-2.5 py-1 text-white hover:bg-red-700"
            >
              <Trash2 size={12} /> Delete
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      {loading ? (
        <TableSkeleton rows={8} />
      ) : leads.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No matching prospects"
          description="Try broadening your filters, running live business discovery, or adding a prospect manually."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link
                href="/discover"
                className="rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white hover:bg-[#D56332]"
              >
                Discover Leads
              </Link>
              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                className="rounded-lg border border-[#DDD7C8] bg-white px-4 py-2 text-xs font-medium text-[#172424] hover:bg-[#F4F0E5]"
              >
                Add Prospect
              </button>
            </div>
          }
        />
      ) : (
        <div className="surface-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-[#DDD7C8] bg-[#F7F4EC] text-xs text-[#536360]">
                <tr>
                  <th className="w-9 px-3 py-3">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      aria-label="Select all"
                      className="accent-[#E87543]"
                    />
                  </th>
                  <th className="px-3 py-3 font-medium">Business</th>
                  <th className="px-3 py-3 font-medium">Market</th>
                  <th className="px-3 py-3 font-medium">Score</th>
                  <th className="px-3 py-3 font-medium">Contact</th>
                  <th className="hidden px-3 py-3 font-medium xl:table-cell">Campaign</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 text-right font-medium">Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE4D6]">
                {leads.map((l) => (
                  <tr
                    key={l.id}
                    onClick={() => setDrawerLead(l)}
                    className="cursor-pointer hover:bg-[#F4F0E5]/70"
                  >
                    <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(l.id)}
                        onChange={() => toggleOne(l.id)}
                        aria-label={`Select ${l.company_name}`}
                        className="accent-[#E87543]"
                      />
                    </td>
                    <td className="max-w-[190px] px-3 py-3">
                      <div className="truncate font-semibold text-[#092B2B]">{l.company_name}</div>
                      <div className="truncate font-mono text-xs text-[#536360]">{l.domain}</div>
                    </td>
                    <td className="px-3 py-3 text-xs">
                      <div className="text-[#172424]">{l.city ? `${l.city}, ` : ""}{l.country}</div>
                      <div className="text-[#536360]">{l.industry}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <ScoreBadge score={l.lead_score} />
                    </td>
                    <td className="max-w-[180px] px-3 py-3 text-xs">
                      <div className="truncate font-mono text-[#172424]">{l.public_email || "—"}</div>
                      <div className="truncate text-[#536360]">{l.public_phone || (l.contact_page ? "Contact page" : "No public info")}</div>
                    </td>
                    <td className="hidden px-3 py-3 text-xs text-[#536360] xl:table-cell">
                      {l.assigned_campaign_name || "Unassigned"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <StatusBadge status={l.status} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <Link
                        href={`/prospects/${l.id}`}
                        className="rounded-md border border-[#DDD7C8] bg-white px-2.5 py-1 text-xs font-medium text-[#092B2B] hover:bg-[#F4F0E5]"
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AddLeadModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onCreated={() => loadData()}
      />

      <LeadDrawer
        lead={drawerLead}
        onClose={() => setDrawerLead(null)}
        onUpdated={(u) => {
          setDrawerLead(u);
          setLeads((prev) => prev.map((x) => (x.id === u.id ? u : x)));
        }}
      />

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete selected prospects?"
        description={`This permanently removes ${selectedIds.length} prospect record(s) and their associated research/outreach history.`}
        confirmLabel="Delete Prospects"
        danger
        busy={bulkBusy}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => runBulk("delete")}
      />
    </AppShell>
  );
}
