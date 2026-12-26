"use client";
import { symbolLabel } from "@/lib/symbolId";
import { useEffect, useMemo, useRef, useState } from "react";
import { scaleExitLevels } from "@/lib/trading/exitLevels";
import {usePaperQuote,usePaperMarkPrices} from "@/hooks/usePaperQuotes";
import {OrderModification} from "./OrderModification";
import {OrderExitLevelsDialog} from "./OrderExitLevelsDialog";
import {OrderPresetControls} from "./OrderPresets";
import {PositionActions} from "./PositionActions";
import { AssetBadge } from "./ui";
import { X, Trophy, ShieldCheck, Copy, Check } from "lucide-react";
import { useChartStore } from "@/stores/useChartStore";
import { activeAccount, usePaperStore, type Ticket } from "@/stores/usePaperStore";
import { useChallengeStore } from "@/stores/useChallengeStore";
import { ChallengeView } from "./ChallengeView";
import {paperCommands} from "@/lib/trading/paperCommands";
import {PaperExecutionStatus} from "./PaperExecutionStatus";
import {paperSourceLabel} from "@/lib/trading/executionSource";
import {
  accountStats,
  buyingPower,
  equityOf,
  isClosingFill,
  unrealizedPnl,
  type Account,
  type Order,
} from "@/lib/trading/broker";
import { calculateRiskPositionSize, evaluateTicketRisk } from "@/lib/trading/riskSizing";
import { formatPrice, formatVolume, getSymbol } from "@/lib/symbols";

const fmt = (value: number, digits = 2) =>
  Number.isFinite(value)
    ? value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : "—";
const signed = (value: number, digits = 2) => `${value >= 0 ? "+" : ""}${fmt(value, digits)}`;
const tone = (value: number) => (value > 0 ? "positive" : value < 0 ? "negative" : "");

