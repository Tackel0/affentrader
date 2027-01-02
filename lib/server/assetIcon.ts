import { resolveAssetIconKey, type AssetIconCategory, type AssetIconDescriptor } from "../assetIcon";

export interface ResolvedAssetIcon {
  body: Buffer;
  contentType: "image/svg+xml; charset=utf-8" | "image/png" | "image/webp";
  /** True when a real brand/asset icon or bespoke local vector artwork was resolved (long 7-day browser cache). */
  authentic: boolean;
}

const MAX_CACHE_ENTRIES = 800;
const AUTHENTIC_TTL_MS = 24 * 60 * 60 * 1000;
const FALLBACK_TTL_MS = 10 * 60 * 1000;
const MAX_UPSTREAM_BYTES = 96 * 1024;
const FETCH_TIMEOUT_MS = 3500;

interface CacheEntry {
  icon: ResolvedAssetIcon;
  expiresAt: number;
}

const iconCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<ResolvedAssetIcon>>();

const FX_COLORS: Record<string, { bg: string; fg: string; ring: string }> = {
  EUR: { bg: "#003399", fg: "#FFCC00", ring: "#2958C7" },
  USD: { bg: "#1B3B6F", fg: "#FFFFFF", ring: "#D62828" },
  GBP: { bg: "#012169", fg: "#FFFFFF", ring: "#C8102E" },
  JPY: { bg: "#F4F6FA", fg: "#BC002D", ring: "#BC002D" },
  CHF: { bg: "#D52B1E", fg: "#FFFFFF", ring: "#FFFFFF" },
  AUD: { bg: "#00247D", fg: "#FFFFFF", ring: "#F7B500" },
  CAD: { bg: "#C8102E", fg: "#FFFFFF", ring: "#FFFFFF" },
  NZD: { bg: "#00247D", fg: "#FFFFFF", ring: "#CC142B" },
  SEK: { bg: "#006AA7", fg: "#FECC00", ring: "#FECC00" },
  NOK: { bg: "#BA0C2F", fg: "#FFFFFF", ring: "#00205B" },
  CNH: { bg: "#DE2910", fg: "#FFDE00", ring: "#FFDE00" },
};

