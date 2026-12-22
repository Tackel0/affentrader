"use client";
import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeftRight,
  Calendar,
  ExternalLink,
  Flame,
  Landmark,
  Radar,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import type {
  HomeQuoteItem,
  KeySpreadCard,
  TerminalHomePayload,
} from "@/lib/server/terminalHome";
import type { TerminalView } from "@/lib/terminal/commands";
import { useChartStore } from "@/stores/useChartStore";

function formatBerlinDateTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat("de-DE", {
      timeZone: "Europe/Berlin",
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(5, 16).replace("T", " ");
  }
}

function formatBerlinTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat("de-DE", {
      timeZone: "Europe/Berlin",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(11, 16);
  }
}

function countdownDe(time: number, now = Date.now()): string {
  const diff = time - now;
  if (diff <= 0) return "jetzt / veröffentlicht";
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `in ${mins} Min.`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `in ${hrs} Std. ${mins % 60} Min.`;
  const days = Math.floor(hrs / 24);
  return `in ${days} T. ${hrs % 24} Std.`;
}

function formatQuotePrice(q: HomeQuoteItem): string {
  const formatted = q.price.toLocaleString("en-US", {
    minimumFractionDigits: q.decimals,
    maximumFractionDigits: q.decimals,
  });
  if (q.unit === "$") return `$${formatted}`;
  if (q.unit === "%") return `${formatted}%`;
  return formatted;
}

function fmtSignedPct(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "—";
  return `${val > 0 ? "+" : ""}${val.toFixed(2)}%`;
}

function fmtBps(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "—";
  return `${val > 0 ? "+" : ""}${val} bps`;
}

function fmtSpreadValue(card: KeySpreadCard): string {
  if (card.unit === "$") {
    if (card.valueUsd === null || card.valueUsd === undefined) return "—";
    return `${card.valueUsd > 0 ? "+" : ""}$${card.valueUsd.toFixed(2)}`;
  }
  return fmtBps(card.valueBps);
}

const QUOTE_GROUPS: ReadonlyArray<{ id: HomeQuoteItem["group"] | "all"; label: string }> = [
  { id: "all", label: "Wichtigste" },
  { id: "indices", label: "Indizes" },
  { id: "rates", label: "Zinsen & VIX" },
  { id: "energy", label: "Öl & Energie" },
  { id: "metals", label: "Metalle" },
  { id: "fx", label: "FX & Krypto" },
];

const HERO_IDS = new Set(["sp500", "dax", "us10y", "vix", "brent", "wti", "gold", "eurusd", "dxy", "btc"]);

