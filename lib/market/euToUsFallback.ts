import { IEX_TICKER, tickerOf } from "@/lib/symbolId";
import { expandSearchAliases } from "@/lib/market/symbolAliases";
import { POPULAR } from "@/lib/markets";

export interface UsFallbackResolution {
  /** Original requested non-US / index ticker (e.g. "SAP.DE", "ASML.AS", "NVD.DE"). */
  originalTicker: string;
  /** Official US NYSE / NASDAQ ticker or ETF proxy (e.g. "SAP", "ASML", "NVDA", "EWG"). */
  usTicker: string;
  /** Short human-readable description of the US venue/listing. */
  usVenue: string;
  /** Kind of fallback for clear user messaging. */
  kind: "adr" | "dual-listing" | "index-etf";
}

interface MappingEntry {
  usTicker: string;
  usVenue: string;
  kind: UsFallbackResolution["kind"];
}

/**
 * Curated mapping from European / international exchange tickers & indices to their
 * official NYSE / NASDAQ US listings (ADRs, dual-listings, or liquid US ETF proxies).
 * These US listings work on both Alpaca IEX (Free) and Twelve Data Basic (Free).
 */
const EU_TO_US_MAP: Readonly<Record<string, MappingEntry>> = {
  // Germany (Xetra .DE / Frankfurt .F) — European Blue Chips with NYSE/NASDAQ listings
  "SAP.DE": { usTicker: "SAP", usVenue: "NYSE", kind: "adr" },
  "SAP.F": { usTicker: "SAP", usVenue: "NYSE", kind: "adr" },
  "DBK.DE": { usTicker: "DB", usVenue: "NYSE", kind: "adr" },
  "DBK.F": { usTicker: "DB", usVenue: "NYSE", kind: "adr" },
  "FME.DE": { usTicker: "FMS", usVenue: "NYSE", kind: "adr" },
  "BNTX.DE": { usTicker: "BNTX", usVenue: "NASDAQ", kind: "dual-listing" },
  "22UA.DE": { usTicker: "BNTX", usVenue: "NASDAQ", kind: "dual-listing" },
  "QIA.DE": { usTicker: "QGEN", usVenue: "NYSE", kind: "dual-listing" },
  "LIN.DE": { usTicker: "LIN", usVenue: "NASDAQ", kind: "dual-listing" },
  "BIRK.DE": { usTicker: "BIRK", usVenue: "NYSE", kind: "dual-listing" },

  // Germany Xetra dual-listings of European & US mega-caps
  "ASME.DE": { usTicker: "ASML", usVenue: "NASDAQ", kind: "dual-listing" },
  "NOV.DE": { usTicker: "NVO", usVenue: "NYSE", kind: "adr" },
  "R6C0.DE": { usTicker: "SHEL", usVenue: "NYSE", kind: "adr" },
  "BPE5.DE": { usTicker: "BP", usVenue: "NYSE", kind: "adr" },
  "SNW.DE": { usTicker: "SNY", usVenue: "NASDAQ", kind: "adr" },
  "TOTB.DE": { usTicker: "TTE", usVenue: "NYSE", kind: "adr" },
  "NOT.DE": { usTicker: "NVS", usVenue: "NYSE", kind: "adr" },
  "UBRA.DE": { usTicker: "UBS", usVenue: "NYSE", kind: "dual-listing" },
  "NVD.DE": { usTicker: "NVDA", usVenue: "NASDAQ", kind: "dual-listing" },
  "NVD.F": { usTicker: "NVDA", usVenue: "NASDAQ", kind: "dual-listing" },
  "APC.DE": { usTicker: "AAPL", usVenue: "NASDAQ", kind: "dual-listing" },
  "MSF.DE": { usTicker: "MSFT", usVenue: "NASDAQ", kind: "dual-listing" },
  "TL0.DE": { usTicker: "TSLA", usVenue: "NASDAQ", kind: "dual-listing" },
  "AMZ.DE": { usTicker: "AMZN", usVenue: "NASDAQ", kind: "dual-listing" },
  "ABEA.DE": { usTicker: "GOOGL", usVenue: "NASDAQ", kind: "dual-listing" },
  "ABEC.DE": { usTicker: "GOOG", usVenue: "NASDAQ", kind: "dual-listing" },
  "FB2A.DE": { usTicker: "META", usVenue: "NASDAQ", kind: "dual-listing" },
  "AMD.DE": { usTicker: "AMD", usVenue: "NASDAQ", kind: "dual-listing" },
  "NFC.DE": { usTicker: "NFLX", usVenue: "NASDAQ", kind: "dual-listing" },
  "PTX.DE": { usTicker: "PLTR", usVenue: "NASDAQ", kind: "dual-listing" },
  "1QZ.DE": { usTicker: "COIN", usVenue: "NASDAQ", kind: "dual-listing" },
  "MSTR.DE": { usTicker: "MSTR", usVenue: "NASDAQ", kind: "dual-listing" },
  "INL.DE": { usTicker: "INTC", usVenue: "NASDAQ", kind: "dual-listing" },
  "1BR.DE": { usTicker: "AVGO", usVenue: "NASDAQ", kind: "dual-listing" },
  "ORCL.DE": { usTicker: "ORCL", usVenue: "NYSE", kind: "dual-listing" },
  "BRYN.DE": { usTicker: "BRK.B", usVenue: "NYSE", kind: "dual-listing" },
  "DIS.DE": { usTicker: "DIS", usVenue: "NYSE", kind: "dual-listing" },
  "KO.DE": { usTicker: "KO", usVenue: "NYSE", kind: "dual-listing" },
  "MCD.DE": { usTicker: "MCD", usVenue: "NYSE", kind: "dual-listing" },
  "JNJ.DE": { usTicker: "JNJ", usVenue: "NYSE", kind: "dual-listing" },
  "V.DE": { usTicker: "V", usVenue: "NYSE", kind: "dual-listing" },
  "MA.DE": { usTicker: "MA", usVenue: "NYSE", kind: "dual-listing" },
  "JPM.DE": { usTicker: "JPM", usVenue: "NYSE", kind: "dual-listing" },
  "BAC.DE": { usTicker: "BAC", usVenue: "NYSE", kind: "dual-listing" },
  "XOM.DE": { usTicker: "XOM", usVenue: "NYSE", kind: "dual-listing" },
  "WMT.DE": { usTicker: "WMT", usVenue: "NYSE", kind: "dual-listing" },
  "PG.DE": { usTicker: "PG", usVenue: "NYSE", kind: "dual-listing" },
  "NKE.DE": { usTicker: "NKE", usVenue: "NYSE", kind: "dual-listing" },
  "SBUX.DE": { usTicker: "SBUX", usVenue: "NASDAQ", kind: "dual-listing" },
  "PYPL.DE": { usTicker: "PYPL", usVenue: "NASDAQ", kind: "dual-listing" },
  "UBER.DE": { usTicker: "UBER", usVenue: "NYSE", kind: "dual-listing" },
  "ABNB.DE": { usTicker: "ABNB", usVenue: "NASDAQ", kind: "dual-listing" },
  "CRM.DE": { usTicker: "CRM", usVenue: "NYSE", kind: "dual-listing" },
  "ADBE.DE": { usTicker: "ADBE", usVenue: "NASDAQ", kind: "dual-listing" },
  "CSCO.DE": { usTicker: "CSCO", usVenue: "NASDAQ", kind: "dual-listing" },
  "IBM.DE": { usTicker: "IBM", usVenue: "NYSE", kind: "dual-listing" },
  "QCOM.DE": { usTicker: "QCOM", usVenue: "NASDAQ", kind: "dual-listing" },
  "MU.DE": { usTicker: "MU", usVenue: "NASDAQ", kind: "dual-listing" },
  "ARM.DE": { usTicker: "ARM", usVenue: "NASDAQ", kind: "dual-listing" },
  "SMCI.DE": { usTicker: "SMCI", usVenue: "NASDAQ", kind: "dual-listing" },
  "SPOT.DE": { usTicker: "SPOT", usVenue: "NYSE", kind: "dual-listing" },

  // Netherlands (Euronext Amsterdam .AS)
  "ASML.AS": { usTicker: "ASML", usVenue: "NASDAQ", kind: "dual-listing" },
  "SHELL.AS": { usTicker: "SHEL", usVenue: "NYSE", kind: "adr" },
  "UNA.AS": { usTicker: "UL", usVenue: "NYSE", kind: "adr" },
  "INGA.AS": { usTicker: "ING", usVenue: "NYSE", kind: "adr" },
  "PHIA.AS": { usTicker: "PHG", usVenue: "NYSE", kind: "adr" },
  "PHG.AS": { usTicker: "PHG", usVenue: "NYSE", kind: "adr" },
  "MT.AS": { usTicker: "MT", usVenue: "NYSE", kind: "dual-listing" },
  "AGN.AS": { usTicker: "AEG", usVenue: "NYSE", kind: "dual-listing" },
  "GLPG.AS": { usTicker: "GLPG", usVenue: "NASDAQ", kind: "adr" },

  // UK (London Stock Exchange .L)
  "AZN.L": { usTicker: "AZN", usVenue: "NASDAQ", kind: "adr" },
  "SHEL.L": { usTicker: "SHEL", usVenue: "NYSE", kind: "adr" },
  "BP.L": { usTicker: "BP", usVenue: "NYSE", kind: "adr" },
  "ULVR.L": { usTicker: "UL", usVenue: "NYSE", kind: "adr" },
  "GSK.L": { usTicker: "GSK", usVenue: "NYSE", kind: "adr" },
  "HSBA.L": { usTicker: "HSBC", usVenue: "NYSE", kind: "adr" },
  "BARC.L": { usTicker: "BCS", usVenue: "NYSE", kind: "adr" },
  "RIO.L": { usTicker: "RIO", usVenue: "NYSE", kind: "adr" },
  "BATS.L": { usTicker: "BTI", usVenue: "NYSE", kind: "adr" },
  "DGE.L": { usTicker: "DEO", usVenue: "NYSE", kind: "adr" },
  "REL.L": { usTicker: "RELX", usVenue: "NYSE", kind: "adr" },
  "VOD.L": { usTicker: "VOD", usVenue: "NASDAQ", kind: "adr" },
  "NG.L": { usTicker: "NGG", usVenue: "NYSE", kind: "adr" },
  "NWG.L": { usTicker: "NWG", usVenue: "NYSE", kind: "adr" },
  "LLOY.L": { usTicker: "LYG", usVenue: "NYSE", kind: "adr" },
  "IHG.L": { usTicker: "IHG", usVenue: "NYSE", kind: "adr" },
  "PRU.L": { usTicker: "PUK", usVenue: "NYSE", kind: "adr" },
  "FERG.L": { usTicker: "FERG", usVenue: "NYSE", kind: "dual-listing" },
  "CRH.L": { usTicker: "CRH", usVenue: "NYSE", kind: "dual-listing" },
  "FLTR.L": { usTicker: "FLUT", usVenue: "NYSE", kind: "dual-listing" },
  "PSON.L": { usTicker: "PSO", usVenue: "NYSE", kind: "adr" },
  "SN.L": { usTicker: "SNN", usVenue: "NYSE", kind: "adr" },
  "WPP.L": { usTicker: "WPP", usVenue: "NYSE", kind: "adr" },
  "CCL.L": { usTicker: "CCL", usVenue: "NYSE", kind: "dual-listing" },
  "ARM.L": { usTicker: "ARM", usVenue: "NASDAQ", kind: "dual-listing" },

  // France (Euronext Paris .PA)
  "SAN.PA": { usTicker: "SNY", usVenue: "NASDAQ", kind: "adr" },
  "TTE.PA": { usTicker: "TTE", usVenue: "NYSE", kind: "adr" },
  "STLAP.PA": { usTicker: "STLA", usVenue: "NYSE", kind: "dual-listing" },
  "STMPA.PA": { usTicker: "STM", usVenue: "NYSE", kind: "dual-listing" },

  // Switzerland (SIX .SW)
  "NOVN.SW": { usTicker: "NVS", usVenue: "NYSE", kind: "adr" },
  "UBSG.SW": { usTicker: "UBS", usVenue: "NYSE", kind: "dual-listing" },
  "ALC.SW": { usTicker: "ALC", usVenue: "NYSE", kind: "dual-listing" },
  "ONON.SW": { usTicker: "ONON", usVenue: "NYSE", kind: "dual-listing" },
  "LOGN.SW": { usTicker: "LOGI", usVenue: "NASDAQ", kind: "dual-listing" },

  // Denmark / Sweden / Finland / Norway
  "NOVO-B.CO": { usTicker: "NVO", usVenue: "NYSE", kind: "adr" },
  "GMAB.CO": { usTicker: "GMAB", usVenue: "NASDAQ", kind: "adr" },
  "AZN.ST": { usTicker: "AZN", usVenue: "NASDAQ", kind: "adr" },
  "SPOT.ST": { usTicker: "SPOT", usVenue: "NYSE", kind: "dual-listing" },
  "ERIC-B.ST": { usTicker: "ERIC", usVenue: "NASDAQ", kind: "adr" },
  "NOKIA.HE": { usTicker: "NOK", usVenue: "NYSE", kind: "adr" },
  "EQNR.OL": { usTicker: "EQNR", usVenue: "NYSE", kind: "adr" },

  // Italy / Spain / Belgium / Ireland
  "RACE.MI": { usTicker: "RACE", usVenue: "NYSE", kind: "dual-listing" },
  "STLAM.MI": { usTicker: "STLA", usVenue: "NYSE", kind: "dual-listing" },
  "STMMI.MI": { usTicker: "STM", usVenue: "NYSE", kind: "dual-listing" },
  "ENI.MI": { usTicker: "E", usVenue: "NYSE", kind: "adr" },
  "SAN.MC": { usTicker: "SAN", usVenue: "NYSE", kind: "adr" },
  "BBVA.MC": { usTicker: "BBVA", usVenue: "NYSE", kind: "adr" },
  "TEF.MC": { usTicker: "TEF", usVenue: "NYSE", kind: "adr" },
  "ABI.BR": { usTicker: "BUD", usVenue: "NYSE", kind: "adr" },
  "ARGX.BR": { usTicker: "ARGX", usVenue: "NASDAQ", kind: "adr" },
  "RYA.IR": { usTicker: "RYAAY", usVenue: "NASDAQ", kind: "adr" },

  // Major European & Global Indices -> Liquid US ETF proxies (available on Free plans)
  "^GDAXI": { usTicker: "EWG", usVenue: "NYSE Arca · Germany ETF", kind: "index-etf" },
  "^STOXX50E": { usTicker: "FEZ", usVenue: "NYSE Arca · EuroStoxx 50 ETF", kind: "index-etf" },
  "^FTSE": { usTicker: "EWU", usVenue: "NYSE Arca · UK ETF", kind: "index-etf" },
  "^FCHI": { usTicker: "EWQ", usVenue: "NYSE Arca · France ETF", kind: "index-etf" },
  "^N225": { usTicker: "EWJ", usVenue: "NYSE Arca · Japan ETF", kind: "index-etf" },
  "^GSPC": { usTicker: "SPY", usVenue: "NYSE Arca · S&P 500 ETF", kind: "index-etf" },
  "^NDX": { usTicker: "QQQ", usVenue: "NASDAQ · Nasdaq-100 ETF", kind: "index-etf" },
  "^IXIC": { usTicker: "QQQ", usVenue: "NASDAQ · Nasdaq-100 ETF", kind: "index-etf" },
  "^DJI": { usTicker: "DIA", usVenue: "NYSE Arca · Dow Jones ETF", kind: "index-etf" },
  "^RUT": { usTicker: "IWM", usVenue: "NYSE Arca · Russell 2000 ETF", kind: "index-etf" },
};

