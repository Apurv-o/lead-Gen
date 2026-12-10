import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";

const createTplSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().max(60).optional().default("cold_outreach"),
  style: z.enum(["professional", "friendly", "short_direct", "consultative"]).default("professional"),
  subject_template: z.string().trim().min(2).max(200),
  body_template: z.string().trim().min(10).max(5000),
});

export async function GET() {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const repo = getRepository();
    const templates = await repo.listEmailTemplates(auth.user.organizationId);
    return NextResponse.json({ templates });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load templates." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const body = await req.json();
    const parsed = createTplSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid template." }, { status: 400 });
    }
    const repo = getRepository();
    const template = await repo.createEmailTemplate({
      organization_id: auth.user.organizationId,
      ...parsed.data,
      created_by: auth.user.profileId,
    });
    return NextResponse.json({ template }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create template." },
      { status: 500 }
    );
  }
}
