import { describe, expect, it } from "vitest";
import { extractSignalsFromHtml, isUnsafeHost } from "../src/lib/scraper/website-extractor";

describe("Cheerio website HTML extractor & SSRF guard", () => {
  it("extracts title, viewport, stack markers, contact page, emails and phones", () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <title>Northstar Dental Practice — Austin TX</title>
          <meta name="description" content="Comprehensive family dental clinic in Austin." />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="generator" content="WordPress 6.4" />
          <link rel="stylesheet" href="/wp-content/themes/dental/style.css" />
        </head>
        <body>
          <h1>Modern Family Dentistry</h1>
          <p>Book your appointment online or email <a href="mailto:care@northstardental.example">care@northstardental.example</a>.</p>
          <p>Call us at <a href="tel:+15125550142">+1 512-555-0142</a>.</p>
          <a href="/contact-us">Contact Us</a>
          <form action="/inquiry"><input type="text" name="name" /></form>
          <script>console.log("ignore@wixpress.com");</script>
        </body>
      </html>
    `;

    const res = extractSignalsFromHtml(html, "https://northstardental.example");
    expect(res.title).toBe("Northstar Dental Practice — Austin TX");
    expect(res.hasViewportMeta).toBe(true);
    expect(res.hasContactForm).toBe(true);
    expect(res.hasBookingOrPortalSignal).toBe(true);
    expect(res.detectedStack).toContain("WordPress");
    expect(res.emails).toEqual(["care@northstardental.example"]);
    expect(res.phones).toEqual(["+15125550142"]);
    expect(res.contactPageUrl).toBe("https://northstardental.example/contact-us");
  });

  it("blocks private, loopback, and metadata IP/hostnames against SSRF", () => {
    expect(isUnsafeHost("localhost")).toBe(true);
    expect(isUnsafeHost("127.0.0.1")).toBe(true);
    expect(isUnsafeHost("169.254.169.254")).toBe(true);
    expect(isUnsafeHost("10.0.0.5")).toBe(true);
    expect(isUnsafeHost("192.168.1.1")).toBe(true);
    expect(isUnsafeHost("172.16.5.4")).toBe(true);
    expect(isUnsafeHost("aurvontech.online")).toBe(false);
  });
});
