"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock, Pause, Play, RefreshCw, ShieldAlert, XCircle } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/ToastProvider";
import type { BackgroundJob, FollowUp } from "@/lib/types";

export default function FollowUpManagerPage() {
  const { pushToast } = useToast();
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [jobs, setJobs] = useState<BackgroundJob[]>([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [workerBusy, setWorkerBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [fRes, jRes] = await Promise.all([
        fetch(`/api/follow-ups?status=${filter}`),
        fetch("/api/jobs"),
      ]);
      const [fData, jData] = await Promise.all([fRes.json(), jRes.json()]);
      setFollowUps(fData.followUps || []);
      setJobs(jData.jobs || []);
    } catch {
      pushToast({ title: "Failed to load follow-up schedule", variant: "error" });
    } finally {
      setLoading(false);
    }
  }, [filter, pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function updateFollowUp(id: string, status: "paused" | "scheduled" | "cancelled") {
    const res = await fetch(`/api/follow-ups/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        cancellation_reason: status === "cancelled" ? "Cancelled manually by operator" : undefined,
      }),
    });
    if (res.ok) {
      pushToast({ title: `Follow-up ${status}`, variant: "success" });
      loadData();
    }
  }

  async function runWorkerNow() {
    setWorkerBusy(true);
    try {
      const res = await fetch("/api/jobs/process", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Worker run failed.");
      pushToast({
        title: "Background queue processed",
        description: `Claimed: ${data.claimed}, Completed: ${data.completed}, Failed: ${data.failed}`,
        variant: data.failed > 0 ? "error" : "success",
      });
      await loadData();
    } catch (err) {
      pushToast({
        title: "Worker error",
        description: err instanceof Error ? err.message : "Failed to run queue.",
        variant: "error",
      });
    } finally {
      setWorkerBusy(false);
    }
  }

  return (
    <AppShell
      title="Follow-up Manager & Automation Queue"
      subtitle="Manages Day 4 / Day 8 / Day 14 sequences and background worker execution with automatic stop rules."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-3 py-2 text-xs"
          >
            <option value="all">All Follow-ups</option>
            <option value="scheduled">Scheduled</option>
            <option value="queued">Queued</option>
            <option value="paused">Paused</option>
            <option value="cancelled">Cancelled (Stop Rule)</option>
          </select>
          <button
            type="button"
            disabled={workerBusy}
            onClick={runWorkerNow}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#092B2B] px-3.5 py-2 text-xs font-semibold text-[#F4F0E5] hover:bg-[#123D3D] disabled:opacity-50"
          >
            <RefreshCw size={13} className={workerBusy ? "animate-spin" : ""} />
            {workerBusy ? "Processing Queue..." : "Run Worker Cycle Now"}
          </button>
        </div>
      }
    >
      {/* Stop Rule Banner */}
      <div className="mb-6 rounded-xl border border-[#DDD7C8] bg-[#FCFBF7] p-4 text-xs text-[#172424]">
        <div className="flex items-center gap-2 font-semibold text-[#092B2B]">
          <ShieldAlert size={15} className="text-[#E87543]" />
          Automatic Stop Safeguards Active
        </div>
        <p className="mt-1 text-[#536360]">
          Follow-ups stop immediately when a recipient replies, clicks unsubscribe, bounces, or is added to Do Not Contact.
          Background cron jobs call <code className="font-mono">/api/jobs/process</code> on schedule without needing an open browser tab.
        </p>
      </div>

      {loading ? (
        <TableSkeleton rows={5} />
      ) : (
        <div className="space-y-6">
          {followUps.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title="No scheduled follow-ups"
              description="Follow-ups are automatically scheduled on Day 4, Day 8, and Day 14 after an approved initial outreach email is sent."
            />
          ) : (
            <div className="surface-card overflow-hidden">
              <div className="border-b border-[#DDD7C8] px-5 py-3 text-xs font-semibold uppercase text-[#536360]">
                Follow-up Queue ({followUps.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="border-b border-[#EAE4D6] bg-[#F7F4EC] text-[#536360]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Prospect</th>
                      <th className="px-4 py-3 font-medium">Campaign</th>
                      <th className="px-4 py-3 font-medium">Step</th>
                      <th className="px-4 py-3 font-medium">Scheduled For</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE4D6]">
                    {followUps.map((f) => (
                      <tr key={f.id}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#092B2B]">
                            {f.lead_company_name || f.lead_id}
                          </div>
                          <div className="font-mono text-[11px] text-[#536360]">
                            {f.lead_public_email || "No email"}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#536360]">{f.campaign_name || "Standalone"}</td>
                        <td className="px-4 py-3 font-mono">Step {f.step_number}</td>
                        <td className="px-4 py-3 font-mono">{new Date(f.scheduled_for).toLocaleString()}</td>
                        <td className="px-4 py-3">
                          <span className="rounded bg-[#F4F0E5] px-2 py-0.5 font-mono uppercase">
                            {f.status}
                          </span>
                          {f.cancellation_reason && (
                            <div className="mt-1 text-[11px] text-red-700">{f.cancellation_reason}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {f.status === "scheduled" || f.status === "paused" ? (
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  updateFollowUp(f.id, f.status === "paused" ? "scheduled" : "paused")
                                }
                                className="inline-flex items-center gap-1 rounded border border-[#DDD7C8] bg-white px-2 py-1"
                              >
                                {f.status === "paused" ? <Play size={11} /> : <Pause size={11} />}
                                {f.status === "paused" ? "Resume" : "Pause"}
                              </button>
                              <button
                                type="button"
                                onClick={() => updateFollowUp(f.id, "cancelled")}
                                className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-1 text-red-800"
                              >
                                <XCircle size={11} /> Cancel
                              </button>
                            </div>
                          ) : (
                            <span className="text-[#536360]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Background Jobs Log */}
          <div className="surface-card overflow-hidden">
            <div className="border-b border-[#DDD7C8] px-5 py-3 text-xs font-semibold uppercase text-[#536360]">
              Background Job Queue &amp; Retries ({jobs.length})
            </div>
            {jobs.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#536360]">
                No background jobs executed yet.
              </div>
            ) : (
              <div className="divide-y divide-[#EAE4D6]">
                {jobs.map((j) => (
                  <div key={j.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
                    <div>
                      <span className="font-mono font-semibold text-[#092B2B]">{j.job_type}</span>
                      <div className="text-[11px] text-[#536360]">
                        Attempts: {j.attempts}/{j.max_attempts} · Key: {j.idempotency_key}
                      </div>
                      {j.last_error && <div className="text-[11px] text-red-700">Error: {j.last_error}</div>}
                    </div>
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-[11px] uppercase ${
                        j.status === "completed"
                          ? "bg-emerald-100 text-emerald-900"
                          : j.status === "dead_letter" || j.status === "failed"
                            ? "bg-red-100 text-red-900"
                            : "bg-stone-200 text-stone-800"
                      }`}
                    >
                      {j.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
