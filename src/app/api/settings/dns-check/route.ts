import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { checkDomainDnsAuth } from "@/lib/compliance/dns-check";

const dnsSchema = z.object({
  domain: z.string().trim().min(3).max(200),
});

export async function POST(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const body = await req.json();
    const parsed = dnsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Enter a valid sender domain." }, { status: 400 });
    }

    const result = await checkDomainDnsAuth(parsed.data.domain);
    return NextResponse.json({ result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "DNS check failed." },
      { status: 500 }
    );
  }
}
