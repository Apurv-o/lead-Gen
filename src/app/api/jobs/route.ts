import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";

const enqueueSchema = z.object({
  job_type: z.enum([
    "enrich_and_research_lead",
    "process_scheduled_outreach",
    "schedule_due_follow_ups",
    "sync_provider_replies",
  ]),
  payload_json: z.record(z.string(), z.unknown()).default({}),
  idempotency_key: z.string().trim().min(4).max(200).optional(),
});

export async function GET() {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const repo = getRepository();
    const jobs = await repo.listJobs(auth.user.organizationId, 50);
    return NextResponse.json({ jobs });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load background jobs." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;
    const body = await req.json();
    const parsed = enqueueSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid job request." }, { status: 400 });
    }
    const repo = getRepository();
    const key =
      parsed.data.idempotency_key ||
      `${parsed.data.job_type}:${auth.user.organizationId}:${new Date().toISOString().slice(0, 16)}`;
    const res = await repo.enqueueJob({
      organization_id: auth.user.organizationId,
      job_type: parsed.data.job_type,
      idempotency_key: key,
      payload_json: parsed.data.payload_json,
    });
    return NextResponse.json(res, { status: res.deduplicated ? 200 : 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to enqueue job." },
      { status: 500 }
    );
  }
}
