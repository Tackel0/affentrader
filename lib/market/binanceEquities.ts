// Explicit bases only. Stripping "B" from arbitrary pairs would misidentify crypto tokens.
// Metadata enriches existing catalog entries and never adds a tradable pair.
const names = new Map(Object.entries({
  GOOGLB: "Alphabet Class A", AAPLB: "Apple", MSFTB: "Microsoft", NVDAB: "Nvidia",
  AMZNB: "Amazon", METAB: "Meta Platforms", TSLAB: "Tesla", JPMB: "JPMorgan Chase",
  MSTRB: "Strategy", COINB: "Coinbase", AMDB: "Advanced Micro Devices", AVGOB: "Broadcom",
  INTCB: "Intel", QCOMB: "Qualcomm", TSMB: "Taiwan Semiconductor", ARMB: "Arm Holdings",
  ASMLB: "ASML", PLTRB: "Palantir", NFLXB: "Netflix", ORCLB: "Oracle", ADBEB: "Adobe",
  CRCLB: "Circle", HOODB: "Robinhood", IBMB: "IBM", PYPLB: "PayPal", BABAB: "Alibaba",
  SPYB: "SPDR S&P 500 ETF", QQQB: "Invesco QQQ", IWMB: "iShares Russell 2000",
}));

export function binanceEquity(base: string) {
  const name = names.get(base);
  if (!name) return;
  const ticker = base.slice(0, -1);
  return { ticker, name, aliases: ticker === "GOOGL" ? [ticker, "Google"] : [ticker] };
}
