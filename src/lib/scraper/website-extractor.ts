import * as cheerio from "cheerio";
import net from "node:net";
import type { WebsiteSignals } from "../types";

export interface ExtractedWebsiteData {
  signals: WebsiteSignals;
  bodyText: string;
  primaryEmail: string | null;
  primaryPhone: string | null;
  contactPageUrl: string | null;
}

const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_REGEX = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}/g;
const IGNORED_EMAIL_REGEX =
  /(example\.com|wixpress|sentry\.io|cloudflare|privacy|abuse|noreply|no-reply|donotreply|mailer-daemon|@2x\.|@3x\.|\.png$|\.jpg$|\.webp$|\.svg$)/i;

const CAPTCHA_OR_GATE_MARKERS = [
  "cf-turnstile",
  "challenges.cloudflare.com",
  "g-recaptcha",
  "hcaptcha.com",
  "verify you are human",
  "enable javascript and cookies to continue",
  "just a moment...",
  "access denied",
];

export function isUnsafeHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "0.0.0.0" ||
    host === "::1"
  ) {
    return true;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const [a, b] = host.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  if (ipVersion === 6) {
    if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80") || host === "::1") {
      return true;
    }
  }
  return false;
}

async function isRobotsAllowed(baseUrl: URL): Promise<boolean> {
  try {
    const robotsUrl = new URL("/robots.txt", baseUrl.origin);
    const res = await fetch(robotsUrl.toString(), {
      headers: { "User-Agent": "AurvonLeadEngine/1.0 (+https://aurvontech.online)" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return true;
    const text = (await res.text()).slice(0, 12000);
    const lines = text.split(/\r?\n/);
    let inWildcard = false;
    for (const rawLine of lines) {
      const line = rawLine.split("#")[0].trim();
      if (!line) continue;
      if (/^user-agent:\s*\*/i.test(line)) {
        inWildcard = true;
      } else if (/^user-agent:/i.test(line)) {
        inWildcard = false;
      } else if (inWildcard && /^disallow:\s*\/\s*$/i.test(line)) {
        return false;
      }
    }
    return true;
  } catch {
    return true;
  }
}

async function safeFetchHtml(urlString: string): Promise<{
  ok: boolean;
  status: number;
  finalUrl: string;
  html: string;
  responseTimeMs: number;
  htmlBytes: number;
  blockedReason?: string;
}> {
  const started = Date.now();
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    return { ok: false, status: 0, finalUrl: urlString, html: "", responseTimeMs: 0, htmlBytes: 0, blockedReason: "Invalid URL" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, status: 0, finalUrl: urlString, html: "", responseTimeMs: 0, htmlBytes: 0, blockedReason: "Unsupported protocol" };
  }
  if (isUnsafeHost(parsed.hostname)) {
    return { ok: false, status: 0, finalUrl: urlString, html: "", responseTimeMs: 0, htmlBytes: 0, blockedReason: "Restricted host" };
  }

  const res = await fetch(parsed.toString(), {
    headers: {
      "User-Agent": "AurvonLeadEngine/1.0 (B2B public website research; https://aurvontech.online)",
      Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(9500),
  });

  if (res.status === 401 || res.status === 403 || res.status === 429) {
    return {
      ok: false,
      status: res.status,
      finalUrl: res.url || urlString,
      html: "",
      responseTimeMs: Date.now() - started,
      htmlBytes: 0,
      blockedReason: `HTTP ${res.status} access restriction`,
    };
  }

  const contentType = res.headers.get("content-type") || "";
  if (!res.ok || !/text\/html|application\/xhtml/i.test(contentType)) {
    return {
      ok: false,
      status: res.status,
      finalUrl: res.url || urlString,
      html: "",
      responseTimeMs: Date.now() - started,
      htmlBytes: 0,
      blockedReason: !res.ok ? `HTTP ${res.status}` : `Non-HTML content (${contentType})`,
    };
  }

  const fullText = await res.text();
  const htmlBytes = Buffer.byteLength(fullText, "utf8");
  const rawText = fullText.slice(0, 1_500_000);
  const responseTimeMs = Date.now() - started;
  const lower = rawText.toLowerCase();
  const marker = CAPTCHA_OR_GATE_MARKERS.find((m) => lower.includes(m));
  if (marker && rawText.length < 40_000) {
    return {
      ok: false,
      status: res.status,
      finalUrl: res.url || urlString,
      html: "",
      responseTimeMs,
      htmlBytes,
      blockedReason: `Protected by anti-bot or challenge gate (${marker})`,
    };
  }

  return { ok: true, status: res.status, finalUrl: res.url || urlString, html: rawText, responseTimeMs, htmlBytes };
}

export function extractSignalsFromHtml(html: string, baseUrl: string): {
  title: string;
  metaDescription: string;
  h1: string[];
  hasViewportMeta: boolean;
  hasContactForm: boolean;
  hasBookingOrPortalSignal: boolean;
  hasManualProcessSignal: boolean;
  legacyHtmlIndicators: string[];
  detectedStack: string[];
  emails: string[];
  phones: string[];
  contactPageUrl: string | null;
  bodyText: string;
} {
  const $ = cheerio.load(html);

  const title = $("title").first().text().replace(/\s+/g, " ").trim().slice(0, 220);
  const metaDescription =
    ($('meta[name="description"]').attr("content") ||
      $('meta[property="og:description"]').attr("content") ||
      "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 400);

  const h1 = $("h1")
    .map((_, el) => $(el).text().replace(/\s+/g, " ").trim())
    .get()
    .filter(Boolean)
    .slice(0, 5);

  const hasViewportMeta = $('meta[name="viewport"]').length > 0;
  const hasContactForm = $("form").length > 0;

  const detectedStack = new Set<string>();
  const generator = ($('meta[name="generator"]').attr("content") || "").trim();
  if (generator) detectedStack.add(generator.slice(0, 80));

  const rawLower = html.toLowerCase();
  if (rawLower.includes("wp-content") || rawLower.includes("wp-includes")) detectedStack.add("WordPress");
  if (rawLower.includes("wixstatic.com") || rawLower.includes("wix.com")) detectedStack.add("Wix");
  if (rawLower.includes("squarespace.com") || rawLower.includes("sqsp")) detectedStack.add("Squarespace");
  if (rawLower.includes("cdn.shopify.com") || rawLower.includes("shopify")) detectedStack.add("Shopify");
  if (rawLower.includes("webflow.com") || rawLower.includes("website-files.com")) detectedStack.add("Webflow");
  if (rawLower.includes("_next/static")) detectedStack.add("Next.js");
  if (rawLower.includes("bootstrap")) detectedStack.add("Bootstrap");
  if (rawLower.includes("jquery")) detectedStack.add("jQuery");

  const emailSet = new Set<string>();
  $('a[href^="mailto:"]').each((_, el) => {
    const href = ($(el).attr("href") || "").replace(/^mailto:/i, "").split("?")[0].trim().toLowerCase();
    if (href && href.includes("@") && !IGNORED_EMAIL_REGEX.test(href)) {
      emailSet.add(href);
    }
  });

  const phoneSet = new Set<string>();
  $('a[href^="tel:"]').each((_, el) => {
    const href = ($(el).attr("href") || "").replace(/^tel:/i, "").trim();
    if (href.length >= 7 && href.length <= 24) phoneSet.add(href);
  });

  let contactPageUrl: string | null = null;
  let hasBookingOrPortalSignal = false;

  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") || "").trim();
    const label = $(el).text().replace(/\s+/g, " ").trim().toLowerCase();
    const combined = `${href.toLowerCase()} ${label}`;

    if (
      !contactPageUrl &&
      (combined.includes("contact") || combined.includes("get-in-touch") || combined.includes("inquir"))
    ) {
      try {
        const resolved = new URL(href, baseUrl);
        if (resolved.protocol === "http:" || resolved.protocol === "https:") {
          contactPageUrl = resolved.toString();
        }
      } catch {
        // ignore invalid href
      }
    }

    if (
      combined.includes("book") ||
      combined.includes("appointment") ||
      combined.includes("schedule") ||
      combined.includes("portal") ||
      combined.includes("calendly") ||
      combined.includes("acuity")
    ) {
      hasBookingOrPortalSignal = true;
    }
  });

  // Remove non-content elements before extracting clean readable text
  const interactiveSignals = $("a[href], button, iframe[src]")
    .map((_, el) => `${$(el).attr("href") || ""} ${$(el).attr("src") || ""} ${$(el).text()}`)
    .get()
    .join(" ")
    .toLowerCase();

  $("script, style, noscript, svg, iframe").remove();
  const bodyText = $("body").text().replace(/\s+/g, " ").trim().slice(0, 6000);
  const bodyLower = bodyText.toLowerCase();

  if (
    /calendly|acuityscheduling|fresha|janeapp|booksy|patient[\s-]portal|client[\s-]portal|book\s+(?:an\s+|your\s+)?appointment|schedule\s+online/i.test(
      `${interactiveSignals} ${bodyLower}`
    )
  ) {
    hasBookingOrPortalSignal = true;
  }

  const hasManualProcessSignal =
    /download\s+(?:the\s+)?(?:pdf|form)|print\s+and\s+sign|fax\s+(?:us|your)|call\s+(?:us\s+)?to\s+book|email\s+us\s+your\s+form|\.pdf(?=["'\s])/i.test(
      `${interactiveSignals} ${bodyLower}`
    );

  const legacyHtmlIndicators: string[] = [];
  if (!hasViewportMeta) legacyHtmlIndicators.push("Missing mobile viewport meta tag");
  if ($("font, center, marquee").length > 0) legacyHtmlIndicators.push("Deprecated HTML tags (<font>/<center>)");
  if (/jquery[-/](1\.|2\.)/i.test(html)) legacyHtmlIndicators.push("Legacy jQuery 1.x/2.x detected");
  const copyrightYears = [...bodyText.matchAll(/(?:©|copyright)\s*(20\d{2})/gi)].map((m) => Number(m[1]));
  if (copyrightYears.length > 0 && Math.max(...copyrightYears) <= 2021) {
    legacyHtmlIndicators.push(`Outdated copyright year (${Math.max(...copyrightYears)})`);
  }
  if (!metaDescription) legacyHtmlIndicators.push("Missing meta description");

  const textEmails = bodyText.match(EMAIL_REGEX) || [];
  for (const e of textEmails) {
    const clean = e.toLowerCase();
    if (!IGNORED_EMAIL_REGEX.test(clean)) emailSet.add(clean);
  }

  if (phoneSet.size === 0) {
    const textPhones = bodyText.match(PHONE_REGEX) || [];
    for (const p of textPhones.slice(0, 5)) {
      const digits = p.replace(/\D/g, "");
      if (digits.length >= 9 && digits.length <= 15) {
        phoneSet.add(p.trim());
      }
    }
  }

  return {
    title,
    metaDescription,
    h1,
    hasViewportMeta,
    hasContactForm,
    hasBookingOrPortalSignal,
    hasManualProcessSignal,
    legacyHtmlIndicators,
    detectedStack: [...detectedStack],
    emails: [...emailSet].slice(0, 8),
    phones: [...phoneSet].slice(0, 5),
    contactPageUrl,
    bodyText,
  };
}

export async function extractWebsiteInfo(urlString: string): Promise<ExtractedWebsiteData> {
  const checkedAt = new Date().toISOString();
  try {
    const parsed = new URL(urlString);
    if (isUnsafeHost(parsed.hostname)) {
      return {
        signals: {
          fetched: false,
          fetch_status: "blocked_or_restricted",
          blocked_reason: "Restricted private/local host",
          extracted_at: checkedAt,
        },
        bodyText: "",
        primaryEmail: null,
        primaryPhone: null,
        contactPageUrl: null,
      };
    }

    const robotsOk = await isRobotsAllowed(parsed);
    if (!robotsOk) {
      return {
        signals: {
          fetched: false,
          fetch_status: "blocked_or_restricted",
          robots_allowed: false,
          blocked_reason: "Disallowed by robots.txt",
          extracted_at: checkedAt,
        },
        bodyText: "",
        primaryEmail: null,
        primaryPhone: null,
        contactPageUrl: null,
      };
    }

    const homeRes = await safeFetchHtml(urlString);
    if (!homeRes.ok) {
      return {
        signals: {
          fetched: false,
          fetch_status: homeRes.status === 401 || homeRes.status === 403 || homeRes.blockedReason?.includes("gate")
            ? "blocked_or_restricted"
            : "error",
          http_status: homeRes.status || undefined,
          final_url: homeRes.finalUrl,
          robots_allowed: true,
          blocked_reason: homeRes.blockedReason,
          extracted_at: checkedAt,
        },
        bodyText: "",
        primaryEmail: null,
        primaryPhone: null,
        contactPageUrl: null,
      };
    }

    const extracted = extractSignalsFromHtml(homeRes.html, homeRes.finalUrl);
    const allEmails = new Set(extracted.emails);
    const allPhones = new Set(extracted.phones);

    // Polite single secondary check on same-origin contact page if homepage lacked direct email
    if (allEmails.size === 0 && extracted.contactPageUrl) {
      try {
        const contactParsed = new URL(extracted.contactPageUrl);
        if (contactParsed.hostname === parsed.hostname && extracted.contactPageUrl !== homeRes.finalUrl) {
          const contactRes = await safeFetchHtml(extracted.contactPageUrl);
          if (contactRes.ok) {
            const cData = extractSignalsFromHtml(contactRes.html, contactRes.finalUrl);
            cData.emails.forEach((e) => allEmails.add(e));
            cData.phones.forEach((p) => allPhones.add(p));
          }
        }
      } catch {
        // Best-effort contact check
      }
    }

    const emailList = [...allEmails].slice(0, 8);
    const phoneList = [...allPhones].slice(0, 5);
    const finalParsed = new URL(homeRes.finalUrl);

    return {
      signals: {
        fetched: true,
        fetch_status: "ok",
        http_status: homeRes.status,
        final_url: homeRes.finalUrl,
        https: finalParsed.protocol === "https:",
        response_time_ms: homeRes.responseTimeMs,
        html_bytes: homeRes.htmlBytes,
        title: extracted.title,
        meta_description: extracted.metaDescription,
        h1: extracted.h1,
        has_viewport_meta: extracted.hasViewportMeta,
        has_contact_form: extracted.hasContactForm,
        has_booking_or_portal_signal: extracted.hasBookingOrPortalSignal,
        has_manual_process_signal: extracted.hasManualProcessSignal,
        legacy_html_indicators: extracted.legacyHtmlIndicators,
        detected_cms_or_stack: extracted.detectedStack,
        public_emails: emailList,
        public_phones: phoneList,
        contact_page_url: extracted.contactPageUrl,
        robots_allowed: true,
        text_length: extracted.bodyText.length,
        extracted_at: checkedAt,
      },
      bodyText: extracted.bodyText,
      primaryEmail: emailList[0] ?? null,
      primaryPhone: phoneList[0] ?? null,
      contactPageUrl: extracted.contactPageUrl,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Fetch error";
    return {
      signals: {
        fetched: false,
        fetch_status: /timeout|abort/i.test(message) ? "timeout" : "error",
        blocked_reason: message,
        extracted_at: checkedAt,
      },
      bodyText: "",
      primaryEmail: null,
      primaryPhone: null,
      contactPageUrl: null,
    };
  }
}
