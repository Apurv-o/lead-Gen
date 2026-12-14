"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Edit3,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useToast } from "@/components/ui/ToastProvider";
import { AI_PROVIDER_CATALOG, SEARCH_PROVIDER_CATALOG } from "@/lib/constants";
import type {
  AiProviderType,
  ProviderCategory,
  ProviderConfigPublic,
  ProviderPriorityRole,
  ProviderUsageSummary,
  SearchProviderType,
  UserSettingsPublic,
} from "@/lib/types";

interface UsagePayload {
  totalRequests: number;
  totalCostUsd: number;
  byProvider: ProviderUsageSummary[];
}

export function UniversalProvidersPanel({
  settings,
  onSettingsUpdated,
  refreshToken = 0,
}: {
  settings: UserSettingsPublic;
  onSettingsUpdated: () => Promise<void> | void;
  refreshToken?: number;
}) {
  const { pushToast } = useToast();
  const [providers, setProviders] = useState<ProviderConfigPublic[]>([]);
  const [usage, setUsage] = useState<UsagePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [testingId, setTestingId] = useState<string | null>(null);

  // Add provider form
  const [addingCategory, setAddingCategory] = useState<ProviderCategory | null>(null);
  const [newType, setNewType] = useState<AiProviderType | SearchProviderType>("openai");
  const [newLabel, setNewLabel] = useState("");
  const [newRole, setNewRole] = useState<ProviderPriorityRole>("fallback");
  const [newModel, setNewModel] = useState("");
  const [newScreeningModel, setNewScreeningModel] = useState("");
  const [newBaseUrl, setNewBaseUrl] = useState("");
  const [newCx, setNewCx] = useState("");
  const [newApiKey, setNewApiKey] = useState("");
  const [newReqLimit, setNewReqLimit] = useState(1000);
  const [newBudgetUsd, setNewBudgetUsd] = useState(15);
  const [savingNew, setSavingNew] = useState(false);

  // Edit provider inline state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editRole, setEditRole] = useState<ProviderPriorityRole>("fallback");
  const [editModel, setEditModel] = useState("");
  const [editScreeningModel, setEditScreeningModel] = useState("");
  const [editBaseUrl, setEditBaseUrl] = useState("");
  const [editCx, setEditCx] = useState("");
  const [editKeyDraft, setEditKeyDraft] = useState("");
  const [editReqLimit, setEditReqLimit] = useState(1000);
  const [editBudgetUsd, setEditBudgetUsd] = useState(25);
  const [savingEdit, setSavingEdit] = useState(false);

  // Cost controls
  const [cacheDays, setCacheDays] = useState(settings.research_cache_days);
  const [cheapScreening, setCheapScreening] = useState(settings.enable_cheap_screening);
  const [monthlyBudget, setMonthlyBudget] = useState(settings.monthly_ai_budget_usd);
  const [savingCost, setSavingCost] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [provRes, usageRes] = await Promise.all([
        fetch("/api/providers"),
        fetch("/api/usage"),
      ]);
      const provData = await provRes.json();
      const usageData = await usageRes.json();
      if (provRes.ok) setProviders(provData.providers || []);
      if (usageRes.ok) setUsage(usageData);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshToken]);

  useEffect(() => {
    setCacheDays(settings.research_cache_days);
    setCheapScreening(settings.enable_cheap_screening);
    setMonthlyBudget(settings.monthly_ai_budget_usd);
  }, [settings]);

  function openAddForm(cat: ProviderCategory) {
    setAddingCategory(cat);
    if (cat === "ai") {
      const def = AI_PROVIDER_CATALOG.find((p) => p.id === "openai")!;
      setNewType("openai");
      setNewLabel("OpenAI (Fallback)");
      setNewModel(def.defaultModel);
      setNewScreeningModel(def.defaultScreeningModel);
      setNewBaseUrl(def.defaultBaseUrl);
    } else {
      const def = SEARCH_PROVIDER_CATALOG.find((p) => p.id === "brave")!;
      setNewType("brave");
      setNewLabel("Brave Search (Fallback)");
      setNewModel("web");
      setNewScreeningModel("");
      setNewBaseUrl(def.defaultBaseUrl);
    }
    setNewRole("fallback");
    setNewCx("");
    setNewApiKey("");
    setNewReqLimit(1000);
    setNewBudgetUsd(15);
  }

  function handleNewTypeChange(val: AiProviderType | SearchProviderType) {
    setNewType(val);
    if (addingCategory === "ai") {
      const item = AI_PROVIDER_CATALOG.find((p) => p.id === val);
      if (item) {
        setNewLabel(`${item.name} (${newRole === "primary" ? "Primary" : "Fallback"})`);
        setNewModel(item.defaultModel);
        setNewScreeningModel(item.defaultScreeningModel);
        setNewBaseUrl(item.defaultBaseUrl);
      }
    } else {
      const item = SEARCH_PROVIDER_CATALOG.find((p) => p.id === val);
      if (item) {
        setNewLabel(`${item.name} (${newRole === "primary" ? "Primary" : "Fallback"})`);
        setNewBaseUrl(item.defaultBaseUrl);
      }
    }
  }

  async function submitCreateProvider() {
    if (!addingCategory) return;
    if (!newLabel.trim()) {
      pushToast({ title: "Enter a provider label", variant: "error" });
      return;
    }
    setSavingNew(true);
    try {
      const res = await fetch("/api/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: addingCategory,
          provider_type: newType,
          label: newLabel,
          is_enabled: true,
          priority_role: newRole,
          priority_order: newRole === "primary" ? 1 : newRole === "fallback" ? 2 : 10,
          model: newModel,
          screening_model: newScreeningModel,
          base_url: newBaseUrl,
          extra_config_json: newType === "google_cse" && newCx.trim() ? { cx: newCx.trim() } : {},
          ...(newApiKey.trim() ? { api_key: newApiKey.trim() } : {}),
          monthly_request_limit: newReqLimit,
          monthly_budget_usd: newBudgetUsd,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add provider.");
      pushToast({
        title: "Provider added",
        description: `${data.provider.label} saved with encrypted credentials.`,
        variant: "success",
      });
      setAddingCategory(null);
      setNewApiKey("");
      await loadAll();
      await onSettingsUpdated();
    } catch (err) {
      pushToast({
        title: "Add provider error",
        description: err instanceof Error ? err.message : "Could not add provider.",
        variant: "error",
      });
    } finally {
      setSavingNew(false);
    }
  }

  function startEdit(p: ProviderConfigPublic) {
    setEditingId(p.id);
    setEditLabel(p.label);
    setEditRole(p.priority_role);
    setEditModel(p.model);
    setEditScreeningModel(p.screening_model);
    setEditBaseUrl(p.base_url);
    setEditCx(String(p.extra_config_json?.cx || ""));
    setEditKeyDraft("");
    setEditReqLimit(p.monthly_request_limit);
    setEditBudgetUsd(p.monthly_budget_usd);
  }

  async function saveEdit(p: ProviderConfigPublic) {
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/providers/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: editLabel,
          priority_role: editRole,
          model: editModel,
          screening_model: editScreeningModel,
          base_url: editBaseUrl,
          extra_config_json:
            p.provider_type === "google_cse"
              ? { ...p.extra_config_json, cx: editCx.trim() }
              : p.extra_config_json,
          ...(editKeyDraft.trim() ? { api_key: editKeyDraft.trim() } : {}),
          monthly_request_limit: editReqLimit,
          monthly_budget_usd: editBudgetUsd,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed.");
      pushToast({ title: "Provider updated", variant: "success" });
      setEditingId(null);
      setEditKeyDraft("");
      await loadAll();
      await onSettingsUpdated();
    } catch (err) {
      pushToast({
        title: "Update error",
        description: err instanceof Error ? err.message : "Could not update provider.",
        variant: "error",
      });
    } finally {
      setSavingEdit(false);
    }
  }

  async function toggleEnabled(p: ProviderConfigPublic) {
    const res = await fetch(`/api/providers/${p.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_enabled: !p.is_enabled }),
    });
    if (res.ok) {
      await loadAll();
      await onSettingsUpdated();
    }
  }

  async function deleteProvider(p: ProviderConfigPublic) {
    const res = await fetch(`/api/providers/${p.id}`, { method: "DELETE" });
    if (res.ok) {
      pushToast({ title: `Removed ${p.label}`, variant: "info" });
      await loadAll();
      await onSettingsUpdated();
    }
  }

  async function runProviderTest(p: ProviderConfigPublic) {
    setTestingId(p.id);
    try {
      const res = await fetch(`/api/providers/${p.id}/test`, { method: "POST" });
      const data = await res.json();
      pushToast({
        title: data.ok ? `${p.label} verified` : `${p.label} connection failed`,
        description: data.detail || "Check credentials and endpoint.",
        variant: data.ok ? "success" : "error",
      });
      await loadAll();
    } catch (err) {
      pushToast({
        title: "Test error",
        description: err instanceof Error ? err.message : "Network error",
        variant: "error",
      });
    } finally {
      setTestingId(null);
    }
  }

  async function saveCostControls() {
    setSavingCost(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          research_cache_days: cacheDays,
          enable_cheap_screening: cheapScreening,
          monthly_ai_budget_usd: monthlyBudget,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save cost controls.");
      pushToast({ title: "API cost controls updated", variant: "success" });
      await onSettingsUpdated();
    } catch (err) {
      pushToast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Error",
        variant: "error",
      });
    } finally {
      setSavingCost(false);
    }
  }

  const aiProviders = providers.filter((p) => p.category === "ai");
  const searchProviders = providers.filter((p) => p.category === "search");

  function renderProviderList(cat: ProviderCategory, list: ProviderConfigPublic[]) {
    return (
      <div className="space-y-3">
        {list.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#DDD7C8] p-4 text-xs text-[#536360]">
            No {cat === "ai" ? "AI" : "Search"} providers configured. Add one above.
          </div>
        ) : (
          list.map((p) => {
            const isEditing = editingId === p.id;
            const aiCatItem =
              cat === "ai" ? AI_PROVIDER_CATALOG.find((x) => x.id === p.provider_type) : null;
            return (
              <div
                key={p.id}
                className="rounded-xl border border-[#EAE4D6] bg-white p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#092B2B]">{p.label}</span>
                    <span className="rounded bg-[#F4F0E5] px-2 py-0.5 font-mono text-[11px] uppercase text-[#092B2B]">
                      {p.provider_type}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold uppercase ${
                        p.priority_role === "primary"
                          ? "bg-[#092B2B] text-[#F4F0E5]"
                          : p.priority_role === "fallback"
                            ? "bg-[#E87543]/15 text-[#9B3B13]"
                            : "bg-stone-100 text-stone-600"
                      }`}
                    >
                      {p.priority_role}
                    </span>
                    <span
                      className={`font-mono text-[11px] ${
                        p.decryption_error
                          ? "text-red-700"
                          : p.has_key
                            ? "text-emerald-700"
                            : "text-amber-700"
                      }`}
                    >
                      {p.decryption_error
                        ? "Decrypt error — re-save"
                        : p.has_key
                          ? `Key: ${p.key_source} (${p.masked_hint})`
                          : "No key"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleEnabled(p)}
                      className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                        p.is_enabled
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                          : "border-stone-300 bg-stone-100 text-stone-600"
                      }`}
                    >
                      {p.is_enabled ? "Enabled" : "Disabled"}
                    </button>
                    <button
                      type="button"
                      disabled={testingId === p.id}
                      onClick={() => runProviderTest(p)}
                      className="inline-flex items-center gap-1 rounded bg-[#092B2B] px-2.5 py-1 text-[11px] font-medium text-[#F4F0E5] disabled:opacity-50"
                    >
                      {testingId === p.id ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <RefreshCw size={12} />
                      )}
                      Test Connection
                    </button>
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingId(null) : startEdit(p))}
                      className="inline-flex items-center gap-1 rounded border border-[#DDD7C8] px-2.5 py-1 text-[11px] text-[#092B2B] hover:bg-[#F4F0E5]"
                    >
                      <Edit3 size={12} /> {isEditing ? "Close" : "Edit"}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteProvider(p)}
                      aria-label={`Delete ${p.label}`}
                      className="rounded border border-red-200 px-2 py-1 text-red-700 hover:bg-red-50"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-[#536360]">
                  {cat === "ai" && (
                    <>
                      <span>
                        Primary Model: <strong className="font-mono text-[#172424]">{p.model || "default"}</strong>
                      </span>
                      <span>
                        Screening Model:{" "}
                        <strong className="font-mono text-[#172424]">{p.screening_model || p.model || "default"}</strong>
                      </span>
                    </>
                  )}
                  {p.base_url && (
                    <span>
                      Endpoint: <span className="font-mono">{p.base_url}</span>
                    </span>
                  )}
                  <span>
                    Limit: <span className="font-mono">{p.monthly_request_limit}</span> reqs/mo · $
                    <span className="font-mono">{p.monthly_budget_usd}</span>
                  </span>
                </div>

                {p.last_test_detail && (
                  <div
                    className={`mt-2.5 flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                      p.last_test_ok
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                        : "border-red-200 bg-red-50 text-red-900"
                    }`}
                  >
                    {p.last_test_ok ? (
                      <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
                    ) : (
                      <AlertCircle size={14} className="mt-0.5 shrink-0" />
                    )}
                    <span>{p.last_test_detail}</span>
                  </div>
                )}

                {isEditing && (
                  <div className="mt-3 grid gap-3 border-t border-[#EAE4D6] pt-3 sm:grid-cols-2 lg:grid-cols-3">
                    <label className="text-[11px] font-medium text-[#536360]">
                      Label
                      <input
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        className="mt-1 w-full rounded border border-[#DDD7C8] bg-[#FCFBF7] px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="text-[11px] font-medium text-[#536360]">
                      Priority Role
                      <select
                        value={editRole}
                        onChange={(e) => setEditRole(e.target.value as ProviderPriorityRole)}
                        className="mt-1 w-full rounded border border-[#DDD7C8] bg-[#FCFBF7] px-2.5 py-1.5 text-xs"
                      >
                        <option value="primary">Primary</option>
                        <option value="fallback">Fallback (1st Backup)</option>
                        <option value="secondary">Secondary Backup</option>
                        <option value="disabled">Disabled</option>
                      </select>
                    </label>
                    <label className="text-[11px] font-medium text-[#536360]">
                      Replace API Key (leave empty to keep)
                      <input
                        type="password"
                        autoComplete="off"
                        value={editKeyDraft}
                        onChange={(e) => setEditKeyDraft(e.target.value)}
                        placeholder={p.masked_hint ? `Saved (${p.masked_hint})` : "Paste API key..."}
                        className="mt-1 w-full rounded border border-[#DDD7C8] bg-[#FCFBF7] px-2.5 py-1.5 text-xs"
                      />
                    </label>

                    {cat === "ai" && (
                      <>
                        <label className="text-[11px] font-medium text-[#536360]">
                          Primary Model
                          {aiCatItem && aiCatItem.models.length > 0 ? (
                            <select
                              value={editModel}
                              onChange={(e) => setEditModel(e.target.value)}
                              className="mt-1 w-full rounded border border-[#DDD7C8] bg-[#FCFBF7] px-2.5 py-1.5 text-xs"
                            >
                              {aiCatItem.models.map((m) => (
                                <option key={m} value={m}>{m}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              value={editModel}
                              onChange={(e) => setEditModel(e.target.value)}
                              className="mt-1 w-full rounded border border-[#DDD7C8] bg-[#FCFBF7] px-2.5 py-1.5 text-xs"
                            />
                          )}
                        </label>
                        <label className="text-[11px] font-medium text-[#536360]">
                          Screening Model (Low-cost)
                          <input
                            value={editScreeningModel}
                            onChange={(e) => setEditScreeningModel(e.target.value)}
                            className="mt-1 w-full rounded border border-[#DDD7C8] bg-[#FCFBF7] px-2.5 py-1.5 text-xs"
                          />
                        </label>
                      </>
                    )}

                    <label className="text-[11px] font-medium text-[#536360]">
                      Base URL
                      <input
                        value={editBaseUrl}
                        onChange={(e) => setEditBaseUrl(e.target.value)}
                        className="mt-1 w-full rounded border border-[#DDD7C8] bg-[#FCFBF7] px-2.5 py-1.5 text-xs"
                      />
                    </label>

                    {p.provider_type === "google_cse" && (
                      <label className="text-[11px] font-medium text-[#536360]">
                        Search Engine ID (cx)
                        <input
                          value={editCx}
                          onChange={(e) => setEditCx(e.target.value)}
                          className="mt-1 w-full rounded border border-[#DDD7C8] bg-[#FCFBF7] px-2.5 py-1.5 text-xs"
                        />
                      </label>
                    )}

                    <label className="text-[11px] font-medium text-[#536360]">
                      Monthly Request Limit
                      <input
                        type="number"
                        min={0}
                        value={editReqLimit}
                        onChange={(e) => setEditReqLimit(Number(e.target.value))}
                        className="mt-1 w-full rounded border border-[#DDD7C8] bg-[#FCFBF7] px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="text-[11px] font-medium text-[#536360]">
                      Monthly Budget Cap (USD)
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        value={editBudgetUsd}
                        onChange={(e) => setEditBudgetUsd(Number(e.target.value))}
                        className="mt-1 w-full rounded border border-[#DDD7C8] bg-[#FCFBF7] px-2.5 py-1.5 text-xs"
                      />
                    </label>

                    <div className="flex items-end justify-end gap-2 sm:col-span-2 lg:col-span-3">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded border border-[#DDD7C8] px-3 py-1.5 text-xs"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => saveEdit(p)}
                        className="rounded bg-[#E87543] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {savingEdit ? "Saving..." : "Save Provider Changes"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Universal AI & Search Providers */}
      <div className="surface-card space-y-6 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE4D6] pb-3">
          <div className="flex items-center gap-2">
            <Cpu size={17} className="text-[#E87543]" />
            <div>
              <h2 className="text-sm font-semibold text-[#092B2B]">
                Universal AI &amp; Search Provider Routing (Primary + Automatic Fallbacks)
              </h2>
              <p className="text-xs text-[#536360]">
                Switch providers cleanly or configure primary &rarr; fallback chains for rate limits and outages. All keys encrypted server-side.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openAddForm("ai")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#092B2B] px-3 py-1.5 text-xs font-semibold text-[#F4F0E5]"
            >
              <Plus size={13} /> Add AI Provider
            </button>
            <button
              type="button"
              onClick={() => openAddForm("search")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E87543] px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Plus size={13} /> Add Search Provider
            </button>
          </div>
        </div>

        {addingCategory && (
          <div
            className="rounded-xl border border-[#E87543]/40 bg-[#FCFBF7] p-4 text-xs"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="font-semibold text-[#092B2B]">
                Add {addingCategory === "ai" ? "AI Intelligence" : "Web Search"} Provider
              </span>
              <button
                type="button"
                onClick={() => setAddingCategory(null)}
                className="text-xs text-[#536360] hover:text-[#172424]"
              >
                Close
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="font-medium text-[#536360]">
                Provider Engine
                <select
                  value={newType}
                  onChange={(e) => handleNewTypeChange(e.target.value as AiProviderType | SearchProviderType)}
                  className="mt-1 w-full rounded border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
                >
                  {(addingCategory === "ai" ? AI_PROVIDER_CATALOG : SEARCH_PROVIDER_CATALOG).map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
              </label>

              <label className="font-medium text-[#536360]">
                Display Label *
                <input
                  required
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  className="mt-1 w-full rounded border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
                />
              </label>

              <label className="font-medium text-[#536360]">
                Priority Role
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as ProviderPriorityRole)}
                  className="mt-1 w-full rounded border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
                >
                  <option value="primary">Primary</option>
                  <option value="fallback">Fallback</option>
                  <option value="secondary">Secondary Fallback</option>
                </select>
              </label>

              <label className="font-medium text-[#536360]">
                API Key
                <input
                  type="password"
                  autoComplete="off"
                  value={newApiKey}
                  onChange={(e) => setNewApiKey(e.target.value)}
                  placeholder="Encrypted server-side on save..."
                  className="mt-1 w-full rounded border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
                />
              </label>

              {addingCategory === "ai" && (
                <>
                  <label className="font-medium text-[#536360]">
                    Deep Analysis Model
                    <input
                      value={newModel}
                      onChange={(e) => setNewModel(e.target.value)}
                      className="mt-1 w-full rounded border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
                    />
                  </label>
                  <label className="font-medium text-[#536360]">
                    Cheap Screening Model
                    <input
                      value={newScreeningModel}
                      onChange={(e) => setNewScreeningModel(e.target.value)}
                      className="mt-1 w-full rounded border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
                    />
                  </label>
                </>
              )}

              <label className="font-medium text-[#536360]">
                Base URL / Endpoint
                <input
                  value={newBaseUrl}
                  onChange={(e) => setNewBaseUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full rounded border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
                />
              </label>

              {newType === "google_cse" && (
                <label className="font-medium text-[#536360]">
                  Search Engine ID (cx) *
                  <input
                    required
                    value={newCx}
                    onChange={(e) => setNewCx(e.target.value)}
                    placeholder="Programmable Search Engine cx..."
                    className="mt-1 w-full rounded border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
                  />
                </label>
              )}

              <label className="font-medium text-[#536360]">
                Monthly Request Limit
                <input
                  type="number"
                  min={0}
                  value={newReqLimit}
                  onChange={(e) => setNewReqLimit(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
                />
              </label>

              <label className="font-medium text-[#536360]">
                Monthly Budget Cap (USD)
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={newBudgetUsd}
                  onChange={(e) => setNewBudgetUsd(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-[#DDD7C8] bg-white px-2.5 py-2 text-xs"
                />
              </label>
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                disabled={savingNew}
                onClick={submitCreateProvider}
                className="rounded-lg bg-[#E87543] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {savingNew ? "Encrypting & Saving..." : "Save Provider"}
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="text-xs text-[#536360]">Loading configured providers...</div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#536360]">
                <Cpu size={13} /> AI Providers ({aiProviders.length})
              </h3>
              {renderProviderList("ai", aiProviders)}
            </div>
            <div>
              <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#536360]">
                <Globe size={13} /> Search Providers ({searchProviders.length})
              </h3>
              {renderProviderList("search", searchProviders)}
            </div>
          </div>
        )}
      </div>

      {/* API Cost Control & Monthly Usage Telemetry */}
      <div className="surface-card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE4D6] pb-3">
          <div>
            <h2 className="text-sm font-semibold text-[#092B2B]">
              API Cost Control, Caching &amp; Monthly Spend Tracking
            </h2>
            <p className="text-xs text-[#536360]">
              Minimize API bills with domain research caching, low-cost candidate screening, and hard monthly budget caps.
            </p>
          </div>
          {usage && (
            <div className="font-mono text-xs text-[#092B2B]">
              Month-to-date: <strong>{usage.totalRequests}</strong> calls ·{" "}
              <strong>${usage.totalCostUsd.toFixed(4)}</strong> est. USD
            </div>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-4">
          <label className="text-xs font-medium text-[#536360]">
            Research Cache Window (Days)
            <input
              type="number"
              min={0}
              max={90}
              value={cacheDays}
              onChange={(e) => setCacheDays(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
            />
          </label>
          <label className="text-xs font-medium text-[#536360]">
            Monthly AI Budget Limit (USD)
            <input
              type="number"
              min={0}
              step={1}
              value={monthlyBudget}
              onChange={(e) => setMonthlyBudget(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
            />
          </label>
          <label className="flex items-center gap-2 pt-5 text-xs text-[#172424]">
            <input
              type="checkbox"
              checked={cheapScreening}
              onChange={(e) => setCheapScreening(e.target.checked)}
              className="h-4 w-4 accent-[#E87543]"
            />
            Screen candidates with cheap model first
          </label>
          <div className="flex items-end justify-end">
            <button
              type="button"
              disabled={savingCost}
              onClick={saveCostControls}
              className="rounded-lg bg-[#092B2B] px-4 py-2 text-xs font-semibold text-[#F4F0E5] disabled:opacity-50"
            >
              {savingCost ? "Saving..." : "Save Cost Controls"}
            </button>
          </div>
        </div>

        {usage && usage.byProvider.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-[#EAE4D6]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#EAE4D6] bg-[#F7F4EC] text-[#536360]">
                <tr>
                  <th className="px-4 py-2">Provider</th>
                  <th className="px-4 py-2">Category</th>
                  <th className="px-4 py-2 text-right">Requests</th>
                  <th className="px-4 py-2 text-right">Success</th>
                  <th className="px-4 py-2 text-right">Errors/429</th>
                  <th className="px-4 py-2 text-right">Cache Hits</th>
                  <th className="px-4 py-2 text-right">Tokens (In/Out)</th>
                  <th className="px-4 py-2 text-right">Est. USD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE4D6] bg-white">
                {usage.byProvider.map((u, idx) => (
                  <tr key={`${u.provider_type}-${idx}`}>
                    <td className="px-4 py-2 font-mono font-medium text-[#092B2B]">{u.provider_type}</td>
                    <td className="px-4 py-2 uppercase text-[#536360]">{u.category}</td>
                    <td className="px-4 py-2 text-right font-mono">{u.requests_this_month}</td>
                    <td className="px-4 py-2 text-right font-mono text-emerald-700">{u.successful_requests}</td>
                    <td className="px-4 py-2 text-right font-mono text-red-700">{u.failed_requests}</td>
                    <td className="px-4 py-2 text-right font-mono text-sky-700">{u.cached_hits}</td>
                    <td className="px-4 py-2 text-right font-mono">
                      {u.prompt_tokens.toLocaleString()} / {u.completion_tokens.toLocaleString()}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-semibold">
                      ${u.estimated_cost_usd.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
