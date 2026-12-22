import { NextResponse } from "next/server";
import { fetchTerminalHomeData } from "@/lib/server/terminalHome";
import { logError } from "@/lib/server/logger";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const payload = await fetchTerminalHomeData();
    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=45, stale-while-revalidate=90",
      },
    });
  } catch (error) {
    logError("terminal-home", error);
    const message = error instanceof Error ? error.message : "Übersicht aktuell nicht erreichbar.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
