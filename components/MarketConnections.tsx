"use client";
import { useState } from "react";
import { CheckCircle2, ExternalLink } from "lucide-react";
import { useAlpacaStore } from "@/stores/useAlpacaStore";
import { useTwelveDataStore } from "@/stores/useTwelveDataStore";
import { iexSymbol, sipSymbol, yahooSymbol, IEX_TICKER, isYahooTicker } from "@/lib/symbolId";
import { useChartStore } from "@/stores/useChartStore";
import { Modal } from "./ui";

const ALPACA_SIGNUP_URL = "https://app.alpaca.markets/signup";
const ALPACA_KEYS_URL = "https://app.alpaca.markets/paper/dashboard/overview";
const TWELVEDATA_SIGNUP_URL = "https://twelvedata.com/register";
const TWELVEDATA_KEYS_URL = "https://twelvedata.com/account/api-keys";

const TD_QUICK_TICKERS = [
  { label: "SAP (auto US)", ticker: "SAP.DE" },
  { label: "ASML (auto US)", ticker: "ASML.AS" },
  { label: "Novo Nordisk (auto US)", ticker: "NOVO-B.CO" },
  { label: "Apple (US)", ticker: "AAPL" },
  { label: "EUR / USD", ticker: "EURUSD=X" },
];

export function MarketConnections() {
  const open = useAlpacaStore((s) => s.open);
  if (!open) return null;
  return <MarketConnectionsBody />;
}