const PALETTE: readonly [string, string][] = [
  ["#2962FF", "#1538A6"],
  ["#089981", "#055B4C"],
  ["#F7931A", "#B56207"],
  ["#7C3AED", "#4C1D95"],
  ["#E11D48", "#881337"],
  ["#0284C7", "#075985"],
  ["#D97706", "#92400E"],
  ["#16A34A", "#14532D"],
  ["#DB2777", "#831843"],
  ["#4F46E5", "#312E81"],
];

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function hashCode(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Validate and normalize upstream SVG (blocks active content and ensures viewBox so <img> scales cleanly). */
export function sanitizeAndNormalizeSvg(raw: string): string | null {
  const cleaned = raw.replace(/<!--[\s\S]*?-->/g, "").trim();
  if (!cleaned.startsWith("<svg") || !cleaned.includes("</svg>")) return null;
  if (/<(?:script|foreignObject|iframe|object|embed|audio|video|animate|set)\b/i.test(cleaned)) return null;
  if (/\son[a-z]+\s*=/i.test(cleaned)) return null;
  if (/javascript\s*:|data\s*:\s*text\/html|xlink:href\s*=\s*["']\s*https?:/i.test(cleaned)) return null;
  if (/\shref\s*=\s*["']\s*https?:/i.test(cleaned)) return null;

  const openTagMatch = cleaned.match(/^<svg\b[^>]*>/i);
  if (!openTagMatch) return null;
  const openTag = openTagMatch[0];
  if (!/\bviewBox\s*=/i.test(openTag)) {
    const w = openTag.match(/\bwidth\s*=\s*["'](\d+(?:\.\d+)?)["']/i)?.[1] ?? "56";
    const h = openTag.match(/\bheight\s*=\s*["'](\d+(?:\.\d+)?)["']/i)?.[1] ?? "56";
    const patched = openTag.replace(/^<svg\b/i, `<svg viewBox="0 0 ${w} ${h}"`);
    return patched + cleaned.slice(openTag.length);
  }
  return cleaned;
}

/** Bespoke crisp local vector icons for commodities, indices, and Forex pairs (100% locally generated, zero third-party logo scraping). */
function builtInArtworkSvg(desc: AssetIconDescriptor): string | null {
  if (desc.category === "commodity") {
    if (desc.code === "GOLD") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FACC15"/><stop offset="100%" stop-color="#A16207"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><polygon points="15,38 20,21 36,21 41,38" fill="#FEF08A" stroke="#854D0E" stroke-width="2"/><text x="28" y="34" text-anchor="middle" fill="#713F12" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="13">Au</text></svg>`;
    }
    if (desc.code === "SILVER") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#475569"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><polygon points="15,38 20,21 36,21 41,38" fill="#F1F5F9" stroke="#334155" stroke-width="2"/><text x="28" y="34" text-anchor="middle" fill="#1E293B" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="13">Ag</text></svg>`;
    }
    if (desc.code === "OIL") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="100%" stop-color="#0F172A"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><path d="M28 11C28 11 16 26 16 34a12 12 0 0 0 24 0c0-8-12-23-12-23z" fill="#38BDF8" opacity=".9"/></svg>`;
    }
    if (desc.code === "GAS") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0284C7"/><stop offset="100%" stop-color="#1E3A8A"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><path d="M28 11c5 8 11 13 11 22a11 11 0 1 1-22 0c0-6 4-11 6-15 1 4 3 5 5 3 1-3 0-6 0-10z" fill="#7DD3FC"/></svg>`;
    }
    if (desc.code === "COPPER") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#EA580C"/><stop offset="100%" stop-color="#7C2D12"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><text x="28" y="36" text-anchor="middle" fill="#FFEDD5" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="22">Cu</text></svg>`;
    }
    if (desc.code === "PLATINUM") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#94A3B8"/><stop offset="100%" stop-color="#334155"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><text x="28" y="36" text-anchor="middle" fill="#F8FAFC" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="22">Pt</text></svg>`;
    }
    if (desc.code === "CORN") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#F59E0B"/><stop offset="100%" stop-color="#B45309"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><ellipse cx="28" cy="24" rx="8.5" ry="13.5" fill="#FDE68A" stroke="#92400E" stroke-width="1.6"/><path d="M23 18h10M21.5 23h13M22 28h12M28 11v25" stroke="#D97706" stroke-width="1.3"/><path d="M28 38c-7 0-12-5-13-12 5 2 9 5 13 12zm0 0c7 0 12-5 13-12-5 2-9 5-13 12z" fill="#15803D"/><path d="M28 37v8" stroke="#14532D" stroke-width="2.6" stroke-linecap="round"/></svg>`;
    }
    if (desc.code === "WHEAT") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#D97706"/><stop offset="100%" stop-color="#78350F"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><path d="M28 11v34" stroke="#FEF3C7" stroke-width="2.4" stroke-linecap="round"/><g fill="#FDE68A"><ellipse cx="22.5" cy="18" rx="3.2" ry="5.5" transform="rotate(-32 22.5 18)"/><ellipse cx="33.5" cy="18" rx="3.2" ry="5.5" transform="rotate(32 33.5 18)"/><ellipse cx="22" cy="26" rx="3.3" ry="5.5" transform="rotate(-32 22 26)"/><ellipse cx="34" cy="26" rx="3.3" ry="5.5" transform="rotate(32 34 26)"/><ellipse cx="22.5" cy="34" rx="3.2" ry="5.5" transform="rotate(-32 22.5 34)"/><ellipse cx="33.5" cy="34" rx="3.2" ry="5.5" transform="rotate(32 33.5 34)"/></g></svg>`;
    }
    if (desc.code === "SOY") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#16A34A"/><stop offset="100%" stop-color="#14532D"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><path d="M16 37c4-14 14-21 24-21-1 11-8 21-24 21z" fill="#86EFAC"/><circle cx="24" cy="31" r="3.4" fill="#15803D"/><circle cx="30.5" cy="26" r="3.4" fill="#15803D"/><circle cx="36" cy="21" r="2.8" fill="#15803D"/></svg>`;
    }
  }

  if (desc.category === "index") {
    if (desc.code === "SPX") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#DC2626"/><stop offset="100%" stop-color="#7F1D1D"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><text x="28" y="34" text-anchor="middle" fill="#FFF" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="18">500</text></svg>`;
    }
    if (desc.code === "NDX") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0284C7"/><stop offset="100%" stop-color="#0C4A6E"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><text x="28" y="34" text-anchor="middle" fill="#FFF" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="18">100</text></svg>`;
    }
    if (desc.code === "DAX") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><rect width="56" height="19" fill="#111827"/><rect y="19" width="56" height="18" fill="#DC2626"/><rect y="37" width="56" height="19" fill="#EAB308"/><text x="28" y="34" text-anchor="middle" fill="#FFF" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="17">DAX</text></svg>`;
    }
    if (desc.code === "FTSE") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><rect width="56" height="56" fill="#012169"/><path d="M0 0l56 56M56 0L0 56" stroke="#FFF" stroke-width="6" opacity=".35"/><path d="M28 0v56M0 28h56" stroke="#C8102E" stroke-width="8" opacity=".45"/><text x="28" y="34" text-anchor="middle" fill="#FFF" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="16">UK100</text></svg>`;
    }
    if (desc.code === "VIX") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#EF4444"/><stop offset="100%" stop-color="#7F1D1D"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><polyline points="7,31 16,31 22,16 29,40 35,22 40,31 49,31" fill="none" stroke="#FFF" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    }
    if (desc.code === "DXY") {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#15803D"/><stop offset="100%" stop-color="#052E16"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><text x="28" y="36" text-anchor="middle" fill="#FDE68A" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="25">$</text></svg>`;
    }
  }

  if (desc.category === "forex" && desc.code.length === 6) {
    const a = desc.code.slice(0, 3);
    const b = desc.code.slice(3, 6);
    const ca = FX_COLORS[a] ?? { bg: "#1E3A8A", fg: "#FFFFFF", ring: "#60A5FA" };
    const cb = FX_COLORS[b] ?? { bg: "#0F766E", fg: "#FFFFFF", ring: "#5EEAD4" };
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><rect width="56" height="56" fill="${ca.bg}"/><polygon points="56,0 56,56 0,56" fill="${cb.bg}"/><line x1="0" y1="56" x2="56" y2="0" stroke="rgba(255,255,255,0.45)" stroke-width="2"/><text x="16" y="23" text-anchor="middle" fill="${ca.fg}" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="13">${escapeXml(a)}</text><text x="40" y="43" text-anchor="middle" fill="${cb.fg}" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="13">${escapeXml(b)}</text></svg>`;
  }

  if (desc.category === "equity") {
    const etfBadge = builtInEtfSvg(desc.code);
    if (etfBadge) return etfBadge;
  }

  return null;
}

const ETF_BADGES: Record<string, { label: string; sub: string; c1: string; c2: string }> = {
  SPY: { label: "SPY", sub: "500", c1: "#16A34A", c2: "#14532D" },
  VOO: { label: "VOO", sub: "500", c1: "#B91C1C", c2: "#7F1D1D" },
  IVV: { label: "IVV", sub: "500", c1: "#0F172A", c2: "#334155" },
  QQQ: { label: "QQQ", sub: "100", c1: "#0284C7", c2: "#1E3A8A" },
  QQQM: { label: "QQQ", sub: "MINI", c1: "#0369A1", c2: "#1E3A8A" },
  DIA: { label: "DIA", sub: "30", c1: "#2563EB", c2: "#1E3A8A" },
  IWM: { label: "IWM", sub: "2000", c1: "#7C3AED", c2: "#4C1D95" },
  VTI: { label: "VTI", sub: "US", c1: "#B91C1C", c2: "#450A0A" },
  VT: { label: "VT", sub: "ALL", c1: "#DC2626", c2: "#7F1D1D" },
  SCHD: { label: "SCHD", sub: "DIV", c1: "#0284C7", c2: "#075985" },
  TLT: { label: "TLT", sub: "20Y", c1: "#0F766E", c2: "#134E4A" },
  GLD: { label: "GLD", sub: "Au", c1: "#EAB308", c2: "#854D0E" },
  SLV: { label: "SLV", sub: "Ag", c1: "#94A3B8", c2: "#334155" },
  EWG: { label: "EWG", sub: "DE", c1: "#DC2626", c2: "#111827" },
  EWU: { label: "EWU", sub: "UK", c1: "#1D4ED8", c2: "#1E3A8A" },
  VGK: { label: "VGK", sub: "EU", c1: "#1E40AF", c2: "#172554" },
  SMH: { label: "SMH", sub: "SEMI", c1: "#0891B2", c2: "#164E63" },
  SOXX: { label: "SOXX", sub: "SEMI", c1: "#4F46E5", c2: "#312E81" },
  ARKK: { label: "ARK", sub: "INNV", c1: "#6D28D9", c2: "#2E1065" },
  IBIT: { label: "IBIT", sub: "BTC", c1: "#F7931A", c2: "#9A3412" },
  FBTC: { label: "FBTC", sub: "BTC", c1: "#15803D", c2: "#14532D" },
  XLF: { label: "XLF", sub: "FIN", c1: "#1D4ED8", c2: "#1E3A8A" },
  XLE: { label: "XLE", sub: "NRG", c1: "#D97706", c2: "#78350F" },
  XLK: { label: "XLK", sub: "TECH", c1: "#0284C7", c2: "#0C4A6E" },
  XLV: { label: "XLV", sub: "HLTH", c1: "#0D9488", c2: "#115E59" },
};

function builtInEtfSvg(code: string): string | null {
  const spec = ETF_BADGES[code];
  if (!spec) return null;
  const fs = spec.label.length >= 4 ? 13 : 15;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${spec.c1}"/><stop offset="100%" stop-color="${spec.c2}"/></linearGradient></defs><rect width="56" height="56" fill="url(#g)"/><text x="28" y="29" text-anchor="middle" fill="#FFFFFF" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="${fs}" letter-spacing="-0.3">${escapeXml(spec.label)}</text><text x="28" y="43" text-anchor="middle" fill="rgba(255,255,255,0.78)" font-family="system-ui,-apple-system,sans-serif" font-weight="700" font-size="9.5" letter-spacing="0.6">${escapeXml(spec.sub)}</text></svg>`;
}

