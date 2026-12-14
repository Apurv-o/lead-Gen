import type { AiProviderType } from "../../types";

export interface AiCompletionRequest {
  prompt: string;
  model: string;
  apiKey: string;
  baseUrl?: string;
  temperature?: number;
  maxOutputTokens?: number;
  jsonMode?: boolean;
}

export interface AiCompletionResponse {
  text: string;
  promptTokens: number;
  completionTokens: number;
  provider: AiProviderType;
  model: string;
  latencyMs: number;
}

export interface AiProviderAdapter {
  readonly id: AiProviderType;
  readonly name: string;
  generate(req: AiCompletionRequest): Promise<AiCompletionResponse>;
  testConnection(req: { apiKey: string; model: string; baseUrl?: string }): Promise<{
    ok: boolean;
    model: string;
    detail: string;
    latencyMs: number;
  }>;
}

export class ProviderExecutionError extends Error {
  readonly statusCode: number;
  readonly retryableForFallback: boolean;
  readonly isRateLimit: boolean;

  constructor(
    message: string,
    opts: { statusCode?: number; retryableForFallback?: boolean; isRateLimit?: boolean } = {}
  ) {
    super(message);
    this.name = "ProviderExecutionError";
    this.statusCode = opts.statusCode ?? 500;
    this.retryableForFallback = opts.retryableForFallback ?? true;
    this.isRateLimit = opts.isRateLimit ?? false;
  }
}

export function extractJsonFromText(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip markdown code fences if a provider wraps JSON in ```json ... ```
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("Provider returned non-JSON output.");
  }
}

/**
 * Estimates approximate USD cost per request for budget monitoring & cost control.
 */
export function estimateAiCostUsd(
  provider: AiProviderType,
  model: string,
  promptTokens: number,
  completionTokens: number
): number {
  const m = model.toLowerCase();
  let inPer1M = 0.5;
  let outPer1M = 1.5;

  if (provider === "gemini") {
    if (m.includes("lite")) {
      inPer1M = 0.075;
      outPer1M = 0.3;
    } else if (m.includes("pro")) {
      inPer1M = 1.25;
      outPer1M = 5.0;
    } else {
      inPer1M = 0.15;
      outPer1M = 0.6;
    }
  } else if (provider === "openai") {
    if (m.includes("mini") || m.includes("nano")) {
      inPer1M = 0.15;
      outPer1M = 0.6;
    } else {
      inPer1M = 2.5;
      outPer1M = 10.0;
    }
  } else if (provider === "anthropic") {
    if (m.includes("haiku")) {
      inPer1M = 0.8;
      outPer1M = 4.0;
    } else {
      inPer1M = 3.0;
      outPer1M = 15.0;
    }
  } else if (provider === "deepseek") {
    inPer1M = 0.27;
    outPer1M = 1.1;
  } else if (provider === "groq") {
    inPer1M = 0.08;
    outPer1M = 0.15;
  } else if (provider === "mistral") {
    inPer1M = m.includes("small") ? 0.2 : 2.0;
    outPer1M = m.includes("small") ? 0.6 : 6.0;
  }

  return Number(
    (((promptTokens * inPer1M) + (completionTokens * outPer1M)) / 1_000_000).toFixed(6)
  );
}
