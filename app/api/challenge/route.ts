import { NextRequest, NextResponse } from "next/server";
import { ACCOUNT_COOKIE, readAccountSession } from "@/lib/server/accounts";
import { ChallengeError, getChallengeService } from "@/lib/server/challenge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const token = request.headers.get("x-challenge-token");
    const account = await readAccountSession(request.cookies.get(ACCOUNT_COOKIE)?.value).catch(() => null);
    const snapshot = await getChallengeService().getSnapshot(token, account?.id ?? null);
    return NextResponse.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof ChallengeError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[challenge] GET failed", error);
    return NextResponse.json(
      { error: "Leaderboard konnte gerade nicht geladen werden." },
      { status: 500 },
    );
  }
}
