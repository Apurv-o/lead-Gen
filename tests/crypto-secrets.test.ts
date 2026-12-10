import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  maskSecret,
  normalizeDomain,
  normalizeUrl,
  signToken,
  verifySignedToken,
} from "../src/lib/crypto";

describe("Encryption, masking, token signing & URL normalization", () => {
  it("encrypts and decrypts API secrets without leaking plaintext in ciphertext or mask", () => {
    const secret = "AIzaSyTestSecretKey_1234567890";
    const encrypted = encryptSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptSecret(encrypted)).toBe(secret);
    expect(maskSecret(secret)).toBe("••••7890");
    expect(maskSecret(null)).toBeNull();
  });

  it("signs and verifies session tokens while rejecting tampered tokens", () => {
    const token = signToken({ email: "ops@aurvontech.online", role: "owner" }, 300);
    const verified = verifySignedToken<{ email: string; role: string }>(token);
    expect(verified?.email).toBe("ops@aurvontech.online");

    const tampered = `${token.slice(0, -2)}xx`;
    expect(verifySignedToken(tampered)).toBeNull();
  });

  it("normalizes domains and rejects unsafe schemes", () => {
    expect(normalizeUrl("www.Example.com/about/#team")).toBe("https://www.example.com/about");
    expect(normalizeUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeDomain("https://www.NorthstarDental.co.uk/contact")).toBe("northstardental.co.uk");
  });
});
