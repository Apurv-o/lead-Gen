# AURVON LEAD ENGINE

AI-powered international B2B outbound sales intelligence platform built for **AURVON TECH** (`https://aurvontech.online`).

## Core Capabilities

- **Lead Discovery Engine**: Interchangeable search adapter architecture (`TavilySearchAdapter`), social/directory filtering, domain normalization, duplicate detection, and respectful website extraction via Cheerio (`robots.txt` aware, SSRF-protected, never bypasses CAPTCHAs or access gates).
- **AI Website Intelligence & 5-Factor Scoring**: Google Gemini integration distinguishing verified **observed facts** from **AI hypotheses**, paired with a 0–100 weighted scoring system (`25` industry + `25` tech opportunity + `20` software requirement + `15` growth signals + `15` contact availability) and full manual override audit history.
- **Prospect Management**: Full CRM table, search/filter/sort, bulk actions, CSV export, manual creation with duplicate domain detection, notes, contacts, and activity history.
- **AI Email Generation & Outreach Compliance**: Four writing styles (`Professional`, `Friendly`, `Short and direct`, `Consultative`), reusable templates, editable draft previews, human-approval workflow, provider-independent adapters (Gmail API OAuth2, Resend, SMTP), live DNS SPF/DMARC lookup, global suppression list, one-click `/unsubscribe` endpoint, daily sending limits, and automatic stop rules on reply/unsubscribe/bounce.
- **Campaign Manager & Background Automation**: Campaign segmentation, enrollment, genuine SQL-backed funnel metrics, Day 1 / Day 4 / Day 8 / Day 14 follow-up scheduling, and idempotent background job queue (`/api/jobs/process`).

## 1. Local Development Setup

Requirements: Node.js 22+ (Node 24 recommended for built-in `node:sqlite` development fallback).

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open `http://localhost:3000`.
- When Supabase credentials are not set locally, the platform runs against a real relational local SQLite database at `.data/aurvon-engine.db` (never hardcoded fake metrics) and displays its status clearly in Settings and the Overview banner.
- Configure `TAVILY_API_KEY`, `GEMINI_API_KEY`, and your outbound email provider in `.env.local` or via **Settings** (secrets saved in Settings are AES-256-GCM encrypted server-side and never returned in plaintext).

## 2. Database Setup (Supabase PostgreSQL)

Run the SQL migrations in order inside your Supabase SQL Editor (or via Supabase CLI):

1. `supabase/migrations/0001_initial_schema.sql` — 15 normalized tables (`organizations`, `profiles`, `organization_members`, `email_templates`, `campaigns`, `leads`, `contacts`, `lead_research`, `lead_scores`, `campaign_leads`, `outreach_messages`, `email_events`, `follow_ups`, `suppression_list`, `activity_logs`, `user_settings`) with UUID keys, unique `(organization_id, domain)` constraints, indexes, and foreign keys.
2. `supabase/migrations/0002_rls_and_jobs.sql` — `background_jobs` queue table, `updated_at` triggers, and organization-scoped Row-Level Security (RLS) policies.

Add `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to `.env.local` (and Vercel Environment Variables). Keep `SUPABASE_SERVICE_ROLE_KEY` strictly server-side.

## 3. Security & Pre-Send Compliance Prerequisites

Before deploying publicly or enabling automated outreach:
1. Set `AUTH_REQUIRED=true`, `AUTH_ADMIN_EMAIL`, `AUTH_ADMIN_PASSWORD`, `AUTH_SESSION_SECRET`, `APP_ENCRYPTION_SECRET`, and `CRON_SECRET`.
2. Configure SPF, DKIM, and DMARC on your sending domain (`aurvontech.online`) and verify via **Settings → Inspect Domain DNS Records**.
3. Document your lawful basis and physical mailing address in **Settings**.
4. Keep human approval enabled while warming up your sender identity and daily sending caps.

## 4. Automated Verification

```bash
npm run typecheck
npm test
npm run build
```

## 5. Vercel Deployment

1. Push the `aurvon-lead-engine` project to GitHub/GitLab/Bitbucket and import it in Vercel (set Root Directory to `aurvon-lead-engine` if deploying from the monorepo root).
2. Add all required environment variables from `.env.example` in **Vercel Project Settings → Environment Variables**.
3. Deploy — `vercel.json` configures Vercel Cron to invoke `/api/jobs/process` every 15 minutes (authenticated via `CRON_SECRET`).
