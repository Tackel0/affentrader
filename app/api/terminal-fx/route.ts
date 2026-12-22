import { NextRequest, NextResponse } from "next/server";
import { fetchFxTerminalData, isFxTimeframe } from "@/lib/server/fxData";
import { logError } from "@/lib/server/logger";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const rawTf = (request.nextUrl.searchParams.get("tf") ?? "15m").trim();
  if (!isFxTimeframe(rawTf)) {
    return NextResponse.json(
      { error: `Ungültiger FX-Timeframe "${rawTf}". Erlaubt: 5m, 15m, 30m, 1h, 4h, 1d, 1w, 1M.` },
      { status: 400 },
    );
  }

  try {
    const payload = await fetchFxTerminalData(rawTf);
    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=20, stale-while-revalidate=40",
      },
    });
  } catch (error) {
    logError("terminal-fx", error, { timeframe: rawTf });
    const message = error instanceof Error ? error.message : "FX-Modul aktuell nicht erreichbar.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
