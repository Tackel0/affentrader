"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Landmark,
  LayoutGrid,
  Pause,
  Play,
  RefreshCw,
} from "lucide-react";
import {
  FX_CURRENCIES,
  FX_CURRENCY_META,
  FX_TIMEFRAMES,
  formatFxRate,
  type FxCrossPairRow,
  type FxCurrency,
  type FxStrengthMode,
  type FxTerminalPayload,
  type FxTimeframe,
} from "@/lib/market/fxStrength";
import type { EconomicEvent, Impact } from "@/lib/server/feeds";
import { useChartStore } from "@/stores/useChartStore";

type FxTab = "strength" | "fundamentals" | "calendar" | "matrix";
type MatrixSort = "confluence" | "strength" | "carry" | "change";

const FX_TIMEFRAME_LABELS: Record<FxTimeframe, string> = {
  "5m": "m5",
  "15m": "m15",
  "30m": "m30",
  "1h": "h1",
  "4h": "h4",
  "1d": "D1",
  "1w": "W1",
  "1M": "MN",
};

const IMPACT_COLOR: Record<Impact, string> = {
  high: "#ef4444",
  medium: "#f59e0b",
  low: "#eab308",
  holiday: "#787b86",
};

const G8_SET = new Set<string>(FX_CURRENCIES);