/** Regional/European tickers mapped to their canonical primary icon ticker. */
const EQUITY_ICON_ALIAS: Record<string, string> = {
  "SAP.DE": "SAP",
  "ASML.AS": "ASML",
  "NOVO-B.CO": "NVO",
  "AZN.L": "AZN",
  "SHEL.L": "SHEL",
  "BP.L": "BP",
  "HSBA.L": "HSBC",
  "ULVR.L": "UL",
  "RIO.L": "RIO",
  "GSK.L": "GSK",
  "NVD.DE": "NVDA",
  "APC.DE": "AAPL",
  "MSF.DE": "MSFT",
  "AMZ.DE": "AMZN",
  "TL0.DE": "TSLA",
  "ABEA.DE": "GOOGL",
  "FB2A.DE": "META",
  "RACE.MI": "RACE",
  "NESN.SW": "NSRGY",
  "NOVN.SW": "NVS",
  "ROG.SW": "RHHBY",
  "9988.HK": "BABA",
  "0700.HK": "TCEHY",
  "7203.T": "TM",
  "6758.T": "SONY",
  "BRK.B": "BRKB",
  "BRK-B": "BRKB",
  "BRK.A": "BRKB",
  "BF.B": "BFB",
  "BF-B": "BFB",
};

/** CC0 1.0 Public Domain Simple Icons slugs + brand colors for equities missing from nvstly/icons (EU/DAX + fallback). */
const SIMPLE_ICON_BRANDS: Record<string, { slug: string; c1: string; c2: string }> = {
  AVGO: { slug: "broadcom", c1: "#CC092F", c2: "#7F051D" },
  SIE: { slug: "siemens", c1: "#009999", c2: "#005959" },
  ENR: { slug: "siemens", c1: "#7B2CBF", c2: "#3C096C" },
  BMW: { slug: "bmw", c1: "#1C69D4", c2: "#0E366D" },
  VOW3: { slug: "volkswagen", c1: "#151F5D", c2: "#0A1030" },
  VOW: { slug: "volkswagen", c1: "#151F5D", c2: "#0A1030" },
  P911: { slug: "porsche", c1: "#B12B28", c2: "#5C1514" },
  PAH3: { slug: "porsche", c1: "#B12B28", c2: "#5C1514" },
  ADS: { slug: "adidas", c1: "#18181B", c2: "#09090B" },
  AIR: { slug: "airbus", c1: "#00205B", c2: "#001030" },
  DHL: { slug: "dhl", c1: "#D40511", c2: "#8F030B" },
  DBK: { slug: "deutschebank", c1: "#0018A8", c2: "#000E63" },
  DB: { slug: "deutschebank", c1: "#0018A8", c2: "#000E63" },
  ZAL: { slug: "zalando", c1: "#FF6900", c2: "#B84B00" },
  DTE: { slug: "tmobile", c1: "#E20074", c2: "#8A0047" },
  TMUS: { slug: "tmobile", c1: "#E20074", c2: "#8A0047" },
  LHA: { slug: "lufthansa", c1: "#05164D", c2: "#020A26" },
  CBK: { slug: "commerzbank", c1: "#EAB308", c2: "#92400E" },
  MBG: { slug: "mercedes", c1: "#1F2937", c2: "#090D16" },
  SHEL: { slug: "shell", c1: "#DD1D21", c2: "#8F1114" },
  TTE: { slug: "totalenergies", c1: "#EE2737", c2: "#8F131E" },
  SAN: { slug: "santander", c1: "#EC0000", c2: "#8F0000" },
  VOD: { slug: "vodafone", c1: "#E60000", c2: "#8A0000" },
  BARC: { slug: "barclays", c1: "#00AEEF", c2: "#006991" },
  HSBC: { slug: "hsbc", c1: "#DB0011", c2: "#80000A" },
  UBS: { slug: "ubs", c1: "#E60000", c2: "#8A0000" },
  UBSG: { slug: "ubs", c1: "#E60000", c2: "#8A0000" },
  RACE: { slug: "ferrari", c1: "#DC0000", c2: "#850000" },
  TM: { slug: "toyota", c1: "#EB0A1E", c2: "#8F0612" },
  SONY: { slug: "sony", c1: "#18181B", c2: "#09090B" },
  SMSN: { slug: "samsung", c1: "#1428A0", c2: "#0B1659" },
  SAP: { slug: "sap", c1: "#0FAAFF", c2: "#0066B3" },
  AAPL: { slug: "apple", c1: "#27272A", c2: "#09090B" },
  NVDA: { slug: "nvidia", c1: "#76B900", c2: "#466E00" },
  TSLA: { slug: "tesla", c1: "#CC0000", c2: "#7A0000" },
  META: { slug: "meta", c1: "#0668E1", c2: "#043F8A" },
  GOOGL: { slug: "google", c1: "#2563EB", c2: "#1E3A8A" },
  GOOG: { slug: "google", c1: "#2563EB", c2: "#1E3A8A" },
  AMZN: { slug: "amazon", c1: "#FF9900", c2: "#B36B00" },
  AMD: { slug: "amd", c1: "#18181B", c2: "#09090B" },
  INTC: { slug: "intel", c1: "#0071C5", c2: "#004275" },
  NFLX: { slug: "netflix", c1: "#E50914", c2: "#8A050C" },
  SPOT: { slug: "spotify", c1: "#1DB954", c2: "#116E32" },
  UBER: { slug: "uber", c1: "#18181B", c2: "#09090B" },
  PYPL: { slug: "paypal", c1: "#00457C", c2: "#002647" },
  V: { slug: "visa", c1: "#1A1F71", c2: "#0E1140" },
  MA: { slug: "mastercard", c1: "#EB001B", c2: "#9A3412" },
  NKE: { slug: "nike", c1: "#18181B", c2: "#09090B" },
  MCD: { slug: "mcdonalds", c1: "#DA291C", c2: "#8F1A12" },
  SBUX: { slug: "starbucks", c1: "#00704A", c2: "#003D28" },
  KO: { slug: "cocacola", c1: "#F40009", c2: "#910005" },
  SHOP: { slug: "shopify", c1: "#7AB55C", c2: "#476E35" },
  NET: { slug: "cloudflare", c1: "#F38020", c2: "#A3520F" },
  DDOG: { slug: "datadog", c1: "#632CA6", c2: "#391961" },
  SNOW: { slug: "snowflake", c1: "#29B5E8", c2: "#156C8C" },
  QCOM: { slug: "qualcomm", c1: "#3253DC", c2: "#1D3182" },
  CSCO: { slug: "cisco", c1: "#049FD9", c2: "#025E82" },
  ARM: { slug: "arm", c1: "#0091BD", c2: "#005670" },
  BA: { slug: "boeing", c1: "#0033A0", c2: "#001D5C" },
  ABNB: { slug: "airbnb", c1: "#FF5A5F", c2: "#A63236" },
  COIN: { slug: "coinbase", c1: "#0052FF", c2: "#002F94" },
  PLTR: { slug: "palantir", c1: "#18181B", c2: "#09090B" },
  ORCL: { slug: "oracle", c1: "#F80000", c2: "#940000" },
  CRM: { slug: "salesforce", c1: "#00A1E0", c2: "#005D82" },
  ADBE: { slug: "adobe", c1: "#FF0000", c2: "#990000" },
  WMT: { slug: "walmart", c1: "#0071CE", c2: "#00427A" },
};