export function EquityChart({
  points,
  height = 90,
  initial,
}: {
  points: { time: number; equity: number }[];
  height?: number;
  initial?: number;
}) {
  if (points.length < 2)
    return <div className="equity-empty">Equity curve appears after the first trades.</div>;
  const values = points.map((p) => p.equity);
  const min = Math.min(...values, initial ?? Infinity);
  const max = Math.max(...values, initial ?? -Infinity);
  const span = max - min || 1;
  const width = 400;
  const x = (i: number) => (i / (points.length - 1)) * width;
  const y = (v: number) => height - 4 - ((v - min) / span) * (height - 8);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.equity).toFixed(1)}`).join(" ");
  const up = values.at(-1)! >= (initial ?? values[0]);
  return (
    <svg className="equity-chart" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="Equity curve">
      {initial !== undefined ? (
        <line x1={0} x2={width} y1={y(initial)} y2={y(initial)} stroke="currentColor" strokeOpacity={0.25} strokeDasharray="4 4" />
      ) : null}
      <path d={`${d} L${width},${height} L0,${height} Z`} fill={up ? "#08998122" : "#f2364522"} />
      <path d={d} fill="none" stroke={up ? "#089981" : "#f23645"} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function OrderTicket({
  challengeActive,
  onSelectChallengeTab,
}: {
  challengeActive: boolean;
  onSelectChallengeTab: () => void;
}) {
  const symbol = useChartStore((s) => s.symbol);
  const ticket = usePaperStore((s) => s.ticket);
  const price = usePaperStore((s) => s.prices[symbol]);
  const paperMarks = usePaperMarkPrices();
  const priceSource=usePaperStore(s=>s.mode==="replay"?s.replaySource:s.liveSources[symbol]);
  const mode = usePaperStore((s) => s.mode);
  const paperAccount = usePaperStore((s) => activeAccount(s));
  const challengeMe = useChallengeStore((s) => s.me);
  const challengeToken = useChallengeStore((s) => s.token);
  const account = challengeActive && challengeMe ? challengeMe.account : paperAccount;
  const marks = useMemo(
    () => (challengeActive && challengeMe ? { ...challengeMe.marks, ...paperMarks } : paperMarks),
    [challengeActive, challengeMe, paperMarks],
  );
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy,setBusy]=useState(false);
  const [levelsOpen,setLevelsOpen]=useState(false),contextEpoch=usePaperStore(s=>s.contextEpoch);
  const [qtyDraft, setQtyDraft] = useState(() => String(ticket.quantity));
  const qtyFocusedRef = useRef(false);
  useEffect(() => {
    if (!qtyFocusedRef.current) setQtyDraft(String(ticket.quantity));
  }, [ticket.quantity]);
  const book=usePaperQuote(symbol),execution=book?(ticket.side==="buy"?book.ask:book.bid):price;
  const set = (patch: Partial<Ticket>) => usePaperStore.getState().setTicket(patch);
  const num = (v: string) => (v === "" ? undefined : Number(v));
  const needsLimit = ticket.type === "limit" || ticket.type === "stop_limit";
  const needsStop = ticket.type === "stop" || ticket.type === "stop_limit";
  const ticketLimit = needsLimit ? ticket.price : undefined;
  const ticketStop = needsStop ? ticket.stopPrice : undefined;
  const reference = ticket.type === "market" ? execution : (ticketLimit ?? ticketStop ?? price);
  const notional = reference ? reference * ticket.quantity : 0;
  const fee = notional * account.feeRate;
  const power = price ? buyingPower(account, marks) : 0;
  const accountEquity = equityOf(account, marks);
  const [riskDollarDraft, setRiskDollarDraft] = useState("");
  const [riskNote, setRiskNote] = useState<string | null>(null);
  const sizingPrice =
    ticket.type === "market"
      ? (book ? Math.max(book.ask, book.bid, price ?? 0) : price)
      : (ticketLimit ?? ticketStop ?? price);
  const effectivePrice = sizingPrice && sizingPrice > 0 ? sizingPrice : price;
  const maxOrderQty =
    effectivePrice && power > 0
      ? power / (effectivePrice * (1 + Math.max(0, account.feeRate) * account.leverage))
      : 0;
  const ticketRisk = evaluateTicketRisk({
    side: ticket.side,
    entryPrice: reference,
    stopLoss: ticket.stopLoss,
    takeProfit: ticket.takeProfit,
    quantity: ticket.quantity,
    accountEquity,
    feeRate: account.feeRate,
  });
  const applyRiskAmount = (riskAmount: number) => {
    const sized = calculateRiskPositionSize({
      side: ticket.side,
      entryPrice: reference,
      stopLoss: ticket.stopLoss,
      takeProfit: ticket.takeProfit,
      accountEquity,
      riskAmount,
      maxQuantity: maxOrderQty > 0 ? maxOrderQty : undefined,
      feeRate: account.feeRate,
    });
    if (!sized.ok) {
      setRiskNote(sized.reason);
      return;
    }
    const prevQty = lastPositiveQtyRef.current;
    const hasLevels = Boolean(ticket.exitLevels?.length);
    const scaled = sized.quantity > 0 && hasLevels ? scaleExitLevels(ticket.exitLevels, prevQty, sized.quantity) : undefined;
    setQtyDraft(String(sized.quantity));
    set({
      quantity: sized.quantity,
      ...(sized.quantity > 0 && hasLevels ? { exitLevels: scaled } : {}),
    });
    setRiskNote(
      sized.cappedByPower
        ? `Capped by buying power (${fmt(sized.actualRiskAmount)} USDT · ${fmt(sized.actualRiskPercent, 2)}%)`
        : null,
    );
  };
  const lastPositiveQtyRef = useRef(ticket.quantity > 0 ? ticket.quantity : 0.01);
  useEffect(() => {
    if (Number.isFinite(ticket.quantity) && ticket.quantity > 0) {
      lastPositiveQtyRef.current = ticket.quantity;
    }
  }, [ticket.quantity]);
  const asset = getSymbol(symbol);
  const submit = async(side: Ticket["side"]) => {
    if(busy)return;setBusy(true);setMessage(null);
    try{
    if (challengeActive) {
      const res = await useChallengeStore.getState().placeOrder({
        symbol,
        side,
        type: ticket.type,
        quantity: ticket.quantity,
        price: ticketLimit,
        stopPrice: ticketStop,
        takeProfit: ticket.takeProfit,
        stopLoss: ticket.stopLoss,
        reduceOnly: ticket.reduceOnly,
      });
      const ord = res.response?.order;
      setMessage({
        ok: res.ok,
        text: res.ok
          ? ord?.status === "filled"
            ? `${side === "buy" ? "Bought" : "Sold"} ${ord.quantity} ${asset.base} at ${formatPrice(ord.fillPrice ?? 0)} (Challenge)`
            : `${side === "buy" ? "Buy" : "Sell"} ${ticket.type.replace("_", " ")} order working (Challenge)`
          : (res.error ?? "Challenge-Order abgelehnt."),
      });
      return;
    }
    const result = await paperCommands.place({
      symbol,
      side,
      type: ticket.type,
      quantity: ticket.quantity,
      price: ticketLimit,
      stopPrice: ticketStop,
      takeProfit: ticket.takeProfit,
      stopLoss: ticket.stopLoss,
      exitLevels:ticket.exitLevels,
      reduceOnly: ticket.reduceOnly,
    });
    if(!result)return;
    setMessage({
      ok: result.ok,
      text: result.ok
        ? result.order.status === "filled"
          ? `${side === "buy" ? "Bought" : "Sold"} ${result.order.quantity} ${asset.base} at ${formatPrice(result.order.fillPrice ?? 0)}`
          : `${side === "buy" ? "Buy" : "Sell"} ${ticket.type.replace("_", " ")} order working`
        : (result.order.reason ?? "Order rejected."),
    });
    }finally{setBusy(false);}
  };
  return (
    <form
      className="order-ticket"
      aria-label={mode==="replay"?"Replay order ticket":"Paper order ticket"}
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if(e.target!==e.currentTarget)return;
        void submit(ticket.side);
      }}
    >
      <div className="ticket-heading">
        <strong className="asset-inline"><AssetBadge symbol={symbol} size="xs" />{symbolLabel(symbol)}</strong>
        <span className="mono">{price ? formatPrice(price) : "—"}</span>
        <span className={`mode-badge ${challengeActive ? "challenge" : mode}`}>
          {mode === "replay"
            ? "REPLAY ACCOUNT"
            : challengeActive && challengeMe
              ? `🏆 #${challengeMe.rank}`
              : "PAPER"}
        </span>
      </div>
      {mode !== "replay" ? (
        <div className="challenge-account-switch" role="group" aria-label="Trading-Konto wählen">
          <button
            type="button"
            className={!challengeActive ? "active" : ""}
            onClick={() => useChallengeStore.getState().setTradingMode("paper")}
          >
            Paper
          </button>
          <button
            type="button"
            className={challengeActive ? "active challenge" : "challenge"}
            onClick={() => {
              if (challengeToken || challengeMe) {
                useChallengeStore.getState().setTradingMode("challenge");
              } else {
                onSelectChallengeTab();
              }
            }}
          >
            <Trophy size={12} />
            {challengeMe ? `u/${challengeMe.redditUsername}` : "100k Challenge"}
          </button>
        </div>
      ) : null}
      <span className={`paper-source ${challengeActive ? "live" : (priceSource??"unknown")}`} data-testid="paper-price-source">
        {challengeActive
          ? "WSB-GER Challenge · Server Live-Kurs · 5× Hebel"
          : priceSource
            ? paperSourceLabel(priceSource)
            : "Quote source unavailable"}
      </span>
      {!challengeActive ? <OrderPresetControls/> : null}
      <div className="segmented" role="group" aria-label="Order side">
        <button type="button" className={ticket.side === "sell" ? "sell active" : "sell"} onClick={() => set({ side: "sell" })}>
          Sell{book?<span className="mono"> {formatPrice(book.bid)}</span>:null}
        </button>
        <button type="button" className={ticket.side === "buy" ? "buy active" : "buy"} onClick={() => set({ side: "buy" })}>
          Buy{book?<span className="mono"> {formatPrice(book.ask)}</span>:null}
        </button>
      </div>
      <p className="form-help" data-testid="paper-execution-model">{book?`Bid / Ask · spread ${formatPrice(book.ask-book.bid)}`:mode==="replay"?"Historical bar-price model":"Last-price model · no fresh matching order book"}</p>
      <label>
        Order type
        <select
          aria-label="Order type"
          value={ticket.type}
          onChange={(e) => {
            const nextType = e.target.value as Ticket["type"];
            set({
              type: nextType,
              ...(nextType === "market" ? { price: undefined, stopPrice: undefined } : {}),
              ...(nextType === "limit" ? { stopPrice: undefined } : {}),
              ...(nextType === "stop" ? { price: undefined } : {}),
            });
          }}
        >
          <option value="market">Market</option>
          <option value="limit">Limit</option>
          <option value="stop">Stop</option>
          <option value="stop_limit">Stop limit</option>
        </select>
      </label>
      <label>
        Quantity ({asset.base})
        <input
          type="text"
          inputMode="decimal"
          aria-label={`Quantity (${asset.base})`}
          value={qtyDraft}
          onFocus={() => { qtyFocusedRef.current = true; }}
          onBlur={() => {
            qtyFocusedRef.current = false;
            setQtyDraft(String(ticket.quantity));
          }}
          onChange={(e) => {
            const next = e.target.value.replace(",", ".");
            if (next !== "" && !/^\d*\.?\d*$/.test(next)) return;
            setQtyDraft(next);
            const raw = next === "" || next === "." ? 0 : Number(next);
            if (!Number.isFinite(raw) || raw < 0) return;
            const prevQty = lastPositiveQtyRef.current;
            const hasLevels = Boolean(ticket.exitLevels?.length);
            const scaled = raw > 0 && hasLevels ? scaleExitLevels(ticket.exitLevels, prevQty, raw) : undefined;
            set({
              quantity: raw,
              ...(raw > 0 && hasLevels ? { exitLevels: scaled } : {}),
            });
          }}
        />
      </label>
      <div className="quick-sizes">
        {[0.1, 0.25, 0.5, 1].map((fraction) => (
          <button
            key={fraction}
            type="button"
            disabled={!effectivePrice || !(power > 0)}
            onClick={() => {
              if (!effectivePrice || !(maxOrderQty > 0)) return;
              const rawQty = maxOrderQty * fraction;
              let quantity = Number(rawQty.toPrecision(4));
              if (quantity > maxOrderQty) {
                const exp = Math.pow(10, 3 - Math.floor(Math.log10(maxOrderQty)));
                quantity = Math.floor(maxOrderQty * exp) / exp;
                if (quantity > maxOrderQty) {
                  quantity = Math.max(0, (Math.floor(maxOrderQty * exp) - 1) / exp);
                }
              }
              const prevQty = lastPositiveQtyRef.current;
              const hasLevels = Boolean(ticket.exitLevels?.length);
              const scaled = quantity > 0 && hasLevels ? scaleExitLevels(ticket.exitLevels, prevQty, quantity) : undefined;
              setQtyDraft(String(quantity));
              set({
                quantity,
                ...(quantity > 0 && hasLevels ? { exitLevels: scaled } : {}),
              });
            }}
          >
            {fraction * 100}%
          </button>
        ))}
      </div>
      {needsStop ? (
        <label>
          Stop price
          <input aria-label="Stop price" type="number" step="any" min={0} value={ticket.stopPrice ?? ""} placeholder={price ? String(price) : ""} onChange={(e) => set({ stopPrice: num(e.target.value) })} />
        </label>
      ) : null}
      {needsLimit ? (
        <label>
          Limit price
          <input aria-label="Limit price" type="number" step="any" min={0} value={ticket.price ?? ""} placeholder={price ? String(price) : ""} onChange={(e) => set({ price: num(e.target.value) })} />
        </label>
      ) : null}
      {!ticket.exitLevels?.length ? (
        <>
          <div className="form-grid">
            <label>
              Take profit
              <input aria-label="Take profit" type="number" step="any" min={0} value={ticket.takeProfit ?? ""} onChange={(e) => { set({ takeProfit: num(e.target.value) }); setRiskNote(null); }} />
            </label>
            <label>
              Stop loss
              <input aria-label="Stop loss" type="number" step="any" min={0} value={ticket.stopLoss ?? ""} onChange={(e) => { set({ stopLoss: num(e.target.value) }); setRiskNote(null); }} />
            </label>
          </div>
          <div className="ticket-risk-sizer" role="group" aria-label="Risk-based position sizer">
            <div className="ticket-risk-head">
              <span>Risk sizer</span>
              {ticketRisk.valid ? (
                <span className="mono ticket-risk-readout">
                  -{fmt(ticketRisk.riskAmount ?? 0)} USDT ({fmt(ticketRisk.riskPercent ?? 0, 2)}%)
                  {ticketRisk.riskRewardRatio !== null ? ` · R:R ${fmt(ticketRisk.riskRewardRatio, 2)}` : ""}
                </span>
              ) : (
                <span className="ticket-risk-hint">
                  {ticketRisk.reason ?? "Set Stop loss to size by risk"}
                </span>
              )}
            </div>
            <div className="quick-sizes ticket-risk-buttons">
              {[0.5, 1, 2, 5].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  disabled={!ticketRisk.valid || !(accountEquity > 0)}
                  title={`Size position to risk ${pct}% of account equity (${fmt((accountEquity * pct) / 100)} USDT)`}
                  onClick={() => applyRiskAmount((accountEquity * pct) / 100)}
                >
                  {pct}%
                </button>
              ))}
              <input
                type="text"
                inputMode="decimal"
                className="ticket-risk-input"
                aria-label="Custom risk amount (USDT)"
                placeholder="Risk $"
                value={riskDollarDraft}
                onChange={(e) => {
                  const next = e.target.value.replace(",", ".");
                  if (next === "" || /^\d*\.?\d*$/.test(next)) setRiskDollarDraft(next);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const parsed = Number(riskDollarDraft);
                    if (Number.isFinite(parsed) && parsed > 0) applyRiskAmount(parsed);
                  }
                }}
              />
              <button
                type="button"
                disabled={!ticketRisk.valid || !(Number(riskDollarDraft) > 0)}
                onClick={() => {
                  const parsed = Number(riskDollarDraft);
                  if (Number.isFinite(parsed) && parsed > 0) applyRiskAmount(parsed);
                }}
              >
                Size
              </button>
            </div>
            {riskNote ? <p className="form-help ticket-risk-note">{riskNote}</p> : null}
          </div>
        </>
      ) : null}
      {!challengeActive ? (
        <>
          <button type="button" className="button" disabled={busy||ticket.reduceOnly} onClick={()=>setLevelsOpen(true)}>{ticket.exitLevels?.length?`Edit ${ticket.exitLevels.length} exit levels`:"Configure exit levels"}</button>
          {levelsOpen?<OrderExitLevelsDialog symbol={symbol} quantity={ticket.quantity} levels={ticket.exitLevels} contextKey={JSON.stringify([symbol,mode,contextEpoch,ticket])} onClose={()=>setLevelsOpen(false)} onApply={exitLevels=>{set({exitLevels,...(exitLevels?.length?{takeProfit:undefined,stopLoss:undefined}:{})});setLevelsOpen(false);}}/>:null}
        </>
      ) : null}
      <label className="check">
        <input type="checkbox" checked={ticket.reduceOnly} onChange={(e) => set({ reduceOnly: e.target.checked,...(e.target.checked?{exitLevels:undefined,takeProfit:undefined,stopLoss:undefined}:{}) })} />
        Reduce only
      </label>
      <p className="ticket-estimate mono">
        Notional {fmt(notional)} · fee {fmt(fee, 4)} · {account.leverage}× power {fmt(power, 0)} {challengeActive ? "USD" : "USDT"}
      </p>
      {!ticket.reduceOnly && notional > 0 && power > 0 && notional + fee * account.leverage > power + 1e-6 ? (
        <p className="form-help negative" role="status">
          Hinweis: Ordergröße ({fmt(notional)}) übersteigt die freie Kaufkraft ({fmt(power, 0)} {challengeActive ? "USD" : "USDT"} bei {account.leverage}× Hebel) und würde abgelehnt werden.
        </p>
      ) : null}
      <button className={`button primary submit-${ticket.side}`} type="submit" disabled={busy}>
        {ticket.side === "buy" ? "Buy" : "Sell"} {asset.base}
        {ticket.type === "market" ? " at market" : ""}
      </button>
      {message ? <p className={message.ok ? "ticket-ok" : "error-message"}>{message.text}</p> : null}
    </form>
  );
}

