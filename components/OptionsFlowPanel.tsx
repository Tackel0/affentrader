"use client";
import { useEffect, useMemo, useState } from "react";
import { BellPlus, Layers, RefreshCw, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { optionsBiasLabels, optionsFlowTicker } from "@/lib/market/optionsFlow";
import {
  formatCompactCount,
  formatCompactUsd,
  resolveOptionsTarget,
  type OptionsAnalytics,
  type StrikeLadderRow,
} from "@/lib/market/optionsAnalytics";
import {
  analyzeOptionsAssistant,
  backtestOptionsStrategies,
  type OptionStrategyIdea,
  type OptionsBacktestResult,
} from "@/lib/market/optionsAssistant";
import { useOptionsChain } from "@/hooks/useOptionsChain";
import { useOptionsFlow } from "@/hooks/useOptionsFlow";
import { useAlpacaStore } from "@/stores/useAlpacaStore";
import { useChartStore } from "@/stores/useChartStore";
import { formatPrice } from "@/lib/symbols";

type OptionsTab = "assistant" | "walls" | "unusual" | "chain" | "opra";
type ProfileMetric = "oi" | "gex" | "volume";

const QUICK_TICKERS = ["SPY", "QQQ", "NVDA", "AAPL", "TSLA", "MSFT", "BTC", "ETH"];

const REGIME_LABELS = {
  pinning: "Gamma-Pinning (Range)",
  breakout: "Neg. Gamma (Vol-Expansion)",
  "trend-up": "Bullish Momentum",
  "trend-down": "Bearish Druck",
} as const;

const BIAS_LABELS = {
  bullish: "Bullish",
  bearish: "Bearish",
  neutral: "Neutral",
} as const;

const VOL_VERDICT_LABELS = {
  expensive: "IV teuer · Prämie verkaufen",
  fair: "IV fair bewertet",
  cheap: "IV günstig · Debit / Gamma",
  unknown: "IV-Vergleich lädt…",
} as const;

function fmtStrike(price: number): string {
  return price >= 1000
    ? `$${Math.round(price).toLocaleString("en-US")}`
    : `$${price.toFixed(price % 1 === 0 ? 0 : 2)}`;
}

function fmtSignedPct(pct: number): string {
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;
}

function fmtUsd(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount > 0 ? "+" : amount < 0 ? "−" : "";
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${abs.toFixed(abs >= 100 ? 0 : 2)}`;
}

function fmtIv(iv: number | null): string {
  return iv !== null && iv > 0 ? `${(iv * 100).toFixed(1)}%` : "—";
}

function fmtGreek(v: number | null, digits = 2): string {
  return v !== null && Number.isFinite(v) ? v.toFixed(digits) : "—";
}

function toChartSymbol(analytics: OptionsAnalytics): string {
  if (analytics.assetClass === "crypto") return `${analytics.display}USDT`;
  return `YF:${analytics.ticker}`;
}

function PayoffChart({
  strategy,
  spot,
}: {
  strategy: OptionStrategyIdea;
  spot: number;
}) {
  const pts = strategy.payoffCurve;
  if (pts.length < 2) return null;

  const svgW = 540;
  const svgH = 176;
  const padL = 54;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const minSpot = pts[0].spot;
  const maxSpot = pts[pts.length - 1].spot;
  const spanSpot = Math.max(1e-6, maxSpot - minSpot);
  const pnls = pts.map((p) => p.pnlUsd);
  const rawMax = Math.max(0, ...pnls);
  const rawMin = Math.min(0, ...pnls);
  const padY = Math.max(10, (rawMax - rawMin) * 0.14);
  const maxPnl = rawMax + padY;
  const minPnl = rawMin - padY;
  const spanPnl = Math.max(1, maxPnl - minPnl);

  const xOf = (s: number) => padL + ((s - minSpot) / spanSpot) * plotW;
  const yOf = (v: number) => padT + ((maxPnl - v) / spanPnl) * plotH;
  const zeroY = yOf(0);
  const spotX = xOf(Math.min(maxSpot, Math.max(minSpot, spot)));

  const linePath = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.spot).toFixed(1)},${yOf(p.pnlUsd).toFixed(1)}`)
    .join(" ");

  const posArea = `${pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.spot).toFixed(1)},${yOf(Math.max(0, p.pnlUsd)).toFixed(1)}`)
    .join(" ")} L${xOf(maxSpot).toFixed(1)},${zeroY.toFixed(1)} L${xOf(minSpot).toFixed(1)},${zeroY.toFixed(1)} Z`;

  const negArea = `${pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.spot).toFixed(1)},${yOf(Math.min(0, p.pnlUsd)).toFixed(1)}`)
    .join(" ")} L${xOf(maxSpot).toFixed(1)},${zeroY.toFixed(1)} L${xOf(minSpot).toFixed(1)},${zeroY.toFixed(1)} Z`;

  return (
    <div className="options-payoff-wrap">
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="options-payoff-svg"
        role="img"
        aria-label={`Payoff-Profil bei Verfall für ${strategy.name}`}
      >
        <path d={posArea} className="options-payoff-pos" />
        <path d={negArea} className="options-payoff-neg" />
        <line x1={padL} y1={zeroY} x2={svgW - padR} y2={zeroY} className="options-payoff-zero" />
        <line
          x1={spotX}
          y1={padT}
          x2={spotX}
          y2={svgH - padB}
          stroke="#ff9e00"
          strokeWidth={1.3}
          strokeDasharray="3 3"
        />
        {strategy.breakevens.map((be) => {
          const bx = xOf(be);
          if (bx < padL || bx > svgW - padR) return null;
          return (
            <g key={be}>
              <circle cx={bx} cy={zeroY} r={3.5} fill="#38bdf8" />
              <text x={bx} y={zeroY - 7} textAnchor="middle" className="options-payoff-be">
                BE {fmtStrike(be)}
              </text>
            </g>
          );
        })}
        <path d={linePath} fill="none" stroke="var(--accent)" strokeWidth={2} />

        <text x={padL - 6} y={padT + 9} textAnchor="end" className="options-svg-val">
          {fmtUsd(rawMax)}
        </text>
        <text x={padL - 6} y={zeroY + 3} textAnchor="end" className="options-svg-val">
          $0
        </text>
        <text x={padL - 6} y={svgH - padB} textAnchor="end" className="options-svg-val">
          {fmtUsd(rawMin)}
        </text>

        <text x={padL} y={svgH - 7} textAnchor="start" className="options-svg-val">
          {fmtStrike(minSpot)}
        </text>
        <text x={spotX} y={svgH - 7} textAnchor="middle" className="options-payoff-spot">
          Spot {fmtStrike(spot)}
        </text>
        <text x={svgW - padR} y={svgH - 7} textAnchor="end" className="options-svg-val">
          {fmtStrike(maxSpot)}
        </text>
      </svg>
    </div>
  );
}

