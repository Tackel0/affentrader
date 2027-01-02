import { NextRequest, NextResponse } from "next/server";
import { logError } from "@/lib/server/logger";
import { TwelveDataError } from "@/lib/server/twelvedata";
import {
  ByokRequiredError,
  yahooChart,
  yahooSearch,
  yahooSpark,
  YahooValidationError,
  type EquityByokContext,
} from "@/lib/server/yahoo";

export const dynamic = "force-dynamic";

function readByokHeaders(request: NextRequest): EquityByokContext {
  return {
    twelveDataKey: request.headers.get("x-twelvedata-api-key")?.trim() || undefined,
    alpacaKey: request.headers.get("x-alpaca-key")?.trim() || undefined,
    alpacaSecret: request.headers.get("x-alpaca-secret")?.trim() || undefined,
  };
}

/**
 * Legal BYOK equity proxy (Twelve Data for global/EU/US, Alpaca IEX for US stocks):
 *   ?kind=chart&symbol=SAP.DE&interval=15m&period1=<s>&period2=<s>&extended=1
 *   ?kind=spark&symbols=AAPL,SAP.DE
 *   ?kind=search&q=sap
 */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const kind = q.get("kind");
  const byok = readByokHeaders(request);
  try {
    switch (kind) {
      case "chart": {
        const rawPeriod1 = q.get("period1");
        const rawPeriod2 = q.get("period2");
        const rawExtended = q.get("extended");
        const period1 = Number(rawPeriod1);
        const period2 = Number(rawPeriod2);
        if (
          rawPeriod1 === null ||
          rawPeriod2 === null ||
          rawPeriod1 === "" ||
          rawPeriod2 === "" ||
          !Number.isFinite(period1) ||
          !Number.isFinite(period2)
        ) {
          return NextResponse.json({ error: "Invalid time window." }, { status: 400 });
        }
        if (rawExtended !== null && rawExtended !== "" && rawExtended !== "0" && rawExtended !== "1") {
          return NextResponse.json({ error: "Invalid extended flag." }, { status: 400 });
        }
        const chart = await yahooChart(
          {
            ticker: (q.get("symbol") ?? "").toUpperCase(),
            interval: q.get("interval") ?? "",
            period1,
            period2,
            extended: rawExtended === "1",
          },
          fetch,
          byok,
        );
        return NextResponse.json({
          meta: chart.meta,
          rows: chart.bars.map((b) => [b.time, b.open, b.high, b.low, b.close, b.volume]),
          adj: chart.adjClose,
          events: chart.events,
        });
      }
      case "spark": {
        const symbols = (q.get("symbols") ?? "").trim();
        if (!symbols) {
          return NextResponse.json({ error: "Symbols required." }, { status: 400 });
        }
        if (symbols.length > 512) {
          return NextResponse.json({ error: "Symbols list too long." }, { status: 400 });
        }
        return NextResponse.json({
          quotes: await yahooSpark(symbols.toUpperCase().split(","), fetch, byok),
        });
      }
      case "search": {
        const query = q.get("q") ?? "";
        if (query.trim().length > 128) {
          return NextResponse.json({ error: "Search query too long." }, { status: 400 });
        }
        return NextResponse.json({ hits: await yahooSearch(query, fetch, byok) });
      }
      default:
        return NextResponse.json({ error: "Unknown request." }, { status: 400 });
    }
  } catch (error) {
    if (error instanceof YahooValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof ByokRequiredError) {
      return NextResponse.json(
        { error: error.message, byokRequired: true },
        { status: 401 },
      );
    }
    if (error instanceof TwelveDataError) {
      return NextResponse.json(
        { error: error.message, planRestricted: error.planRestricted },
        { status: error.status },
      );
    }
    logError("api.yahoo.error", error, { kind });
    return NextResponse.json(
      { error: "Marktdaten-Anbieter ist aktuell nicht erreichbar." },
      { status: 503 },
    );
  }
}
