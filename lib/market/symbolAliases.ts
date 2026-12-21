import { POPULAR, POPULAR_BY_EXCHANGE } from "@/lib/markets";

/**
 * Canonical equity / ETF / index / commodity / crypto display names and search aliases.
 * Used across SymbolSearch (bidirectional ticker <-> company-name matching across all venues)
 * and AssetIcon resolution (Binance *B, Bybit/Kraken *X, Ondo *ON, Hyperliquid builder DEXes).
 */
export interface AssetAliasEntry {
  /** Canonical primary ticker (e.g. "NVDA", "BRK.B", "TENCENT", "GOLD", "BTC"). */
  ticker: string;
  /** Clean display name for tokenized/perp rows that otherwise only expose raw ticker codes. */
  name: string;
  /** Additional search aliases (company variants, German/EU tickers, wrapped/index names). */
  aliases?: readonly string[];
  /** When true (e.g. leveraged 2x/3x ETFs like NVDL, TQQQ, IBIT), do not reverse-index underlying names into Score-0 canonicalTickers. */
  isDerivative?: boolean;
}

const RAW_EQUITY_ALIASES: readonly AssetAliasEntry[] = [
  // Mega-Cap Tech & AI
  { ticker: "NVDA", name: "NVIDIA", aliases: ["NVIDIA Corporation", "NVD", "US67066G1040", "918422"] },
  { ticker: "AAPL", name: "Apple", aliases: ["Apple Inc", "APC", "US0378331005", "865985"] },
  { ticker: "MSFT", name: "Microsoft", aliases: ["Microsoft Corporation", "MSF", "US5949181045", "870747"] },
  { ticker: "AMZN", name: "Amazon", aliases: ["Amazon.com", "AMZ", "US0231351067", "906866"] },
  { ticker: "GOOGL", name: "Alphabet (Google)", aliases: ["Google", "Alphabet", "GOOG", "ABEA", "ABEC", "US02079K3059", "A14Y6F"] },
  { ticker: "GOOG", name: "Alphabet (Google)", aliases: ["Google", "Alphabet", "GOOGL", "US02079K1079", "A14Y6H"] },
  { ticker: "META", name: "Meta Platforms", aliases: ["Facebook", "Meta", "FB", "FB2A", "US30303M1027", "A1JWVX"] },
  { ticker: "TSLA", name: "Tesla", aliases: ["Tesla Inc", "TL0", "US88160R1014", "A1CX3T"] },
  // Semiconductors & Hardware
  { ticker: "AVGO", name: "Broadcom", aliases: ["Broadcom Inc", "1YD", "US11135F1012", "A2JG9Z"] },
  { ticker: "AMD", name: "AMD", aliases: ["Advanced Micro Devices", "US0079031078", "863186"] },
  { ticker: "TSM", name: "TSMC", aliases: ["Taiwan Semiconductor", "TSMC", "US8740391003", "909800"] },
  { ticker: "MU", name: "Micron Technology", aliases: ["Micron", "MUU", "US5951121038", "869020"] },
  { ticker: "INTC", name: "Intel", aliases: ["Intel Corporation", "INL", "US4581401001", "855681"] },
  { ticker: "QCOM", name: "Qualcomm", aliases: ["Qualcomm Inc", "US7475251036", "883121"] },
  { ticker: "ASML", name: "ASML", aliases: ["ASML Holding", "NL0010273215", "A1J4U4"] },
  { ticker: "ARM", name: "Arm Holdings", aliases: ["ARM", "US0420682058", "A3EUCD"] },
  { ticker: "AMAT", name: "Applied Materials" },
  { ticker: "LRCX", name: "Lam Research" },
  { ticker: "KLAC", name: "KLA Corporation", aliases: ["KLA"] },
  { ticker: "TXN", name: "Texas Instruments" },
  { ticker: "ADI", name: "Analog Devices" },
  { ticker: "MRVL", name: "Marvell Technology", aliases: ["Marvell"] },
  { ticker: "NXPI", name: "NXP Semiconductors", aliases: ["NXP"] },
  { ticker: "ON", name: "ON Semiconductor", aliases: ["onsemi"] },
  { ticker: "SMCI", name: "Super Micro Computer", aliases: ["Supermicro", "Super Micro"] },
  { ticker: "SNDK", name: "SanDisk", aliases: ["Western Digital", "Sandisk"] },
  { ticker: "WDC", name: "Western Digital" },
  { ticker: "STX", name: "Seagate Technology", aliases: ["Seagate"] },
  { ticker: "DELL", name: "Dell Technologies", aliases: ["Dell"] },
  { ticker: "HPE", name: "Hewlett Packard Enterprise", aliases: ["HP Enterprise"] },
  { ticker: "IBM", name: "IBM", aliases: ["International Business Machines", "US4592001014", "851399"] },
  { ticker: "COHR", name: "Coherent", aliases: ["Coherent Corp"] },
  { ticker: "LITE", name: "Lumentum", aliases: ["Lumentum Holdings"] },
  { ticker: "GLW", name: "Corning", aliases: ["Corning Inc"] },
  { ticker: "CRDO", name: "Credo Technology", aliases: ["Credo"] },
  { ticker: "ALAB", name: "Astera Labs", aliases: ["Astera"] },
  { ticker: "AAOI", name: "Applied Optoelectronics" },
  { ticker: "AXTI", name: "AXT Inc" },
  { ticker: "TER", name: "Teradyne" },
  { ticker: "CIEN", name: "Ciena" },
  { ticker: "SKHX", name: "SK hynix", aliases: ["SK Hynix", "SKHY", "000660"] },
  { ticker: "SMSN", name: "Samsung Electronics", aliases: ["Samsung", "005930"] },
  // Software, Cloud, Crypto-Proxies & Internet
  { ticker: "PLTR", name: "Palantir", aliases: ["Palantir Technologies", "PTX", "US69608A1088", "A2QA4J"] },
  { ticker: "NFLX", name: "Netflix", aliases: ["NFC", "US64110L1061", "552484"] },
  { ticker: "ORCL", name: "Oracle", aliases: ["Oracle Corporation", "US68389X1054", "871460"] },
  { ticker: "CRM", name: "Salesforce", aliases: ["Salesforce Inc", "US79466L3024", "A0B87V"] },
  { ticker: "NOW", name: "ServiceNow" },
  { ticker: "UBER", name: "Uber", aliases: ["Uber Technologies", "US90353T1007", "A2PHHG"] },
  { ticker: "ABNB", name: "Airbnb" },
  { ticker: "ADBE", name: "Adobe", aliases: ["Adobe Inc", "US00724F1012", "871981"] },
  { ticker: "CRWD", name: "CrowdStrike", aliases: ["Crowdstrike Holdings", "US22788C1053", "A2PK2R"] },
  { ticker: "PANW", name: "Palo Alto Networks", aliases: ["Palo Alto"] },
  { ticker: "DDOG", name: "Datadog" },
  { ticker: "NET", name: "Cloudflare" },
  { ticker: "ZS", name: "Zscaler" },
  { ticker: "MDB", name: "MongoDB" },
  { ticker: "SNOW", name: "Snowflake" },
  { ticker: "SHOP", name: "Shopify" },
  { ticker: "SPOT", name: "Spotify", aliases: ["Spotify Technology"] },
  { ticker: "PYPL", name: "PayPal", aliases: ["PayPal Holdings", "US70450Y1038", "A14R7U"] },
  { ticker: "SQ", name: "Block (Square)", aliases: ["Square", "Block Inc", "XYZ"] },
  { ticker: "SOFI", name: "SoFi Technologies", aliases: ["SoFi"] },
  { ticker: "ZM", name: "Zoom Communications", aliases: ["Zoom"] },
  { ticker: "COIN", name: "Coinbase", aliases: ["Coinbase Global", "1QZ", "US19260Q1076", "A2QP7J"] },
  { ticker: "HOOD", name: "Robinhood", aliases: ["Robinhood Markets", "US7707001027", "A3CVQC"] },
  { ticker: "MSTR", name: "Strategy (MicroStrategy)", aliases: ["MicroStrategy", "Strategy Inc", "US5949724083", "722713"] },
  { ticker: "CRCL", name: "Circle Internet", aliases: ["Circle", "USDC"] },
  { ticker: "NBIS", name: "Nebius Group", aliases: ["Nebius"] },
  { ticker: "CRWV", name: "CoreWeave", aliases: ["Coreweave"] },
  { ticker: "IREN", name: "IREN Limited", aliases: ["Iris Energy"] },
  { ticker: "MARA", name: "MARA Holdings", aliases: ["Marathon Digital"] },
  { ticker: "RIOT", name: "Riot Platforms", aliases: ["Riot"] },
  { ticker: "CLSK", name: "CleanSpark" },
  { ticker: "CIFR", name: "Cipher Mining" },
  { ticker: "BMNR", name: "BitMine Immersion", aliases: ["Bitmine"] },
  { ticker: "RDDT", name: "Reddit" },
  { ticker: "APP", name: "AppLovin", aliases: ["Applovin"] },
  { ticker: "RBLX", name: "Roblox" },
  { ticker: "TTWO", name: "Take-Two Interactive", aliases: ["Take Two", "Rockstar", "GTA"] },
  { ticker: "U", name: "Unity Software", aliases: ["Unity"] },
  { ticker: "SNAP", name: "Snap", aliases: ["Snapchat"] },
  { ticker: "PINS", name: "Pinterest" },
  { ticker: "DKNG", name: "DraftKings" },
  { ticker: "MELI", name: "MercadoLibre", aliases: ["Mercado Libre"] },
  { ticker: "NU", name: "Nu Holdings", aliases: ["Nubank"] },
  { ticker: "DJT", name: "Trump Media", aliases: ["Truth Social"] },
  { ticker: "GPRO", name: "GoPro" },
  // Space, Quantum, Nuclear & AI Labs
  { ticker: "RKLB", name: "Rocket Lab" },
  { ticker: "ASTS", name: "AST SpaceMobile", aliases: ["SpaceMobile"] },
  { ticker: "IONQ", name: "IonQ" },
  { ticker: "RGTI", name: "Rigetti Computing", aliases: ["Rigetti"] },
  { ticker: "QBTS", name: "D-Wave Quantum", aliases: ["D-Wave"] },
  { ticker: "OKLO", name: "Oklo" },
  { ticker: "SMR", name: "NuScale Power", aliases: ["NuScale"] },
  { ticker: "VST", name: "Vistra", aliases: ["Vistra Corp"] },
  { ticker: "CEG", name: "Constellation Energy" },
  { ticker: "GEV", name: "GE Vernova", aliases: ["Vernova"] },
  { ticker: "BE", name: "Bloom Energy" },
  { ticker: "FLNC", name: "Fluence Energy", aliases: ["Fluence"] },
  { ticker: "USAR", name: "USA Rare Earth" },
  { ticker: "SPACEX", name: "SpaceX", aliases: ["SPCX", "Starlink"] },
  { ticker: "OPENAI", name: "OpenAI", aliases: ["OAI", "ChatGPT"] },
  { ticker: "ANTHROPIC", name: "Anthropic", aliases: ["ANTH", "Claude"] },
  // Financials
  { ticker: "JPM", name: "JPMorgan Chase", aliases: ["JP Morgan", "JPMorgan", "US46625H1005", "850628"] },
  { ticker: "BRK.B", name: "Berkshire Hathaway", aliases: ["Berkshire", "BRK-B", "BRKB", "BRK.A", "BRK-A", "US0846707026", "A0YJQ2"] },
  { ticker: "BAC", name: "Bank of America" },
  { ticker: "WFC", name: "Wells Fargo" },
  { ticker: "C", name: "Citigroup", aliases: ["Citi"] },
  { ticker: "GS", name: "Goldman Sachs" },
  { ticker: "MS", name: "Morgan Stanley" },
  { ticker: "V", name: "Visa", aliases: ["Visa Inc", "US92826C8394", "A0NC7B"] },
  { ticker: "MA", name: "Mastercard", aliases: ["US57636Q1040", "A0F602"] },
  { ticker: "AXP", name: "American Express", aliases: ["Amex"] },
  { ticker: "BLK", name: "BlackRock" },
  { ticker: "SCHW", name: "Charles Schwab", aliases: ["Schwab"] },
  // Consumer, Retail & Healthcare
  { ticker: "WMT", name: "Walmart" },
  { ticker: "COST", name: "Costco", aliases: ["Costco Wholesale"] },
  { ticker: "HD", name: "Home Depot" },
  { ticker: "LOW", name: "Lowe's" },
  { ticker: "MCD", name: "McDonald's", aliases: ["McDonalds"] },
  { ticker: "SBUX", name: "Starbucks" },
  { ticker: "KO", name: "Coca-Cola", aliases: ["Coke", "US1912161007", "850663"] },
  { ticker: "PEP", name: "PepsiCo", aliases: ["Pepsi"] },
  { ticker: "NKE", name: "Nike" },
  { ticker: "DIS", name: "Walt Disney", aliases: ["Disney"] },
  { ticker: "LLY", name: "Eli Lilly", aliases: ["Lilly", "US5324571083", "858560"] },
  { ticker: "UNH", name: "UnitedHealth" },
  { ticker: "JNJ", name: "Johnson & Johnson" },
  { ticker: "ABBV", name: "AbbVie" },
  { ticker: "MRK", name: "Merck", aliases: ["Merck & Co"] },
  { ticker: "PFE", name: "Pfizer" },
  { ticker: "NVO", name: "Novo Nordisk", aliases: ["Novo", "DK0062498333", "A3EU6F"] },
  { ticker: "MRNA", name: "Moderna" },
  { ticker: "HIMS", name: "Hims & Hers", aliases: ["Hims"] },
  { ticker: "GME", name: "GameStop", aliases: ["Gamestop"] },
  { ticker: "AMC", name: "AMC Entertainment", aliases: ["AMC"] },
  // Energy, Mining, Industrials & Defense
  { ticker: "XOM", name: "Exxon Mobil", aliases: ["Exxon"] },
  { ticker: "CVX", name: "Chevron" },
  { ticker: "COP", name: "ConocoPhillips" },
  { ticker: "SLB", name: "Schlumberger", aliases: ["SLB"] },
  { ticker: "OXY", name: "Occidental Petroleum", aliases: ["Occidental"] },
  { ticker: "FCX", name: "Freeport-McMoRan", aliases: ["Freeport"] },
  { ticker: "NEM", name: "Newmont" },
  { ticker: "GE", name: "GE Aerospace", aliases: ["General Electric"] },
  { ticker: "CAT", name: "Caterpillar" },
  { ticker: "DE", name: "Deere & Company", aliases: ["John Deere"] },
  { ticker: "BA", name: "Boeing" },
  { ticker: "LMT", name: "Lockheed Martin", aliases: ["Lockheed"] },
  { ticker: "RTX", name: "RTX (Raytheon)", aliases: ["Raytheon"] },
  { ticker: "HON", name: "Honeywell" },
  // Global / China / Europe (inkl. DACH ISIN & WKN)
  { ticker: "BABA", name: "Alibaba", aliases: ["Alibaba Group", "9988", "US01609W1027", "A117ME"] },
  { ticker: "PDD", name: "PDD Holdings (Temu)", aliases: ["Pinduoduo", "Temu"] },
  { ticker: "JD", name: "JD.com" },
  { ticker: "BIDU", name: "Baidu" },
  { ticker: "NIO", name: "NIO" },
  { ticker: "XPEV", name: "XPeng" },
  { ticker: "LI", name: "Li Auto" },
  { ticker: "RIVN", name: "Rivian" },
  { ticker: "LCID", name: "Lucid Motors", aliases: ["Lucid"] },
  { ticker: "F", name: "Ford Motor", aliases: ["Ford"] },
  { ticker: "GM", name: "General Motors" },
  { ticker: "TENCENT", name: "Tencent", aliases: ["Tencent Holdings", "0700", "TCNT", "TCEHY", "KYG875721634", "A1138D"] },
  { ticker: "XIAOMI", name: "Xiaomi", aliases: ["Xiaomi Corp", "1810", "XIACY", "KYG9830T1067", "A2JNY1"] },
  { ticker: "BYD", name: "BYD", aliases: ["BYD Company", "1211", "BYDDY", "CNE100000296", "A0M4W9"] },
  { ticker: "POPMART", name: "Pop Mart", aliases: ["9992"] },
  { ticker: "NOK", name: "Nokia" },
  { ticker: "SAP", name: "SAP", aliases: ["SAP SE", "DE0007164600", "716460"] },
  { ticker: "SIE", name: "Siemens", aliases: ["Siemens AG", "DE0007236101", "723610"] },
  { ticker: "ALV", name: "Allianz", aliases: ["Allianz SE", "DE0008404005", "840400"] },
  { ticker: "AIR", name: "Airbus", aliases: ["Airbus SE", "NL0000235190", "938914"] },
  { ticker: "RHM", name: "Rheinmetall", aliases: ["Rheinmetall AG", "DE0007030009", "703000"] },
  { ticker: "BMW", name: "BMW", aliases: ["Bayerische Motoren Werke", "DE0005190003", "519000"] },
  { ticker: "VOW3", name: "Volkswagen", aliases: ["VW", "DE0007664039", "766403"] },
  { ticker: "MBG", name: "Mercedes-Benz", aliases: ["Mercedes", "Daimler", "DE0007100000", "710000"] },
  { ticker: "DTE", name: "Deutsche Telekom", aliases: ["Telekom", "DE0005557508", "555750"] },
  { ticker: "ADS", name: "Adidas", aliases: ["DE000A1EWWW0", "A1EWWW"] },
  { ticker: "DBK", name: "Deutsche Bank", aliases: ["DE0005140008", "514000"] },
  { ticker: "IFX", name: "Infineon", aliases: ["Infineon Technologies", "DE0006231004", "623100"] },
  { ticker: "BAS", name: "BASF", aliases: ["DE000BASF111", "BASF11"] },
  { ticker: "MUV2", name: "Munich Re", aliases: ["Münchener Rück", "DE0008430026", "843002"] },
  // ETFs & ETPs
  { ticker: "SPY", name: "SPDR S&P 500 ETF", aliases: ["S&P 500", "SP500", "US500", "USA500", "SPX", "US78462F1030", "898706"] },
  { ticker: "QQQ", name: "Invesco QQQ (Nasdaq 100)", aliases: ["Nasdaq", "Nasdaq 100", "NDX", "US100", "USTEC", "XYZ100", "US46090E1038"] },
  { ticker: "TQQQ", name: "ProShares UltraPro QQQ 3x", aliases: ["Nasdaq 3x", "QQQ 3x"], isDerivative: true },
  { ticker: "SQQQ", name: "ProShares UltraPro Short QQQ", aliases: ["Short Nasdaq", "QQQ Short"], isDerivative: true },
  { ticker: "IWM", name: "iShares Russell 2000 ETF", aliases: ["Russell 2000", "US2000", "SMALL2000"] },
  { ticker: "DIA", name: "SPDR Dow Jones ETF", aliases: ["Dow Jones", "US30", "DJI"] },
  { ticker: "VOO", name: "Vanguard S&P 500 ETF", aliases: ["S&P 500", "US9229083632"] },
  { ticker: "EUNL", name: "iShares Core MSCI World UCITS ETF", aliases: ["MSCI World", "IWDA", "IE00B4L5Y983", "A0RPWH"] },
  { ticker: "VTI", name: "Vanguard Total Stock Market" },
  { ticker: "SMH", name: "VanEck Semiconductor ETF", aliases: ["Semiconductors", "Chips"] },
  { ticker: "SOXX", name: "iShares Semiconductor ETF", aliases: ["Semiconductors"] },
  { ticker: "SOXL", name: "Direxion Semiconductor Bull 3x", aliases: ["Semiconductors 3x"], isDerivative: true },
  { ticker: "SOXS", name: "Direxion Semiconductor Bear 3x", aliases: ["Short Semiconductors"], isDerivative: true },
  { ticker: "IGV", name: "iShares Software ETF", aliases: ["Tech Software"] },
  { ticker: "XLK", name: "Technology Select Sector SPDR" },
  { ticker: "XLF", name: "Financial Select Sector SPDR" },
  { ticker: "XLE", name: "Energy Select Sector SPDR" },
  { ticker: "TLT", name: "iShares 20+ Year Treasury ETF", aliases: ["Treasury Bonds", "US Bonds"] },
  { ticker: "TMF", name: "Direxion 20+ Year Treasury 3x", aliases: ["Treasury 3x"], isDerivative: true },
  { ticker: "GLD", name: "SPDR Gold Shares", aliases: ["Gold", "XAU"] },
  { ticker: "SLV", name: "iShares Silver Trust", aliases: ["Silver", "Silber", "XAG"] },
  { ticker: "GDX", name: "VanEck Gold Miners ETF", aliases: ["Gold Miners"] },
  { ticker: "USO", name: "United States Oil Fund", aliases: ["Oil", "Crude Oil", "WTI"] },
  { ticker: "UNG", name: "United States Natural Gas", aliases: ["Natural Gas", "Gas"] },
  { ticker: "IBIT", name: "iShares Bitcoin Trust ETF", aliases: ["Bitcoin ETF", "BTC ETF"], isDerivative: true },
  { ticker: "ARKK", name: "ARK Innovation ETF", aliases: ["ARK"] },
  { ticker: "UVXY", name: "ProShares Ultra VIX", aliases: ["VIX"], isDerivative: true },
  { ticker: "EWY", name: "iShares MSCI South Korea ETF", aliases: ["Korea ETF"] },
  { ticker: "EWJ", name: "iShares MSCI Japan ETF", aliases: ["Japan ETF"] },
  { ticker: "EWT", name: "iShares MSCI Taiwan ETF", aliases: ["Taiwan ETF"] },
  { ticker: "EWZ", name: "iShares MSCI Brazil ETF", aliases: ["Brazil ETF"] },
  { ticker: "KWEB", name: "KraneShares China Internet ETF", aliases: ["China Tech"] },
  { ticker: "URNM", name: "Sprott Uranium Miners ETF", aliases: ["Uranium"] },
  { ticker: "NVDL", name: "GraniteShares 2x Long NVDA", aliases: ["NVIDIA 2x", "NVDA 2x"], isDerivative: true },
  // Commodities & Indices
  { ticker: "GOLD", name: "Gold", aliases: ["XAU", "XAUUSD", "GC=F", "PAXG", "XAUT", "GLD"] },
  { ticker: "SILVER", name: "Silver", aliases: ["Silber", "XAG", "XAGUSD", "SI=F", "SLV"] },
  { ticker: "OIL", name: "Crude Oil (WTI)", aliases: ["WTI", "USOIL", "CL", "CL=F", "BZ=F", "Brent", "Öl", "USO"] },
  { ticker: "SPX", name: "S&P 500", aliases: ["SP500", "US500", "USA500", "SPY", "^GSPC"] },
  { ticker: "NDX", name: "Nasdaq 100", aliases: ["NASDAQ", "US100", "USA100", "USTEC", "USTECH", "XYZ100", "QQQ", "^NDX", "^IXIC"] },
  { ticker: "DAX", name: "DAX 40", aliases: ["GER40", "DE40", "^GDAXI"] },
  // Major Crypto
  { ticker: "BTC", name: "Bitcoin", aliases: ["XBT"] },
  { ticker: "ETH", name: "Ethereum", aliases: ["Ether"] },
  { ticker: "SOL", name: "Solana" },
  { ticker: "BNB", name: "BNB", aliases: ["Binance Coin"] },
  { ticker: "XRP", name: "XRP", aliases: ["Ripple"] },
  { ticker: "DOGE", name: "Dogecoin", aliases: ["XDG", "Doge"] },
  { ticker: "ADA", name: "Cardano" },
  { ticker: "AVAX", name: "Avalanche" },
  { ticker: "LINK", name: "Chainlink" },
  { ticker: "SUI", name: "Sui" },
  { ticker: "HYPE", name: "Hyperliquid" },
];

function normKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

const DISPLAY_NAME_BY_TICKER = new Map<string, string>();
const ALIASES_BY_TICKER = new Map<string, Set<string>>();
/** Reverse index: normalized alias/company word -> canonical tickers (e.g. "NVIDIA" -> ["NVDA", "NVDL"]) */
const TICKERS_BY_ALIAS = new Map<string, Set<string>>();

function registerEntry(ticker: string, name: string, aliases: readonly string[] = [], isDerivative = false) {
  const canon = ticker.toUpperCase();
  const normCanon = normKey(canon);
  if (!DISPLAY_NAME_BY_TICKER.has(canon)) DISPLAY_NAME_BY_TICKER.set(canon, name);
  if (!DISPLAY_NAME_BY_TICKER.has(normCanon)) DISPLAY_NAME_BY_TICKER.set(normCanon, name);

  let aliasSet = ALIASES_BY_TICKER.get(normCanon);
  if (!aliasSet) {
    aliasSet = new Set();
    ALIASES_BY_TICKER.set(normCanon, aliasSet);
  }
  const allTerms = [canon, name, ...aliases];
  for (const raw of allTerms) {
    const clean = raw.trim();
    if (!clean) continue;
    aliasSet.add(clean);
    const nk = normKey(clean);
    if (nk.length >= 2) {
      let reverse = TICKERS_BY_ALIAS.get(nk);
      if (!reverse) {
        reverse = new Set();
        TICKERS_BY_ALIAS.set(nk, reverse);
      }
      reverse.add(normCanon);
    }
    if (isDerivative) continue;
    // Also index individual words of multi-word company names (e.g. "NVIDIA Corporation" -> "NVIDIA")
    for (const word of clean.split(/[^A-Za-z0-9]+/)) {
      const nw = normKey(word);
      if (nw.length >= 3 && !STOP_WORDS.has(nw)) {
        let reverse = TICKERS_BY_ALIAS.get(nw);
        if (!reverse) {
          reverse = new Set();
          TICKERS_BY_ALIAS.set(nw, reverse);
        }
        reverse.add(normCanon);
      }
    }
  }
}

