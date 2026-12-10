"use client";

import Link from "next/link";
import { useState } from "react";
import { Building2, X } from "lucide-react";
import { BUSINESS_TYPES, COMPANY_SIZES, TARGET_COUNTRIES, TARGET_INDUSTRIES } from "@/lib/constants";
import type { Lead } from "@/lib/types";
import { useToast } from "../ui/ToastProvider";

export function AddLeadModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (lead: Lead) => void;
}) {
  const { pushToast } = useToast();
  const [companyName, setCompanyName] = useState("");
  const [website, setWebsite] = useState("");
  const [country, setCountry] = useState<string>("United States");
  const [city, setCity] = useState("");
  const [industry, setIndustry] = useState<string>("Professional Services");
  const [businessType, setBusinessType] = useState<string>("Small Business");
  const [companySize, setCompanySize] = useState<string>("11-50 employees");
  const [publicEmail, setPublicEmail] = useState("");
  const [publicPhone, setPublicPhone] = useState("");
  const [description, setDescription] = useState("");
  const [enrichWebsite, setEnrichWebsite] = useState(true);
  const [busy, setBusy] = useState(false);
  const [duplicateId, setDuplicateId] = useState<string | null>(null);
  const [error, setError] = useState("");

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setDuplicateId(null);

    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: companyName,
          website,
          country,
          city,
          industry,
          business_type: businessType,
          company_size: companySize,
          public_email: publicEmail || null,
          public_phone: publicPhone || null,
          description,
          enrichWebsite,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && data.existingLeadId) {
          setDuplicateId(data.existingLeadId);
        }
        throw new Error(data.error || "Failed to add prospect.");
      }
      pushToast({
        title: "Prospect added",
        description: `${data.lead.company_name} saved to database.`,
        variant: "success",
      });
      setCompanyName("");
      setWebsite("");
      setCity("");
      setPublicEmail("");
      setPublicPhone("");
      setDescription("");
      onCreated(data.lead);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save prospect.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#092B2B]/60 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#DDD7C8] bg-[#FCFBF7] p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#EAE4D6] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-[#092B2B] p-2 text-[#F4F0E5]">
              <Building2 size={17} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#172424]">Add Prospect Manually</h2>
              <p className="text-xs text-[#536360]">Domain uniqueness is checked automatically.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-[#536360] hover:text-[#172424]">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-[#536360]">
              Company Name *
              <input
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Harbor Accounting LLC"
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm text-[#172424] outline-none focus:border-[#E87543]"
              />
            </label>
            <label className="text-xs font-medium text-[#536360]">
              Official Website *
              <input
                required
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://harboraccounting.com"
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm text-[#172424] outline-none focus:border-[#E87543]"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-[#536360]">
              Country
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm text-[#172424]"
              >
                {TARGET_COUNTRIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-[#536360]">
              City
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Austin"
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm text-[#172424]"
              />
            </label>
            <label className="text-xs font-medium text-[#536360]">
              Industry
              <select
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm text-[#172424]"
              >
                {TARGET_INDUSTRIES.map((i) => (
                  <option key={i} value={i}>{i}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-[#536360]">
              Business Type
              <select
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm text-[#172424]"
              >
                {BUSINESS_TYPES.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-[#536360]">
              Company Size
              <select
                value={companySize}
                onChange={(e) => setCompanySize(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm text-[#172424]"
              >
                {COMPANY_SIZES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-[#536360]">
              Public Business Email
              <input
                type="email"
                value={publicEmail}
                onChange={(e) => setPublicEmail(e.target.value)}
                placeholder="hello@company.com"
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm text-[#172424]"
              />
            </label>
            <label className="text-xs font-medium text-[#536360]">
              Public Phone
              <input
                value={publicPhone}
                onChange={(e) => setPublicPhone(e.target.value)}
                placeholder="+1 512-555-0100"
                className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm text-[#172424]"
              />
            </label>
          </div>

          <label className="block text-xs font-medium text-[#536360]">
            Business Description
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Summary of products, services, and observed context..."
              className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-sm text-[#172424]"
            />
          </label>

          <label className="flex items-center gap-2 text-xs text-[#172424]">
            <input
              type="checkbox"
              checked={enrichWebsite}
              onChange={(e) => setEnrichWebsite(e.target.checked)}
              className="h-4 w-4 accent-[#E87543]"
            />
            Extract public website signals &amp; run research/scoring after saving
          </label>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              {error}
              {duplicateId && (
                <Link href={`/prospects/${duplicateId}`} className="ml-2 font-semibold underline">
                  Open existing prospect
                </Link>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#DDD7C8] bg-white px-4 py-2 text-sm font-medium text-[#172424] hover:bg-[#F4F0E5]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#E87543] px-4 py-2 text-sm font-semibold text-white hover:bg-[#D56332] disabled:opacity-50"
            >
              {busy ? "Saving..." : "Save Prospect"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
