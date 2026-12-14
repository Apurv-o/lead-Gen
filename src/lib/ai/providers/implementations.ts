import { AI_PROVIDER_CATALOG, normalizeGeminiModel } from "../../constants";
import type { AiProviderType } from "../../types";
import {
  ProviderExecutionError,
  type AiCompletionRequest,
  type AiCompletionResponse,
  type AiProviderAdapter,
} from "./adapter";

function defaultEndpoint(type: AiProviderType, baseUrl?: string): string {
  const cleanBase = (baseUrl || "").trim().replace(/\/$/, "");
  if (cleanBase) return cleanBase;
  const item = AI_PROVIDER_CATALOG.find((p) => p.id === type);
  return (item?.defaultBaseUrl || "").replace(/\/$/, "");
}

function classifyHttpFailure(
  provider: string,
  model: string,
  status: number,
  detail: string
): ProviderExecutionError {
  const isRateLimit = status === 429;
  const msg = `${provider} returned HTTP ${status} for model "${model}": ${detail.slice(0, 220)}`;
  return new ProviderExecutionError(msg, {
    statusCode: status,
    isRateLimit,
    retryableForFallback: true,
  });
}

class GeminiAiAdapter implements AiProviderAdapter {
  readonly id = "gemini" as const;
  readonly name = "Google Gemini";