const STOP_WORDS = new Set([
  "INC", "CORP", "CORPORATION", "LTD", "LIMITED", "PLC", "HOLDINGS", "HOLDING",
  "GROUP", "COMPANY", "TECH", "TECHNOLOGIES", "TECHNOLOGY", "ETF", "TRUST", "FUND",
  "SELECT", "SECTOR", "SHARES", "ISHARES", "SPDR", "PROSHARES", "DIREXION", "VANECK",
  "INVESCO", "VANGUARD", "ULTRA", "ULTRAPRO", "LONG", "SHORT", "BULL", "BEAR",
  "PERP", "PERPETUAL", "STOCK", "TOKENIZED", "INDEX", "ENERGY", "POWER", "MINING",
  "INTERNET", "GLOBAL", "SYSTEMS", "SOFTWARE", "SEMICONDUCTOR", "SEMICONDUCTORS",
  "ENTERTAINMENT", "CAPITAL", "FINANCIAL", "COMMUNICATIONS", "MOTOR", "MOTORS",
  "BANK", "INSURANCE", "LABS", "LIMITED", "SERVICES", "PLATFORMS", "DIGITAL",
]);

// Seed built-in aliases + all POPULAR & POPULAR_BY_EXCHANGE listings automatically
for (const entry of RAW_EQUITY_ALIASES) {
  registerEntry(entry.ticker, entry.name, entry.aliases, entry.isDerivative);
}
for (const group of Object.values(POPULAR)) {
  for (const item of group) {
    const base = item.ticker.replace(/\.[A-Z]{1,4}$/i, "").replace(/=X$/i, "");
    registerEntry(base, item.name, [item.ticker]);
  }
}
for (const group of Object.values(POPULAR_BY_EXCHANGE)) {
  for (const item of group) {
    const base = item.ticker.replace(/\.[A-Z]{1,4}$/i, "");
    registerEntry(base, item.name, [item.ticker]);
  }
}

