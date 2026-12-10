import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/db";
import { processDueBackgroundJobs } from "@/lib/jobs/runner";

export const maxDuration = 60;

async function handleProcess(req: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization") || "";
  const headerSecret = req.headers.get("x-cron-secret") || "";

  const isCronAuthorized = Boolean(
    cronSecret && (authHeader === `Bearer ${cronSecret}` || headerSecret === cronSecret)
  );

  const repo = getRepository();
  let orgId: string | null = null;

  if (!isCronAuthorized) {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized worker trigger." }, { status: 401 });
    }
    orgId = user.organizationId;
  } else {
    const ws = await repo.ensureDefaultWorkspace();
    orgId = ws.organizationId;
  }

  // Enqueue recurring maintenance jobs idempotently for the current 10-minute window
  const windowKey = new Date().toISOString().slice(0, 15); // YYYY-MM-DDTHH:M
  if (orgId) {
    await repo.enqueueJob({
      organization_id: orgId,
      job_type: "schedule_due_follow_ups",
      idempotency_key: `cron:followups:${orgId}:${windowKey}`,
      payload_json: {},
    });
    await repo.enqueueJob({
      organization_id: orgId,
      job_type: "process_scheduled_outreach",
      idempotency_key: `cron:send:${orgId}:${windowKey}`,
      payload_json: {},
    });
  }

  const summary = await processDueBackgroundJobs(repo, 10);
  return NextResponse.json({ ok: true, ...summary });
}

export async function GET(req: Request) {
  try {
    return await handleProcess(req);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Worker execution failed." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    return await handleProcess(req);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Worker execution failed." },
      { status: 500 }
    );
  }
}
