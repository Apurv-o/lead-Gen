import type { ScoreClassification, ScoreTier } from "./types";

export function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname || !parsed.hostname.includes(".")) return null;
    parsed.hash = "";
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

export function normalizeDomain(raw: string): string {
  const normalized = normalizeUrl(raw);
  if (!normalized) {
    return raw.trim().toLowerCase().replace(/^www\./, "").split("/")[0] || "";
  }
  try {
    return new URL(normalized).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function scoreToTier(score: number): ScoreTier {
  if (score >= 90) return "excellent";
  if (score >= 80) return "high_quality";
  if (score >= 60) return "potential";
  return "unqualified";
}

export function scoreToClassification(score: number): ScoreClassification {
  if (score >= 90) return "Excellent";
  if (score >= 80) return "High quality";
  if (score >= 60) return "Potential";
  return "Unqualified";
}
