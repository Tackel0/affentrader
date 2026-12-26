import { NextRequest, NextResponse } from "next/server";
import { ACCOUNT_COOKIE, readAccountSession } from "@/lib/server/accounts";
import { isSameOriginRequest } from "@/lib/server/security";
import { ChallengeError, getChallengeService } from "@/lib/server/challenge";
import type { ChallengeOrderAction } from "@/lib/challenge/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request, { allowMissingOrigin: false })) {
    return NextResponse.json({ error: "Ungültige Anfrage-Herkunft." }, { status: 403 });
  }
  const token = request.headers.get("x-challenge-token");
  let body: ChallengeOrderAction;
  try {
    body = (await request.json()) as ChallengeOrderAction;
  } catch {
    return NextResponse.json({ error: "Ungültiges JSON-Format." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || typeof body.action !== "string") {
    return NextResponse.json({ error: "Ungültige Order-Aktion." }, { status: 400 });
  }
  try {
    const account = await readAccountSession(request.cookies.get(ACCOUNT_COOKIE)?.value).catch(() => null);
    const result = await getChallengeService().executeOrderAction(token, body, account?.id ?? null);
    return NextResponse.json(result, {
      status: result.ok ? 200 : 400,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof ChallengeError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[challenge] order failed", error);
    return NextResponse.json(
      { error: "Challenge-Order konnte nicht ausgeführt werden." },
      { status: 500 },
    );
  }
}
