import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
  }),
}));

import { GET as getSettings, PUT as putSettings } from "../src/app/api/settings/route";
import { POST as testSettings } from "../src/app/api/settings/test/route";
import { getRepository } from "../src/lib/db";

describe("Settings credential persistence, decryption & Tavily test flow", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aurvon-settings-"));
  const dbFile = path.join(tmpDir, "settings.db");
  const originalGeminiEnv = process.env.GEMINI_API_KEY;
  const originalTavilyEnv = process.env.TAVILY_API_KEY;

  beforeAll(() => {
    process.env.LOCAL_SQLITE_PATH = dbFile;
    process.env.GEMINI_API_KEY = "AIzaSyPreservedGeminiKey_9988";
    delete process.env.TAVILY_API_KEY;
    delete process.env.AUTH_REQUIRED;
    delete process.env.AUTH_ADMIN_PASSWORD;
  });

  afterAll(() => {
    vi.unstubAllGlobals();
    delete process.env.LOCAL_SQLITE_PATH;
    if (originalGeminiEnv !== undefined) process.env.GEMINI_API_KEY = originalGeminiEnv;
    else delete process.env.GEMINI_API_KEY;
    if (originalTavilyEnv !== undefined) process.env.TAVILY_API_KEY = originalTavilyEnv;
    else delete process.env.TAVILY_API_KEY;
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore WAL lock on Windows
    }
  });

  it("saves, encrypts, decrypts, tests, and clears Tavily key without exposing plaintext or affecting Gemini", async () => {
    const sampleTavilyKey = "tvly-test-secret-key-5678";

    // 1. Initially Tavily is not configured, Gemini is preserved from env
    const initialRes = await getSettings();
    expect(initialRes.status).toBe(200);
    const initialJson = await initialRes.json();
    expect(initialJson.settings.secrets.tavily.configured).toBe(false);
    expect(initialJson.settings.secrets.tavily.source).toBe("none");
    expect(initialJson.settings.secrets.gemini.configured).toBe(true);
    expect(initialJson.settings.secrets.gemini.maskedHint).toBe("••••9988");

    // 2. Rejects masked placeholder characters instead of saving garbage
    const badRes = await putSettings(
      new Request("http://localhost/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tavily_api_key: "••••5678" }),
      })
    );
    expect(badRes.status).toBe(400);

    // 3. Save real Tavily API key via PUT /api/settings
    const saveRes = await putSettings(
      new Request("http://localhost/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tavily_api_key: sampleTavilyKey }),
      })
    );
    expect(saveRes.status).toBe(200);
    const saveText = await saveRes.text();
    // Plaintext key must NEVER appear in API response
    expect(saveText).not.toContain(sampleTavilyKey);
    const saveJson = JSON.parse(saveText);
    expect(saveJson.settings.secrets.tavily).toEqual({
      configured: true,
      source: "settings",
      maskedHint: "••••5678",
      decryptionError: false,
    });
    // Gemini preserved untouched
    expect(saveJson.settings.secrets.gemini.configured).toBe(true);
    expect(saveJson.settings.secrets.gemini.maskedHint).toBe("••••9988");

    // 4. Verify server-side decryption returns exact stored key
    const repo = getRepository();
    const ws = await repo.ensureDefaultWorkspace();
    const resolved = await repo.getResolvedSecrets(ws.organizationId);
    expect(resolved.tavilyApiKey).toBe(sampleTavilyKey);
    expect(resolved.tavilySource).toBe("settings");
    expect(resolved.geminiApiKey).toBe("AIzaSyPreservedGeminiKey_9988");

    // 5. Test Tavily endpoint reads decrypted credential from DB and verifies against Tavily API
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ results: [{ url: "https://aurvontech.online" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const testOkRes = await testSettings(
      new Request("http://localhost/api/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service: "tavily" }),
      })
    );
    expect(testOkRes.status).toBe(200);
    const testOkJson = await testOkRes.json();
    expect(testOkJson.ok).toBe(true);
    expect(testOkJson.detail).toContain("source: settings");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe("https://api.tavily.com/search");
    expect(JSON.parse(String(calledInit.body)).api_key).toBe(sampleTavilyKey);

    // 6. Test Tavily error reporting when Tavily rejects key (401)
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: { error: "Invalid API key." } }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    );
    const testFailRes = await testSettings(
      new Request("http://localhost/api/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service: "tavily" }),
      })
    );
    const testFailJson = await testFailRes.json();
    expect(testFailJson.ok).toBe(false);
    expect(testFailJson.detail).toContain("HTTP 401");
    expect(testFailJson.detail).toContain("Invalid API key");
    expect(testFailJson.detail).not.toContain(sampleTavilyKey);

    // 7. Clear saved Tavily key and verify status reverts cleanly while Gemini remains configured
    const clearRes = await putSettings(
      new Request("http://localhost/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clear_tavily_api_key: true }),
      })
    );
    const clearJson = await clearRes.json();
    expect(clearJson.settings.secrets.tavily.configured).toBe(false);
    expect(clearJson.settings.secrets.tavily.source).toBe("none");
    expect(clearJson.settings.secrets.gemini.configured).toBe(true);
  });

  it("reports decryptionError explicitly if stored ciphertext cannot be decrypted", async () => {
    const repo = getRepository();
    const ws = await repo.ensureDefaultWorkspace();
    await repo.updateSettings(ws.organizationId, {
      tavily_api_key_encrypted: "deadbeef00112233:badtag0011223344:corruptcipher",
    });

    const res = await getSettings();
    const json = await res.json();
    expect(json.settings.secrets.tavily.configured).toBe(false);
    expect(json.settings.secrets.tavily.decryptionError).toBe(true);

    const testRes = await testSettings(
      new Request("http://localhost/api/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service: "tavily" }),
      })
    );
    const testJson = await testRes.json();
    expect(testJson.ok).toBe(false);
    expect(testJson.detail).toContain("could not be decrypted");
  });
});