function formatBerlinTime(ms: number, includeDate = false): string {
  try {
    return new Intl.DateTimeFormat("de-DE", {
      timeZone: "Europe/Berlin",
      ...(includeDate ? { day: "2-digit", month: "2-digit" } : {}),
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(11, 16);
  }
}

function countdownDe(time: number, now = Date.now()): string {
  const diff = time - now;
  if (diff <= 0) return "veröffentlicht";
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `in ${mins} Min.`;
  const hrs = Math.floor(mins / 60);
  return hrs < 24 ? `in ${hrs} Std. ${mins % 60} Min.` : `in ${Math.floor(hrs / 24)} T.`;
}

function fmtBps(bps: number | null): string {
  if (bps === null || !Number.isFinite(bps)) return "—";
  return `${bps > 0 ? "+" : ""}${bps} bps`;
}

function fmtPct(val: number | null, digits = 2): string {
  if (val === null || !Number.isFinite(val)) return "—";
  return `${val.toFixed(digits)}%`;
}

function fmtSignedPct(val: number | null, digits = 2): string {
  if (val === null || !Number.isFinite(val)) return "—";
  return `${val > 0 ? "+" : ""}${val.toFixed(digits)}%`;
}

/** Crisp inline SVG circular flags for all 8 G8 currencies (works on every OS without broken emoji). */
function CurrencyFlag({ code, size = 24 }: { code: FxCurrency; size?: number }) {
  const clipId = `fx-flag-${code}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="fx-flag-svg"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="12" cy="12" r="11" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        {code === "USD" && (
          <>
            <rect width="24" height="24" fill="#ffffff" />
            <rect y="0" width="24" height="3.2" fill="#dc2626" />
            <rect y="6.4" width="24" height="3.2" fill="#dc2626" />
            <rect y="12.8" width="24" height="3.2" fill="#dc2626" />
            <rect y="19.2" width="24" height="3.2" fill="#dc2626" />
            <rect width="12" height="12.8" fill="#1d4ed8" />
            <circle cx="3.5" cy="3.5" r="0.9" fill="#fff" />
            <circle cx="7" cy="3.5" r="0.9" fill="#fff" />
            <circle cx="10" cy="3.5" r="0.9" fill="#fff" />
            <circle cx="5.2" cy="6.6" r="0.9" fill="#fff" />
            <circle cx="8.6" cy="6.6" r="0.9" fill="#fff" />
            <circle cx="3.5" cy="9.6" r="0.9" fill="#fff" />
            <circle cx="7" cy="9.6" r="0.9" fill="#fff" />
            <circle cx="10" cy="9.6" r="0.9" fill="#fff" />
          </>
        )}
        {code === "EUR" && (
          <>
            <rect width="24" height="24" fill="#1d4ed8" />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
              const rad = (deg * Math.PI) / 180;
              return (
                <circle
                  key={deg}
                  cx={12 + Math.cos(rad) * 6.5}
                  cy={12 + Math.sin(rad) * 6.5}
                  r="1.15"
                  fill="#facc15"
                />
              );
            })}
          </>
        )}
        {code === "GBP" && (
          <>
            <rect width="24" height="24" fill="#1e3a8a" />
            <path d="M0 0 L24 24 M24 0 L0 24" stroke="#ffffff" strokeWidth="4.2" />
            <path d="M0 0 L24 24 M24 0 L0 24" stroke="#dc2626" strokeWidth="2" />
            <path d="M12 0 V24 M0 12 H24" stroke="#ffffff" strokeWidth="6" />
            <path d="M12 0 V24 M0 12 H24" stroke="#dc2626" strokeWidth="3.4" />
          </>
        )}
        {code === "JPY" && (
          <>
            <rect width="24" height="24" fill="#ffffff" />
            <circle cx="12" cy="12" r="5.6" fill="#dc2626" />
          </>
        )}
        {code === "CHF" && (
          <>
            <rect width="24" height="24" fill="#dc2626" />
            <rect x="10" y="5.5" width="4" height="13" rx="0.6" fill="#ffffff" />
            <rect x="5.5" y="10" width="13" height="4" rx="0.6" fill="#ffffff" />
          </>
        )}
        {code === "CAD" && (
          <>
            <rect width="24" height="24" fill="#ffffff" />
            <rect x="0" width="6.2" height="24" fill="#dc2626" />
            <rect x="17.8" width="6.2" height="24" fill="#dc2626" />
            <path d="M12 6.8 L13.4 10.2 L16.2 9.8 L14.1 12.1 L15.2 14.3 L12.7 13.8 L12.7 17 L11.3 17 L11.3 13.8 L8.8 14.3 L9.9 12.1 L7.8 9.8 L10.6 10.2 Z" fill="#dc2626" />
          </>
        )}
        {code === "AUD" && (
          <>
            <rect width="24" height="24" fill="#1e3a8a" />
            <rect width="12" height="11" fill="#1d4ed8" />
            <path d="M0 0 L12 11 M12 0 L0 11" stroke="#fff" strokeWidth="1.8" />
            <path d="M6 0 V11 M0 5.5 H12" stroke="#fff" strokeWidth="3" />
            <path d="M6 0 V11 M0 5.5 H12" stroke="#dc2626" strokeWidth="1.6" />
            <circle cx="6.2" cy="17.2" r="1.8" fill="#ffffff" />
            <circle cx="17.5" cy="7.5" r="1.2" fill="#ffffff" />
            <circle cx="19.5" cy="12.5" r="1.1" fill="#ffffff" />
            <circle cx="16.5" cy="16.8" r="1.3" fill="#ffffff" />
          </>
        )}
        {code === "NZD" && (
          <>
            <rect width="24" height="24" fill="#172554" />
            <rect width="12" height="11" fill="#1e3a8a" />
            <path d="M0 0 L12 11 M12 0 L0 11" stroke="#fff" strokeWidth="1.8" />
            <path d="M6 0 V11 M0 5.5 H12" stroke="#fff" strokeWidth="3" />
            <path d="M6 0 V11 M0 5.5 H12" stroke="#dc2626" strokeWidth="1.6" />
            <circle cx="17.5" cy="7" r="1.5" fill="#ef4444" stroke="#fff" strokeWidth="0.6" />
            <circle cx="19.8" cy="11.5" r="1.4" fill="#ef4444" stroke="#fff" strokeWidth="0.6" />
            <circle cx="15.2" cy="12.2" r="1.3" fill="#ef4444" stroke="#fff" strokeWidth="0.6" />
            <circle cx="17.5" cy="17.2" r="1.6" fill="#ef4444" stroke="#fff" strokeWidth="0.6" />
          </>
        )}
      </g>
      <circle cx="12" cy="12" r="11" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
    </svg>
  );
}

function FxCalendarView() {
  const [week, setWeek] = useState<"this" | "next">("this");
  const [impact, setImpact] = useState<"all" | "high" | "medium">("all");
  const [currency, setCurrency] = useState<string>("all");
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<{
    events: EconomicEvent[];
    loading: boolean;
    error: string;
  }>({ events: [], loading: true, error: "" });

  useEffect(() => {
    const controller = new AbortController();
    setState((prev) => ({ ...prev, loading: true, error: "" }));
    fetch(`/api/feeds?kind=economic&week=${week}`, { signal: controller.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { events?: EconomicEvent[]; error?: string };
        if (!res.ok) throw new Error(body.error ?? "Forex-Kalender aktuell nicht verfügbar.");
        if (!controller.signal.aborted) {
          setState({ events: Array.isArray(body.events) ? body.events : [], loading: false, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({
            events: [],
            loading: false,
            error: err instanceof Error ? err.message : "Forex-Kalender aktuell nicht verfügbar.",
          });
        }
      });
    return () => controller.abort();
  }, [week, nonce]);

  const g8Events = useMemo(
    () => state.events.filter((e) => G8_SET.has(e.country.toUpperCase())),
    [state.events],
  );

  const filtered = useMemo(
    () =>
      g8Events.filter((e) => {
        if (currency !== "all" && e.country.toUpperCase() !== currency) return false;
        if (impact === "high" && e.impact !== "high") return false;
        if (impact === "medium" && e.impact !== "high" && e.impact !== "medium") return false;
        return true;
      }),
    [g8Events, currency, impact],
  );

  const nextHighEvent = useMemo(() => {
    const now = Date.now();
    return g8Events.find((e) => e.impact === "high" && e.time > now) ?? null;
  }, [g8Events]);

  const groupedByDay = useMemo(() => {
    const map = new Map<string, EconomicEvent[]>();
    for (const ev of filtered) {
      const dayLabel = new Date(ev.time).toLocaleDateString("de-DE", {
        timeZone: "Europe/Berlin",
        weekday: "short",
        day: "2-digit",
        month: "short",
      });
      map.set(dayLabel, [...(map.get(dayLabel) ?? []), ev]);
    }
    return [...map.entries()];
  }, [filtered]);

  return (
    <div className="fx-calendar-view">
      {nextHighEvent && (
        <div className="fx-next-event-banner">
          <div className="fx-next-event-left">
            <span className="fx-impact-pill high">NÄCHSTER HIGH-IMPACT</span>
            <CurrencyFlag code={nextHighEvent.country.toUpperCase() as FxCurrency} size={18} />
            <strong>{nextHighEvent.country}</strong>
            <span>{nextHighEvent.title}</span>
          </div>
          <div className="fx-next-event-right mono">
            <span>{formatBerlinTime(nextHighEvent.time, true)} Berlin</span>
            <span className="fx-countdown-chip">{countdownDe(nextHighEvent.time)}</span>
            {nextHighEvent.forecast && <span className="muted">Prognose: {nextHighEvent.forecast}</span>}
          </div>
        </div>
      )}

      <div className="fx-cal-controls">
        <div className="segmented" role="group" aria-label="Kalender-Woche">
          <button type="button" className={week === "this" ? "active" : ""} onClick={() => setWeek("this")}>
            Diese Woche
          </button>
          <button type="button" className={week === "next" ? "active" : ""} onClick={() => setWeek("next")}>
            Nächste Woche
          </button>
        </div>

        <div className="segmented" role="group" aria-label="Impact-Filter">
          <button type="button" className={impact === "all" ? "active" : ""} onClick={() => setImpact("all")}>
            Alle
          </button>
          <button type="button" className={impact === "high" ? "active" : ""} onClick={() => setImpact("high")}>
            High
          </button>
          <button type="button" className={impact === "medium" ? "active" : ""} onClick={() => setImpact("medium")}>
            High + Med
          </button>
        </div>

        <button
          type="button"
          className="button small"
          onClick={() => setNonce((n) => n + 1)}
          disabled={state.loading}
          aria-label="Forex-Kalender aktualisieren"
        >
          <RefreshCw size={13} className={state.loading ? "spin" : ""} />
        </button>
      </div>

      <div className="fx-cur-filter-row" role="group" aria-label="Währungsfilter">
        <button
          type="button"
          className={`options-chip${currency === "all" ? " active" : ""}`}
          onClick={() => setCurrency("all")}
        >
          Alle G8
        </button>
        {FX_CURRENCIES.map((cur) => (
          <button
            key={cur}
            type="button"
            className={`options-chip${currency === cur ? " active" : ""}`}
            onClick={() => setCurrency(cur)}
          >
            {cur}
          </button>
        ))}
      </div>

      {state.error && (
        <p role="alert" className="form-help">
          {state.error}
        </p>
      )}

      {state.loading && !filtered.length ? (
        <p role="status" className="form-help">
          Lade Forex-Wirtschaftskalender (ForexFactory)…
        </p>
      ) : !filtered.length ? (
        <p className="form-help">Keine passenden G8-Forex-Termine für diesen Filter.</p>
      ) : (
        <div className="options-table-wrap">
          <table className="options-table fx-table">
            <thead>
              <tr>
                <th>Zeit (Berlin)</th>
                <th>Imp.</th>
                <th>Währ.</th>
                <th>Ereignis</th>
                <th>Aktuell</th>
                <th>Prognose</th>
                <th>Vorher</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {groupedByDay.map(([day, rows]) => [
                <tr key={day} className="fx-day-row">
                  <td colSpan={8}>{day}</td>
                </tr>,
                ...rows.map((ev) => (
                  <tr key={ev.id}>
                    <td className="mono">{formatBerlinTime(ev.time)}</td>
                    <td>
                      <i
                        className="impact-dot"
                        style={{ background: IMPACT_COLOR[ev.impact] }}
                        title={`${ev.impact} impact`}
                        aria-hidden="true"
                      />
                    </td>
                    <td className="mono">
                      <span className="fx-inline-cur">
                        <CurrencyFlag code={ev.country.toUpperCase() as FxCurrency} size={16} />
                        <strong>{ev.country}</strong>
                      </span>
                    </td>
                    <td className="fx-event-title">{ev.title}</td>
                    <td className="mono">{ev.actual || "—"}</td>
                    <td className="mono">{ev.forecast || "—"}</td>
                    <td className="mono">{ev.previous || "—"}</td>
                    <td className="mono muted">{countdownDe(ev.time)}</td>
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function FxPanel({
  onOpenChart,
}: {
  onOpenChart?: (symbol: string) => void;
}) {
  const [tab, setTab] = useState<FxTab>("strength");
  const [timeframe, setTimeframe] = useState<FxTimeframe>("15m");
  const [mode, setMode] = useState<FxStrengthMode>("impulse");
  const [playbackIdx, setPlaybackIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedCurrency, setSelectedCurrency] = useState<FxCurrency | null>(null);
  const [matrixQuery, setMatrixQuery] = useState("");
  const [matrixSort, setMatrixSort] = useState<MatrixSort>("confluence");
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<{
    data: FxTerminalPayload | null;
    loading: boolean;
    error: string;
  }>({ data: null, loading: true, error: "" });

  const openSymbol = useCallback(
    (symbol: string) => {
      if (onOpenChart) onOpenChart(symbol);
      else useChartStore.getState().set({ symbol, timeframe: "1D" });
    },
    [onOpenChart],
  );

  useEffect(() => {
    const controller = new AbortController();
    setState((prev) => ({ ...prev, loading: true, error: "" }));
    fetch(`/api/terminal-fx?tf=${encodeURIComponent(timeframe)}`, { signal: controller.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as FxTerminalPayload & { error?: string };
        if (!res.ok || !body.impulseSnapshots) {
          throw new Error(body.error ?? "FX-Daten aktuell nicht verfügbar.");
        }
        if (!controller.signal.aborted) {
          setState({ data: body, loading: false, error: "" });
          setPlaybackIdx(0);
          setPlaying(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState((prev) => ({
            data: prev.data,
            loading: false,
            error: err instanceof Error ? err.message : "FX-Daten aktuell nicht verfügbar.",
          }));
        }
      });
    return () => controller.abort();
  }, [timeframe, nonce]);

  const snapshots = useMemo(() => {
    if (!state.data) return [];
    return mode === "impulse" ? state.data.impulseSnapshots : state.data.trendSnapshots;
  }, [state.data, mode]);

  const activeSnapshot = snapshots[playbackIdx] ?? snapshots[0] ?? null;

  // Play-back animation: steps forward from oldest candle toward live (0)
  useEffect(() => {
    if (!playing || snapshots.length < 2) return;
    const timer = setInterval(() => {
      setPlaybackIdx((prev) => {
        if (prev <= 0) {
          setPlaying(false);
          return 0;
        }
        return prev - 1;
      });
    }, 650);
    return () => clearInterval(timer);
  }, [playing, snapshots.length]);

  const togglePlay = () => {
    if (snapshots.length < 2) return;
    if (playing) {
      setPlaying(false);
    } else {
      if (playbackIdx === 0) setPlaybackIdx(Math.min(snapshots.length - 1, 10));
      setPlaying(true);
    }
  };

  const topPairs = useMemo<FxCrossPairRow[]>(() => {
    const all = state.data?.crosses ?? [];
    const pool = selectedCurrency
      ? all.filter((c) => c.base === selectedCurrency || c.quote === selectedCurrency)
      : all;
    return pool.slice(0, 4);
  }, [state.data, selectedCurrency]);

  const topCarryPairs = useMemo<FxCrossPairRow[]>(() => {
    const all = (state.data?.crosses ?? []).filter((c) => c.carryBps !== null);
    return [...all]
      .sort((a, b) => Math.abs(b.carryBps ?? 0) - Math.abs(a.carryBps ?? 0))
      .slice(0, 6);
  }, [state.data]);

  const filteredMatrix = useMemo(() => {
    const q = matrixQuery.trim().toUpperCase();
    const list = (state.data?.crosses ?? []).filter(
      (c) => !q || c.pair.includes(q) || c.pair.replace("/", "").includes(q),
    );
    return [...list].sort((a, b) => {
      if (matrixSort === "strength") return Math.abs(b.strengthSpread) - Math.abs(a.strengthSpread);
      if (matrixSort === "carry") return Math.abs(b.carryBps ?? 0) - Math.abs(a.carryBps ?? 0);
      if (matrixSort === "change") return Math.abs(b.changePct) - Math.abs(a.changePct);
      return b.confluenceScore - a.confluenceScore;
    });
  }, [state.data, matrixQuery, matrixSort]);

  const strongestPair = state.data?.crosses[0] ?? null;

  return (
    <section className="terminal-research-list fx-suite" aria-label="FX Währungsstärke und Makro">
      <div className="fx-header-bar">
        <div className="options-tabs fx-tabs" role="tablist" aria-label="FX-Ansichten">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "strength"}
            className={tab === "strength" ? "active" : ""}
            onClick={() => setTab("strength")}
          >
            <Activity size={13} aria-hidden="true" /> Währungsstärke
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "fundamentals"}
            className={tab === "fundamentals" ? "active" : ""}
            onClick={() => setTab("fundamentals")}
          >
            <Landmark size={13} aria-hidden="true" /> Zinsen &amp; Bonds
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "calendar"}
            className={tab === "calendar" ? "active" : ""}
            onClick={() => setTab("calendar")}
          >
            <Calendar size={13} aria-hidden="true" /> Forex-Kalender
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "matrix"}
            className={tab === "matrix" ? "active" : ""}
            onClick={() => setTab("matrix")}
          >
            <LayoutGrid size={13} aria-hidden="true" /> 28 Paare
          </button>
        </div>

        <div className="fx-header-meta">
          {state.data && (
            <span className="mono muted fx-updated-at">
              Stand {formatBerlinTime(state.data.updatedAt)} Berlin
            </span>
          )}
          <button
            type="button"
            className="button small"
            onClick={() => setNonce((n) => n + 1)}
            disabled={state.loading}
            aria-label="FX-Daten aktualisieren"
          >
            <RefreshCw size={13} className={state.loading ? "spin" : ""} />
          </button>
        </div>
      </div>

      {state.error && !state.data && (
        <p role="alert" className="form-help">
          {state.error}
        </p>
      )}
      {state.loading && !state.data && (
        <p role="status" className="form-help">
          Lade relative G8-Währungsstärke (28 Crosses), Leitzinsen &amp; 10J-Anleihen…
        </p>
      )}

      {tab === "strength" && state.data && activeSnapshot && (
        <div className="fx-strength-view">
          <div className="fx-strength-controls">
            <div className="fx-tf-pills" role="group" aria-label="FX Timeframe">
              {FX_TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  className={`fx-tf-pill${timeframe === tf ? " active" : ""}`}
                  aria-pressed={timeframe === tf}
                  onClick={() => setTimeframe(tf)}
                >
                  {FX_TIMEFRAME_LABELS[tf]}
                </button>
              ))}
            </div>

            <div className="fx-mode-playback">
              <div className="segmented" role="group" aria-label="Stärke-Modus">
                <button
                  type="button"
                  className={mode === "impulse" ? "active" : ""}
                  onClick={() => setMode("impulse")}
                >
                  Impuls
                </button>
                <button
                  type="button"
                  className={mode === "trend" ? "active" : ""}
                  onClick={() => setMode("trend")}
                >
                  Trend
                </button>
              </div>

              <div className="fx-playback-controls" role="group" aria-label="Play-Back Verlauf">
                <button
                  type="button"
                  className="button small"
                  aria-label="10 Kerzen zurück"
                  title="10 Kerzen zurück"
                  disabled={playbackIdx >= snapshots.length - 1}
                  onClick={() => {
                    setPlaying(false);
                    setPlaybackIdx((i) => Math.min(snapshots.length - 1, i + 10));
                  }}
                >
                  −10
                </button>
                <button
                  type="button"
                  className="button small"
                  aria-label="Eine Kerze zurück"
                  title="Eine Kerze zurück"
                  disabled={playbackIdx >= snapshots.length - 1}
                  onClick={() => {
                    setPlaying(false);
                    setPlaybackIdx((i) => Math.min(snapshots.length - 1, i + 1));
                  }}
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  type="button"
                  className={`button small${playing ? " primary" : ""}`}
                  aria-label={playing ? "Play-Back pausieren" : "Play-Back starten"}
                  onClick={togglePlay}
                >
                  {playing ? <Pause size={12} /> : <Play size={12} />}
                  <span>Play-Back</span>
                </button>
                <button
                  type="button"
                  className="button small"
                  aria-label="Eine Kerze vor"
                  title="Eine Kerze vor"
                  disabled={playbackIdx <= 0}
                  onClick={() => {
                    setPlaying(false);
                    setPlaybackIdx((i) => Math.max(0, i - 1));
                  }}
                >
                  <ChevronRight size={14} />
                </button>
                <button
                  type="button"
                  className="button small"
                  aria-label="10 Kerzen vor"
                  title="10 Kerzen vor"
                  disabled={playbackIdx <= 0}
                  onClick={() => {
                    setPlaying(false);
                    setPlaybackIdx((i) => Math.max(0, i - 10));
                  }}
                >
                  +10
                </button>
                {playbackIdx > 0 && (
                  <button
                    type="button"
                    className="button small"
                    onClick={() => {
                      setPlaying(false);
                      setPlaybackIdx(0);
                    }}
                  >
                    Live
                  </button>
                )}
              </div>
            </div>
          </div>

          <article className="fx-meter-card">
            <header className="fx-meter-card-head">
              <div>
                <strong>Relative Währungsstärke (G8 · {FX_TIMEFRAME_LABELS[timeframe]})</strong>
                <span className="form-help">
                  {activeSnapshot.candlesAgo === 0
                    ? `Live · ${formatBerlinTime(activeSnapshot.time, true)} Berlin`
                    : `Vor ${activeSnapshot.candlesAgo} Kerze${activeSnapshot.candlesAgo > 1 ? "n" : ""} · ${formatBerlinTime(activeSnapshot.time, true)} Berlin`}
                </span>
              </div>
              {strongestPair && (
                <button
                  type="button"
                  className="button small primary"
                  onClick={() => openSymbol(strongestPair.yahooSymbol)}
                  title={`Stärkste vs. Schwächste im Chart öffnen: ${strongestPair.pair}`}
                >
                  <ExternalLink size={13} aria-hidden="true" />
                  <span>Chart {strongestPair.pair}</span>
                </button>
              )}
            </header>

            {snapshots.length > 2 && (
              <div className="fx-playback-slider-row">
                <span className="mono muted">
                  −{snapshots.length - 1} ({formatBerlinTime(snapshots[snapshots.length - 1].time, true)})
                </span>
                <input
                  type="range"
                  className="fx-playback-slider"
                  aria-label="FX-Vergangenheit Zeitstrahl"
                  min={0}
                  max={snapshots.length - 1}
                  value={snapshots.length - 1 - playbackIdx}
                  onChange={(e) => {
                    setPlaying(false);
                    const sliderVal = Number(e.target.value);
                    setPlaybackIdx(Math.max(0, Math.min(snapshots.length - 1, snapshots.length - 1 - sliderVal)));
                  }}
                />
                <span className="mono muted">Live</span>
              </div>
            )}

            <div className="fx-meter-stage" role="list" aria-label="G8 Währungsstärke Balken">
              {activeSnapshot.entries.map((entry) => {
                const isStrong = entry.score >= 50;
                const isSelected = selectedCurrency === entry.currency;
                return (
                  <button
                    key={entry.currency}
                    type="button"
                    role="listitem"
                    className={`fx-meter-col${isStrong ? " strong" : " weak"}${isSelected ? " selected" : ""}`}
                    aria-pressed={isSelected}
                    title={`${FX_CURRENCY_META[entry.currency].name}: Stärke ${entry.score}/100 (${fmtSignedPct(entry.returnPct)}) — klicken zum Filtern`}
                    onClick={() =>
                      setSelectedCurrency((cur) => (cur === entry.currency ? null : entry.currency))
                    }
                  >
                    <div className="fx-meter-track">
                      <div
                        className="fx-meter-bar-wrap"
                        style={{ height: `${Math.max(8, entry.score)}%` }}
                      >
                        <span className={`fx-meter-score mono ${isStrong ? "strong" : "weak"}`}>
                          {entry.score}
                        </span>
                        <div className={`fx-meter-bar ${isStrong ? "strong" : "weak"}`} />
                      </div>
                    </div>
                    <div className="fx-meter-foot">
                      <CurrencyFlag code={entry.currency} size={24} />
                      <strong className="mono">{entry.currency}</strong>
                      <span className={`mono fx-meter-ret ${entry.returnPct >= 0 ? "positive" : "negative"}`}>
                        {entry.returnPct >= 0 ? "+" : ""}
                        {entry.returnPct.toFixed(2)}%
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </article>

          <div className="fx-pairs-section">
            <header className="fx-section-head">
              <strong>
                {selectedCurrency
                  ? `Top-Paare mit ${selectedCurrency}`
                  : "Stärkste vs. Schwächste Paare (Konfluenz)"}
              </strong>
              {selectedCurrency && (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => setSelectedCurrency(null)}
                >
                  Filter aufheben
                </button>
              )}
            </header>
            <div className="fx-pair-cards">
              {topPairs.map((pair) => (
                <article key={pair.pair} className={`fx-pair-card bias-${pair.bias}`}>
                  <header>
                    <div className="fx-pair-title">
                      <span className="fx-pair-flags">
                        <CurrencyFlag code={pair.base} size={17} />
                        <CurrencyFlag code={pair.quote} size={17} />
                      </span>
                      <strong className="mono">{pair.pair}</strong>
                    </div>
                    <span className={`fx-bias-badge ${pair.bias}`}>
                      {pair.bias === "long" ? "LONG" : pair.bias === "short" ? "SHORT" : "NEUTRAL"}
                    </span>
                  </header>
                  <div className="fx-pair-metrics mono">
                    <span>
                      Kurs <strong>{formatFxRate(pair.pair, pair.rate)}</strong>
                    </span>
                    <span className={pair.changePct >= 0 ? "positive" : "negative"}>
                      {fmtSignedPct(pair.changePct)}
                    </span>
                  </div>
                  <div className="fx-pair-sub mono muted">
                    <span>Δ Stärke {pair.strengthSpread > 0 ? "+" : ""}{pair.strengthSpread}</span>
                    <span>Carry {fmtBps(pair.carryBps)}</span>
                  </div>
                  <button
                    type="button"
                    className="button small fx-open-chart-btn"
                    onClick={() => openSymbol(pair.yahooSymbol)}
                  >
                    <ExternalLink size={12} aria-hidden="true" /> Chart öffnen
                  </button>
                </article>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "fundamentals" && state.data && (
        <div className="fx-fundamentals-view">
          <div className="options-kpi-grid options-kpi-grid-4">
            {state.data.macroDrivers.slice(0, 4).map((drv) => (
              <button
                key={drv.id}
                type="button"
                className="options-kpi-card fx-driver-card"
                onClick={() => openSymbol(drv.symbol)}
                title={`${drv.label} im Chart öffnen`}
              >
                <header>
                  <span>{drv.label}</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </header>
                <strong className="mono">
                  {drv.unit === "$" ? `$${drv.price.toFixed(1)}` : `${drv.price.toFixed(2)}${drv.unit === "%" ? "%" : ""}`}
                </strong>
                <p className={`mono ${(drv.changePct ?? 0) >= 0 ? "positive" : "negative"}`}>
                  {drv.id === "us10y" && state.data?.us10y2ySpread !== null && state.data?.us10y2ySpread !== undefined
                    ? `10Y–2Y: ${state.data.us10y2ySpread >= 0 ? "+" : ""}${state.data.us10y2ySpread.toFixed(2)}%`
                    : fmtSignedPct(drv.changePct)}
                </p>
              </button>
            ))}
          </div>

          <article className="options-backtest-card">
            <header>
              <strong>G8 Zentralbanken, Leitzinsen &amp; 10J-Staatsanleihen</strong>
              <p className="form-help">
                Öffentliche Zentralbank- &amp; Anleihedaten (FRED &amp; Yahoo Finance · ohne API-Key). Carry = Zinsdifferenz zum USD-Leitzins.
              </p>
            </header>
            <div className="options-table-wrap">
              <table className="options-table fx-table">
                <thead>
                  <tr>
                    <th>Währung</th>
                    <th>Zentralbank</th>
                    <th>Leitzins</th>
                    <th>Tendenz</th>
                    <th>10J-Bond</th>
                    <th>Spread vs. US10Y</th>
                    <th>Carry vs. USD</th>
                    <th>Stand</th>
                  </tr>
                </thead>
                <tbody>
                  {state.data.centralBanks.map((cb) => (
                    <tr key={cb.currency}>
                      <td className="mono">
                        <span className="fx-inline-cur">
                          <CurrencyFlag code={cb.currency} size={18} />
                          <strong>{cb.currency}</strong>
                        </span>
                      </td>
                      <td>
                        <strong>{cb.centralBank}</strong>{" "}
                        <span className="muted">({FX_CURRENCY_META[cb.currency].policyRateName})</span>
                      </td>
                      <td className="mono">
                        <strong>{fmtPct(cb.policyRate)}</strong>
                        {cb.policyRateChangeBps !== null && cb.policyRateChangeBps !== 0 && (
                          <span className={`fx-bps-delta ${cb.policyRateChangeBps > 0 ? "positive" : "negative"}`}>
                            {" "}
                            ({fmtBps(cb.policyRateChangeBps)})
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`fx-stance-badge ${cb.stance}`}>
                          {cb.stance === "hawkish" ? "Hawkish" : cb.stance === "dovish" ? "Dovish" : "Neutral"}
                        </span>
                      </td>
                      <td className="mono">{fmtPct(cb.bond10y)}</td>
                      <td className={`mono ${(cb.bondSpreadVsUsBps ?? 0) >= 0 ? "positive" : "negative"}`}>
                        {cb.currency === "USD" ? "Basis" : fmtBps(cb.bondSpreadVsUsBps)}
                      </td>
                      <td className={`mono ${(cb.carryVsUsdBps ?? 0) >= 0 ? "positive" : "negative"}`}>
                        {cb.currency === "USD" ? "Basis" : fmtBps(cb.carryVsUsdBps)}
                      </td>
                      <td className="mono muted">{cb.policyRateDate ?? cb.bond10yDate ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>

          {topCarryPairs.length > 0 && (
            <article className="options-backtest-card">
              <header>
                <strong>Top Carry-Trade-Paare (Zinsdifferenz + Stärke-Check)</strong>
              </header>
              <div className="options-table-wrap">
                <table className="options-table fx-table">
                  <thead>
                    <tr>
                      <th>Paar</th>
                      <th>Carry-Richtung</th>
                      <th>Zins-Spread</th>
                      <th>10J-Spread</th>
                      <th>Δ Stärke ({FX_TIMEFRAME_LABELS[timeframe]})</th>
                      <th>Konfluenz</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {topCarryPairs.map((p) => {
                      const carryLong = (p.carryBps ?? 0) >= 0;
                      const aligned =
                        p.carryBps !== null && Math.sign(p.carryBps) === Math.sign(p.strengthSpread) && Math.abs(p.strengthSpread) >= 15;
                      return (
                        <tr key={p.pair}>
                          <td className="mono">
                            <strong>{p.pair}</strong>
                          </td>
                          <td>
                            <span className={`fx-bias-badge ${carryLong ? "long" : "short"}`}>
                              {carryLong ? `Long ${p.base}` : `Long ${p.quote}`}
                            </span>
                          </td>
                          <td className={`mono ${(p.carryBps ?? 0) >= 0 ? "positive" : "negative"}`}>
                            {fmtBps(p.carryBps)}
                          </td>
                          <td className="mono">{fmtBps(p.bondSpreadBps)}</td>
                          <td className={`mono ${p.strengthSpread >= 0 ? "positive" : "negative"}`}>
                            {p.strengthSpread > 0 ? "+" : ""}
                            {p.strengthSpread}
                          </td>
                          <td>
                            <span className={`fx-stance-badge ${aligned ? "hawkish" : "neutral"}`}>
                              {aligned ? "Bestätigt" : "Gemischt"}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="button small"
                              onClick={() => openSymbol(p.yahooSymbol)}
                            >
                              Chart
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </article>
          )}
        </div>
      )}

      {tab === "calendar" && <FxCalendarView />}

      {tab === "matrix" && state.data && (
        <div className="fx-matrix-view">
          <div className="fx-matrix-toolbar">
            <input
              type="search"
              aria-label="Währungspaar suchen"
              placeholder="Paar filtern (z. B. EUR, JPY, GBP/CHF)…"
              value={matrixQuery}
              onChange={(e) => setMatrixQuery(e.target.value)}
            />
            <label>
              Sortierung
              <select
                aria-label="Matrix-Sortierung"
                value={matrixSort}
                onChange={(e) => setMatrixSort(e.target.value as MatrixSort)}
              >
                <option value="confluence">Konfluenz-Score</option>
                <option value="strength">Δ Währungsstärke</option>
                <option value="carry">Carry-Differenz (bps)</option>
                <option value="change">% Bewegung</option>
              </select>
            </label>
          </div>

          <div className="options-table-wrap">
            <table className="options-table fx-table">
              <thead>
                <tr>
                  <th>Paar</th>
                  <th>Kurs</th>
                  <th>% ({FX_TIMEFRAME_LABELS[timeframe]})</th>
                  <th>Δ Stärke</th>
                  <th>Carry</th>
                  <th>10J-Spread</th>
                  <th>Bias</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredMatrix.map((row) => (
                  <tr key={row.pair}>
                    <td className="mono">
                      <span className="fx-inline-cur">
                        <CurrencyFlag code={row.base} size={16} />
                        <CurrencyFlag code={row.quote} size={16} />
                        <strong>{row.pair}</strong>
                      </span>
                    </td>
                    <td className="mono">{formatFxRate(row.pair, row.rate)}</td>
                    <td className={`mono ${row.changePct >= 0 ? "positive" : "negative"}`}>
                      {fmtSignedPct(row.changePct)}
                    </td>
                    <td className={`mono ${row.strengthSpread >= 0 ? "positive" : "negative"}`}>
                      {row.strengthSpread > 0 ? "+" : ""}
                      {row.strengthSpread} ({row.baseScore}/{row.quoteScore})
                    </td>
                    <td className={`mono ${(row.carryBps ?? 0) >= 0 ? "positive" : "negative"}`}>
                      {fmtBps(row.carryBps)}
                    </td>
                    <td className="mono">{fmtBps(row.bondSpreadBps)}</td>
                    <td>
                      <span className={`fx-bias-badge ${row.bias}`}>
                        {row.bias === "long" ? "LONG" : row.bias === "short" ? "SHORT" : "NEUTRAL"}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="button small"
                        onClick={() => openSymbol(row.yahooSymbol)}
                      >
                        Chart
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