function MarketConnectionsBody() {
  const alpaca = useAlpacaStore();
  const td = useTwelveDataStore();
  const activeTab = alpaca.activeTab;

  const [key, setKey] = useState("");
  const [secret, setSecret] = useState("");
  const [rememberAlpaca, setRememberAlpaca] = useState(alpaca.remembered);
  const [ticker, setTicker] = useState("AAPL");
  const [alpacaError, setAlpacaError] = useState("");

  const [tdKey, setTdKey] = useState("");
  const [rememberTd, setRememberTd] = useState(td.remembered);
  const [tdTicker, setTdTicker] = useState("SAP.DE");
  const [tdError, setTdError] = useState("");
  const [tdBusy, setTdBusy] = useState(false);

  const close = () => {
    setKey("");
    setSecret("");
    setAlpacaError("");
    setTdKey("");
    setTdError("");
    useAlpacaStore.setState({ open: false });
  };

  const openAlpacaChart = (feed: "iex" | "sip") => {
    const clean = ticker.trim().toUpperCase();
    if (!IEX_TICKER.test(clean)) {
      setAlpacaError("Bitte einen gültigen US-Ticker eingeben (z. B. AAPL, NVDA oder BRK.B).");
      return;
    }
    const chart = useChartStore.getState();
    const symbol = feed === "sip" ? sipSymbol(clean) : iexSymbol(clean);
    chart.set({
      symbol,
      ...(!["1m", "5m", "15m", "1h", "4h", "1D"].includes(chart.timeframe) ? { timeframe: "5m" } : {}),
    });
    close();
  };

  const openTwelveDataChart = (rawTicker: string) => {
    const clean = rawTicker.trim().toUpperCase();
    if (!isYahooTicker(clean)) {
      setTdError("Bitte ein gültiges Börsensymbol eingeben (z. B. SAP.DE, ASML.AS, AAPL, EURUSD=X).");
      return;
    }
    useChartStore.getState().set({ symbol: yahooSymbol(clean) });
    close();
  };

  return (
    <Modal title="API-Keys verwalten" onClose={close} className="market-connections-modal byok-modal">
      <div className="form-body byok-body">
        <div className="byok-tabs" role="tablist" aria-label="Marktdaten-Anbieter">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "alpaca"}
            className={`byok-tab${activeTab === "alpaca" ? " active" : ""}`}
            onClick={() => useAlpacaStore.setState({ activeTab: "alpaca" })}
          >
            <span className={`byok-dot${alpaca.enabled ? " ok" : ""}`} aria-hidden="true" />
            <span>
              <strong>Alpaca</strong>
              <small>US-Aktien · Echtzeit IEX &amp; EU-ADRs</small>
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "twelvedata"}
            className={`byok-tab${activeTab === "twelvedata" ? " active" : ""}`}
            onClick={() => useAlpacaStore.setState({ activeTab: "twelvedata" })}
          >
            <span className={`byok-dot${td.enabled ? " ok" : ""}`} aria-hidden="true" />
            <span>
              <strong>Twelve Data</strong>
              <small>US &amp; Forex Free · EU ab Grow</small>
            </span>
          </button>
        </div>

        {activeTab === "alpaca" ? (
          <div className="byok-panel" role="tabpanel" aria-label="Alpaca US-Aktien">
            <details className="byok-guide" key="Alpaca">
              <summary>Wo finde ich meinen Alpaca API-Key?</summary>
              <ol className="byok-steps">
                <li>
                  <span>Kostenlosen Alpaca-Account anlegen (Free Basic / Paper-Trading reicht völlig):</span>
                  <a href={ALPACA_SIGNUP_URL} target="_blank" rel="noopener noreferrer" className="byok-ext-link">
                    Kostenlos bei Alpaca registrieren <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </li>
                <li>
                  <span>
                    Im <strong>Paper-Dashboard</strong> rechts im Block <em>„API Keys“</em> auf{" "}
                    <strong>Generate / Regenerate</strong> klicken (der <strong>Secret Key</strong> wird nur direkt nach
                    dem Erstellen/Regenerieren einmalig angezeigt):
                  </span>
                  <a href={ALPACA_KEYS_URL} target="_blank" rel="noopener noreferrer" className="byok-ext-link">
                    Alpaca Paper-Dashboard &amp; API Keys öffnen <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </li>
                <li>
                  <span>
                    <strong>API Key</strong> (<code>PK...</code>) und <strong>Secret Key</strong> unten einfügen und auf{" "}
                    <strong>IEX verbinden</strong> klicken.
                  </span>
                </li>
              </ol>
            </details>

            <p role="status" className="byok-status-row">
              {alpaca.enabled ? <CheckCircle2 size={14} className="byok-ok-icon" aria-hidden="true" /> : null}
              <span>
                Status <strong>{alpaca.status}</strong>
                {alpaca.symbols.length ? ` · ${alpaca.symbols.length}/30 symbols` : ""}
                {alpaca.enabled && alpaca.remembered ? " · lokal gemerkt" : ""}
              </span>
            </p>
            {alpaca.message ? (
              <p role="alert" className="negative">
                {alpaca.message}
              </p>
            ) : null}
            {alpaca.omitted.length > 0 ? (
              <p role="alert">
                Subscription limit: {alpaca.omitted.join(", ")} have no live IEX subscription. Select a chart or reduce
                watchlist symbols.
              </p>
            ) : null}

            {!alpaca.enabled ? (
              <form
                id="iex-connect"
                className="byok-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  setAlpacaError("");
                  try {
                    alpaca.connect({ key: key.trim(), secret: secret.trim() }, rememberAlpaca);
                    setKey("");
                    setSecret("");
                  } catch (error) {
                    setAlpacaError(error instanceof Error ? error.message : "Verbindung fehlgeschlagen.");
                  }
                }}
              >
                <label>
                  API key (z. B. PK…)
                  <input
                    aria-label="Alpaca API key"
                    type="password"
                    autoComplete="off"
                    placeholder="PK..."
                    value={key}
                    onChange={(event) => setKey(event.target.value)}
                    required
                  />
                </label>
                <label>
                  Secret key
                  <input
                    aria-label="Alpaca secret key"
                    type="password"
                    autoComplete="off"
                    placeholder="Dein Alpaca Secret Key"
                    value={secret}
                    onChange={(event) => setSecret(event.target.value)}
                    required
                  />
                </label>
                <label className="byok-remember">
                  <input
                    type="checkbox"
                    checked={rememberAlpaca}
                    onChange={(event) => setRememberAlpaca(event.target.checked)}
                  />
                  <span>
                    Keys lokal in diesem Browser merken{" "}
                    <small>(nur auf diesem Gerät, ohne Cloud-Sync)</small>
                  </span>
                </label>
              </form>
            ) : (
              <p className="form-help">
                Alpaca ist aktiv für US-Echtzeit-IEX, 16-Min-Delayed SIP und (bei OPRA-Plan) US-Optionsflow.{" "}
                {alpaca.remembered
                  ? "Deine Keys sind lokal in diesem Browser gemerkt — Klick auf „Trennen“ löscht sie sofort."
                  : "Ohne Häkchen bleiben deine Keys nur im Arbeitsspeicher dieses Tabs."}
              </p>
            )}

            <div className="byok-quick-open">
              <label>
                US-Aktie / ETF direkt öffnen
                <input
                  aria-label="IEX chart ticker"
                  value={ticker}
                  onChange={(event) => setTicker(event.target.value.toUpperCase())}
                  placeholder="z. B. AAPL, NVDA, SPY"
                  maxLength={15}
                />
              </label>
              <div className="byok-chips">
                <button type="button" className="button" onClick={() => openAlpacaChart("iex")}>IEX-Chart</button>
                <button type="button" className="button" onClick={() => openAlpacaChart("sip")}>SIP-Chart (verzögert)</button>
              </div>
            </div>
            {alpacaError ? (
              <p role="alert" className="negative">
                {alpacaError}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="byok-panel" role="tabpanel" aria-label="Twelve Data US und Forex">
            <details className="byok-guide" key="Twelve Data">
              <summary>Wo finde ich meinen Twelve Data API-Key?</summary>
              <ol className="byok-steps">
                <li>
                  <span>Kostenlosen Twelve-Data-Account erstellen (keine Kreditkarte nötig):</span>
                  <a href={TWELVEDATA_SIGNUP_URL} target="_blank" rel="noopener noreferrer" className="byok-ext-link">
                    Kostenlos bei Twelve Data registrieren <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </li>
                <li>
                  <span>API-Key-Seite öffnen und deinen persönlichen Key kopieren:</span>
                  <a href={TWELVEDATA_KEYS_URL} target="_blank" rel="noopener noreferrer" className="byok-ext-link">
                    Twelve-Data API-Key direkt öffnen <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </li>
                <li>
                  <span>
                    API-Key unten einfügen und auf <strong>Twelve Data verbinden</strong> klicken — danach laufen
                    US-Aktien, US-ETFs &amp; Forex direkt über deinen Key.
                  </span>
                </li>
              </ol>
              <p className="form-help" style={{ marginTop: 8 }}>
                <strong>Hinweis zu Europa (Xetra / EU):</strong> Europäische Börsen (<code>.DE</code>, <code>.PA</code>,{" "}
                <code>.L</code>, <code>.AS</code>, <code>.SW</code>) sind bei Twelve Data erst ab dem kostenpflichtigen{" "}
                <strong>Grow-/Pro-Plan</strong> enthalten. Im kostenlosen Plan (und mit Alpaca) öffnet Tradinglook für
                unterstützte EU-Werte (z. B. <code>SAP.DE</code> → <code>SAP</code>, <code>ASML.AS</code> →{" "}
                <code>ASML</code>, <code>NOVO-B.CO</code> → <code>NVO</code>, <code>NVD.DE</code> → <code>NVDA</code>){" "}
                <strong>automatisch die kostenlose US-Variante (NYSE/NASDAQ)</strong>.
              </p>
            </details>

            <p role="status" className="byok-status-row">
              {td.enabled ? <CheckCircle2 size={14} className="byok-ok-icon" aria-hidden="true" /> : null}
              <span>
                Status: <strong>{td.enabled ? "Verbunden" : td.status === "checking" ? "Prüfe Key…" : "Nicht verbunden"}</strong>
                {td.usage ? ` · ${td.usage.planCategory} (${td.usage.currentUsage}/${td.usage.planLimit} heute)` : ""}
                {td.enabled && td.remembered ? " · lokal gemerkt" : ""}
              </span>
            </p>
            {td.message ? (
              <p role="alert" className="negative">
                {td.message}
              </p>
            ) : null}

            {!td.enabled ? (
              <form
                id="twelvedata-connect"
                className="byok-form"
                onSubmit={async (event) => {
                  event.preventDefault();
                  setTdError("");
                  setTdBusy(true);
                  try {
                    await td.connect(tdKey.trim(), rememberTd);
                    setTdKey("");
                  } catch (error) {
                    setTdError(error instanceof Error ? error.message : "Key-Prüfung fehlgeschlagen.");
                  } finally {
                    setTdBusy(false);
                  }
                }}
              >
                <label>
                  Twelve Data API key
                  <input
                    aria-label="Twelve Data API key"
                    type="password"
                    autoComplete="off"
                    placeholder="Deinen Twelve Data API-Key hier einfügen"
                    value={tdKey}
                    onChange={(event) => setTdKey(event.target.value)}
                    required
                  />
                </label>
                <label className="byok-remember">
                  <input
                    type="checkbox"
                    checked={rememberTd}
                    onChange={(event) => setRememberTd(event.target.checked)}
                  />
                  <span>
                    Key lokal in diesem Browser merken{" "}
                    <small>(nur auf diesem Gerät, ohne Cloud-Sync)</small>
                  </span>
                </label>
              </form>
            ) : (
              <p className="form-help">
                Twelve Data ist aktiv! US-Aktien, US-ETFs &amp; Forex laufen über deinen Key. Unterstützte EU-Ticker (
                <code>SAP.DE</code>, <code>ASML.AS</code>, <code>NOVO-B.CO</code>, <code>NVD.DE</code> usw.) werden im
                Basic-Plan automatisch auf ihre kostenlose US-Variante (NYSE/NASDAQ) umgeleitet. Mit einem Grow/Pro-Plan
                laden direkt die originalen EU-Börsen.
              </p>
            )}

            <div className="byok-quick-open">
              <label>
                Aktie / EU-ADR / Forex direkt öffnen
                <input
                  aria-label="Twelve Data ticker"
                  value={tdTicker}
                  onChange={(event) => setTdTicker(event.target.value.toUpperCase())}
                  placeholder="z. B. SAP.DE, ASML.AS, AAPL, EURUSD=X"
                  maxLength={18}
                />
              </label>
              <div className="byok-chips">
                <button type="button" className="button" onClick={() => openTwelveDataChart(tdTicker)}>
                  Chart öffnen
                </button>
                {TD_QUICK_TICKERS.map((item) => (
                  <button
                    key={item.ticker}
                    type="button"
                    className="byok-chip"
                    onClick={() => openTwelveDataChart(item.ticker)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            {tdError ? (
              <p role="alert" className="negative">
                {tdError}
              </p>
            ) : null}
          </div>
        )}
      </div>

      <div className="modal-actions">
        {activeTab === "alpaca" ? (
          <>
            {alpaca.enabled ? (
              <>
                <button type="button" className="button" onClick={() => alpaca.reconnect()}>
                  Neu verbinden
                </button>
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    alpaca.disconnect();
                    setKey("");
                    setSecret("");
                  }}
                >
                  Trennen
                </button>
              </>
            ) : (
              <button className="button primary" form="iex-connect" type="submit">
                IEX verbinden
              </button>
            )}
          </>
        ) : (
          <>
            {td.enabled ? (
              <button
                type="button"
                className="button"
                onClick={() => {
                  td.disconnect();
                  setTdKey("");
                }}
              >
                Trennen
              </button>
            ) : (
              <button className="button primary" form="twelvedata-connect" type="submit" disabled={tdBusy}>
                {tdBusy ? "Prüfe Key…" : "Twelve Data verbinden"}
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
