"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Lock } from "lucide-react";
import { useToast } from "@/components/ui/ToastProvider";

export default function LoginPage() {
  const router = useRouter();
  const { pushToast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sign in failed.");
      pushToast({ title: "Signed in to Aurvon Lead Engine", variant: "success" });
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#092B2B] p-6">
      <div className="w-full max-w-md rounded-2xl border border-[#234949] bg-[#FCFBF7] p-8 shadow-2xl">
        <div className="font-mono text-xs font-semibold uppercase tracking-[0.26em] text-[#E87543]">
          AURVON TECH
        </div>
        <h1 className="mt-2 text-2xl font-semibold text-[#092B2B]">AURVON LEAD ENGINE</h1>
        <p className="mt-1 text-xs text-[#536360]">
          Sign in to access your B2B sales intelligence workspace.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <label className="block text-xs font-medium text-[#536360]">
            Workspace Email
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ops@aurvontech.online"
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm text-[#172424]"
            />
          </label>
          <label className="block text-xs font-medium text-[#536360]">
            Password
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1.5 w-full rounded-lg border border-[#DDD7C8] bg-white px-3 py-2.5 text-sm text-[#172424]"
            />
          </label>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#E87543] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#D56332] disabled:opacity-50"
          >
            <Lock size={15} /> {busy ? "Signing in..." : "Sign In"}
          </button>
        </form>

        <div className="mt-5 border-t border-[#EAE4D6] pt-4 text-center text-xs text-[#536360]">
          Running in local workspace mode?{" "}
          <Link href="/" className="font-semibold text-[#092B2B] underline">
            Return to dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