function wrapSimpleIconSvg(rawSvg: string, c1: string, c2: string): string | null {
  const safe = sanitizeAndNormalizeSvg(rawSvg);
  if (!safe) return null;
  const inner = safe.replace(/^<svg\b[^>]*>/i, "").replace(/<\/svg>\s*$/i, "").replace(/<title>[\s\S]*?<\/title>/gi, "").trim();
  if (!inner) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="56" height="56" fill="url(#bg)"/><g transform="translate(13,13) scale(1.25)" fill="#FFFFFF">${inner}</g></svg>`;
}

/** Deterministic high-contrast vector monogram badge (guarantees HTTP 200, zero third-party trademark scraping, zero broken images). */
export function buildMonogramSvg(desc: AssetIconDescriptor): string {
  const [c1, c2] = PALETTE[hashCode(desc.key) % PALETTE.length];
  const label = (desc.monogram || desc.code || "?").slice(0, 3).toUpperCase();
  const fontSize = label.length === 1 ? 26 : label.length === 2 ? 20 : 15;
  const accent =
    desc.category === "crypto"
      ? `<circle cx="44" cy="12" r="4" fill="rgba(255,255,255,0.32)"/>`
      : desc.category === "commodity"
        ? `<polygon points="44,8 48,14 44,20 40,14" fill="rgba(255,255,255,0.34)"/>`
        : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="56" height="56" fill="url(#bg)"/>${accent}<text x="28" y="35" text-anchor="middle" fill="#FFFFFF" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-weight="700" font-size="${fontSize}" letter-spacing="-0.4">${escapeXml(label)}</text></svg>`;
}