  async generate(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    const started = Date.now();
    const effectiveModel = normalizeGeminiModel(req.model);
    const base = defaultEndpoint("gemini", req.baseUrl);
    const endpoint = `${base}/v1beta/models/${encodeURIComponent(effectiveModel)}:generateContent?key=${encodeURIComponent(req.apiKey.trim())}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify({
        contents: [{ parts: [{ text: req.prompt }] }],
        generationConfig: {
          temperature: req.temperature ?? 0.2,
          ...(req.maxOutputTokens ? { maxOutputTokens: req.maxOutputTokens } : {}),
          ...(req.jsonMode !== false ? { responseMimeType: "application/json" } : {}),
        },
      }),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      const reason = errJson?.error?.message || (await res.text().catch(() => ""));
      throw classifyHttpFailure("Google Gemini", effectiveModel, res.status, reason);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      throw new ProviderExecutionError(`Google Gemini returned empty output for model "${effectiveModel}".`);
    }

    return {
      text,
      promptTokens: Number(data.usageMetadata?.promptTokenCount || Math.ceil(req.prompt.length / 4)),
      completionTokens: Number(data.usageMetadata?.candidatesTokenCount || Math.ceil(text.length / 4)),
      provider: "gemini",
      model: effectiveModel,
      latencyMs: Date.now() - started,
    };
  }

  async testConnection(req: { apiKey: string; model: string; baseUrl?: string }) {
    const started = Date.now();
    const effectiveModel = normalizeGeminiModel(req.model);
    try {
      const out = await this.generate({
        prompt: 'Reply with JSON {"status":"ok"}',
        model: effectiveModel,
        apiKey: req.apiKey,
        baseUrl: req.baseUrl,
        maxOutputTokens: 24,
        jsonMode: true,
      });
      return {
        ok: true,
        model: out.model,
        detail: `Google Gemini verified using model "${out.model}" (${out.latencyMs}ms).`,
        latencyMs: out.latencyMs,
      };
    } catch (err) {
      return {
        ok: false,
        model: effectiveModel,
        detail: err instanceof Error ? err.message : `Gemini test failed for "${effectiveModel}".`,
        latencyMs: Date.now() - started,
      };
    }
  }
}

class OpenAiCompatibleAdapter implements AiProviderAdapter {
  readonly id: AiProviderType;
  readonly name: string;

  constructor(id: AiProviderType, name: string) {
    this.id = id;
    this.name = name;
  }

  async generate(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    const started = Date.now();
    const base = defaultEndpoint(this.id, req.baseUrl);
    if (!base) {
      throw new ProviderExecutionError(
        `${this.name} requires a valid Base URL (e.g. https://api.openai.com/v1).`,
        { statusCode: 400, retryableForFallback: true }
      );
    }
    const url = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
    const model = req.model.trim() || "gpt-4o-mini";

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${req.apiKey.trim()}`,
    };
    if (this.id === "openrouter") {
      headers["HTTP-Referer"] = process.env.NEXT_PUBLIC_APP_URL || "https://aurvontech.online";
      headers["X-Title"] = "AURVON LEAD ENGINE";
    }

    const bodyObj: Record<string, unknown> = {
      model,
      temperature: req.temperature ?? 0.2,
      messages: [{ role: "user", content: req.prompt }],
    };
    if (req.maxOutputTokens) bodyObj.max_tokens = req.maxOutputTokens;
    if (req.jsonMode !== false && this.id !== "custom_openai") {
      bodyObj.response_format = { type: "json_object" };
    }

    const res = await fetch(url, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify(bodyObj),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as
        | { error?: { message?: string }; message?: string }
        | null;
      const reason = errJson?.error?.message || errJson?.message || (await res.text().catch(() => ""));
      throw classifyHttpFailure(this.name, model, res.status, reason);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = data?.choices?.[0]?.message?.content;
    if (!text) {
      throw new ProviderExecutionError(`${this.name} returned empty output for model "${model}".`);
    }

    return {
      text,
      promptTokens: Number(data.usage?.prompt_tokens || Math.ceil(req.prompt.length / 4)),
      completionTokens: Number(data.usage?.completion_tokens || Math.ceil(text.length / 4)),
      provider: this.id,
      model,
      latencyMs: Date.now() - started,
    };
  }

  async testConnection(req: { apiKey: string; model: string; baseUrl?: string }) {
    const started = Date.now();
    const model = req.model.trim() || "gpt-4o-mini";
    try {
      const out = await this.generate({
        prompt: 'Return ONLY JSON: {"status":"ok"}',
        model,
        apiKey: req.apiKey,
        baseUrl: req.baseUrl,
        maxOutputTokens: 32,
        jsonMode: true,
      });
      return {
        ok: true,
        model: out.model,
        detail: `${this.name} verified using model "${out.model}" (${out.latencyMs}ms).`,
        latencyMs: out.latencyMs,
      };
    } catch (err) {
      return {
        ok: false,
        model,
        detail: err instanceof Error ? err.message : `${this.name} connection check failed.`,
        latencyMs: Date.now() - started,
      };
    }
  }
}

class AnthropicAiAdapter implements AiProviderAdapter {
  readonly id = "anthropic" as const;
  readonly name = "Anthropic Claude";

  async generate(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    const started = Date.now();
    const base = defaultEndpoint("anthropic", req.baseUrl);
    const url = base.endsWith("/messages") ? base : `${base}/messages`;
    const model = req.model.trim() || "claude-3-5-haiku-latest";

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": req.apiKey.trim(),
        "anthropic-version": "2023-06-01",
      },
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify({
        model,
        max_tokens: req.maxOutputTokens ?? 2048,
        temperature: req.temperature ?? 0.2,
        messages: [{ role: "user", content: req.prompt }],
      }),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as
        | { error?: { message?: string } }
        | null;
      const reason = errJson?.error?.message || (await res.text().catch(() => ""));
      throw classifyHttpFailure("Anthropic Claude", model, res.status, reason);
    }

    const data = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = data.content?.find((b) => b.type === "text")?.text;
    if (!text) {
      throw new ProviderExecutionError(`Anthropic Claude returned empty output for model "${model}".`);
    }

    return {
      text,
      promptTokens: Number(data.usage?.input_tokens || Math.ceil(req.prompt.length / 4)),
      completionTokens: Number(data.usage?.output_tokens || Math.ceil(text.length / 4)),
      provider: "anthropic",
      model,
      latencyMs: Date.now() - started,
    };
  }

  async testConnection(req: { apiKey: string; model: string; baseUrl?: string }) {
    const started = Date.now();
    const model = req.model.trim() || "claude-3-5-haiku-latest";
    try {
      const out = await this.generate({
        prompt: 'Reply ONLY with JSON {"status":"ok"}',
        model,
        apiKey: req.apiKey,
        baseUrl: req.baseUrl,
        maxOutputTokens: 32,
        jsonMode: true,
      });
      return {
        ok: true,
        model: out.model,
        detail: `Anthropic Claude verified using model "${out.model}" (${out.latencyMs}ms).`,
        latencyMs: out.latencyMs,
      };
    } catch (err) {
      return {
        ok: false,
        model,
        detail: err instanceof Error ? err.message : "Anthropic connection check failed.",
        latencyMs: Date.now() - started,
      };
    }
  }
}

const AI_ADAPTERS: Record<AiProviderType, AiProviderAdapter> = {
  gemini: new GeminiAiAdapter(),
  openai: new OpenAiCompatibleAdapter("openai", "OpenAI"),
  anthropic: new AnthropicAiAdapter(),
  deepseek: new OpenAiCompatibleAdapter("deepseek", "DeepSeek"),
  openrouter: new OpenAiCompatibleAdapter("openrouter", "OpenRouter"),
  groq: new OpenAiCompatibleAdapter("groq", "Groq"),
  mistral: new OpenAiCompatibleAdapter("mistral", "Mistral"),
  custom_openai: new OpenAiCompatibleAdapter("custom_openai", "Custom OpenAI-Compatible"),
};

export function getAiProviderAdapter(type: AiProviderType): AiProviderAdapter {
  const adapter = AI_ADAPTERS[type];
  if (!adapter) {
    throw new Error(`Unsupported AI provider type: ${type}`);
  }
  return adapter;
}
