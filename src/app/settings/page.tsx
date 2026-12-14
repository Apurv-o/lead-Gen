"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Database, Eye, EyeOff, KeyRound, Mail, RefreshCw, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { UniversalProvidersPanel } from "@/components/settings/UniversalProvidersPanel";
import { CardGridSkeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/ToastProvider";
import { DEFAULT_GEMINI_MODEL, GEMINI_MODELS, TARGET_COUNTRIES, TARGET_INDUSTRIES } from "@/lib/constants";
import type { EmailProviderType, UserSettingsPublic } from "@/lib/types";

export default function SettingsPage() {
  const { pushToast } = useToast();
  const [settings, setSettings] = useState<UserSettingsPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Secret write-only inputs (never pre-populated from server!)
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [tavilyApiKey, setTavilyApiKey] = useState("");
  const [emailApiKey, setEmailApiKey] = useState("");
  const [showGeminiDraft, setShowGeminiDraft] = useState(false);
  const [showTavilyDraft, setShowTavilyDraft] = useState(false);
  const [showEmailDraft, setShowEmailDraft] = useState(false);
  const [savingSecret, setSavingSecret] = useState<"gemini" | "tavily" | "email" | null>(null);
  const [testFeedback, setTestFeedback] = useState<
    Record<string, { ok: boolean; detail: string }>
  >({});
  const [providerRefresh, setProviderRefresh] = useState(0);

  // Form fields
  const [geminiModel, setGeminiModel] = useState(DEFAULT_GEMINI_MODEL);
  const [savingModel, setSavingModel] = useState(false);
  const [emailProvider, setEmailProvider] = useState<EmailProviderType>("none");
  const [senderName, setSenderName] = useState("AURVON TECH");
  const [senderEmail, setSenderEmail] = useState("");
  const [senderDomain, setSenderDomain] = useState("aurvontech.online");
  const [dailyLimit, setDailyLimit] = useState(25);
  const [intervalsText, setIntervalsText] = useState("1, 4, 8, 14");
  const [defaultCountries, setDefaultCountries] = useState<string[]>([]);
  const [defaultIndustries, setDefaultIndustries] = useState<string[]>([]);
  const [spfVerified, setSpfVerified] = useState(false);
  const [dkimVerified, setDkimVerified] = useState(false);
  const [dmarcVerified, setDmarcVerified] = useState(false);
  const [requireApproval, setRequireApproval] = useState(true);
  const [lawfulBasis, setLawfulBasis] = useState("");
  const [physicalAddress, setPhysicalAddress] = useState("");

  const [testingService, setTestingService] = useState<string | null>(null);
  const [dnsResult, setDnsResult] = useState<{
    domain: string;
    spfFound: boolean;
    spfRecord: string | null;
    dmarcFound: boolean;
    dmarcRecord: string | null;
    dkimNote: string;
  } | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/settings");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load settings.");
      const s = data.settings as UserSettingsPublic;
      setSettings(s);
      setGeminiModel(s.gemini_model);
      setEmailProvider(s.email_provider);
      setSenderName(s.sender_name);
      setSenderEmail(s.sender_email);
      setSenderDomain(s.sender_domain);
      setDailyLimit(s.daily_sending_limit);
      setIntervalsText(s.follow_up_intervals_json.join(", "));
      setDefaultCountries(s.default_countries);
      setDefaultIndustries(s.default_industries);
      setSpfVerified(s.spf_verified);
      setDkimVerified(s.dkim_verified);
      setDmarcVerified(s.dmarc_verified);
      setRequireApproval(s.require_human_approval);
      setLawfulBasis(s.compliance_lawful_basis);
      setPhysicalAddress(s.physical_address);
    } catch (err) {
      pushToast({
        title: "Error loading settings",
        description: err instanceof Error ? err.message : "Failed to load.",
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  async function saveAll(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const intervals = intervalsText
        .split(",")
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isFinite(n) && n >= 1);

      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gemini_model: geminiModel,
          email_provider: emailProvider,
          sender_name: senderName,
          sender_email: senderEmail,
          sender_domain: senderDomain,
          daily_sending_limit: dailyLimit,
          follow_up_intervals_json: intervals.length ? intervals : [1, 4, 8, 14],
          default_countries: defaultCountries,
          default_industries: defaultIndustries,
          spf_verified: spfVerified,
          dkim_verified: dkimVerified,
          dmarc_verified: dmarcVerified,
          require_human_approval: requireApproval,
          compliance_lawful_basis: lawfulBasis,
          physical_address: physicalAddress,
          ...(geminiApiKey.trim() ? { gemini_api_key: geminiApiKey.trim() } : {}),
          ...(tavilyApiKey.trim() ? { tavily_api_key: tavilyApiKey.trim() } : {}),
          ...(emailApiKey.trim() ? { email_api_key: emailApiKey.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save settings.");
      setSettings(data.settings);
      // Clear secret inputs immediately so plaintext never remains in browser state
      setGeminiApiKey("");
      setTavilyApiKey("");
      setEmailApiKey("");
      setShowGeminiDraft(false);
      setShowTavilyDraft(false);
      setShowEmailDraft(false);
      window.dispatchEvent(new Event("aurvon:settings-updated"));
      setProviderRefresh((n) => n + 1);
      pushToast({
        title: "Settings saved securely",
        description: "API secrets are encrypted server-side and never displayed in plaintext.",
        variant: "success",
      });
    } catch (err) {
      pushToast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Could not save settings.",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  async function saveSingleSecret(kind: "gemini" | "tavily" | "email"): Promise<boolean> {
    const raw =
      kind === "gemini" ? geminiApiKey : kind === "tavily" ? tavilyApiKey : emailApiKey;
    const trimmed = raw.trim();
    if (!trimmed) {
      pushToast({
        title: "Enter an API key first",
        description: `Paste a valid ${kind.toUpperCase()} credential before saving.`,
        variant: "error",
      });
      return false;
    }

    setSavingSecret(kind);
    try {
      const payload =
        kind === "gemini"
          ? { gemini_api_key: trimmed, gemini_model: geminiModel }
          : kind === "tavily"
            ? { tavily_api_key: trimmed }
            : { email_api_key: trimmed, email_provider: emailProvider };

      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to save ${kind} credential.`);

      setSettings(data.settings);
      if (kind === "gemini") {
        setGeminiApiKey("");
        setShowGeminiDraft(false);
      } else if (kind === "tavily") {
        setTavilyApiKey("");
        setShowTavilyDraft(false);
      } else {
        setEmailApiKey("");
        setShowEmailDraft(false);
      }
      setTestFeedback((prev) => {
        const next = { ...prev };
        delete next[kind];
        return next;
      });
      window.dispatchEvent(new Event("aurvon:settings-updated"));
      setProviderRefresh((n) => n + 1);
      pushToast({
        title: `${kind.toUpperCase()} key saved`,
        description: "Encrypted and persisted on server. Plaintext cleared from browser.",
        variant: "success",
      });
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Failed to save ${kind} key.`;
      setTestFeedback((prev) => ({ ...prev, [kind]: { ok: false, detail: msg } }));
      pushToast({ title: "Save failed", description: msg, variant: "error" });
      return false;
    } finally {
      setSavingSecret(null);
    }
  }

  async function clearSecret(field: "clear_gemini_api_key" | "clear_tavily_api_key" | "clear_email_api_key") {
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: true }),
    });
    if (res.ok) {
      const data = await res.json();
      setSettings(data.settings);
      const kind = field.includes("gemini") ? "gemini" : field.includes("tavily") ? "tavily" : "email";
      setTestFeedback((prev) => {
        const next = { ...prev };
        delete next[kind];
        return next;
      });
      window.dispatchEvent(new Event("aurvon:settings-updated"));
      setProviderRefresh((n) => n + 1);
      pushToast({ title: "Saved key cleared", variant: "info" });
    }
  }

  async function saveGeminiModel(nextModel: string): Promise<boolean> {
    setSavingModel(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gemini_model: nextModel }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save Gemini model.");
      setSettings(data.settings);
      setGeminiModel(data.settings.gemini_model);
      setTestFeedback((prev) => {
        const next = { ...prev };
        delete next.gemini;
        return next;
      });
      pushToast({
        title: "Gemini model updated",
        description: `Active model saved as ${data.settings.gemini_model}.`,
        variant: "success",
      });
      return true;
    } catch (err) {
      pushToast({
        title: "Model update failed",
        description: err instanceof Error ? err.message : "Could not save model.",
        variant: "error",
      });
      return false;
    } finally {
      setSavingModel(false);
    }
  }

  async function testConnection(service: "gemini" | "tavily" | "supabase" | "email") {
    // If the user typed a new unsaved key into the field and clicked Test directly,
    // persist it server-side first so the test verifies the actual stored credential.
    if (service === "tavily" && tavilyApiKey.trim()) {
      const saved = await saveSingleSecret("tavily");
      if (!saved) return;
    } else if (service === "gemini" && geminiApiKey.trim()) {
      const saved = await saveSingleSecret("gemini");
      if (!saved) return;
    } else if (service === "email" && emailApiKey.trim()) {
      const saved = await saveSingleSecret("email");
      if (!saved) return;
    }

    if (service === "gemini" && settings && geminiModel !== settings.gemini_model) {
      const savedModel = await saveGeminiModel(geminiModel);
      if (!savedModel) return;
    }

    setTestingService(service);
    try {
      const res = await fetch("/api/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          service === "gemini" ? { service, model: geminiModel } : { service }
        ),
      });
      const data = await res.json();
      const result = {
        ok: Boolean(data.ok),
        detail: String(data.detail || data.error || "Connection check failed."),
      };
      setTestFeedback((prev) => ({ ...prev, [service]: result }));
      pushToast({
        title: result.ok ? `${service.toUpperCase()} verified` : `${service.toUpperCase()} not ready`,
        description: result.detail,
        variant: result.ok ? "success" : "error",
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Network error while testing service.";
      setTestFeedback((prev) => ({ ...prev, [service]: { ok: false, detail } }));
      pushToast({ title: `${service.toUpperCase()} error`, description: detail, variant: "error" });
    } finally {
      setTestingService(null);
    }
  }

  async function runDnsCheck() {
    setTestingService("dns");
    try {
      const res = await fetch("/api/settings/dns-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: senderDomain }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "DNS lookup failed.");
      setDnsResult(data.result);
      if (data.result.spfFound) setSpfVerified(true);
      if (data.result.dmarcFound) setDmarcVerified(true);
      pushToast({
        title: `DNS checked for ${data.result.domain}`,
        description: `SPF: ${data.result.spfFound ? "Found" : "Missing"} · DMARC: ${data.result.dmarcFound ? "Found" : "Missing"}`,
        variant: data.result.spfFound && data.result.dmarcFound ? "success" : "info",
      });
    } catch (err) {
      pushToast({
        title: "DNS check error",
        description: err instanceof Error ? err.message : "Lookup failed.",
        variant: "error",
      });
    } finally {
      setTestingService(null);
    }
  }

  function toggleList(list: string[], setter: (v: string[]) => void, item: string) {
    setter(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  }

  return (
    <AppShell
      title="Settings & Integrations"
      subtitle="Manage API credentials, Supabase status, AI models, sender authentication, and compliance safeguards."
    >
      {loading || !settings ? (
        <CardGridSkeleton count={4} />
      ) : (
        <form onSubmit={saveAll} className="space-y-6">
          {/* 1. API Keys & Database Status */}
          <div className="surface-card space-y-5 p-6">
            <div className="flex items-center justify-between border-b border-[#EAE4D6] pb-3">
              <div className="flex items-center gap-2">
                <KeyRound size={17} className="text-[#E87543]" />
                <h2 className="text-sm font-semibold text-[#092B2B]">
                  API Keys &amp; Service Connections
                </h2>
              </div>
              <span className="font-mono text-[11px] text-[#536360]">
                Secrets are encrypted server-side &amp; never displayed in plaintext
              </span>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              {/* Gemini */}
              <div className="rounded-xl border border-[#EAE4D6] bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#092B2B]">Google Gemini API Key</span>
                  <span
                    className={`font-mono text-[11px] ${
                      settings.secrets.gemini.decryptionError
                        ? "text-red-700"
                        : settings.secrets.gemini.configured
                          ? "text-emerald-700"
                          : "text-amber-700"
                    }`}
                  >
                    {settings.secrets.gemini.decryptionError
                      ? "Decryption error — re-save key"
                      : settings.secrets.gemini.configured
                        ? `Configured (${settings.secrets.gemini.source}: ${settings.secrets.gemini.maskedHint})`
                        : "Not configured"}
                  </span>
                </div>
                <div className="relative mt-2">
                  <input
                    type="text"
                    name="aurvon_gemini_key_draft"
                    autoComplete="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-bwignore="true"
                    value={geminiApiKey}
                    onChange={(e) => setGeminiApiKey(e.target.value)}
                    placeholder={
                      settings.secrets.gemini.configured
                        ? `Saved (${settings.secrets.gemini.maskedHint}) — paste new key only to replace`
                        : "Paste GEMINI_API_KEY and click Save Key..."
                    }
                    className={`w-full rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] py-2 pl-3 pr-9 text-xs ${
                      !showGeminiDraft && geminiApiKey.length > 0 ? "secret-mask" : ""
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowGeminiDraft((v) => !v)}
                    aria-label={showGeminiDraft ? "Hide unsaved Gemini key" : "Show unsaved Gemini key"}
                    className="absolute right-2.5 top-2 text-[#536360] hover:text-[#092B2B]"
                  >
                    {showGeminiDraft ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                {geminiApiKey.trim().length > 0 && (
                  <p className="mt-1.5 text-[11px] font-medium text-amber-700">
                    Unsaved input — click Save Key (or Test Gemini) to store it encrypted on server.
                  </p>
                )}
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-col gap-1">
                    <select
                      value={geminiModel}
                      disabled={savingModel}
                      onChange={(e) => {
                        const next = e.target.value;
                        setGeminiModel(next);
                        saveGeminiModel(next);
                      }}
                      className="rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-2.5 py-1.5 text-xs disabled:opacity-60"
                    >
                      {!GEMINI_MODELS.includes(geminiModel as (typeof GEMINI_MODELS)[number]) && (
                        <option value={geminiModel}>{geminiModel}</option>
                      )}
                      {GEMINI_MODELS.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                    <span className="font-mono text-[10px] text-[#536360]">
                      Saved model: {settings.gemini_model}
                      {savingModel ? " (saving...)" : ""}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {geminiApiKey.trim().length > 0 && (
                      <button
                        type="button"
                        disabled={savingSecret === "gemini"}
                        onClick={() => saveSingleSecret("gemini")}
                        className="rounded bg-[#E87543] px-3 py-1 text-xs font-semibold text-white hover:bg-[#D56332] disabled:opacity-50"
                      >
                        {savingSecret === "gemini" ? "Saving..." : "Save Key"}
                      </button>
                    )}
                    {settings.secrets.gemini.source === "settings" && (
                      <button
                        type="button"
                        onClick={() => clearSecret("clear_gemini_api_key")}
                        className="rounded border border-[#DDD7C8] px-2.5 py-1 text-xs text-[#536360]"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={testingService === "gemini" || savingSecret === "gemini"}
                      onClick={() => testConnection("gemini")}
                      className="rounded bg-[#092B2B] px-3 py-1 text-xs font-medium text-[#F4F0E5] disabled:opacity-50"
                    >
                      {testingService === "gemini" ? "Testing..." : "Test Gemini"}
                    </button>
                  </div>
                </div>
                {testFeedback.gemini && (
                  <div
                    className={`mt-2.5 flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                      testFeedback.gemini.ok
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                        : "border-red-200 bg-red-50 text-red-900"
                    }`}
                  >
                    {testFeedback.gemini.ok ? (
                      <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
                    ) : (
                      <AlertCircle size={14} className="mt-0.5 shrink-0" />
                    )}
                    <span>{testFeedback.gemini.detail}</span>
                  </div>
                )}
              </div>

              {/* Tavily */}
              <div className="rounded-xl border border-[#EAE4D6] bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#092B2B]">Tavily Search API Key</span>
                  <span
                    className={`font-mono text-[11px] ${
                      settings.secrets.tavily.decryptionError
                        ? "text-red-700"
                        : settings.secrets.tavily.configured
                          ? "text-emerald-700"
                          : "text-amber-700"
                    }`}
                  >
                    {settings.secrets.tavily.decryptionError
                      ? "Decryption error — re-save key"
                      : settings.secrets.tavily.configured
                        ? `Configured (${settings.secrets.tavily.source}: ${settings.secrets.tavily.maskedHint})`
                        : "Not configured"}
                  </span>
                </div>
                <div className="relative mt-2">
                  <input
                    type="text"
                    name="aurvon_tavily_key_draft"
                    autoComplete="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-bwignore="true"
                    value={tavilyApiKey}
                    onChange={(e) => setTavilyApiKey(e.target.value)}
                    placeholder={
                      settings.secrets.tavily.configured
                        ? `Saved (${settings.secrets.tavily.maskedHint}) — paste new key only to replace`
                        : "Paste TAVILY_API_KEY (tvly-...) and click Save Key..."
                    }
                    className={`w-full rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] py-2 pl-3 pr-9 text-xs ${
                      !showTavilyDraft && tavilyApiKey.length > 0 ? "secret-mask" : ""
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowTavilyDraft((v) => !v)}
                    aria-label={showTavilyDraft ? "Hide unsaved Tavily key" : "Show unsaved Tavily key"}
                    className="absolute right-2.5 top-2 text-[#536360] hover:text-[#092B2B]"
                  >
                    {showTavilyDraft ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                {tavilyApiKey.trim().length > 0 && (
                  <p className="mt-1.5 text-[11px] font-medium text-amber-700">
                    Unsaved input — click Save Key (or Test Tavily) to store it encrypted on server.
                  </p>
                )}
                <div className="mt-2.5 flex flex-wrap justify-end gap-1.5">
                  {tavilyApiKey.trim().length > 0 && (
                    <button
                      type="button"
                      disabled={savingSecret === "tavily"}
                      onClick={() => saveSingleSecret("tavily")}
                      className="rounded bg-[#E87543] px-3 py-1 text-xs font-semibold text-white hover:bg-[#D56332] disabled:opacity-50"
                    >
                      {savingSecret === "tavily" ? "Saving..." : "Save Key"}
                    </button>
                  )}
                  {settings.secrets.tavily.source === "settings" && (
                    <button
                      type="button"
                      onClick={() => clearSecret("clear_tavily_api_key")}
                      className="rounded border border-[#DDD7C8] px-2.5 py-1 text-xs text-[#536360]"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={testingService === "tavily" || savingSecret === "tavily"}
                    onClick={() => testConnection("tavily")}
                    className="rounded bg-[#092B2B] px-3 py-1 text-xs font-medium text-[#F4F0E5] disabled:opacity-50"
                  >
                    {testingService === "tavily" ? "Testing..." : "Test Tavily"}
                  </button>
                </div>
                {testFeedback.tavily && (
                  <div
                    className={`mt-2.5 flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                      testFeedback.tavily.ok
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                        : "border-red-200 bg-red-50 text-red-900"
                    }`}
                  >
                    {testFeedback.tavily.ok ? (
                      <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
                    ) : (
                      <AlertCircle size={14} className="mt-0.5 shrink-0" />
                    )}
                    <span>{testFeedback.tavily.detail}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Supabase & Auth Status */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#EAE4D6] bg-white p-4">
              <div className="flex items-start gap-3">
                <Database size={18} className="mt-0.5 text-[#092B2B]" />
                <div className="text-xs">
                  <div className="font-semibold text-[#092B2B]">
                    Database Backend:{" "}
                    <span className="font-mono">
                      {settings.secrets.database_mode === "supabase"
                        ? "Supabase PostgreSQL (Production)"
                        : "Local SQLite Development Fallback"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[#536360]">
                    Configure <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
                    <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> in environment variables for Supabase persistence.
                    Auth Mode: <span className="font-mono">{settings.secrets.auth_mode}</span>.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={testingService === "supabase"}
                onClick={() => testConnection("supabase")}
                className="rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] px-3 py-1.5 text-xs font-medium text-[#092B2B] hover:bg-[#F4F0E5]"
              >
                {testingService === "supabase" ? "Checking..." : "Test Supabase"}
              </button>
            </div>
          </div>

          <UniversalProvidersPanel
            settings={settings}
            refreshToken={providerRefresh}
            onSettingsUpdated={loadSettings}
          />

          {/* 2. Email Provider & Sender Identity */}
          <div className="surface-card space-y-5 p-6">
            <div className="flex items-center justify-between border-b border-[#EAE4D6] pb-3">
              <div className="flex items-center gap-2">
                <Mail size={17} className="text-[#E87543]" />
                <h2 className="text-sm font-semibold text-[#092B2B]">
                  Email Provider, Sender Identity &amp; Limits
                </h2>
              </div>
              <button
                type="button"
                disabled={testingService === "email"}
                onClick={() => testConnection("email")}
                className="rounded-lg bg-[#092B2B] px-3 py-1.5 text-xs font-medium text-[#F4F0E5]"
              >
                {testingService === "email" ? "Verifying..." : "Verify Email Provider"}
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs font-medium text-[#536360]">
                Email Provider
                <select
                  value={emailProvider}
                  onChange={(e) => setEmailProvider(e.target.value as EmailProviderType)}
                  className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
                >
                  <option value="none">Disabled (Drafts Only)</option>
                  <option value="gmail">Gmail API (OAuth2)</option>
                  <option value="resend">Resend API</option>
                  <option value="smtp">Custom SMTP</option>
                </select>
              </label>

              <label className="text-xs font-medium text-[#536360]">
                Sender Display Name
                <input
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
                />
              </label>

              <label className="text-xs font-medium text-[#536360]">
                Sender Email Address
                <input
                  type="email"
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                  placeholder="outreach@aurvontech.online"
                  className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
                />
              </label>

              <label className="text-xs font-medium text-[#536360]">
                Sender Domain
                <input
                  value={senderDomain}
                  onChange={(e) => setSenderDomain(e.target.value)}
                  placeholder="aurvontech.online"
                  className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
                />
              </label>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <div className="text-xs font-medium text-[#536360]">
                Provider Secret / Credential JSON
                <div className="relative mt-1">
                  <input
                    type="text"
                    name="aurvon_email_key_draft"
                    autoComplete="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-bwignore="true"
                    value={emailApiKey}
                    onChange={(e) => setEmailApiKey(e.target.value)}
                    placeholder={
                      settings.secrets.email_provider_key.configured
                        ? `Saved (${settings.secrets.email_provider_key.maskedHint}) — paste new key to replace`
                        : "API key, Gmail OAuth JSON, or SMTP JSON..."
                    }
                    className={`w-full rounded-lg border border-[#DDD7C8] bg-white py-2 pl-3 pr-9 text-xs ${
                      !showEmailDraft && emailApiKey.length > 0 ? "secret-mask" : ""
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmailDraft((v) => !v)}
                    aria-label={showEmailDraft ? "Hide unsaved email credential" : "Show unsaved email credential"}
                    className="absolute right-2.5 top-2 text-[#536360] hover:text-[#092B2B]"
                  >
                    {showEmailDraft ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <label className="text-xs font-medium text-[#536360]">
                Daily Sending Limit (1–500)
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={dailyLimit}
                  onChange={(e) => setDailyLimit(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
                />
              </label>

              <label className="text-xs font-medium text-[#536360]">
                Follow-up Intervals (Days)
                <input
                  value={intervalsText}
                  onChange={(e) => setIntervalsText(e.target.value)}
                  placeholder="1, 4, 8, 14"
                  className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
                />
              </label>
            </div>
          </div>

          {/* 3. Compliance & DNS Authentication */}
          <div className="surface-card space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE4D6] pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck size={17} className="text-[#E87543]" />
                <h2 className="text-sm font-semibold text-[#092B2B]">
                  Compliance Safeguards &amp; Sender Authentication (SPF / DKIM / DMARC)
                </h2>
              </div>
              <button
                type="button"
                disabled={testingService === "dns"}
                onClick={runDnsCheck}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD7C8] bg-white px-3 py-1.5 text-xs font-medium text-[#092B2B] hover:bg-[#F4F0E5]"
              >
                <RefreshCw size={13} className={testingService === "dns" ? "animate-spin" : ""} />
                Inspect Domain DNS Records
              </button>
            </div>

            {dnsResult && (
              <div className="rounded-lg border border-[#DDD7C8] bg-white p-3.5 text-xs">
                <div className="font-semibold text-[#092B2B]">DNS Results for {dnsResult.domain}</div>
                <div className="mt-1.5 space-y-1 text-[#536360]">
                  <div>
                    SPF: {dnsResult.spfFound ? <span className="font-mono text-emerald-700">{dnsResult.spfRecord}</span> : "No v=spf1 TXT record found"}
                  </div>
                  <div>
                    DMARC: {dnsResult.dmarcFound ? <span className="font-mono text-emerald-700">{dnsResult.dmarcRecord}</span> : "No _dmarc TXT record found"}
                  </div>
                  <div className="text-[11px]">{dnsResult.dkimNote}</div>
                </div>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-xs font-medium text-[#536360]">
                Lawful Basis / B2B Outreach Policy
                <input
                  value={lawfulBasis}
                  onChange={(e) => setLawfulBasis(e.target.value)}
                  placeholder="e.g. Documented B2B Legitimate Interest Assessment (GDPR/PECR) & CAN-SPAM compliance"
                  className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
                />
              </label>

              <label className="text-xs font-medium text-[#536360]">
                Physical Postal Mailing Address (Required for Commercial Email Footers)
                <input
                  value={physicalAddress}
                  onChange={(e) => setPhysicalAddress(e.target.value)}
                  placeholder="e.g. AURVON TECH, Suite 400, Austin, TX"
                  className="mt-1 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2 text-xs"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-5 text-xs text-[#172424]">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={spfVerified}
                  onChange={(e) => setSpfVerified(e.target.checked)}
                  className="accent-[#E87543]"
                />
                SPF record verified
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={dkimVerified}
                  onChange={(e) => setDkimVerified(e.target.checked)}
                  className="accent-[#E87543]"
                />
                DKIM signing verified
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={dmarcVerified}
                  onChange={(e) => setDmarcVerified(e.target.checked)}
                  className="accent-[#E87543]"
                />
                DMARC policy verified
              </label>
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={requireApproval}
                  onChange={(e) => setRequireApproval(e.target.checked)}
                  className="accent-[#E87543]"
                />
                Require human approval before any email is sent
              </label>
            </div>
          </div>

          {/* 4. Default Markets & Industries */}
          <div className="surface-card space-y-4 p-6">
            <h2 className="border-b border-[#EAE4D6] pb-3 text-sm font-semibold text-[#092B2B]">
              Default Target Countries &amp; Industries
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <div className="mb-2 text-xs font-medium text-[#536360]">Default Countries</div>
                <div className="flex flex-wrap gap-1.5">
                  {TARGET_COUNTRIES.map((c) => {
                    const active = defaultCountries.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => toggleList(defaultCountries, setDefaultCountries, c)}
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
                <div className="mb-2 text-xs font-medium text-[#536360]">Default Industries</div>
                <div className="flex flex-wrap gap-1.5">
                  {TARGET_INDUSTRIES.map((i) => {
                    const active = defaultIndustries.includes(i);
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => toggleList(defaultIndustries, setDefaultIndustries, i)}
                        className={`rounded-md border px-2.5 py-1 text-xs ${
                          active
                            ? "border-[#E87543] bg-[#E87543] text-white"
                            : "border-[#DDD7C8] bg-white text-[#172424]"
                        }`}
                      >
                        {i}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-[#E87543] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#D56332] disabled:opacity-50"
            >
              <CheckCircle2 size={16} />
              {saving ? "Saving Settings..." : "Save Configuration"}
            </button>
          </div>
        </form>
      )}
    </AppShell>
  );
}
