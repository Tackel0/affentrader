import { createHash, createHmac } from "node:crypto";
import type { FeedbackEntry } from "@/app/api/feedback/route";

export interface AcsEmailConfig {
  provider: "acs";
  endpoint: string;
  accessKey: string;
  senderAddress: string;
  toAddress: string;
}

export interface ResendEmailConfig {
  provider: "resend";
  apiKey: string;
  senderAddress: string;
  toAddress: string;
}

export type FeedbackEmailConfig = AcsEmailConfig | ResendEmailConfig;

const CATEGORY_LABELS: Record<FeedbackEntry["category"], string> = {
  feature: "Feature-Wunsch",
  bug: "Bug melden",
  praise: "Lob",
  other: "Sonstiges",
};

function decodeConfigJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    try {
      const decoded = Buffer.from(trimmed, "base64").toString("utf8").trim();
      return JSON.parse(decoded);
    } catch {
      return null;
    }
  }
}

export function readFeedbackEmailConfig(env: NodeJS.ProcessEnv = process.env): FeedbackEmailConfig | null {
  const raw = env.AFFENTRADER_FEEDBACK_EMAIL_JSON;
  if (!raw) return null;
  const parsed = decodeConfigJson(raw);
  if (!parsed || typeof parsed !== "object") return null;
  const obj = parsed as Record<string, unknown>;
  const senderAddress = typeof obj.senderAddress === "string" ? obj.senderAddress.trim() : "";
  const toAddress = typeof obj.toAddress === "string" ? obj.toAddress.trim() : "";
  if (!senderAddress || !toAddress) return null;

  if (obj.provider === "acs") {
    const endpoint = typeof obj.endpoint === "string" ? obj.endpoint.trim().replace(/\/+$/, "") : "";
    const accessKey = typeof obj.accessKey === "string" ? obj.accessKey.trim() : "";
    if (!endpoint || !accessKey) return null;
    return { provider: "acs", endpoint, accessKey, senderAddress, toAddress };
  }
  if (obj.provider === "resend") {
    const apiKey = typeof obj.apiKey === "string" ? obj.apiKey.trim() : "";
    if (!apiKey) return null;
    return { provider: "resend", apiKey, senderAddress, toAddress };
  }
  return null;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function looksLikeEmail(value?: string): value is string {
  return Boolean(value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()));
}

export function buildFeedbackEmailContent(entry: FeedbackEntry) {
  const catLabel = CATEGORY_LABELS[entry.category] ?? "Feedback";
  const preview = entry.message.replace(/\s+/g, " ").slice(0, 64);
  const subject = `[TradingLook Feedback · ${catLabel}] ${preview}${entry.message.length > 64 ? "…" : ""}`;

  const metaLines: string[] = [
    `Kategorie: ${catLabel}`,
    `Zeitpunkt: ${entry.createdAt}`,
    `ID: ${entry.id}`,
  ];
  if (entry.contact) metaLines.push(`Kontakt: ${entry.contact}`);
  if (entry.context?.symbol) metaLines.push(`Symbol: ${entry.context.symbol}`);
  if (entry.context?.timeframe) metaLines.push(`Timeframe: ${entry.context.timeframe}`);
  if (entry.context?.viewport) metaLines.push(`Viewport: ${entry.context.viewport}`);
  if (entry.context?.path) metaLines.push(`Pfad: ${entry.context.path}`);

  const plainText = `${entry.message}\n\n---\n${metaLines.join("\n")}\n`;
  const html = [
    `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;color:#111827;">`,
    `<div style="padding:14px 18px;border-radius:10px;background:#0f172a;color:#f8fafc;margin-bottom:16px;">`,
    `<div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#94a3b8;">TradingLook Feedback</div>`,
    `<div style="font-size:17px;font-weight:700;margin-top:4px;">${escapeHtml(catLabel)}</div>`,
    `</div>`,
    `<div style="padding:16px 18px;border-radius:10px;border:1px solid #e2e8f0;background:#ffffff;white-space:pre-wrap;line-height:1.55;font-size:15px;">${escapeHtml(entry.message)}</div>`,
    `<table style="width:100%;margin-top:14px;border-collapse:collapse;font-size:13px;color:#475569;">`,
    ...metaLines.map((line) => {
      const idx = line.indexOf(":");
      const label = idx >= 0 ? line.slice(0, idx) : "";
      const val = idx >= 0 ? line.slice(idx + 1).trim() : line;
      return `<tr><td style="padding:4px 8px 4px 0;font-weight:600;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:4px 0;">${escapeHtml(val)}</td></tr>`;
    }),
    `</table>`,
    `</div>`,
  ].join("");

  return { subject, plainText, html };
}

export function signAcsRequest(
  method: string,
  pathAndQuery: string,
  host: string,
  dateUtc: string,
  body: string,
  accessKeyBase64: string,
): { contentSha256: string; authorization: string } {
  const contentSha256 = createHash("sha256").update(body, "utf8").digest("base64");
  const stringToSign = `${method.toUpperCase()}\n${pathAndQuery}\n${dateUtc};${host};${contentSha256}`;
  const signature = createHmac("sha256", Buffer.from(accessKeyBase64, "base64"))
    .update(stringToSign, "utf8")
    .digest("base64");
  return {
    contentSha256,
    authorization: `HMAC-SHA256 SignedHeaders=x-ms-date;host;x-ms-content-sha256&Signature=${signature}`,
  };
}

export async function sendFeedbackEmail(
  entry: FeedbackEntry,
  config: FeedbackEmailConfig | null = readFeedbackEmailConfig(),
): Promise<{ sent: boolean; provider?: string; error?: string }> {
  if (!config) return { sent: false };
  const { subject, plainText, html } = buildFeedbackEmailContent(entry);

  if (config.provider === "acs") {
    const pathAndQuery = "/emails:send?api-version=2023-03-31";
    const url = new URL(`${config.endpoint}${pathAndQuery}`);
    const payload: Record<string, unknown> = {
      senderAddress: config.senderAddress,
      content: { subject, plainText, html },
      recipients: { to: [{ address: config.toAddress }] },
    };
    if (looksLikeEmail(entry.contact)) {
      payload.replyTo = [{ address: entry.contact.trim() }];
    }
    const body = JSON.stringify(payload);
    const dateUtc = new Date().toUTCString();
    const { contentSha256, authorization } = signAcsRequest(
      "POST",
      pathAndQuery,
      url.host,
      dateUtc,
      body,
      config.accessKey,
    );
    const res = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-ms-date": dateUtc,
        "x-ms-content-sha256": contentSha256,
        Authorization: authorization,
      },
      body,
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return { sent: false, provider: "acs", error: `HTTP ${res.status} ${detail.slice(0, 200)}` };
    }
    return { sent: true, provider: "acs" };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      from: config.senderAddress,
      to: [config.toAddress],
      subject,
      text: plainText,
      html,
      ...(looksLikeEmail(entry.contact) ? { reply_to: entry.contact.trim() } : {}),
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    return { sent: false, provider: "resend", error: `HTTP ${res.status} ${detail.slice(0, 200)}` };
  }
  return { sent: true, provider: "resend" };
}
