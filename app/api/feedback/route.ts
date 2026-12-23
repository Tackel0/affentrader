import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { JsonStore } from "@/lib/server/storage";
import { isAuthorized, isSameOriginRequest } from "@/lib/server/security";
import { sendFeedbackEmail } from "@/lib/server/feedbackEmail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type FeedbackCategory = "feature" | "bug" | "praise" | "other";

export interface FeedbackEntry {
  id: string;
  createdAt: string;
  category: FeedbackCategory;
  message: string;
  contact?: string;
  context?: {
    symbol?: string;
    timeframe?: string;
    viewport?: string;
    path?: string;
  };
}

const VALID_CATEGORIES = new Set<FeedbackCategory>(["feature", "bug", "praise", "other"]);
const MAX_STORED_ENTRIES = 500;
const RATE_WINDOW_MS = 10 * 60_000;
const RATE_LIMIT_MAX = 6;

const feedbackStore = new JsonStore<FeedbackEntry[]>("feedback", () => []);
const ipBuckets = new Map<string, number[]>();

function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function checkRateLimit(ip: string, now = Date.now()): boolean {
  const hits = (ipBuckets.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT_MAX) {
    ipBuckets.set(ip, hits);
    return false;
  }
  hits.push(now);
  ipBuckets.set(ip, hits);
  if (ipBuckets.size > 2000) {
    for (const [key, list] of ipBuckets) {
      const fresh = list.filter((t) => now - t < RATE_WINDOW_MS);
      if (fresh.length === 0) ipBuckets.delete(key);
      else ipBuckets.set(key, fresh);
    }
  }
  return true;
}

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request, { allowMissingOrigin: false })) {
    return NextResponse.json({ error: "Ungültige Anfrage-Herkunft." }, { status: 403 });
  }
  const ip = clientIp(request);
  if (!checkRateLimit(ip)) {
    return NextResponse.json(
      { error: "Zu viele Feedback-Nachrichten in kurzer Zeit. Bitte kurz warten." },
      { status: 429 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Ungültiges JSON-Format." }, { status: 400 });
  }

  const rawCat = typeof body.category === "string" ? body.category : "other";
  const category: FeedbackCategory = VALID_CATEGORIES.has(rawCat as FeedbackCategory)
    ? (rawCat as FeedbackCategory)
    : "other";
  const message = cleanText(body.message, 2000);
  if (message.length < 5) {
    return NextResponse.json(
      { error: "Bitte gib mindestens 5 Zeichen Feedback ein." },
      { status: 400 },
    );
  }
  const contact = cleanText(body.contact, 160) || undefined;
  const rawCtx = body.context && typeof body.context === "object" ? (body.context as Record<string, unknown>) : null;
  const context = rawCtx
    ? {
        symbol: cleanText(rawCtx.symbol, 48) || undefined,
        timeframe: cleanText(rawCtx.timeframe, 16) || undefined,
        viewport: cleanText(rawCtx.viewport, 32) || undefined,
        path: cleanText(rawCtx.path, 120) || undefined,
      }
    : undefined;

  const entry: FeedbackEntry = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    category,
    message,
    ...(contact ? { contact } : {}),
    ...(context && Object.values(context).some(Boolean) ? { context } : {}),
  };

  try {
    await feedbackStore.update((list) => {
      const next = [entry, ...(Array.isArray(list) ? list : [])];
      return next.slice(0, MAX_STORED_ENTRIES);
    });
  } catch (error) {
    console.error("[feedback] failed to persist entry", error);
    return NextResponse.json(
      { error: "Feedback konnte gerade nicht gespeichert werden. Bitte später erneut versuchen." },
      { status: 500 },
    );
  }

  const emailResult = await sendFeedbackEmail(entry).catch((error) => ({
    sent: false,
    error: error instanceof Error ? error.message : String(error),
  }));

  console.info(
    "[feedback]",
    JSON.stringify({
      id: entry.id,
      category: entry.category,
      hasContact: Boolean(entry.contact),
      symbol: entry.context?.symbol,
      timeframe: entry.context?.timeframe,
      emailSent: emailResult.sent,
      ...(emailResult.error ? { emailError: emailResult.error } : {}),
      message: entry.message.slice(0, 300),
    }),
  );

  return NextResponse.json({ ok: true, id: entry.id }, { status: 201 });
}

export async function GET(request: Request) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const entries = await feedbackStore.read();
  return NextResponse.json({ ok: true, count: entries.length, entries });
}
