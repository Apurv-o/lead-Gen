import { LEAD_STATUS_LABELS } from "@/lib/constants";
import { scoreToClassification } from "@/lib/format";
import type { LeadStatus } from "@/lib/types";

const STATUS_STYLES: Record<LeadStatus, string> = {
  new: "bg-slate-100 text-slate-700 border-slate-300",
  researching: "bg-sky-50 text-sky-800 border-sky-200",
  qualified: "bg-emerald-50 text-emerald-800 border-emerald-200",
  contacted: "bg-amber-50 text-amber-800 border-amber-200",
  replied: "bg-teal-50 text-teal-900 border-teal-300",
  interested: "bg-[#E87543]/15 text-[#9B3B13] border-[#E87543]/40",
  not_interested: "bg-stone-100 text-stone-600 border-stone-300",
  converted: "bg-[#092B2B] text-[#F4F0E5] border-[#092B2B]",
  disqualified: "bg-zinc-100 text-zinc-500 border-zinc-300",
  do_not_contact: "bg-red-50 text-red-800 border-red-200",
};

export function StatusBadge({ status }: { status: LeadStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${
        STATUS_STYLES[status] || STATUS_STYLES.new
      }`}
    >
      {LEAD_STATUS_LABELS[status] || status}
    </span>
  );
}

export function ScoreBadge({ score }: { score: number }) {
  const label = scoreToClassification(score);
  const style =
    score >= 80
      ? "bg-[#092B2B] text-[#F4F0E5] border-[#092B2B]"
      : score >= 65
        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
        : score >= 40
          ? "bg-amber-50 text-amber-800 border-amber-200"
          : "bg-stone-100 text-stone-600 border-stone-300";

  return (
    <span
      title={`${score}/100 — ${label} (prioritization signal, not proof of purchase intent)`}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-xs font-medium tabular-nums ${style}`}
    >
      <span>{score}</span>
      <span className="opacity-75">· {label}</span>
    </span>
  );
}