/** Look up a clean human-readable asset name for any canonical ticker (e.g. "NVDA" -> "NVIDIA"). */
export function canonicalAssetDisplayName(ticker: string): string | null {
  const upper = ticker.trim().toUpperCase();
  return DISPLAY_NAME_BY_TICKER.get(upper) ?? DISPLAY_NAME_BY_TICKER.get(normKey(upper)) ?? null;
}

/** Return all known search alias strings (company names, alternate tickers) for a canonical ticker. */
export function aliasesForCanonicalTicker(ticker: string): string[] {
  const set = ALIASES_BY_TICKER.get(normKey(ticker));
  return set ? [...set] : [];
}

/** Bounded Damerau-Levenshtein distance for fast typo tolerance (e.g. "nividia" -> "NVIDIA", "palntir" -> "PALANTIR"). */
function editDistanceWithin(a: string, b: string, maxDist: number): boolean {
  const al = a.length;
  const bl = b.length;
  if (Math.abs(al - bl) > maxDist) return false;
  if (a === b) return true;
  // Quick first-character or transposition check keeps candidate scanning sub-millisecond
  if (al >= 4 && bl >= 4 && a[0] !== b[0] && a[0] !== b[1] && a[1] !== b[0]) return false;

  const dp: number[][] = Array.from({ length: al + 1 }, () => new Array<number>(bl + 1).fill(0));
  for (let i = 0; i <= al; i++) dp[i][0] = i;
  for (let j = 0; j <= bl; j++) dp[0][j] = j;
  for (let i = 1; i <= al; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return false;
  }
  return dp[al][bl] <= maxDist;
}

