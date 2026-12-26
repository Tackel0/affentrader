"use client";
import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Layers,
  ListOrdered,
  PieChart,
  Trophy,
  X,
  ExternalLink,
} from "lucide-react";
import { useChartStore } from "@/stores/useChartStore";
import { activeAccount, usePaperStore } from "@/stores/usePaperStore";
import { useChallengeStore } from "@/stores/useChallengeStore";
import { usePaperMarkPrices } from "@/hooks/usePaperQuotes";
import { accountStats, buyingPower, unrealizedPnl } from "@/lib/trading/broker";
import { paperCommands } from "@/lib/trading/paperCommands";
import { symbolLabel } from "@/lib/symbolId";
import { formatPrice, formatVolume } from "@/lib/symbols";
import { PositionActions } from "./PositionActions";
import { AssetBadge } from "./ui";
import type { BottomTab } from "@/types/trading";

type QuickTab = "positions" | "orders" | "portfolio";

const fmtUsd = (value: number, digits = 0) =>
  Number.isFinite(value)
    ? value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : "—";

const signedUsd = (value: number, digits = 2) =>
  Number.isFinite(value)
    ? `${value >= 0 ? "+" : "-"}$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
    : "—";

const signedPct = (value: number) =>
  Number.isFinite(value) ? `${value >= 0 ? "+" : ""}${value.toFixed(2)}%` : "—";

const tone = (value: number) => (value > 0 ? "positive" : value < 0 ? "negative" : "");

export function PhoneTradingQuickBar({
  openPanel,
}: {
  openPanel: (tab: BottomTab) => void;
}) {
  const mode = usePaperStore((s) => s.mode);
  const paperAccount = usePaperStore((s) => activeAccount(s));
  const paperMarks = usePaperMarkPrices();
  const challengeMode = useChallengeStore((s) => s.tradingMode);
  const challengeMe = useChallengeStore((s) => s.me);
  const challengeToken = useChallengeStore((s) => s.token);
  const challengeActive = mode !== "replay" && challengeMode === "challenge" && Boolean(challengeMe);

  const account = challengeActive && challengeMe ? challengeMe.account : paperAccount;
  const marks = useMemo(
    () => (challengeActive && challengeMe ? { ...challengeMe.marks, ...paperMarks } : paperMarks),
    [challengeActive, challengeMe, paperMarks],
  );
  const stats = useMemo(() => accountStats(account, marks), [account, marks]);
  const power = useMemo(() => buyingPower(account, marks), [account, marks]);
  const workingOrders = useMemo(
    () => account.orders.filter((o) => o.status === "working").slice().reverse(),
    [account.orders],
  );

  const [drawerTab, setDrawerTab] = useState<QuickTab | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const toggleTab = (next: QuickTab) => {
    setDrawerTab((current) => (current === next ? null : next));
  };

  const toggleAccountMode = () => {
    if (mode === "replay") return;
    if (challengeActive) {
      useChallengeStore.getState().setTradingMode("paper");
    } else if (challengeToken || challengeMe) {
      useChallengeStore.getState().setTradingMode("challenge");
    } else {
      openPanel("trading");
    }
  };

  return (
    <section
      className={`phone-trading-quickbar${drawerTab ? " expanded" : ""}`}
      aria-label="Schnellzugriff Chart-Handel & Portfolio"
    >
      {drawerTab ? (
        <div className="phone-trading-drawer">
          <div className="phone-trading-drawer-head">
            <div className="phone-trading-drawer-tabs" role="tablist" aria-label="Handels-Übersicht">
              <button
                type="button"
                role="tab"
                aria-selected={drawerTab === "positions"}
                className={drawerTab === "positions" ? "active" : ""}
                onClick={() => setDrawerTab("positions")}
              >
                Positionen ({account.positions.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={drawerTab === "orders"}
                className={drawerTab === "orders" ? "active" : ""}
                onClick={() => setDrawerTab("orders")}
              >
                Orders / TP·SL ({workingOrders.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={drawerTab === "portfolio"}
                className={drawerTab === "portfolio" ? "active" : ""}
                onClick={() => setDrawerTab("portfolio")}
              >
                Portfolio
              </button>
            </div>
            <button
              type="button"
              className="icon-button phone-trading-drawer-close"
              aria-label="Schnellzugriff einklappen"
              onClick={() => setDrawerTab(null)}
            >
              <ChevronDown size={16} />
            </button>
          </div>

          <div className="phone-trading-drawer-body">
            {drawerTab === "positions" ? (
              account.positions.length === 0 ? (
                <div className="phone-trading-empty">
                  <span>Keine offenen Positionen.</span>
                  <button
                    type="button"
                    className="button small"
                    onClick={() => {
                      setDrawerTab(null);
                      openPanel("trading");
                    }}
                  >
                    Order-Ticket öffnen
                  </button>
                </div>
              ) : (
                <div className="phone-trading-cards">
                  {account.positions.map((pos) => {
                    const last = marks[pos.symbol] ?? pos.avgPrice;
                    const pnl = unrealizedPnl(pos, last);
                    const pct = pos.avgPrice ? (pnl / (Math.abs(pos.quantity) * pos.avgPrice)) * 100 : 0;
                    const relatedOrders = workingOrders.filter((o) => o.symbol === pos.symbol && o.reduceOnly);
                    return (
                      <div key={pos.symbol} className="phone-trading-card">
                        <div className="phone-trading-card-top">
                          <button
                            type="button"
                            className="link-button asset-inline phone-trading-sym"
                            onClick={() => useChartStore.getState().set({ symbol: pos.symbol })}
                          >
                            <AssetBadge symbol={pos.symbol} size="xs" />
                            <strong>{symbolLabel(pos.symbol)}</strong>
                            <span className={`phone-side-pill ${pos.quantity > 0 ? "long" : "short"}`}>
                              {pos.quantity > 0 ? "LONG" : "SHORT"} {formatVolume(Math.abs(pos.quantity))}
                            </span>
                          </button>
                          <span className={`mono phone-trading-pnl ${tone(pnl)}`}>
                            {signedUsd(pnl)} ({signedPct(pct)})
                          </span>
                        </div>
                        <div className="phone-trading-card-meta mono">
                          <span>Entry {formatPrice(pos.avgPrice)}</span>
                          <span>Mark {formatPrice(last)}</span>
                          {relatedOrders.length > 0 ? (
                            <span className="phone-tpsl-count">
                              {relatedOrders.length} TP/SL aktiv
                            </span>
                          ) : null}
                        </div>
                        <div className="phone-trading-card-actions">
                          {challengeActive ? (
                            <>
                              <button
                                type="button"
                                className="button small"
                                disabled={busyKey === `close:${pos.symbol}`}
                                onClick={async () => {
                                  setBusyKey(`close:${pos.symbol}`);
                                  const res = await useChallengeStore.getState().closePosition(pos.symbol);
                                  setBusyKey(null);
                                  useChartStore.getState().toast(
                                    res.ok ? "Position geschlossen" : "Fehler",
                                    res.ok ? symbolLabel(pos.symbol) : (res.error ?? "Schließen fehlgeschlagen"),
                                    res.ok ? "success" : "error",
                                  );
                                }}
                              >
                                Schließen
                              </button>
                              <button
                                type="button"
                                className="button small"
                                disabled={busyKey === `rev:${pos.symbol}`}
                                onClick={async () => {
                                  setBusyKey(`rev:${pos.symbol}`);
                                  const res = await useChallengeStore.getState().reversePosition(pos.symbol);
                                  setBusyKey(null);
                                  useChartStore.getState().toast(
                                    res.ok ? "Position gedreht" : "Fehler",
                                    res.ok ? symbolLabel(pos.symbol) : (res.error ?? "Drehen fehlgeschlagen"),
                                    res.ok ? "success" : "error",
                                  );
                                }}
                              >
                                Drehen
                              </button>
                            </>
                          ) : (
                            <PositionActions symbol={pos.symbol} closeLabel="Schließen" />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : drawerTab === "orders" ? (
              workingOrders.length === 0 ? (
                <div className="phone-trading-empty">
                  <span>Keine offenen Orders, TPs oder SLs.</span>
                  <button
                    type="button"
                    className="button small"
                    onClick={() => {
                      setDrawerTab(null);
                      openPanel("trading");
                    }}
                  >
                    Neue Order erstellen
                  </button>
                </div>
              ) : (
                <div className="phone-trading-cards">
                  {workingOrders.length > 1 ? (
                    <div className="phone-trading-orders-bar">
                      <span>{workingOrders.length} aktive Orders</span>
                      <button
                        type="button"
                        className="link-button negative"
                        onClick={() =>
                          challengeActive
                            ? void useChallengeStore.getState().cancelAll()
                            : void paperCommands.cancelAll()
                        }
                      >
                        Alle stornieren
                      </button>
                    </div>
                  ) : null}
                  {workingOrders.map((ord) => {
                    const ordPrice = ord.type === "stop" ? (ord.stopPrice ?? 0) : (ord.price ?? ord.stopPrice ?? 0);
                    const tag = ord.note
                      ? ord.note
                      : ord.reduceOnly
                        ? ord.type === "limit"
                          ? "TP"
                          : "SL"
                        : ord.type.replace("_", " ").toUpperCase();
                    return (
                      <div key={ord.id} className="phone-trading-card compact">
                        <div className="phone-trading-card-top">
                          <button
                            type="button"
                            className="link-button asset-inline phone-trading-sym"
                            onClick={() => useChartStore.getState().set({ symbol: ord.symbol })}
                          >
                            <AssetBadge symbol={ord.symbol} size="xs" />
                            <strong>{symbolLabel(ord.symbol)}</strong>
                            <span className={`phone-side-pill ${ord.side === "buy" ? "long" : "short"}`}>
                              {ord.side.toUpperCase()} · {tag}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="icon-button phone-order-cancel"
                            aria-label={`Order ${ord.id} stornieren`}
                            onClick={() =>
                              challengeActive
                                ? void useChallengeStore.getState().cancelOrder(ord.id)
                                : void paperCommands.cancel(ord.id)
                            }
                          >
                            <X size={15} />
                          </button>
                        </div>
                        <div className="phone-trading-card-meta mono">
                          <span>Menge {formatVolume(ord.quantity)}</span>
                          <span>Preis {formatPrice(ordPrice)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              <div className="phone-trading-portfolio">
                <div className="phone-trading-kpi-grid">
                  <div>
                    <span>Equity</span>
                    <strong className="mono">${fmtUsd(stats.equity, 2)}</strong>
                  </div>
                  <div>
                    <span>Rendite</span>
                    <strong className={`mono ${tone(stats.returnPercent)}`}>
                      {signedPct(stats.returnPercent)}
                    </strong>
                  </div>
                  <div>
                    <span>Offene P&amp;L</span>
                    <strong className={`mono ${tone(stats.unrealized)}`}>
                      {signedUsd(stats.unrealized)}
                    </strong>
                  </div>
                  <div>
                    <span>Realisiert</span>
                    <strong className={`mono ${tone(stats.realized)}`}>
                      {signedUsd(stats.realized)}
                    </strong>
                  </div>
                  <div>
                    <span>Cash</span>
                    <strong className="mono">${fmtUsd(stats.cash, 0)}</strong>
                  </div>
                  <div>
                    <span>Kaufkraft ({account.leverage}×)</span>
                    <strong className="mono">${fmtUsd(power, 0)}</strong>
                  </div>
                  <div>
                    <span>Win-Rate</span>
                    <strong className="mono">
                      {stats.winRate === null ? "—" : `${stats.winRate.toFixed(0)}%`}
                    </strong>
                  </div>
                  <div>
                    <span>Max Drawdown</span>
                    <strong className="mono">{stats.maxDrawdown.toFixed(1)}%</strong>
                  </div>
                </div>
                <div className="phone-trading-portfolio-actions">
                  <button
                    type="button"
                    className="button primary small"
                    onClick={() => {
                      setDrawerTab(null);
                      openPanel("trading");
                    }}
                  >
                    Order-Ticket &amp; Konto
                  </button>
                  <a href="/challenge" className="button small">
                    <Trophy size={13} />
                    WSB Leaderboard
                    <ExternalLink size={12} />
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      <div className="phone-trading-strip">
        <button
          type="button"
          className={`phone-trading-equity-pill${challengeActive ? " challenge" : ""}`}
          onClick={toggleAccountMode}
          title={challengeActive ? "WSB-Challenge aktiv (tippen für Paper)" : "Paper-Konto aktiv"}
        >
          <span className="phone-trading-mode-tag">
            {mode === "replay"
              ? "REPLAY"
              : challengeActive && challengeMe
                ? `🏆 #${challengeMe.rank}`
                : "PAPER"}
          </span>
          <strong className="mono">${fmtUsd(stats.equity, 0)}</strong>
          <span className={`mono phone-trading-strip-pnl ${tone(stats.unrealized)}`}>
            {account.positions.length > 0 ? signedUsd(stats.unrealized, 0) : signedPct(stats.returnPercent)}
          </span>
        </button>

        <div className="phone-trading-quick-buttons">
          <button
            type="button"
            className={drawerTab === "positions" ? "active" : ""}
            aria-expanded={drawerTab === "positions"}
            onClick={() => toggleTab("positions")}
          >
            <Layers size={14} />
            <span>Pos</span>
            {account.positions.length > 0 ? (
              <em className="mono">{account.positions.length}</em>
            ) : null}
          </button>
          <button
            type="button"
            className={drawerTab === "orders" ? "active" : ""}
            aria-expanded={drawerTab === "orders"}
            onClick={() => toggleTab("orders")}
          >
            <ListOrdered size={14} />
            <span>TP/SL</span>
            {workingOrders.length > 0 ? (
              <em className="mono">{workingOrders.length}</em>
            ) : null}
          </button>
          <button
            type="button"
            className={drawerTab === "portfolio" ? "active" : ""}
            aria-expanded={drawerTab === "portfolio"}
            onClick={() => toggleTab("portfolio")}
          >
            <PieChart size={14} />
            <span>Info</span>
            {drawerTab ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          </button>
        </div>
      </div>
    </section>
  );
}
