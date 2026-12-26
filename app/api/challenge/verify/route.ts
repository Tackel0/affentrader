import { NextRequest, NextResponse } from "next/server";
import { ACCOUNT_COOKIE, readAccountSession } from "@/lib/server/accounts";
import { isSameOriginRequest } from "@/lib/server/security";
import { ChallengeError, getChallengeService } from "@/lib/server/challenge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request, { allowMissingOrigin: false })) {
    return NextResponse.json({ error: "Ungültige Anfrage-Herkunft." }, { status: 403 });
  }
  try {
    const token = request.headers.get("x-challenge-token");
    const account = await readAccountSession(request.cookies.get(ACCOUNT_COOKIE)?.value).catch(() => null);
    const snapshot = await getChallengeService().verifyRedditBio({
      rawToken: token,
      accountId: account?.id ?? null,
    });
    return NextResponse.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof ChallengeError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[challenge] bio verify failed", error);
    return NextResponse.json(
      { error: "Verifizierung fehlgeschlagen. Bitte erneut versuchen." },
      { status: 500 },
    );
  }
}