const PURE_ALPHANUM_CODE = /^(?:[A-Z]{2}[A-Z0-9]{9}\d|\d{5,6}|[A-Z0-9]{6})$/;

/**
 * Expand a user search query bidirectionally:
 * - Company name / ISIN / WKN -> canonical tickers (e.g. "nvidia" / "US67066G1040" / "918422" -> ["NVDA"])
 * - Ticker -> company name + alternate tickers (e.g. "nvda" -> ["NVIDIA", "NVD"])
 * - Prefix match on company names (e.g. "nvid" -> ["NVDA"])
 * - Typo tolerance on company names (e.g. "nividia" -> ["NVDA"], "palntir" -> ["PLTR"], "microsft" -> ["MSFT"])
 * - Plus any dynamically discovered tickers from live Yahoo Finance search hits.
 */
export function expandSearchAliases(
  rawQuery: string,
  extraCrossTickers: readonly string[] = [],
): {
  /** Normalized exact/canonical tickers associated with this query (for score 0/1 cross-venue matching). */
  canonicalTickers: string[];
  /** Normalized text terms (company names & alternate tickers) that should also match rows. */
  aliasTerms: string[];
} {
  const q = normKey(rawQuery);
  if (!q) return { canonicalTickers: [], aliasTerms: [] };

  const canonicalTickers = new Set<string>();
  const aliasTerms = new Set<string>();

  const addTickerAndForwardAliases = (t: string) => {
    canonicalTickers.add(t);
    const fwd = ALIASES_BY_TICKER.get(t);
    if (fwd) {
      for (const a of fwd) {
        const na = normKey(a);
        if (na.length >= 2 && na !== q) aliasTerms.add(na);
      }
    }
  };

  // 1. Direct reverse-lookup (e.g. "NVIDIA" -> "NVDA", "US67066G1040" -> "NVDA", "703000" -> "RHM")
  const direct = TICKERS_BY_ALIAS.get(q);
  if (direct) {
    for (const t of direct) addTickerAndForwardAliases(t);
  }

  // 2. Prefix match against indexed company/alias keys for >= 3-char queries when no exact match exists
  if (q.length >= 3 && canonicalTickers.size === 0) {
    for (const [aliasKey, tickers] of TICKERS_BY_ALIAS.entries()) {
      if (aliasKey.startsWith(q) && aliasKey !== q) {
        for (const t of tickers) {
          addTickerAndForwardAliases(t);
          aliasTerms.add(aliasKey);
        }
      }
    }
  }

  // 3. Typo-tolerant fuzzy match for >= 4-char alphabetic company names (e.g. "nividia", "palntir", "microsft")
  if (q.length >= 4 && /^[A-Z]+$/.test(q) && canonicalTickers.size === 0) {
    const maxDist = q.length >= 7 ? 2 : 1;
    for (const [aliasKey, tickers] of TICKERS_BY_ALIAS.entries()) {
      if (aliasKey.length < 4 || PURE_ALPHANUM_CODE.test(aliasKey) && /\d/.test(aliasKey)) continue;
      if (!/^[A-Z]+$/.test(aliasKey)) continue;
      if (editDistanceWithin(q, aliasKey, maxDist)) {
        for (const t of tickers) {
          addTickerAndForwardAliases(t);
          aliasTerms.add(aliasKey);
        }
      }
    }
  }

  // 4. Forward aliases if the query itself is a canonical ticker (e.g. "NVDA" -> "NVIDIA")
  const directForward = ALIASES_BY_TICKER.get(q);
  if (directForward) {
    canonicalTickers.add(q);
    for (const a of directForward) {
      const na = normKey(a);
      if (na.length >= 2 && na !== q) aliasTerms.add(na);
    }
  }

  // 5. Dynamically discovered tickers from live Yahoo Finance search hits (works for ANY stock worldwide!)
  for (const ext of extraCrossTickers) {
    const clean = ext.trim().toUpperCase().replace(/\.[A-Z]{1,4}$/i, "");
    const ne = normKey(clean);
    if (ne.length >= 1) {
      canonicalTickers.add(ne);
      aliasTerms.add(ne);
    }
  }

  return {
    canonicalTickers: [...canonicalTickers],
    aliasTerms: [...aliasTerms],
  };
}

/**
 * If a query is a WKN, ISIN, or misspelled company name (e.g. "918422", "US67066G1040", "nividia", "palntir"),
 * resolve the best canonical ticker & clean name so remote Yahoo search can also discover all regional listings.
 */
export function resolveSearchAliasQuery(rawQuery: string): { ticker: string; name: string } | null {
  const q = normKey(rawQuery);
  if (q.length < 3) return null;
  const { canonicalTickers } = expandSearchAliases(rawQuery);
  if (!canonicalTickers.length) return null;
  const primary = canonicalTickers[0];
  const name = DISPLAY_NAME_BY_TICKER.get(primary);
  if (!name) return null;
  return { ticker: primary, name: name.replace(/\s*\(.*?\)\s*/g, "").trim() };
}
