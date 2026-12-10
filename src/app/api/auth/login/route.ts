import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createSessionCookieToken, isAuthEnforced, SESSION_COOKIE_NAME } from "@/lib/auth";
import { getRepository } from "@/lib/db";
import { checkRateLimit, getClientKey } from "@/lib/rate-limit";

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit(getClientKey(req, "auth_login"), 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many login attempts. Please wait a minute and try again." },
        { status: 429 }
      );
    }

    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid credentials payload." }, { status: 400 });
    }

    const adminEmail = process.env.AUTH_ADMIN_EMAIL?.trim().toLowerCase();
    const adminPassword = process.env.AUTH_ADMIN_PASSWORD?.trim();

    if (isAuthEnforced()) {
      if (!adminEmail || !adminPassword) {
        return NextResponse.json(
          { error: "Authentication is enabled but AUTH_ADMIN_EMAIL / AUTH_ADMIN_PASSWORD are not set." },
          { status: 503 }
        );
      }
      const emailOk = parsed.data.email.toLowerCase() === adminEmail;
      const expectedBuf = Buffer.from(adminPassword);
      const actualBuf = Buffer.from(parsed.data.password);
      const passOk =
        expectedBuf.length === actualBuf.length &&
        crypto.timingSafeEqual(expectedBuf, actualBuf);

      if (!emailOk || !passOk) {
        return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
      }
    }

    const repo = getRepository();
    const ws = await repo.ensureDefaultWorkspace();
    const token = createSessionCookieToken({
      profileId: ws.profileId,
      email: parsed.data.email,
      organizationId: ws.organizationId,
      role: ws.role,
    });

    const res = NextResponse.json({
      ok: true,
      user: {
        email: parsed.data.email,
        organizationName: ws.organizationName,
        role: ws.role,
      },
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Login failed." },
      { status: 500 }
    );
  }
}