export function TerminalHomePanel({
  onOpenChart,
  onNavigateView,
}: {
  onOpenChart?: (symbol: string) => void;
  onNavigateView?: (view: TerminalView) => void;
}) {
  const [quoteGroup, setQuoteGroup] = useState<HomeQuoteItem["group"] | "all">("all");
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<{
    data: TerminalHomePayload | null;
    loading: boolean;
    error: string;
  }>({ data: null, loading: true, error: "" });

  useEffect(() => {
    const controller = new AbortController();
    setState((prev) => ({ ...prev, loading: true, error: "" }));
    fetch("/api/terminal-home", { signal: controller.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as TerminalHomePayload & { error?: string };
        if (!res.ok || !Array.isArray(body.quotes)) {
          throw new Error(body.error ?? "Terminal-Übersicht aktuell nicht erreichbar.");
        }
        if (!controller.signal.aborted) {
          setState({ data: body, loading: false, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState((prev) => ({
            data: prev.data,
            loading: false,
            error: err instanceof Error ? err.message : "Terminal-Übersicht aktuell nicht erreichbar.",
          }));
        }
      });
    return () => controller.abort();
  }, [nonce]);

  const openSymbol = (symbol: string) => {
    if (onOpenChart) onOpenChart(symbol);
    else useChartStore.getState().set({ symbol, timeframe: "1D" });
  };

  const visibleQuotes = useMemo(() => {
    const all = state.data?.quotes ?? [];
    if (quoteGroup === "all") return all.filter((q) => HERO_IDS.has(q.id));
    return all.filter((q) => q.group === quoteGroup);
  }, [state.data, quoteGroup]);

  return (
    <section className="terminal-research-list home-overview" aria-label="Terminal Übersicht">
      <header className="home-top-strip">
        <div className="home-top-left">
          {state.data ? (
            <>
              <span className={`home-regime-pill regime-${state.data.riskRegime.regime}`}>
                <ShieldAlert size={13} aria-hidden="true" />
                {state.data.riskRegime.label}
              </span>
              <span className="home-regime-reason">{state.data.riskRegime.reason}</span>
            </>
          ) : (
            <strong>Markt- &amp; Makro-Übersicht</strong>
          )}
        </div>

        <div className="home-top-right">
          {state.data?.policyRates.fed.rate !== null && state.data?.policyRates.fed.rate !== undefined && (
            <span className="home-rate-chip mono">
              Fed <strong>{state.data.policyRates.fed.rate.toFixed(2)}%</strong>
            </span>
          )}
          {state.data?.policyRates.ecb.rate !== null && state.data?.policyRates.ecb.rate !== undefined && (
            <span className="home-rate-chip mono">
              EZB <strong>{state.data.policyRates.ecb.rate.toFixed(2)}%</strong>
            </span>
          )}
          {state.data?.riskRegime.fearGreedValue !== null && state.data?.riskRegime.fearGreedValue !== undefined && (
            <span className="home-rate-chip mono">
              F&amp;G <strong>{state.data.riskRegime.fearGreedValue}</strong>
            </span>
          )}
          {state.data && (
            <span className="mono muted home-updated">{formatBerlinTime(state.data.updatedAt)} Berlin</span>
          )}
          <button
            type="button"
            className="button small"
            aria-label="Übersicht aktualisieren"
            disabled={state.loading}
            onClick={() => setNonce((n) => n + 1)}
          >
            <RefreshCw size={13} className={state.loading ? "spin" : ""} />
          </button>
        </div>
      </header>

      {onNavigateView && (
        <div className="home-quick-links" role="group" aria-label="Schnellzugriff Module">
          <button type="button" className="options-chip" onClick={() => onNavigateView("fx")}>
            <ArrowLeftRight size={12} aria-hidden="true" /> FX Währungsstärke
          </button>
          <button type="button" className="options-chip" onClick={() => onNavigateView("optionsflow")}>
            <Activity size={12} aria-hidden="true" /> Optionen-Assistent
          </button>
          <button type="button" className="options-chip" onClick={() => onNavigateView("opps")}>
            <TrendingUp size={12} aria-hidden="true" /> Trade-Setups
          </button>
          <button type="button" className="options-chip" onClick={() => onNavigateView("heatmap")}>
            <Flame size={12} aria-hidden="true" /> Heatmap
          </button>
          <button type="button" className="options-chip" onClick={() => onNavigateView("osint")}>
            <Radar size={12} aria-hidden="true" /> OSINT Radar
          </button>
        </div>
      )}

      {state.error && !state.data && (
        <p role="alert" className="form-help">
          {state.error}
        </p>
      )}
      {state.loading && !state.data && (
        <p role="status" className="form-help">
          Lade Markt-Überblick, Bond-Spreads (OAT–Bund, US10Y), Öl &amp; anstehende Makro-Termine…
        </p>
      )}

      {state.data && (
        <>
          {/* 1. Key Live Market Benchmarks */}
          <div className="home-section">
            <div className="home-section-head">
              <strong>Wichtigste Märkte, Öl &amp; Zinsen</strong>
              <div className="home-filter-pills" role="group" aria-label="Marktgruppe filtern">
                {QUOTE_GROUPS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={`home-filter-pill${quoteGroup === g.id ? " active" : ""}`}
                    aria-pressed={quoteGroup === g.id}
                    onClick={() => setQuoteGroup(g.id)}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="home-quote-grid">
              {visibleQuotes.map((q) => {
                const isUp = (q.changePct ?? 0) >= 0;
                return (
                  <button
                    key={q.id}
                    type="button"
                    className="home-quote-card"
                    onClick={() => openSymbol(q.symbol)}
                    title={`${q.label} im Chart öffnen`}
                  >
                    <header>
                      <span>{q.label}</span>
                      <ExternalLink size={11} aria-hidden="true" />
                    </header>
                    <strong className="mono">{formatQuotePrice(q)}</strong>
                    <span className={`mono home-quote-chg ${isUp ? "positive" : "negative"}`}>
                      {fmtSignedPct(q.changePct)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Sovereign Bond Spreads & Credit */}
          <div className="home-section">
            <div className="home-section-head">
              <strong>
                <Landmark size={13} aria-hidden="true" /> Anleihen-Spreads &amp; Zinskurven
              </strong>
              <span className="form-help">OAT–Bund (FR–DE), BTP–Bund (IT–DE), US 10Y–2Y &amp; Kreditspreads</span>
            </div>

            <div className="home-spread-grid">
              {state.data.spreads.map((sp) => (
                <article key={sp.id} className={`home-spread-card status-${sp.status}`}>
                  <header>
                    <strong>{sp.label}</strong>
                    <span className={`home-spread-badge status-${sp.status}`}>{sp.statusLabel}</span>
                  </header>
                  <div className="home-spread-val-row">
                    <span className="mono home-spread-val">{fmtSpreadValue(sp)}</span>
                    {sp.changeBps !== null && sp.changeBps !== 0 && (
                      <span className={`mono home-spread-delta ${sp.changeBps > 0 ? "negative" : "positive"}`}>
                        {sp.changeBps > 0 ? "+" : ""}
                        {sp.changeBps} bps
                      </span>
                    )}
                  </div>
                  <p className="form-help">
                    {sp.subtitle}
                    {sp.date ? ` · Stand ${sp.date}` : ""}
                  </p>
                </article>
              ))}
            </div>
          </div>

          {/* 3. Two-column bottom split: Upcoming Events + 10Y Sovereign Yields Table */}
          <div className="home-two-col">
            <article className="options-backtest-card home-events-card">
              <header className="home-card-head">
                <div>
                  <strong>
                    <Calendar size={13} aria-hidden="true" /> Wichtigste Termine (nächste Tage)
                  </strong>
                  <p className="form-help">High- &amp; Medium-Impact Wirtschaftstermine · Berliner Zeit</p>
                </div>
                {onNavigateView && (
                  <button type="button" className="button small" onClick={() => onNavigateView("macro")}>
                    Kalender
                  </button>
                )}
              </header>

              {state.data.upcomingEvents.length === 0 ? (
                <p className="form-help">Aktuell keine anstehenden High-Impact-Termine im Zeitfenster.</p>
              ) : (
                <ul className="home-event-list">
                  {state.data.upcomingEvents.map((ev) => (
                    <li key={ev.id} className={`home-event-row impact-${ev.impact}`}>
                      <div className="home-event-main">
                        <span className={`home-impact-dot ${ev.impact}`} title={`${ev.impact} impact`} />
                        <span className="mono home-event-cur">{ev.country}</span>
                        <strong className="home-event-title">{ev.title}</strong>
                      </div>
                      <div className="home-event-meta mono">
                        <span>{formatBerlinDateTime(ev.time)}</span>
                        <span className="fx-countdown-chip">{countdownDe(ev.time)}</span>
                        {ev.forecast && <span className="muted">Prog. {ev.forecast}</span>}
                        {ev.previous && <span className="muted">Vorh. {ev.previous}</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </article>

            <article className="options-backtest-card home-bonds-card">
              <header className="home-card-head">
                <div>
                  <strong>10-Jahres-Staatsanleihen (Global)</strong>
                  <p className="form-help">Renditen &amp; Spreads vs. DE Bund / US 10Y (FRED &amp; Treasury)</p>
                </div>
                {onNavigateView && (
                  <button type="button" className="button small" onClick={() => onNavigateView("fx")}>
                    Zinsen &amp; FX
                  </button>
                )}
              </header>

              <div className="options-table-wrap">
                <table className="options-table fx-table">
                  <thead>
                    <tr>
                      <th>Land</th>
                      <th>10J Rendite</th>
                      <th>vs. DE Bund</th>
                      <th>vs. US 10Y</th>
                      <th>Stand</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.data.bonds.map((b) => (
                      <tr key={b.code}>
                        <td>
                          <strong>{b.country}</strong> <span className="muted mono">{b.code}</span>
                        </td>
                        <td className="mono">
                          <strong>{b.yield10y !== null ? `${b.yield10y.toFixed(2)}%` : "—"}</strong>
                        </td>
                        <td className="mono">
                          {b.code === "DE" ? "Basis" : fmtBps(b.spreadVsDeBps)}
                        </td>
                        <td className="mono">
                          {b.code === "US" ? "Basis" : fmtBps(b.spreadVsUsBps)}
                        </td>
                        <td className="mono muted">{b.date ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          </div>
        </>
      )}
    </section>
  );
}
