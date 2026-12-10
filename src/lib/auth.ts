import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { signToken, verifySignedToken } from "./crypto";
import { getRepository, type WorkspaceContext } from "./db";

export const SESSION_COOKIE_NAME = "aurvon_session";

export interface SessionUser extends WorkspaceContext {
  authMode: "enforced" | "local_workspace";
}

export function isAuthEnforced(): boolean {
  return Boolean(
    process.env.AUTH_REQUIRED === "true" ||
      (process.env.AUTH_ADMIN_EMAIL?.trim() && process.env.AUTH_ADMIN_PASSWORD?.trim())
  );
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const repo = getRepository();
  const enforced = isAuthEnforced();

  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (rawToken) {
    const parsed = verifySignedToken<{
      profileId: string;
      email: string;
      organizationId: string;
      role: "owner" | "admin" | "member";
    }>(rawToken);
    if (parsed && parsed.email) {
      const workspace = await repo.ensureDefaultWorkspace();
      return {
        ...workspace,
        profileId: parsed.profileId || workspace.profileId,
        profileEmail: parsed.email,
        organizationId: parsed.organizationId || workspace.organizationId,
        role: parsed.role || workspace.role,
        authMode: enforced ? "enforced" : "local_workspace",
      };
    }
  }

  if (enforced) {
    return null;
  }

  const workspace = await repo.ensureDefaultWorkspace();
  return {
    ...workspace,
    authMode: "local_workspace",
  };
}

export async function requireApiSession(): Promise<
  { ok: true; user: SessionUser } | { ok: false; response: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication required. Sign in at /login." },
        { status: 401 }
      ),
    };
  }
  return { ok: true, user };
}

export function createSessionCookieToken(user: {
  profileId: string;
  email: string;
  organizationId: string;
  role: "owner" | "admin" | "member";
}): string {
  return signToken(
    {
      profileId: user.profileId,
      email: user.email,
      organizationId: user.organizationId,
      role: user.role,
    },
    60 * 60 * 24 * 7
  );
}