const NON_US_EXCHANGE_SUFFIX = /\.(?:DE|F|L|PA|AS|SW|MI|MC|ST|CO|OL|HE|BR|VI|IR|TO|T|HK|AX|SS|SZ)$/i;

const KNOWN_US_TICKERS: ReadonlySet<string> = (() => {
  const out = new Set<string>();
  for (const item of [...(POPULAR.stock ?? []), ...(POPULAR.etf ?? [])]) {
    const sym = item.ticker.trim().toUpperCase();
    if (IEX_TICKER.test(sym)) out.add(sym);
  }
  for (const entry of Object.values(EU_TO_US_MAP)) {
    if (IEX_TICKER.test(entry.usTicker)) out.add(entry.usTicker);
  }
  return out;
})();

/** Returns true if the Twelve Data plan category is a paid tier that includes European/global exchanges. */
export function isPaidTwelveDataPlan(planCategory?: string | null): boolean {
  if (!planCategory) return false;
  const norm = planCategory.trim().toLowerCase();
  if (!norm || norm === "basic" || norm === "free") return false;
  return /(grow|pro|ultra|enterprise|business)/i.test(norm);
}

/** Returns true for non-US exchange tickers (e.g. `SAP.DE`, `ASML.AS`, `AZN.L`) or cash indices (`^GDAXI`). */
export function isNonUsListingTicker(rawSymbolOrTicker: string): boolean {
  const ticker = tickerOf(rawSymbolOrTicker).trim().toUpperCase();
  return NON_US_EXCHANGE_SUFFIX.test(ticker) || ticker.startsWith("^");
}

