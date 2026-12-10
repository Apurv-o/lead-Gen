import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
export {
  normalizeDomain,
  normalizeUrl,
  scoreToClassification,
  scoreToTier,
} from "./format";

let cachedKey: Buffer | null = null;

function getEncryptionKey(): Buffer {
  if (cachedKey) return cachedKey;

  const envSecret =
    process.env.APP_ENCRYPTION_SECRET ||
    process.env.AUTH_SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (envSecret && envSecret.trim().length >= 16) {
    cachedKey = crypto.createHash("sha256").update(envSecret).digest();
    return cachedKey;
  }

  // Local development fallback: generate a machine-local key inside .data (gitignored)
  const dataDir = path.join(process.cwd(), ".data");
  const keyFile = path.join(dataDir, ".local-key");
  try {
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    if (fs.existsSync(keyFile)) {
      const hex = fs.readFileSync(keyFile, "utf8").trim();
      if (hex.length === 64) {
        cachedKey = Buffer.from(hex, "hex");
        return cachedKey;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(keyFile, generated.toString("hex"), { mode: 0o600 });
    cachedKey = generated;
    return cachedKey;
  } catch {
    // Ephemeral fallback for read-only runtimes without APP_ENCRYPTION_SECRET
    cachedKey = crypto.randomBytes(32);
    return cachedKey;
  }
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecret(payload: string | null | undefined): string | null {
  if (!payload || !payload.includes(":")) return null;
  try {
    const parts = payload.split(":");
    if (parts.length !== 3) return null;
    const [ivHex, tagHex, dataHex] = parts;
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, "hex")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

export function maskSecret(secret: string | null | undefined): string | null {
  if (!secret || secret.trim().length === 0) return null;
  const trimmed = secret.trim();
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

export function signToken(payload: Record<string, unknown>, ttlSeconds = 60 * 60 * 24 * 7): string {
  const key = getEncryptionKey();
  const data = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(data)).toString("base64url");
  const sig = crypto.createHmac("sha256", key).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySignedToken<T extends Record<string, unknown>>(token: string): T | null {
  try {
    const [encoded, sig] = token.split(".");
    if (!encoded || !sig) return null;
    const key = getEncryptionKey();
    const expected = crypto.createHmac("sha256", key).update(encoded).digest("base64url");
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T & { exp?: number };
    if (parsed.exp && parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}
