import dns from "node:dns/promises";

export interface DnsAuthCheckResult {
  domain: string;
  spfFound: boolean;
  spfRecord: string | null;
  dmarcFound: boolean;
  dmarcRecord: string | null;
  dkimNote: string;
  checkedAt: string;
}

export async function checkDomainDnsAuth(rawDomain: string): Promise<DnsAuthCheckResult> {
  const domain = rawDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];

  let spfRecord: string | null = null;
  let dmarcRecord: string | null = null;

  try {
    const txtRecords = await dns.resolveTxt(domain);
    const flat = txtRecords.map((chunks) => chunks.join(""));
    spfRecord = flat.find((r) => r.toLowerCase().includes("v=spf1")) ?? null;
  } catch {
    spfRecord = null;
  }

  try {
    const dmarcRecords = await dns.resolveTxt(`_dmarc.${domain}`);
    const flat = dmarcRecords.map((chunks) => chunks.join(""));
    dmarcRecord = flat.find((r) => r.toLowerCase().includes("v=dmarc1")) ?? null;
  } catch {
    dmarcRecord = null;
  }

  return {
    domain,
    spfFound: Boolean(spfRecord),
    spfRecord,
    dmarcFound: Boolean(dmarcRecord),
    dmarcRecord,
    dkimNote:
      "DKIM relies on your mail provider's selector (e.g., google._domainkey or resend._domainkey). Confirm DKIM status in your provider dashboard before marking verified.",
    checkedAt: new Date().toISOString(),
  };
}