async function fetchIconUrl(url: string, fetcher: typeof fetch): Promise<ResolvedAssetIcon | null> {
  try {
    const res = await fetcher(url, {
      headers: { Accept: "image/svg+xml,image/png,image/webp,*/*;q=0.5" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const rawCt = (res.headers.get("content-type") ?? "").toLowerCase();
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > MAX_UPSTREAM_BYTES) return null;

    if (rawCt.includes("svg") || url.endsWith(".svg")) {
      const normalized = sanitizeAndNormalizeSvg(buf.toString("utf8"));
      if (!normalized) return null;
      return { body: Buffer.from(normalized, "utf8"), contentType: "image/svg+xml; charset=utf-8", authentic: true };
    }
    if (rawCt.includes("png")) {
      return { body: buf, contentType: "image/png", authentic: true };
    }
    if (rawCt.includes("webp")) {
      return { body: buf, contentType: "image/webp", authentic: true };
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchSimpleIconBadge(
  brand: { slug: string; c1: string; c2: string },
  fetcher: typeof fetch,
): Promise<ResolvedAssetIcon | null> {
  try {
    const res = await fetcher(
      `https://cdn.jsdelivr.net/npm/simple-icons@14/icons/${encodeURIComponent(brand.slug)}.svg`,
      {
        headers: { Accept: "image/svg+xml,*/*;q=0.5" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
    );
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const raw = await res.text();
    if (!raw || raw.length > MAX_UPSTREAM_BYTES) return null;
    const wrapped = wrapSimpleIconSvg(raw, brand.c1, brand.c2);
    if (!wrapped) return null;
    return {
      body: Buffer.from(wrapped, "utf8"),
      contentType: "image/svg+xml; charset=utf-8",
      authentic: true,
    };
  } catch {
    return null;
  }
}

async function resolveUncached(desc: AssetIconDescriptor, fetcher: typeof fetch): Promise<ResolvedAssetIcon> {
  const builtIn = builtInArtworkSvg(desc);
  if (builtIn) {
    return { body: Buffer.from(builtIn, "utf8"), contentType: "image/svg+xml; charset=utf-8", authentic: true };
  }

  if (desc.category === "crypto") {
    const safeCode = desc.code.replace(/[^A-Z0-9]/g, "");
    if (safeCode) {
      const ccHit = await fetchIconUrl(
        `https://assets.coincap.io/assets/icons/${encodeURIComponent(safeCode.toLowerCase())}@2x.png`,
        fetcher,
      );
      if (ccHit) return ccHit;
    }
  }

  if (desc.category === "equity") {
    const fullCode = desc.suffix ? `${desc.code}${desc.suffix}` : desc.code;
    const aliased = EQUITY_ICON_ALIAS[fullCode] ?? EQUITY_ICON_ALIAS[desc.code] ?? desc.code;
    const tickerKey = aliased.replace(/[.-]/g, "").replace(/[^A-Z0-9]/g, "");
    if (tickerKey) {
      // 1. MIT-licensed open-source ticker icons (nvstly/icons via jsDelivr)
      const nvstlyHit = await fetchIconUrl(
        `https://cdn.jsdelivr.net/gh/nvstly/icons@main/ticker_icons/${encodeURIComponent(tickerKey)}.png`,
        fetcher,
      );
      if (nvstlyHit) return nvstlyHit;
    }
    // 2. CC0 1.0 Public Domain brand vector icons (simple-icons via jsDelivr)
    const brand = SIMPLE_ICON_BRANDS[aliased] ?? SIMPLE_ICON_BRANDS[desc.code];
    if (brand) {
      const siHit = await fetchSimpleIconBadge(brand, fetcher);
      if (siHit) return siHit;
    }
  }

  // Crisp deterministic local SVG monogram badge for unlisted equities and tokens
  return {
    body: Buffer.from(buildMonogramSvg(desc), "utf8"),
    contentType: "image/svg+xml; charset=utf-8",
    authentic: false,
  };
}

function setCached(key: string, icon: ResolvedAssetIcon) {
  if (iconCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = iconCache.keys().next().value;
    if (oldest) iconCache.delete(oldest);
  }
  iconCache.set(key, {
    icon,
    expiresAt: Date.now() + (icon.authentic ? AUTHENTIC_TTL_MS : FALLBACK_TTL_MS),
  });
}

function parseDescriptorParam(param: string): AssetIconDescriptor | null {
  const trimmed = param.trim();
  if (!trimmed || trimmed.length > 48) return null;
  if (trimmed.includes("..") || trimmed.startsWith("/") || trimmed.endsWith("/")) return null;
  if (!/^[A-Za-z0-9:._^=\/-]+$/.test(trimmed)) return null;

  const canonical = trimmed.match(/^(crypto|equity|commodity|index|forex):([A-Za-z0-9._-]+)$/);
  if (canonical) {
    const category = canonical[1] as AssetIconCategory;
    const rawCode = canonical[2].toUpperCase();
    if (category === "equity") {
      const dot = rawCode.match(/^([A-Z0-9-]+)(\.[A-Z]{1,4})$/);
      if (dot && !(dot[2].length === 2 && (dot[1] === "BRK" || dot[1] === "BF"))) {
        return { key: `equity:${rawCode}`, category, code: dot[1], suffix: dot[2], monogram: dot[1].slice(0, 3) };
      }
      return { key: `equity:${rawCode}`, category, code: rawCode, monogram: rawCode.replace(/\..*$/, "").slice(0, 3) };
    }
    return {
      key: `${category}:${rawCode}`,
      category,
      code: rawCode,
      monogram: rawCode.slice(0, 3),
    };
  }
  return resolveAssetIconKey(trimmed);
}

/** Resolve and cache an asset icon by canonical key or symbol ID. Always returns a valid image (never throws). */
export async function resolveAssetIcon(
  input: string,
  fetcher: typeof fetch = fetch,
): Promise<ResolvedAssetIcon | null> {
  const desc = parseDescriptorParam(input);
  if (!desc) return null;

  const now = Date.now();
  const cached = iconCache.get(desc.key);
  if (cached && cached.expiresAt > now) {
    iconCache.delete(desc.key);
    iconCache.set(desc.key, cached);
    return cached.icon;
  }

  const pending = inFlight.get(desc.key);
  if (pending) return pending;

  const task = resolveUncached(desc, fetcher)
    .then((icon) => {
      setCached(desc.key, icon);
      return icon;
    })
    .finally(() => {
      inFlight.delete(desc.key);
    });
  inFlight.set(desc.key, task);
  return task;
}

export function clearAssetIconCache() {
  iconCache.clear();
  inFlight.clear();
}