function StrikeProfileChart({
  data,
  metric,
}: {
  data: OptionsAnalytics;
  metric: ProfileMetric;
}) {
  const rows = useMemo(() => {
    // Show up to 24 strikes closest to spot, descending (highest strike at top like an orderbook/price ladder)
    const active = data.strikes.filter((r) =>
      metric === "oi"
        ? r.callOi > 0 || r.putOi > 0
        : metric === "volume"
          ? r.callVol > 0 || r.putVol > 0
          : Math.abs(r.callGexUsd) > 0 || Math.abs(r.putGexUsd) > 0,
    );
    const pool = active.length ? active : data.strikes;
    let slice = pool;
    if (pool.length > 22) {
      const idx = Math.max(
        0,
        pool.findIndex((r) => r.strike >= data.spot),
      );
      const start = Math.max(0, Math.min(idx - 11, pool.length - 22));
      slice = pool.slice(start, start + 22);
    }
    return [...slice].reverse();
  }, [data.spot, data.strikes, metric]);

  if (!rows.length) {
    return <p className="form-help">Keine Strike-Daten für diese Metrik vorhanden.</p>;
  }

  const maxMagnitude = Math.max(
    1,
    ...rows.map((r) =>
      metric === "oi"
        ? Math.max(r.callOi, r.putOi)
        : metric === "volume"
          ? Math.max(r.callVol, r.putVol)
          : Math.max(Math.abs(r.netGexUsd), Math.abs(r.callGexUsd), Math.abs(r.putGexUsd)),
    ),
  );

  const rowH = 22;
  const topPad = 24;
  const bottomPad = 14;
  const svgW = 640;
  const svgH = topPad + rows.length * rowH + bottomPad;
  const centerX = 320;
  const halfBarW = 215;

  const callWallK = data.callWall?.strike ?? null;
  const putWallK = data.putWall?.strike ?? null;
  const maxPainK = data.maxPain;

  // Find closest row index to spot for reference line
  let spotY = topPad + (rows.length * rowH) / 2;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].strike <= data.spot) {
      if (i === 0) {
        spotY = topPad + 4;
      } else {
        const hi = rows[i - 1].strike;
        const lo = rows[i].strike;
        const frac = hi > lo ? (hi - data.spot) / (hi - lo) : 0.5;
        spotY = topPad + (i - 1 + Math.min(Math.max(frac, 0), 1)) * rowH + rowH / 2;
      }
      break;
    }
    if (i === rows.length - 1) spotY = topPad + rows.length * rowH - 4;
  }

  return (
    <div className="options-profile-wrap">
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="options-profile-svg"
        role="img"
        aria-label={`${data.display} Strike-Profil (${metric.toUpperCase()})`}
      >
        <text x={centerX - 44} y={14} textAnchor="end" className="options-svg-head put">
          {metric === "gex" ? "← Neg. GEX (Puts)" : `← Puts (${metric === "oi" ? "OI" : "Vol"})`}
        </text>
        <text x={centerX} y={14} textAnchor="middle" className="options-svg-head strike">
          Strike
        </text>
        <text x={centerX + 44} y={14} textAnchor="start" className="options-svg-head call">
          {metric === "gex" ? "Pos. GEX (Calls) →" : `Calls (${metric === "oi" ? "OI" : "Vol"}) →`}
        </text>

        <line x1={centerX - 38} y1={topPad} x2={centerX - 38} y2={svgH - bottomPad} className="options-svg-axis" />
        <line x1={centerX + 38} y1={topPad} x2={centerX + 38} y2={svgH - bottomPad} className="options-svg-axis" />

        {rows.map((row: StrikeLadderRow, idx: number) => {
          const y = topPad + idx * rowH;
          const barY = y + 4;
          const barH = rowH - 8;
          const isCallWall = callWallK === row.strike;
          const isPutWall = putWallK === row.strike;
          const isMaxPain = maxPainK === row.strike;

          const leftVal = metric === "oi" ? row.putOi : metric === "volume" ? row.putVol : Math.abs(row.putGexUsd);
          const rightVal = metric === "oi" ? row.callOi : metric === "volume" ? row.callVol : Math.abs(row.callGexUsd);
          const leftW = Math.max(0, (leftVal / maxMagnitude) * halfBarW);
          const rightW = Math.max(0, (rightVal / maxMagnitude) * halfBarW);

          return (
            <g key={row.strike}>
              {(isCallWall || isPutWall || isMaxPain) && (
                <rect
                  x={4}
                  y={y + 1}
                  width={svgW - 8}
                  height={rowH - 2}
                  rx={4}
                  className={
                    isCallWall
                      ? "options-svg-highlight call"
                      : isPutWall
                        ? "options-svg-highlight put"
                        : "options-svg-highlight pain"
                  }
                />
              )}
              {leftW > 0.5 && (
                <rect
                  x={centerX - 40 - leftW}
                  y={barY}
                  width={leftW}
                  height={barH}
                  rx={3}
                  className={`options-svg-bar put${isPutWall ? " wall" : ""}`}
                />
              )}
              {rightW > 0.5 && (
                <rect
                  x={centerX + 40}
                  y={barY}
                  width={rightW}
                  height={barH}
                  rx={3}
                  className={`options-svg-bar call${isCallWall ? " wall" : ""}`}
                />
              )}
              <text x={centerX} y={y + 15} textAnchor="middle" className="options-svg-strike">
                {row.strike >= 1000 ? Math.round(row.strike) : row.strike}
              </text>
              {leftVal > 0 && (
                <text
                  x={Math.max(8, centerX - 44 - leftW)}
                  y={y + 14.5}
                  textAnchor={leftW > halfBarW - 44 ? "start" : "end"}
                  className="options-svg-val"
                >
                  {metric === "gex" ? formatCompactUsd(-leftVal) : formatCompactCount(leftVal)}
                </text>
              )}
              {rightVal > 0 && (
                <text
                  x={Math.min(svgW - 8, centerX + 44 + rightW)}
                  y={y + 14.5}
                  textAnchor={rightW > halfBarW - 44 ? "end" : "start"}
                  className="options-svg-val"
                >
                  {metric === "gex" ? formatCompactUsd(rightVal) : formatCompactCount(rightVal)}
                </text>
              )}
              {isCallWall && (
                <text x={svgW - 10} y={y + 14.5} textAnchor="end" className="options-svg-tag call">
                  CW
                </text>
              )}
              {isPutWall && (
                <text x={10} y={y + 14.5} textAnchor="start" className="options-svg-tag put">
                  PW
                </text>
              )}
            </g>
          );
        })}

        <line
          x1={8}
          y1={spotY}
          x2={svgW - 8}
          y2={spotY}
          stroke="#ff9e00"
          strokeWidth={1.5}
          strokeDasharray="4 3"
        />
        <rect x={centerX - 36} y={Math.max(topPad, spotY - 8)} width={72} height={16} rx={4} fill="#ff9e00" />
        <text
          x={centerX}
          y={Math.max(topPad, spotY - 8) + 11.5}
          textAnchor="middle"
          fill="#07090e"
          fontSize="10"
          fontWeight="700"
        >
          SPOT {data.spot >= 1000 ? Math.round(data.spot) : data.spot.toFixed(2)}
        </text>
      </svg>
    </div>
  );
}

