import { NextResponse } from "next/server";
import { generateEmailWithGemini, renderTemplateDraft } from "@/lib/ai/gemini";
import { requireApiSession } from "@/lib/auth";
import { getRepository } from "@/lib/db";
import { checkRateLimit, getClientKey } from "@/lib/rate-limit";
import { generateDraftSchema } from "@/lib/validation";

export async function POST(req: Request) {
  try {
    const auth = await requireApiSession();
    if (!auth.ok) return auth.response;

    const rl = checkRateLimit(getClientKey(req, `draft:${auth.user.organizationId}`), 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Rate limit exceeded for draft generation." }, { status: 429 });
    }

    const body = await req.json();
    const parsed = generateDraftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid email generation request." },
        { status: 400 }
      );
    }

    const repo = getRepository();
    const lead = await repo.getLeadById(auth.user.organizationId, parsed.data.lead_id);
    if (!lead) {
      return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
    }

    const [settings, secrets, researchList, template] = await Promise.all([
      repo.getSettings(auth.user.organizationId),
      repo.getResolvedSecrets(auth.user.organizationId),
      repo.listLeadResearch(auth.user.organizationId, lead.id),
      parsed.data.template_id
        ? repo.getEmailTemplateById(auth.user.organizationId, parsed.data.template_id)
        : Promise.resolve(null),
    ]);

    const latestResearch = researchList[0] ?? null;
    let subject = "";
    let emailBody = "";
    let generatedWith: "gemini" | "template" = "gemini";

    if (parsed.data.use_ai) {
      if (!secrets.geminiApiKey) {
        return NextResponse.json(
          {
            error:
              "GEMINI_API_KEY is required for AI email generation. Configure it in Settings or .env.local, or turn off AI mode to compose from a reusable template.",
          },
          { status: 400 }
        );
      }
      const res = await generateEmailWithGemini({
        apiKey: secrets.geminiApiKey,
        model: settings.gemini_model,
        lead,
        research: latestResearch,
        style: parsed.data.style,
        stepNumber: parsed.data.step_number,
        senderName: settings.sender_name,
        focusService: parsed.data.focus_service,
        templateHint: template
          ? `Subject pattern: ${template.subject_template}\nBody pattern:\n${template.body_template}`
          : undefined,
      });
      subject = res.subject;
      emailBody = res.body;
    } else {
      const templates = template ? [template] : await repo.listEmailTemplates(auth.user.organizationId);
      const chosen =
        templates.find((t) => t.style === parsed.data.style) || templates[0];
      if (!chosen) {
        return NextResponse.json({ error: "No email template available." }, { status: 400 });
      }
      const rendered = renderTemplateDraft({
        subjectTemplate: chosen.subject_template,
        bodyTemplate: chosen.body_template,
        lead,
        research: latestResearch,
        senderName: settings.sender_name,
      });
      subject = rendered.subject;
      emailBody = rendered.body;
      generatedWith = "template";
    }

    let message = null;
    if (parsed.data.save_as_draft) {
      message = await repo.createOutreachMessage({
        organization_id: auth.user.organizationId,
        campaign_id: parsed.data.campaign_id ?? lead.assigned_campaign_id,
        lead_id: lead.id,
        template_id: parsed.data.template_id ?? null,
        step_number: parsed.data.step_number,
        style: parsed.data.style,
        recipient_email: lead.public_email,
        subject,
        body: emailBody,
        status: "draft",
        approval_status: "pending",
      });

      await repo.createActivityLog({
        organization_id: auth.user.organizationId,
        lead_id: lead.id,
        campaign_id: parsed.data.campaign_id ?? lead.assigned_campaign_id,
        actor_type: generatedWith === "gemini" ? "ai" : "user",
        actor_id: auth.user.profileId,
        action: "outreach_draft_created",
        entity_type: "outreach_message",
        entity_id: message.id,
        details_json: { style: parsed.data.style, generatedWith },
      });
    }

    return NextResponse.json({
      subject,
      body: emailBody,
      generatedWith,
      message,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate email draft." },
      { status: 500 }
    );
  }
}
