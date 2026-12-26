import { NextRequest, NextResponse } from "next/server";
import { ACCOUNT_COOKIE, readAccountSession } from "@/lib/server/accounts";
import { isSameOriginRequest } from "@/lib/server/security";
import { ChallengeError, getChallengeService } from "@/lib/server/challenge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request, { allowMissingOrigin: false })) {
    return NextResponse.json({ error: "Ungültige Anfrage-Herkunft." }, { status: 403 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Ungültiges JSON-Format." }, { status: 400 });
  }
  try {
    const account = await readAccountSession(request.cookies.get(ACCOUNT_COOKIE)?.value).catch(() => null);
    const result = await getChallengeService().joinOrRestore({
      redditUsername: typeof body.redditUsername === "string" ? body.redditUsername : undefined,
      token: typeof body.token === "string" ? body.token : undefined,
      ip: clientIp(request),
      accountId: account?.id ?? null,
    });
    return NextResponse.json(result, {
      status: result.restored ? 200 : 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof ChallengeError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[challenge] join failed", error);
    return NextResponse.json(
      { error: "Beitritt zur Challenge fehlgeschlagen. Bitte erneut versuchen." },
      { status: 500 },
    );
  }
}