export function OptionsFlowPanel({
  initialTicker,
  onTickerSelect,
}: {
  initialTicker: string;
  onTickerSelect?: (ticker: string) => void;
}) {
  const defaultTicker = resolveOptionsTarget(initialTicker)?.display ?? "SPY";
  const [input, setInput] = useState(defaultTicker);
  const [ticker, setTicker] = useState(defaultTicker);
  const [expiry, setExpiry] = useState("near");
  const [tab, setTab] = useState<OptionsTab>("assistant");
  const [metric, setMetric] = useState<ProfileMetric>("oi");
  const [selectedStrategyIdx, setSelectedStrategyIdx] = useState(0);
  const [historyState, setHistoryState] = useState<{
    key: string;
    closes: number[];
    loading: boolean;
  }>({ key: "", closes: [], loading: false });

  useEffect(() => {
    const resolved = resolveOptionsTarget(initialTicker);
    if (resolved) {
      setInput(resolved.display);
      setTicker(resolved.display);
      setExpiry("near");
    }
  }, [initialTicker]);

  const pendingTarget = resolveOptionsTarget(input);
  const { data, loading, error, refresh } = useOptionsChain(ticker, expiry, true);

  // Fetch free 1-year daily closes once options chain data loads (for IV-vs-RV edge & walk-forward backtest)
  const historyKey = data ? `${data.assetClass}:${data.ticker}` : "";
  useEffect(() => {
    if (!data || !historyKey) return;
    if (historyState.key === historyKey && historyState.closes.length > 0) return;

    const controller = new AbortController();
    setHistoryState({ key: historyKey, closes: [], loading: true });

    const loadHistory = async () => {
      try {
        let closes: number[] = [];
        if (data.assetClass === "crypto") {
          const res = await fetch(
            `/api/market?resource=klines&symbol=${encodeURIComponent(`${data.display}USDT`)}&interval=1d&limit=260`,
            { signal: controller.signal },
          );
          if (res.ok) {
            const rows = (await res.json()) as unknown[];
            if (Array.isArray(rows)) {
              closes = rows
                .map((r) => (Array.isArray(r) ? Number(r[4]) : NaN))
                .filter((n) => Number.isFinite(n) && n > 0);
            }
          }
        } else {
          const period2 = Math.floor(Date.now() / 1000);
          const period1 = period2 - 390 * 86_400;
          const res = await fetch(
            `/api/yahoo?kind=chart&symbol=${encodeURIComponent(data.ticker)}&interval=1d&period1=${period1}&period2=${period2}`,
            { signal: controller.signal },
          );
          if (res.ok) {
            const payload = (await res.json()) as { rows?: unknown[] };
            if (Array.isArray(payload?.rows)) {
              closes = payload.rows
                .map((r) => (Array.isArray(r) ? Number(r[4]) : NaN))
                .filter((n) => Number.isFinite(n) && n > 0);
            }
          }
        }
        if (!controller.signal.aborted) {
          setHistoryState({ key: historyKey, closes, loading: false });
        }
      } catch {
        if (!controller.signal.aborted) {
          setHistoryState({ key: historyKey, closes: [], loading: false });
        }
      }
    };

    void loadHistory();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyKey]);

  const activeCloses = historyState.key === historyKey ? historyState.closes : [];

  const assistantReport = useMemo(
    () => (data ? analyzeOptionsAssistant(data, activeCloses) : null),
    [data, activeCloses],
  );

  const backtestResult: OptionsBacktestResult | null = useMemo(
    () => (activeCloses.length >= 45 ? backtestOptionsStrategies(activeCloses, { horizonDays: 14 }) : null),
    [activeCloses],
  );

  useEffect(() => {
    setSelectedStrategyIdx(0);
  }, [data?.ticker, expiry]);

  const activeStrategy =
    assistantReport?.strategies[selectedStrategyIdx] ?? assistantReport?.strategies[0] ?? null;

  // Optional Alpaca OPRA live tape (kept cleanly for users with Alpaca OPRA credentials)
  const opraTicker = optionsFlowTicker(`YF:${ticker}`);
  const { enabled: alpacaEnabled, sample: opraSample } = useOptionsFlow(
    tab === "opra" && opraTicker ? [opraTicker] : [],
  );
  const opraData = opraTicker ? opraSample?.result[opraTicker] : undefined;

  const optionsWallsOn = useChartStore((s) => s.optionsWallsOn);
  const chartSymbol = useChartStore((s) => s.symbol);
  const chartMatchesUnderlying = Boolean(data && resolveOptionsTarget(chartSymbol)?.ticker === data.ticker);
  const wallsActiveForTicker = optionsWallsOn && chartMatchesUnderlying;

  const toggleWallsOnChart = () => {
    if (!data) return;
    if (wallsActiveForTicker) {
      useChartStore.getState().set({ optionsWallsOn: false });
    } else if (chartMatchesUnderlying) {
      // Keep the user's active tokenized chart (e.g. HL:xyz:NVDA, HL:xyz:XYZ100, BYBIT:LINEAR:TSLAUSDT)
      useChartStore.getState().set({ optionsWallsOn: true });
      useChartStore
        .getState()
        .toast(
          `Options Walls aktiv (${data.display})`,
          `Übernommen auf ${chartSymbol} · Call Wall ${data.callWall ? fmtStrike(data.callWall.strike) : "—"} · Put Wall ${data.putWall ? fmtStrike(data.putWall.strike) : "—"}`,
          "success",
        );
    } else {
      const nextSymbol = toChartSymbol(data);
      useChartStore.getState().set({ symbol: nextSymbol, optionsWallsOn: true });
      useChartStore
        .getState()
        .toast(
          `Options Walls aktiv (${data.display})`,
          `Call Wall ${data.callWall ? fmtStrike(data.callWall.strike) : "—"} · Put Wall ${data.putWall ? fmtStrike(data.putWall.strike) : "—"}`,
          "success",
        );
    }
  };

  const createLevelAlert = (label: string, price: number) => {
    if (!data) return;
    const sym = chartMatchesUnderlying ? chartSymbol : toChartSymbol(data);
    useChartStore.getState().set({
      alertDraft: {
        symbol: sym,
        name: `${data.display} ${label} (${fmtStrike(price)})`,
        price,
        source: "manual",
      },
    });
  };

  const applyTicker = (next: string) => {
    const target = resolveOptionsTarget(next);
    if (!target) return;
    setInput(target.display);
    if (target.display !== ticker) {
      setTicker(target.display);
      setExpiry("near");
    } else if (!loading) {
      void refresh();
    }
    if (target.assetClass === "equity") onTickerSelect?.(target.display);
  };

  return (
    <section className="terminal-research-list options-suite" aria-label="Optionsflow">
      <form
        className="screener-toolbar options-toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          if (pendingTarget) applyTicker(pendingTarget.ticker);
        }}
      >
        <label>
          Ticker (US / BTC / ETH)
          <input
            aria-label="US-Ticker"
            value={input}
            maxLength={28}
            placeholder="SPY, NVDA, XYZ100, HL:xyz:TSLA, BTC…"
            onChange={(event) => setInput(event.target.value.toUpperCase())}
          />
        </label>
        <label>
          Verfall
          <select value={expiry} onChange={(event) => setExpiry(event.target.value)} aria-label="Verfallstermin">
            <option value="near">Nahe Verfälle (3× Aggregiert)</option>
            <option value="nearest">Nächster Verfall (0DTE / Front)</option>
            {(data?.availableExpirations ?? []).map((exp) => (
              <option key={exp} value={exp}>
                {exp}
              </option>
            ))}
          </select>
        </label>
        <button className="button primary" type="submit" aria-label="Optionsflow laden" disabled={!pendingTarget}>
          Laden
        </button>
        {data && (
          <button
            type="button"
            className={`button${wallsActiveForTicker ? " primary" : ""}`}
            aria-pressed={wallsActiveForTicker}
            onClick={toggleWallsOnChart}
          >
            <Layers size={14} />
            <span>{wallsActiveForTicker ? "Walls im Chart ✓" : "Walls im Chart"}</span>
          </button>
        )}
        <button type="button" className="button" aria-label="Aktualisieren" onClick={refresh} disabled={loading}>
          <RefreshCw size={14} />
        </button>
      </form>

      <div className="options-quick-bar">
        <div className="options-quick-chips" role="group" aria-label="Schnellauswahl">
          {QUICK_TICKERS.map((sym) => (
            <button
              key={sym}
              type="button"
              className={`options-chip${ticker === sym ? " active" : ""}`}
              onClick={() => applyTicker(sym)}
            >
              {sym}
            </button>
          ))}
        </div>
        <span className="options-source-pill">
          {data ? data.source : "Yahoo Finance / Nasdaq / Deribit · Kostenlos ohne API-Key"}
        </span>
      </div>

      {loading && !data && <p role="status">Lade Optionskette, Put/Call Walls &amp; GEX für {ticker}…</p>}
      {error && !data && <p role="status">{error}</p>}

      {data && (
        <>
          <div className="options-kpi-grid options-kpi-grid-4">
            <article className="options-kpi-card call">
              <header>
                <span>Call Wall (Widerstand)</span>
                {data.callWall && (
                  <button
                    type="button"
                    className="options-alert-btn"
                    title="Preis-Alert auf Call Wall setzen"
                    aria-label="Alert auf Call Wall setzen"
                    onClick={() => createLevelAlert("Call Wall", data.callWall!.strike)}
                  >
                    <BellPlus size={13} />
                  </button>
                )}
              </header>
              <strong className="mono">{data.callWall ? fmtStrike(data.callWall.strike) : "—"}</strong>
              <p className="mono">
                {data.callWall
                  ? `${fmtSignedPct(data.callWall.distancePct)} · ${formatCompactCount(data.callWall.openInterest)} OI`
                  : "Keine Call-Daten"}
              </p>
            </article>

            <article className="options-kpi-card put">
              <header>
                <span>Put Wall (Support)</span>
                {data.putWall && (
                  <button
                    type="button"
                    className="options-alert-btn"
                    title="Preis-Alert auf Put Wall setzen"
                    aria-label="Alert auf Put Wall setzen"
                    onClick={() => createLevelAlert("Put Wall", data.putWall!.strike)}
                  >
                    <BellPlus size={13} />
                  </button>
                )}
              </header>
              <strong className="mono">{data.putWall ? fmtStrike(data.putWall.strike) : "—"}</strong>
              <p className="mono">
                {data.putWall
                  ? `${fmtSignedPct(data.putWall.distancePct)} · ${formatCompactCount(data.putWall.openInterest)} OI`
                  : "Keine Put-Daten"}
              </p>
            </article>

            <article className="options-kpi-card gamma">
              <header>
                <span>Gamma Flip · Max Pain</span>
                {data.gammaFlip !== null && (
                  <button
                    type="button"
                    className="options-alert-btn"
                    title="Preis-Alert auf Gamma Flip setzen"
                    aria-label="Alert auf Gamma Flip setzen"
                    onClick={() => createLevelAlert("Gamma Flip", data.gammaFlip!)}
                  >
                    <BellPlus size={13} />
                  </button>
                )}
              </header>
              <strong className="mono">{data.gammaFlip !== null ? fmtStrike(data.gammaFlip) : formatCompactUsd(data.netGexUsd)}</strong>
              <p>
                <span className={`options-regime-badge ${data.gammaRegime}`}>
                  {data.gammaRegime === "positive"
                    ? "Pos. Gamma"
                    : data.gammaRegime === "negative"
                      ? "Neg. Gamma"
                      : "Neutral"}
                </span>{" "}
                <span className="mono">
                  {data.maxPain !== null ? `MP ${fmtStrike(data.maxPain)}` : formatCompactUsd(data.netGexUsd)}
                </span>
              </p>
            </article>

            <article className="options-kpi-card em">
              <header>
                <span>Expected Move · IV / RV</span>
              </header>
              <strong className="mono">
                {data.expectedMovePct !== null ? `±${data.expectedMovePct.toFixed(1)}%` : "—"} · IV {fmtIv(data.atmIv)}
              </strong>
              <p className="mono">
                {assistantReport?.realizedVol20Pct !== null && assistantReport?.realizedVol20Pct !== undefined
                  ? `20T-RV ${assistantReport.realizedVol20Pct.toFixed(1)}% · P/C ${data.pcRatioOi !== null ? data.pcRatioOi.toFixed(2) : "—"}`
                  : data.expectedLow !== null && data.expectedHigh !== null
                    ? `${fmtStrike(data.expectedLow)} – ${fmtStrike(data.expectedHigh)}`
                    : `P/C ${data.pcRatioOi !== null ? data.pcRatioOi.toFixed(2) : "—"}`}
              </p>
            </article>
          </div>

          <div className="options-tabs" role="tablist" aria-label="Options-Ansichten">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "assistant"}
              className={tab === "assistant" ? "active" : ""}
              onClick={() => setTab("assistant")}
            >
              <Sparkles size={13} aria-hidden="true" /> Optionen-Assistent
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "walls"}
              className={tab === "walls" ? "active" : ""}
              onClick={() => setTab("walls")}
            >
              Walls &amp; GEX
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "unusual"}
              className={tab === "unusual" ? "active" : ""}
              onClick={() => setTab("unusual")}
            >
              Unusual ({data.unusual.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "chain"}
              className={tab === "chain" ? "active" : ""}
              onClick={() => setTab("chain")}
            >
              Kette &amp; Greeks
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "opra"}
              className={tab === "opra" ? "active" : ""}
              onClick={() => setTab("opra")}
            >
              OPRA Tape
            </button>
          </div>

          {tab === "assistant" && assistantReport && (
            <div className="options-assistant-view">
              <article className={`options-assistant-banner bias-${assistantReport.bias}`}>
                <div className="options-assistant-head">
                  <div className="options-assistant-badges">
                    <span className={`options-bias-pill ${assistantReport.bias}`}>
                      {assistantReport.bias === "bullish" ? (
                        <TrendingUp size={13} aria-hidden="true" />
                      ) : assistantReport.bias === "bearish" ? (
                        <TrendingDown size={13} aria-hidden="true" />
                      ) : null}
                      {BIAS_LABELS[assistantReport.bias]}
                    </span>
                    <span className="options-meta-pill">{REGIME_LABELS[assistantReport.regime]}</span>
                    <span className={`options-vol-pill ${assistantReport.volVerdict}`}>
                      {VOL_VERDICT_LABELS[assistantReport.volVerdict]}
                      {assistantReport.ivRvRatio !== null ? ` (${assistantReport.ivRvRatio.toFixed(2)}×)` : ""}
                    </span>
                  </div>
                  <span className="mono options-confidence">Konfidenz {assistantReport.confidence}%</span>
                </div>
                <p className="options-assistant-summary">{assistantReport.summary}</p>
                {assistantReport.signals.length > 0 && (
                  <div className="options-signal-tags">
                    {assistantReport.signals.map((sig) => (
                      <span key={sig} className="options-signal-tag">
                        {sig}
                      </span>
                    ))}
                  </div>
                )}
              </article>

              {assistantReport.strategies.length > 0 ? (
                <div className="options-strategy-showcase">
                  <div className="options-strategy-pills" role="tablist" aria-label="Empfohlene Optionsstrategien">
                    {assistantReport.strategies.map((strat, idx) => (
                      <button
                        key={strat.id}
                        type="button"
                        role="tab"
                        aria-selected={activeStrategy?.id === strat.id}
                        className={`options-strategy-pill${activeStrategy?.id === strat.id ? " active" : ""}`}
                        onClick={() => setSelectedStrategyIdx(idx)}
                      >
                        <span className="options-strategy-rank">#{idx + 1}</span>
                        <strong>{strat.name}</strong>
                        <span className="mono options-strategy-pop">PoP {strat.popPct.toFixed(0)}%</span>
                      </button>
                    ))}
                  </div>

                  {activeStrategy && (
                    <article className="options-strategy-detail">
                      <header className="options-strategy-detail-head">
                        <div>
                          <h4>{activeStrategy.name}</h4>
                          <span className="form-help">
                            {activeStrategy.style === "credit" ? "Credit-Struktur (Prämien-Einnahme)" : "Debit-Struktur (Konvexität)"} · Verfall{" "}
                            <span className="mono">{activeStrategy.expiration}</span> ({activeStrategy.dteDays} DTE)
                          </span>
                        </div>
                        <span className={`options-style-badge ${activeStrategy.style}`}>
                          {activeStrategy.netCashflowUsd >= 0
                            ? `Credit ${fmtUsd(activeStrategy.netCashflowUsd)}`
                            : `Debit ${fmtUsd(Math.abs(activeStrategy.netCashflowUsd))}`}
                        </span>
                      </header>

                      <div className="options-strategy-metrics">
                        <div>
                          <span>Max. Gewinn</span>
                          <strong className="mono positive">
                            {activeStrategy.maxProfitUsd !== null ? fmtUsd(activeStrategy.maxProfitUsd) : "Unbegrenzt"}
                          </strong>
                        </div>
                        <div>
                          <span>Max. Risiko</span>
                          <strong className="mono negative">{fmtUsd(-Math.abs(activeStrategy.maxLossUsd))}</strong>
                        </div>
                        <div>
                          <span>Gewinnchance (BS)</span>
                          <strong className="mono">{activeStrategy.popPct.toFixed(1)}%</strong>
                        </div>
                        <div>
                          <span>Breakeven{activeStrategy.breakevens.length > 1 ? "s" : ""}</span>
                          <strong className="mono">
                            {activeStrategy.breakevens.length > 0
                              ? activeStrategy.breakevens.map(fmtStrike).join(" / ")
                              : "—"}
                          </strong>
                        </div>
                        <div>
                          <span>Netto Δ / Θ/Tag</span>
                          <strong className="mono">
                            {activeStrategy.netDelta >= 0 ? "+" : ""}
                            {activeStrategy.netDelta.toFixed(2)} / {activeStrategy.netThetaPerDay >= 0 ? "+" : ""}
                            {activeStrategy.netThetaPerDay.toFixed(2)}
                          </strong>
                        </div>
                      </div>

                      <div className="options-strategy-body">
                        <div className="options-legs-box">
                          <h5>Konkrete Legs (echte Live-Strikes)</h5>
                          <ul className="options-legs-list">
                            {activeStrategy.legs.map((leg, i) => (
                              <li key={`${leg.action}-${leg.optionType}-${leg.strike}-${i}`}>
                                <span className={`options-leg-action ${leg.action.toLowerCase()}`}>{leg.action}</span>
                                <span className="mono">
                                  <strong>
                                    {leg.optionType === "call" ? "CALL" : "PUT"} {fmtStrike(leg.strike)}
                                  </strong>
                                </span>
                                <span className="mono">@ ${leg.price.toFixed(2)}</span>
                                <span className="mono muted">
                                  Δ {leg.delta >= 0 ? "+" : ""}
                                  {leg.delta.toFixed(2)} · OI {formatCompactCount(leg.openInterest)}
                                </span>
                              </li>
                            ))}
                          </ul>
                          <p className="options-strategy-rationale">{activeStrategy.rationale}</p>
                          <p className="form-help">{activeStrategy.riskNote}</p>
                        </div>

                        <PayoffChart strategy={activeStrategy} spot={data.spot} />
                      </div>
                    </article>
                  )}
                </div>
              ) : (
                <p className="form-help">Zu wenige liquide Strikes für eine Multi-Leg-Struktur in diesem Verfall.</p>
              )}

              <article className="options-backtest-card">
                <header>
                  <div>
                    <strong>Walk-Forward Backtest (1 Jahr · Kostenlose Marktdaten)</strong>
                    <p className="form-help">
                      {historyState.loading
                        ? `Lade 1-Jahres-Tageskerzen für ${data.display}…`
                        : backtestResult
                          ? `${backtestResult.barsUsed} Handelstage · ${backtestResult.horizonDays}T-Verfall · ${backtestResult.slippagePct}% Slippage · Ø IV ${backtestResult.avgIvPct.toFixed(1)}% vs. RV ${backtestResult.avgRvPct.toFixed(1)}% · strikt ohne Look-Ahead`
                          : "Zu wenig Kurshistorie für den Walk-Forward Backtest verfügbar."}
                    </p>
                  </div>
                </header>
                {backtestResult && (
                  <div className="options-table-wrap">
                    <table className="options-table options-backtest-table">
                      <thead>
                        <tr>
                          <th>Strategie</th>
                          <th>Trades</th>
                          <th>Win-Rate</th>
                          <th>Profit-Faktor</th>
                          <th>Ø ROR</th>
                          <th>Gesamt</th>
                          <th>Max DD</th>
                          <th>Sharpe</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[backtestResult.adaptive, ...backtestResult.strategies].map((row) => (
                          <tr key={row.id} className={row.id === "adaptive" ? "row-adaptive" : ""}>
                            <td>
                              <strong>{row.name}</strong>
                            </td>
                            <td className="mono">{row.trades}</td>
                            <td className="mono">{row.winRatePct.toFixed(1)}%</td>
                            <td className="mono">{row.profitFactor >= 99 ? "∞" : row.profitFactor.toFixed(2)}</td>
                            <td className={`mono ${row.avgReturnOnRiskPct >= 0 ? "positive" : "negative"}`}>
                              {row.avgReturnOnRiskPct >= 0 ? "+" : ""}
                              {row.avgReturnOnRiskPct.toFixed(1)}%
                            </td>
                            <td className={`mono ${row.totalReturnPct >= 0 ? "positive" : "negative"}`}>
                              {row.totalReturnPct >= 0 ? "+" : ""}
                              {row.totalReturnPct.toFixed(1)}%
                            </td>
                            <td className="mono negative">−{row.maxDrawdownPct.toFixed(1)}%</td>
                            <td className="mono">{row.sharpe.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>
            </div>
          )}

          {tab === "walls" && (
            <div className="options-walls-view">
              <div className="options-metric-switch" role="group" aria-label="Profil-Metrik">
                <button
                  type="button"
                  className={metric === "oi" ? "active" : ""}
                  onClick={() => setMetric("oi")}
                >
                  Open Interest (Walls)
                </button>
                <button
                  type="button"
                  className={metric === "gex" ? "active" : ""}
                  onClick={() => setMetric("gex")}
                >
                  Dealer GEX ($)
                </button>
                <button
                  type="button"
                  className={metric === "volume" ? "active" : ""}
                  onClick={() => setMetric("volume")}
                >
                  Tagesvolumen
                </button>
                <span className="form-help">
                  Verfälle: {data.includedExpirations.join(", ")} · {data.contractCount} Kontrakte · Spot{" "}
                  {fmtStrike(data.spot)}
                </span>
              </div>

              <StrikeProfileChart data={data} metric={metric} />

              <div className="options-walls-breakdown">
                <article className="terminal-research-card">
                  <header>
                    <strong>Top Call Walls (Widerstand)</strong>
                    <span className="mono">{formatCompactCount(data.totalCallOi)} Total Call OI</span>
                  </header>
                  <ul className="options-wall-list">
                    {data.topCallWalls.map((w, i) => (
                      <li key={w.strike}>
                        <span className="mono">
                          #{i + 1} <strong>{fmtStrike(w.strike)}</strong> ({fmtSignedPct(w.distancePct)})
                        </span>
                        <span className="mono">
                          {formatCompactCount(w.openInterest)} OI · {formatCompactCount(w.volume)} Vol ·{" "}
                          {formatCompactUsd(w.gexUsd)} GEX
                        </span>
                      </li>
                    ))}
                  </ul>
                  {data.callVolumeWall && (
                    <p className="form-help">
                      Aktivster Call-Strike heute: <strong className="mono">{fmtStrike(data.callVolumeWall.strike)}</strong> (
                      {formatCompactCount(data.callVolumeWall.volume)} Vol)
                    </p>
                  )}
                </article>

                <article className="terminal-research-card">
                  <header>
                    <strong>Top Put Walls (Support)</strong>
                    <span className="mono">{formatCompactCount(data.totalPutOi)} Total Put OI</span>
                  </header>
                  <ul className="options-wall-list">
                    {data.topPutWalls.map((w, i) => (
                      <li key={w.strike}>
                        <span className="mono">
                          #{i + 1} <strong>{fmtStrike(w.strike)}</strong> ({fmtSignedPct(w.distancePct)})
                        </span>
                        <span className="mono">
                          {formatCompactCount(w.openInterest)} OI · {formatCompactCount(w.volume)} Vol ·{" "}
                          {formatCompactUsd(w.gexUsd)} GEX
                        </span>
                      </li>
                    ))}
                  </ul>
                  {data.putVolumeWall && (
                    <p className="form-help">
                      Aktivster Put-Strike heute: <strong className="mono">{fmtStrike(data.putVolumeWall.strike)}</strong> (
                      {formatCompactCount(data.putVolumeWall.volume)} Vol)
                    </p>
                  )}
                </article>
              </div>
            </div>
          )}

          {tab === "unusual" && (
            <div className="options-table-wrap">
              <p className="form-help">
                Kontrakte mit hohem Volumen/OI-Verhältnis oder höchster Tagesprämie (Notional) — ohne API-Key aus der
                öffentlichen Optionskette berechnet.
              </p>
              {data.unusual.length === 0 ? (
                <p role="status">Aktuell keine auffälligen Vol/OI-Spitzen in den gewählten Verfällen.</p>
              ) : (
                <table className="options-table">
                  <thead>
                    <tr>
                      <th>Typ</th>
                      <th>Strike</th>
                      <th>Verfall</th>
                      <th>Vol</th>
                      <th>OI</th>
                      <th>Vol/OI</th>
                      <th>IV</th>
                      <th>Δ</th>
                      <th>Prämie ($)</th>
                      <th>Lage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.unusual.map((item) => (
                      <tr key={item.contractSymbol}>
                        <td>
                          <span className={`options-side-badge ${item.optionType}`}>
                            {item.optionType === "call" ? "CALL" : "PUT"}
                          </span>
                        </td>
                        <td className="mono">
                          <strong>{fmtStrike(item.strike)}</strong>
                        </td>
                        <td className="mono">{item.expiration}</td>
                        <td className="mono">{formatCompactCount(item.volume)}</td>
                        <td className="mono">{formatCompactCount(item.openInterest)}</td>
                        <td className="mono">{item.volOiRatio.toFixed(1)}×</td>
                        <td className="mono">{fmtIv(item.iv)}</td>
                        <td className="mono">{fmtGreek(item.delta, 2)}</td>
                        <td className="mono">{formatCompactUsd(item.notionalUsd).replace(/^\+/, "")}</td>
                        <td className="mono">{item.moneyness}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {tab === "chain" && (
            <div className="options-table-wrap">
              <p className="form-help">
                Black-Scholes-Greeks (Δ, Γ, Θ) direkt aus Spot, IV und Restlaufzeit berechnet. Grüne/rote Markierung =
                Call/Put Wall.
              </p>
              <table className="options-table chain">
                <thead>
                  <tr>
                    <th colSpan={5} className="call-head">
                      CALLS
                    </th>
                    <th className="strike-head">STRIKE</th>
                    <th colSpan={5} className="put-head">
                      PUTS
                    </th>
                  </tr>
                  <tr>
                    <th>OI</th>
                    <th>Vol</th>
                    <th>IV</th>
                    <th>Δ</th>
                    <th>Mid</th>
                    <th>K</th>
                    <th>Mid</th>
                    <th>Δ</th>
                    <th>IV</th>
                    <th>Vol</th>
                    <th>OI</th>
                  </tr>
                </thead>
                <tbody>
                  {data.strikes.map((row) => {
                    const isCW = data.callWall?.strike === row.strike;
                    const isPW = data.putWall?.strike === row.strike;
                    const isMP = data.maxPain === row.strike;
                    return (
                      <tr
                        key={row.strike}
                        className={isCW ? "row-cw" : isPW ? "row-pw" : isMP ? "row-mp" : ""}
                      >
                        <td className={`mono${row.callInTheMoney ? " itm" : ""}`}>
                          {row.callOi ? formatCompactCount(row.callOi) : "—"}
                        </td>
                        <td className={`mono${row.callInTheMoney ? " itm" : ""}`}>
                          {row.callVol ? formatCompactCount(row.callVol) : "—"}
                        </td>
                        <td className={`mono${row.callInTheMoney ? " itm" : ""}`}>{fmtIv(row.callIv)}</td>
                        <td className={`mono${row.callInTheMoney ? " itm" : ""}`}>{fmtGreek(row.callDelta, 2)}</td>
                        <td className={`mono${row.callInTheMoney ? " itm" : ""}`}>
                          {row.callMid !== null ? row.callMid.toFixed(row.callMid >= 10 ? 2 : 3) : "—"}
                        </td>
                        <td className="mono strike-col">
                          <strong>{row.strike >= 1000 ? Math.round(row.strike) : row.strike}</strong>
                          {isCW ? <em className="mini-tag call">CW</em> : null}
                          {isPW ? <em className="mini-tag put">PW</em> : null}
                          {isMP ? <em className="mini-tag pain">MP</em> : null}
                        </td>
                        <td className={`mono${row.putInTheMoney ? " itm" : ""}`}>
                          {row.putMid !== null ? row.putMid.toFixed(row.putMid >= 10 ? 2 : 3) : "—"}
                        </td>
                        <td className={`mono${row.putInTheMoney ? " itm" : ""}`}>{fmtGreek(row.putDelta, 2)}</td>
                        <td className={`mono${row.putInTheMoney ? " itm" : ""}`}>{fmtIv(row.putIv)}</td>
                        <td className={`mono${row.putInTheMoney ? " itm" : ""}`}>
                          {row.putVol ? formatCompactCount(row.putVol) : "—"}
                        </td>
                        <td className={`mono${row.putInTheMoney ? " itm" : ""}`}>
                          {row.putOi ? formatCompactCount(row.putOi) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {tab === "opra" && (
            <div className="options-opra-tab">
              <p className="form-help">
                Optionales Echtzeit-OPRA-Tape (Alpaca-Verbindung nur für klassifizierte Bid/Ask-Einzelausführungen nötig
                — alle Put/Call Walls, GEX, Max Pain &amp; Greeks oben funktionieren komplett ohne API-Key).
              </p>
              {!alpacaEnabled ? (
                <div className="options-opra-connect">
                  <p role="status">Alpaca OPRA ist optional. Verbinde einen Key nur, falls du zusätzlich Live-Prints sehen möchtest.</p>
                  <button
                    className="button"
                    type="button"
                    onClick={() => useAlpacaStore.setState({ open: true })}
                  >
                    Alpaca optional verbinden
                  </button>
                </div>
              ) : (
                <>
                  {!opraSample && opraTicker && <p role="status">OPRA-Tape wird abgerufen…</p>}
                  {opraTicker && opraSample?.unavailable[opraTicker] && (
                    <p role="status">{opraSample.unavailable[opraTicker]}</p>
                  )}
                  {opraData && (
                    <>
                      <p role="status">
                        <strong>
                          {opraData.ticker} · {optionsBiasLabels[opraData.bias]}
                        </strong>{" "}
                        · {opraData.classified} klassifiziert · {opraData.contracts} Kontrakte
                        {opraData.truncated ? " · Teilabdeckung" : ""}
                      </p>
                      <div className="terminal-research-cards">
                        {opraData.prints.map((print) => (
                          <article className="terminal-research-card" key={print.contract}>
                            <header>
                              <strong>{print.contract}</strong>
                              <span>{print.option === "call" ? "Call" : "Put"}</span>
                            </header>
                            <p className="mono">
                              {print.side === "buy" ? "Am Brief" : "Am Geld"} · {print.size} ×{" "}
                              {formatPrice(print.price)} USD
                            </p>
                            <p className="form-help">{new Date(print.time).toLocaleTimeString("de-DE")}</p>
                          </article>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
