import { NextResponse } from "next/server";
import { generateEmailWithAi, renderTemplateDraft } from "@/lib/ai/gemini";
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

    const [settings, researchList, template, aiProviders] = await Promise.all([
      repo.getSettings(auth.user.organizationId),
      repo.listLeadResearch(auth.user.organizationId, lead.id),
      parsed.data.template_id
        ? repo.getEmailTemplateById(auth.user.organizationId, parsed.data.template_id)
        : Promise.resolve(null),
      repo.listExecutableProviders(auth.user.organizationId, "ai"),
    ]);

    const latestResearch = researchList[0] ?? null;
    let subject = "";
    let emailBody = "";
    let generatedWith = "template";

    if (parsed.data.use_ai) {
      if (aiProviders.length === 0) {
        return NextResponse.json(
          {
            error:
              "No enabled AI provider with an API key is configured. Add Gemini, OpenAI, Claude, or another AI provider in Settings, or turn off AI mode to use a template.",
          },
          { status: 400 }
        );
      }
      const res = await generateEmailWithAi({
        repo,
        organizationId: auth.user.organizationId,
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
      generatedWith = `${res.provider_used}:${res.model_used}`;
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