/**
 * Resolves a European/international exchange ticker or cash index to an equivalent US
 * NYSE/NASDAQ listing or liquid US ETF proxy that works on Alpaca IEX and Twelve Data Free.
 * Returns `null` if the ticker is already a US ticker, Forex pair, or has no known US listing.
 */
export function resolveUsFallbackTicker(rawSymbolOrTicker: string): UsFallbackResolution | null {
  const ticker = tickerOf(rawSymbolOrTicker).trim().toUpperCase();
  if (!ticker || !isNonUsListingTicker(ticker)) return null;

  const direct = EU_TO_US_MAP[ticker];
  if (direct) {
    return {
      originalTicker: ticker,
      usTicker: direct.usTicker,
      usVenue: direct.usVenue,
      kind: direct.kind,
    };
  }

  // Try Frankfurt/Xetra sibling suffix (e.g. `FOO.F` <-> `FOO.DE`)
  if (ticker.endsWith(".F")) {
    const de = EU_TO_US_MAP[`${ticker.slice(0, -2)}.DE`];
    if (de) {
      return { originalTicker: ticker, usTicker: de.usTicker, usVenue: de.usVenue, kind: de.kind };
    }
  }

  // Same-ticker EU dual-listing of a known US stock/ETF (e.g. AAPL.DE, AAPL.SW, NVDA.DE, TSLA.L, SAP.PA)
  if (NON_US_EXCHANGE_SUFFIX.test(ticker)) {
    const stem = ticker.replace(NON_US_EXCHANGE_SUFFIX, "");
    if (stem && KNOWN_US_TICKERS.has(stem)) {
      return {
        originalTicker: ticker,
        usTicker: stem,
        usVenue: "US Listing (NYSE/NASDAQ)",
        kind: "dual-listing",
      };
    }

    // Dynamic fallback via symbolAliases (catches all registered Xetra dual-listings of US equities)
    const expanded = expandSearchAliases(ticker);
    for (const candidate of expanded.canonicalTickers) {
      if (candidate !== ticker && IEX_TICKER.test(candidate)) {
        return {
          originalTicker: ticker,
          usTicker: candidate,
          usVenue: "US Listing",
          kind: "dual-listing",
        };
      }
    }
  }

  return null;
}
