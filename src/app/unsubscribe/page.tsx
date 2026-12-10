"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, MailX } from "lucide-react";

function UnsubscribeForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ company: string; email: string | null } | null>(null);
  const [error, setError] = useState("");

  async function confirmOptOut() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not process unsubscribe.");
      setDone({ company: data.company, email: data.email });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unsubscribe failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-[#DDD7C8] bg-[#FCFBF7] p-8 shadow-xl">
      <div className="font-mono text-xs font-semibold uppercase tracking-[0.26em] text-[#E87543]">
        AURVON TECH
      </div>
      {done ? (
        <div className="mt-4">
          <CheckCircle2 size={28} className="text-emerald-700" />
          <h1 className="mt-3 text-xl font-semibold text-[#092B2B]">You are unsubscribed</h1>
          <p className="mt-2 text-sm text-[#536360]">
            {done.email || done.company} has been added to our global suppression list and all scheduled follow-ups have been stopped.
          </p>
        </div>
      ) : (
        <div className="mt-4">
          <MailX size={28} className="text-[#092B2B]" />
          <h1 className="mt-3 text-xl font-semibold text-[#092B2B]">Email Preferences</h1>
          <p className="mt-2 text-sm text-[#536360]">
            Confirm below to stop all future outreach messages from AURVON TECH.
          </p>
          {!token && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Missing unsubscribe token in link.
            </div>
          )}
          {error && (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              {error}
            </div>
          )}
          <button
            type="button"
            disabled={!token || busy}
            onClick={confirmOptOut}
            className="mt-6 w-full rounded-lg bg-[#092B2B] px-4 py-2.5 text-sm font-semibold text-[#F4F0E5] hover:bg-[#123D3D] disabled:opacity-50"
          >
            {busy ? "Processing..." : "Unsubscribe Immediately"}
          </button>
        </div>
      )}
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F4F0E5] p-6">
      <Suspense fallback={<div className="text-sm text-[#536360]">Loading...</div>}>
        <UnsubscribeForm />
      </Suspense>
    </div>
  );
}