function PositionsTable({
  account,
  challengeActive,
  marksOverride,
}: {
  account: Account;
  challengeActive?: boolean;
  marksOverride?: Record<string, number>;
}) {
  const paperPrices = usePaperMarkPrices();
  const prices = useMemo(
    () => (marksOverride ? { ...marksOverride, ...paperPrices } : paperPrices),
    [marksOverride, paperPrices],
  );
  const [busySym, setBusySym] = useState<string | null>(null);
  if (!account.positions.length) return <div className="empty-table">No open positions.</div>;
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th>Symbol</th>
          <th>Side</th>
          <th>Qty</th>
          <th>Avg price</th>
          <th>Exit mark</th>
          <th>Unrealized</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {account.positions.map((p) => {
          const last = prices[p.symbol] ?? p.avgPrice;
          const pnl = unrealizedPnl(p, last);
          const pct = p.avgPrice ? (pnl / (Math.abs(p.quantity) * p.avgPrice)) * 100 : 0;
          return (
            <tr key={p.symbol}>
              <td>
                <button className="link-button asset-inline" onClick={() => useChartStore.getState().set({ symbol: p.symbol })}>
                  <AssetBadge symbol={p.symbol} size="xs" />
                  {symbolLabel(p.symbol)}
                </button>
              </td>
              <td className={p.quantity > 0 ? "positive" : "negative"}>{p.quantity > 0 ? "Long" : "Short"}</td>
              <td className="mono">{formatVolume(Math.abs(p.quantity))}</td>
              <td className="mono">{formatPrice(p.avgPrice)}</td>
              <td className="mono">{formatPrice(last)}</td>
              <td className={`mono ${tone(pnl)}`}>
                {signed(pnl)} ({signed(pct)}%)
              </td>
              <td>
                {challengeActive ? (
                  <div className="challenge-pos-actions">
                    <button
                      type="button"
                      className="button small"
                      disabled={busySym === p.symbol}
                      onClick={async () => {
                        setBusySym(p.symbol);
                        const res = await useChallengeStore.getState().closePosition(p.symbol);
                        setBusySym(null);
                        useChartStore.getState().toast(
                          res.ok ? "Challenge-Position geschlossen" : "Schließen fehlgeschlagen",
                          res.ok ? symbolLabel(p.symbol) : (res.error ?? "Fehler"),
                          res.ok ? "success" : "error",
                        );
                      }}
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      className="button small"
                      disabled={busySym === p.symbol}
                      onClick={async () => {
                        setBusySym(p.symbol);
                        const res = await useChallengeStore.getState().reversePosition(p.symbol);
                        setBusySym(null);
                        useChartStore.getState().toast(
                          res.ok ? "Challenge-Position gedreht" : "Drehen fehlgeschlagen",
                          res.ok ? symbolLabel(p.symbol) : (res.error ?? "Fehler"),
                          res.ok ? "success" : "error",
                        );
                      }}
                    >
                      Reverse
                    </button>
                  </div>
                ) : (
                  <PositionActions symbol={p.symbol}/>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function OrdersTable({
  orders,
  working,
  challengeActive,
}: {
  orders: Order[];
  working: boolean;
  challengeActive?: boolean;
}) {
  const [editing,setEditing]=useState<Order|null>(null);
  const rows = orders.filter((o) => (working ? o.status === "working" : o.status !== "working")).slice(-100).reverse();
  if (!rows.length&&!editing) return <div className="empty-table">{working ? "No working orders." : "No order history."}</div>;
  return (
    <>
    <table className="data-table">
      <thead>
        <tr>
          <th>Time</th>
          <th>Symbol</th>
          <th>Side</th>
          <th>Type</th>
          <th>Qty</th>
          <th>Price</th>
          <th>Status</th>
          <th>Source</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.map((o) => (
          <tr key={o.id}>
            <td className="mono">{new Date(o.createdAt).toLocaleTimeString()}</td>
            <td><span className="asset-inline"><AssetBadge symbol={o.symbol} size="xs" />{symbolLabel(o.symbol)}</span></td>
            <td className={o.side === "buy" ? "positive" : "negative"}>{o.side}</td>
            <td>{o.type.replace("_", " ")}{o.reduceOnly ? " · reduce" : ""}</td>
            <td className="mono">{o.quantity}</td>
            <td className="mono">
              {o.status === "filled" && o.fillPrice
                ? formatPrice(o.fillPrice)
                : formatPrice(o.type === "stop" ? (o.stopPrice ?? 0) : (o.price ?? o.stopPrice ?? 0))}
            </td>
            <td title={o.reason}>
              <span className={o.status === "rejected" ? "negative" : o.status === "filled" ? "positive" : ""}>
                {o.status}
              </span>
              {o.status === "rejected" && o.reason ? (
                <small className="muted" style={{ display: "block", fontSize: 11 }}>{o.reason}</small>
              ) : null}
            </td>
            <td className={`paper-source ${(o.status==="filled"?o.fillSource:o.createdSource)??"unknown"}`}>{paperSourceLabel(o.status==="filled"?o.fillSource:o.createdSource)}</td>
            <td>
              {o.status === "working" ? (
                <>
                  {!challengeActive ? (
                    <button type="button" className="button small" aria-label={`Modify order ${o.id}`} onClick={()=>setEditing({...o})}>Modify</button>
                  ) : null}
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Cancel order ${o.id}`}
                    onClick={() =>
                      challengeActive
                        ? void useChallengeStore.getState().cancelOrder(o.id)
                        : void paperCommands.cancel(o.id)
                    }
                  >
                    <X size={13} />
                  </button>
                </>
              ) : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    {editing?<OrderModification order={editing} onClose={()=>setEditing(null)}/>:null}
    </>
  );
}

function FillsTable({ account }: { account: Account }) {
  const rows = account.fills.slice(-200).reverse();
  if (!rows.length) return <div className="empty-table">No trades yet.</div>;
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th>Time</th>
          <th>Symbol</th>
          <th>Side</th>
          <th>Qty</th>
          <th>Price</th>
          <th>Fee</th>
          <th>Realized</th>
          <th>Price basis</th>
          <th>Source</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((f) => {
          const closing = isClosingFill(f);
          return (
          <tr key={f.id}>
            <td className="mono">{new Date(f.time).toLocaleString()}</td>
            <td>{symbolLabel(f.symbol)}</td>
            <td className={f.side === "buy" ? "positive" : "negative"}>{f.side}</td>
            <td className="mono">{f.quantity}</td>
            <td className="mono">{formatPrice(f.price)}</td>
            <td className="mono">{fmt(f.fee, 4)}</td>
            <td className={`mono ${closing ? tone(f.realizedPnl) : ""}`}>{closing ? signed(f.realizedPnl) : "—"}</td>
            <td>{f.priceBasis==="bid"?"Bid":f.priceBasis==="ask"?"Ask":f.priceBasis==="limit"?"Limit":f.priceBasis==="last"?"Last / bar":"Not recorded"}</td>
            <td className={`paper-source ${f.source??"unknown"}`}>{paperSourceLabel(f.source)}</td>
          </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function AccountView({
  account,
  challengeActive,
  marksOverride,
}: {
  account: Account;
  challengeActive?: boolean;
  marksOverride?: Record<string, number>;
}) {
  const paperPrices = usePaperMarkPrices();
  const prices = useMemo(
    () => (marksOverride ? { ...marksOverride, ...paperPrices } : paperPrices),
    [marksOverride, paperPrices],
  );
  const challengeMe = useChallengeStore((s) => s.me);
  const challengeToken = useChallengeStore((s) => s.token);
  const [copiedToken, setCopiedToken] = useState(false);
  const stats = useMemo(() => accountStats(account, prices), [account, prices]);
  const [draft, setDraft] = useState({
    initialBalance: account.initialBalance,
    leverage: account.leverage,
    feeRate: account.feeRate * 100,
    slippageBps: account.slippageBps,
  });
  const metric = (label: string, value: string, className = "") => (
    <div className="metric">
      <span>{label}</span>
      <strong className={`mono ${className}`}>{value}</strong>
    </div>
  );
  return (
    <div className="account-view">
      <div className="metrics-grid">
        {challengeActive && challengeMe ? metric("WSB Rang", `#${challengeMe.rank} · u/${challengeMe.redditUsername}`) : null}
        {metric("Equity", `${fmt(stats.equity)} USD`)}
        {metric("Cash", fmt(stats.cash))}
        {metric("Unrealized P&L", signed(stats.unrealized), tone(stats.unrealized))}
        {metric("Realized P&L", signed(stats.realized), tone(stats.realized))}
        {metric("Return", `${signed(stats.returnPercent)}%`, tone(stats.returnPercent))}
        {metric("Margin used", fmt(stats.margin))}
        {metric("Win rate", stats.winRate === null ? "—" : `${stats.winRate.toFixed(0)}%`)}
        {metric("Profit factor", stats.profitFactor === null ? "—" : Number.isFinite(stats.profitFactor) ? stats.profitFactor.toFixed(2) : "∞")}
        {metric("Max drawdown", `${stats.maxDrawdown.toFixed(2)}%`)}
        {metric("Fees paid", fmt(stats.fees, 4))}
      </div>
      <EquityChart points={account.equity} initial={account.initialBalance} />
      {challengeActive ? (
        <div className="challenge-account-locked">
          <div>
            <strong><ShieldCheck size={14} /> Fair-Play Challenge-Konto</strong>
            <span>$100.000 Startkapital · 5× Hebel · 0,1 % Gebühr · Account-Reset ist in der Challenge deaktiviert.</span>
          </div>
          {challengeToken ? (
            <button
              type="button"
              className="button small"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(challengeToken);
                  setCopiedToken(true);
                  window.setTimeout(() => setCopiedToken(false), 2000);
                } catch {
                  // ignore
                }
              }}
            >
              {copiedToken ? <Check size={13} /> : <Copy size={13} />}
              {copiedToken ? "Zugangs-Code kopiert" : "Zugangs-Code kopieren"}
            </button>
          ) : null}
        </div>
      ) : (
        <form
          className="account-settings"
          onSubmit={(e) => {
            e.preventDefault();
            if (!window.confirm("Resetting clears every position, order and trade of this account. Continue?")) return;
            void paperCommands.reset({
              initialBalance: Math.max(1, draft.initialBalance),
              leverage: Math.max(1, Math.min(100, draft.leverage)),
              feeRate: Math.max(0, draft.feeRate) / 100,
              slippageBps: Math.max(0, draft.slippageBps),
            });
          }}
        >
          <label>
            Starting balance
            <input type="number" min={1} value={draft.initialBalance} onChange={(e) => setDraft({ ...draft, initialBalance: Number(e.target.value) })} />
          </label>
          <label>
            Leverage ×
            <input type="number" min={1} max={100} value={draft.leverage} onChange={(e) => setDraft({ ...draft, leverage: Number(e.target.value) })} />
          </label>
          <label>
            Fee %
            <input type="number" min={0} step="any" value={draft.feeRate} onChange={(e) => setDraft({ ...draft, feeRate: Number(e.target.value) })} />
          </label>
          <label>
            Slippage (bps)
            <input type="number" min={0} step="any" value={draft.slippageBps} onChange={(e) => setDraft({ ...draft, slippageBps: Number(e.target.value) })} />
          </label>
          <button className="button small">Reset account</button>
        </form>
      )}
    </div>
  );
}

export function TradingPanel() {
  const paperAccount = usePaperStore((s) => activeAccount(s));
  const mode = usePaperStore((s) => s.mode);
  const challengeMode = useChallengeStore((s) => s.tradingMode);
  const challengeMe = useChallengeStore((s) => s.me);
  const challengeToken = useChallengeStore((s) => s.token);
  const challengeActive = mode !== "replay" && challengeMode === "challenge" && Boolean(challengeMe);
  const account = challengeActive && challengeMe ? challengeMe.account : paperAccount;
  const [tab, setTab] = useState<"positions" | "orders" | "history" | "trades" | "account" | "challenge">("positions");

  useEffect(() => {
    const store = useChallengeStore.getState();
    store.hydrate();
    if (store.token && !store.me) {
      void store.refresh({ silent: true });
    }
  }, []);

  useEffect(() => {
    if (!challengeActive) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void useChallengeStore.getState().refresh({ silent: true });
      }
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [challengeActive]);

  const working = account.orders.filter((o) => o.status === "working").length;
  return (
    <div className="trading-panel">
      <OrderTicket
        challengeActive={challengeActive}
        onSelectChallengeTab={() => setTab("challenge")}
      />
      <div className="trading-tables">
        <div className="panel-tabs">
          {(
            [
              ["positions", `Positions${account.positions.length ? ` (${account.positions.length})` : ""}`],
              ["orders", `Orders${working ? ` (${working})` : ""}`],
              ["history", "Order history"],
              ["trades", "Trades"],
              ["account", "Account"],
              ["challenge", "🏆 Challenge"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
          <span className="flex-1" />
          {mode === "replay" ? (
            <span className="mode-badge replay">Replay account</span>
          ) : challengeActive && challengeMe ? (
            <span className="mode-badge challenge">
              🏆 u/{challengeMe.redditUsername} · #{challengeMe.rank}
            </span>
          ) : challengeMe ? (
            <button
              type="button"
              className="link-button"
              onClick={() => useChallengeStore.getState().setTradingMode("challenge")}
            >
              Zu 🏆 Challenge wechseln
            </button>
          ) : null}
          {working > 0 && tab !== "challenge" ? (
            <button
              type="button"
              className="link-button"
              onClick={() =>
                challengeActive
                  ? void useChallengeStore.getState().cancelAll()
                  : void paperCommands.cancelAll()
              }
            >
              Cancel all orders
            </button>
          ) : null}
        </div>
        {tab !== "challenge" && !challengeActive ? <PaperExecutionStatus replay={mode==="replay"}/> : null}
        <div className="table-scroll">
          {tab === "positions" ? (
            <PositionsTable
              account={account}
              challengeActive={challengeActive}
              marksOverride={challengeActive ? challengeMe?.marks : undefined}
            />
          ) : null}
          {tab === "orders" ? (
            <OrdersTable orders={account.orders} working challengeActive={challengeActive} />
          ) : null}
          {tab === "history" ? (
            <OrdersTable orders={account.orders} working={false} challengeActive={challengeActive} />
          ) : null}
          {tab === "trades" ? <FillsTable account={account} /> : null}
          {tab === "account" ? (
            <AccountView
              key={`${mode}-${challengeActive ? "challenge" : "paper"}`}
              account={account}
              challengeActive={challengeActive}
              marksOverride={challengeActive ? challengeMe?.marks : undefined}
            />
          ) : null}
          {tab === "challenge" ? (
            <ChallengeView
              compact
              onStartTrading={() => setTab("positions")}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
