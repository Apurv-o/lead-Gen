"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BarChart3,
  Bot,
  Building2,
  CalendarClock,
  LayoutDashboard,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/discover", label: "Discover Leads", icon: Search },
  { href: "/prospects", label: "All Prospects", icon: Building2 },
  { href: "/research", label: "AI Research", icon: Bot },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone },
  { href: "/outreach", label: "Email Outreach", icon: Mail },
  { href: "/follow-ups", label: "Follow-up Manager", icon: CalendarClock },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

interface EnvHealth {
  database_mode?: "supabase" | "local_sqlite";
  gemini_configured?: boolean;
  tavily_configured?: boolean;
  email_provider?: string;
  auth_mode?: "enforced" | "local_workspace";
}

export function AppShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [env, setEnv] = useState<EnvHealth | null>(null);

  useEffect(() => {
    let active = true;
    const fetchEnv = () => {
      fetch("/api/settings")
        .then(async (r) => {
          if (r.status === 401) {
            router.push("/login");
            return null;
          }
          if (!r.ok) return null;
          return r.json();
        })
        .then((d) => {
          if (!active || !d?.settings?.secrets) return;
          const s = d.settings;
          setEnv({
            database_mode: s.secrets.database_mode,
            gemini_configured: s.secrets.gemini?.configured,
            tavily_configured: s.secrets.tavily?.configured,
            email_provider: s.email_provider,
            auth_mode: s.secrets.auth_mode,
          });
        })
        .catch(() => {});
    };

    fetchEnv();
    window.addEventListener("aurvon:settings-updated", fetchEnv);
    return () => {
      active = false;
      window.removeEventListener("aurvon:settings-updated", fetchEnv);
    };
  }, [router]);

  async function handleSignOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#092B2B] text-[#F4F0E5]">
      <div>
        <div className="border-b border-[#184444] px-5 py-5">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.26em] text-[#E87543]">
                AURVON TECH
              </div>
              <div className="mt-1 text-base font-semibold tracking-tight text-[#F4F0E5]">
                LEAD ENGINE
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="rounded-lg p-1 text-[#A7BDB8] hover:text-white lg:hidden"
              aria-label="Close navigation"
            >
              <X size={18} />
            </button>
          </div>
          <div className="mt-1 text-xs text-[#9BB3AE]">Outbound Sales Intelligence</div>
        </div>

        <nav className="space-y-1 px-3 py-4" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-[#144040] text-[#F4F0E5] ring-1 ring-[#E87543]/50"
                    : "text-[#B2C7C2] hover:bg-[#0E3636] hover:text-[#F4F0E5]"
                }`}
              >
                <Icon
                  size={17}
                  className={active ? "text-[#E87543]" : "text-[#8CA8A2]"}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-[#184444] p-4">
        <div className="rounded-lg border border-[#1E4D4D] bg-[#072323] p-3 text-xs">
          <div className="flex items-center justify-between font-medium text-[#F4F0E5]">
            <span className="flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-[#E87543]" />
              Runtime Status
            </span>
            <span className="font-mono text-[10px] uppercase text-[#9BB3AE]">
              {env?.database_mode === "supabase" ? "Supabase" : "Local SQLite"}
            </span>
          </div>
          <div className="mt-2 space-y-1 text-[11px] text-[#9BB3AE]">
            <div className="flex items-center justify-between">
              <span>Tavily Search</span>
              <span className={env?.tavily_configured ? "text-emerald-300" : "text-amber-300"}>
                {env ? (env.tavily_configured ? "Ready" : "Setup needed") : "..."}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Gemini AI</span>
              <span className={env?.gemini_configured ? "text-emerald-300" : "text-amber-300"}>
                {env ? (env.gemini_configured ? "Ready" : "Setup needed") : "..."}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Outreach Mailer</span>
              <span
                className={
                  env?.email_provider && env.email_provider !== "none"
                    ? "text-emerald-300"
                    : "text-amber-300"
                }
              >
                {env ? (env.email_provider && env.email_provider !== "none" ? env.email_provider : "Disabled") : "..."}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between px-1 text-xs text-[#9BB3AE]">
          <Link href="/login" className="hover:text-[#F4F0E5]">
            {env?.auth_mode === "enforced" ? "Account" : "Workspace Login"}
          </Link>
          {env?.auth_mode === "enforced" && (
            <button
              type="button"
              onClick={handleSignOut}
              className="flex items-center gap-1 text-[#B2C7C2] hover:text-[#E87543]"
            >
              <LogOut size={13} /> Sign out
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F4F0E5] text-[#172424]">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-[#184444] lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile sidebar drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-[#092B2B]/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <aside className="h-full w-64" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-[#DDD7C8] bg-[#F4F0E5]/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-4 lg:px-8">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-lg border border-[#DDD7C8] bg-[#FCFBF7] p-2 text-[#092B2B] lg:hidden"
                aria-label="Open menu"
              >
                <Menu size={18} />
              </button>
              <div>
                <h1 className="text-xl font-semibold tracking-tight text-[#092B2B]">
                  {title}
                </h1>
                {subtitle && <p className="mt-0.5 text-xs text-[#536360]">{subtitle}</p>}
              </div>
            </div>
            {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-5 py-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
