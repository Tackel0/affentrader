# TradingLook · AffenTerminal (Affentrader)

A self-hosted, open-source charting &amp; research workspace for crypto, 24/7 tokenized equities, global stocks from 18 exchanges (via legal BYOK), ETFs, indices, forex and Hyperliquid/Bybit perpetual futures — built with Next.js 16 App Router, TypeScript, Tailwind CSS, Zustand, **Vela 0.11.12** and **Vela-PineTS 0.3.10**. The interface follows a dense institutional charting layout with its own AffenTerminal identity and runs exclusively on **100% legal official public APIs + user-supplied BYOK keys (Alpaca &amp; Twelve Data)**.

<p align="left">
  <a href="https://affenterminal.livelydesert-dd29fc84.germanywestcentral.azurecontainerapps.io/?install=ios">
    <img src="https://img.shields.io/badge/iPhone%20%2F%20iPad-Als%20PWA%20installieren-007AFF?style=for-the-badge&logo=apple&logoColor=white" alt="Auf iPhone / iPad als PWA installieren" />
  </a>
  <a href="https://github.com/Tackel0/Tradinglook/raw/refs/tags/android-apk-v1.0.1/affentrader-android-v1.0.1.apk">
    <img src="https://img.shields.io/badge/Android%20App-APK%20v1.0.1%20laden-3DDC84?style=for-the-badge&logo=android&logoColor=111111" alt="Android App APK v1.0.1 herunterladen" />
  </a>
  <a href="https://affenterminal.livelydesert-dd29fc84.germanywestcentral.azurecontainerapps.io/">
    <img src="https://img.shields.io/badge/Live%20Web%20App-%C3%96ffnen-089981?style=for-the-badge&logo=safari&logoColor=white" alt="Live Web App öffnen" />
  </a>
  <a href="https://ko-fi.com/F8P32D63KK">
    <img src="https://img.shields.io/badge/Support%20me%20on-Ko--fi-72a4f2?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support me on Ko-fi" />
  </a>
  <a href="https://www.paypal.com/ncp/payment/LG9F4X575FJPS">
    <img src="https://img.shields.io/badge/PayPal-Unterst%C3%BCtzen-00457C?style=for-the-badge&logo=paypal&logoColor=white" alt="Über PayPal unterstützen" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-AGPL--3.0-blue?style=for-the-badge" alt="GNU AGPL v3.0 License" />
  </a>
</p>

> **Mobile Apps (iPhone &amp; Android):**
> - **iPhone / iPad (Safari PWA):** Tippe oben auf **„Als PWA installieren“** (oder öffne die App einfach in **Safari** — es erscheint automatisch ein Installations-Popup): **1.** Unten auf **Teilen** tippen · **2.** **„Zum Home-Bildschirm“** wählen · **3.** **„Hinzufügen“** tippen → Vollbild-App ohne Safari-Leiste (jederzeit auch über **Menü → Auf iPhone installieren (PWA)**).
> - **Android App (v1.0.1):** Lade die [**Android-APK direkt herunter**](https://github.com/Tackel0/Tradinglook/raw/refs/tags/android-apk-v1.0.1/affentrader-android-v1.0.1.apk) oder öffne die [**GitHub Releases**](https://github.com/Tackel0/Tradinglook/releases/latest) (inkl. integrierter App-Ansicht über **„In der App öffnen“** · SHA-256: `24c5ec33dc595ff24697857323b54046cce87b1164750c57f19a1e0b2149b3dc`).

## Datenquellen &amp; API-Keys (100 % legal · BYOK)

TradingLook verzichtet vollständig auf unlizenzierte oder gescrapte Endpunkte (kein Yahoo Finance, kein TradingView Scanner/Logo-CDN, kein Finviz/OpenInsider/Nasdaq-Scraping):

| Bereich | Anbieter / Quelle | API-Key nötig? |
| --- | --- | --- |
| **Krypto Spot &amp; Perpetuals** | Binance, Hyperliquid, Bybit, Kraken | Nein — sofort live |
| **24/7 Tokenisierte US-Aktien, Indizes &amp; Metalle** (`HL:xyz:NVDA`, `HL:xyz:US500`, `HL:xyz:GOLD`, `NVDABUSDT`) | Hyperliquid XYZ, Binance, Bybit, Kraken | Nein — sofort live |
| **Krypto-Optionen (BTC, ETH, SOL · Walls, GEX, Max Pain)** | Deribit Public API | Nein — sofort live |
| **Makro, Staatsanleihen, G8-FX, US-Fundamentals &amp; Insider** | FRED, EZB / Frankfurter, U.S. Treasury, SEC EDGAR (XBRL &amp; Form 4 XML), Polymarket, Digitraffic AIS, Open-Meteo | Nein — sofort live |
| **Klassische US-Aktien, ETFs &amp; US-Optionen** | **[Alpaca Markets](https://app.alpaca.markets/signup)** (Free Basic / Paper-Account · IEX Echtzeit, SIP Delayed, EU-ADRs) | **Eigener kostenloser Key (BYOK)** |
| **US-Aktien, US-ETFs &amp; Forex** *(Xetra/EU ab Grow/Pro)* | **[Twelve Data](https://twelvedata.com/register)** (Free Basic: 800 Abrufe/Tag für US &amp; Forex · EU-Börsen erst ab Grow/Pro) | **Eigener Key (BYOK) · EU → automatischer US-Fallback** |

### Einrichtung in 30 Sekunden (im integrierten Assistenten)
1. Öffne in der App **Menü → Market data connections** (oder klicke direkt auf den Hinweis-Button in jedem Aktien-Chart).
2. Wähle **Alpaca US** (kostenlos für US-Aktien/ETFs in Echtzeit via IEX) und/oder **Twelve Data** (Free Basic für US-Aktien &amp; Forex; Xetra/EU-Börsen erst ab kostenpflichtigem Grow/Pro-Plan).
3. **Automatischer Europa-Workaround im Free-Plan:** Öffnest du eine unterstützte europäische Aktie (z. B. `SAP.DE`, `ASML.AS`, `NOVO-B.CO`, `AZN.L`, `NVD.DE`), lädt Tradinglook automatisch die kostenlose **US-Variante (NYSE / NASDAQ)** (bzw. bei Indizes wie `^GDAXI` den US-ETF `EWG`). Mit einem bezahlten Twelve-Data-Grow/Pro-Plan öffnen direkt die originalen EU-Börsen.
4. Optionales Häkchen **„Keys lokal in diesem Browser merken“** setzen: Deine Keys bleiben ausschließlich in deinem Browser, werden **niemals** auf dem Server gespeichert und niemals in Cloud-Sync oder Backups aufgenommen.

![Affentrader Dark Charting Workspace](docs/screenshots/workspace-dark.png)

## Screenshots

<table>
  <tr>
    <td align="center">
      <strong>Put &amp; Call Walls, Gamma Flip &amp; Max Pain (Deribit Public &amp; Alpaca BYOK)</strong><br />
      <img src="docs/screenshots/options-walls.png" alt="Put and Call Walls, Gamma Flip, Max Pain and Expected Move drawn live on the chart" width="100%" />
    </td>
    <td align="center">
      <strong>Options Flow &amp; Dealer GEX Suite (Strike Profile, 25Δ Skew &amp; Greeks)</strong><br />
      <img src="docs/screenshots/options-gex.png" alt="Institutional Options Flow and Dealer GEX Dashboard with Put and Call Walls, Gamma Flip, Max Pain and Strike OI Profile" width="100%" />
    </td>
  </tr>
  <tr>
    <td align="center">
      <strong>AI Chartanalyse v2 — Automated Drawings &amp; Live Walk-Forward Backtest</strong><br />
      <img src="docs/screenshots/ai-chart-analysis.png" alt="AI Chartanalyse v2 drawing Market Structure, Order Blocks, FVG, S/R, POC, Options Confluence and live zero-look-ahead Chart-Backtest" width="100%" />
    </td>
    <td align="center">
      <strong>Complete Indicator &amp; Order-Flow Catalog (All 109 Studies)</strong><br />
      <img src="docs/screenshots/indicators-all-108.png" alt="Complete visual overview of built-in indicators across Trend, Momentum, Volatility, Volume, Order Flow and Pine Script" width="100%" />
    </td>
  </tr>
  <tr>
    <td align="center">
      <strong>Interactive Indicators &amp; Strategies Picker (109 Studies)</strong><br />
      <img src="docs/screenshots/indicators-catalog.png" alt="Affentrader Indicators and Strategies modal showing searchable studies across all categories" width="100%" />
    </td>
    <td align="center">
      <strong>Live Order Flow, Footprint, CVD, Heatmaps &amp; Volume Profiles</strong><br />
      <img src="docs/screenshots/indicators-orderflow.png" alt="Affentrader Order Flow indicator selection including Live Footprint Candle, VWAP Bands, CVD, Volume Delta, Rolling Volume Profile and Volume Tails" width="100%" />
    </td>
  </tr>
  <tr>
    <td align="center">
      <strong>AffenTerminal — Multi-Pane Research Workstation (Home, FX, Options, OSINT)</strong><br />
      <img src="docs/screenshots/terminal.png" alt="AffenTerminal Research Workstation with Macro Home, FX Strength, Setups, Fundamentals and Global Markets" width="100%" />
    </td>
    <td align="center">
      <strong>NoiseMeter — T+1 Volatility &amp; Pattern Scanner</strong><br />
      <img src="docs/screenshots/noisemeter.png" alt="NoiseMeter empirical T+1 probability, expected volatility and pattern scanner" width="100%" />
    </td>
  </tr>
  <tr>
    <td align="center">
      <strong>Light Theme Workspace</strong><br />
      <img src="docs/screenshots/workspace-light.png" alt="Affentrader Light Theme Charting Workspace" width="100%" />
    </td>
    <td align="center">
      <strong>Mobile / PWA Charting</strong><br />
      <img src="docs/screenshots/mobile.png" alt="Affentrader Mobile Charting Workspace" width="220" />
    </td>
  </tr>
</table>

<details>
<summary><strong>Complete Indicator Catalog — All 109 Built-in Studies (click to expand)</strong></summary>

- **Trend &amp; Moving Averages (20):** Simple Moving Average (SMA), Exponential Moving Average (EMA), Weighted Moving Average (WMA), Hull Moving Average (HMA), Supertrend, Parabolic SAR, ZigZag, Moving Average, Smoothed Moving Average, Zero-Lag Exponential Moving Average (ZLEMA), Variable Index Dynamic Average (VIDYA), Moving Average Envelope, Least Squares Moving Average (LSMA), Linear Regression Slope, Aroon, Average Directional Index (ADX), Vortex Indicator, Pivot Points Standard, 52-Week High/Low, Williams Fractal.
- **Momentum &amp; Oscillators (25):** Relative Strength Index (RSI), Moving Average Convergence Divergence (MACD), Stochastic Oscillator, Commodity Channel Index (CCI), Williams Alligator, Gator Oscillator, Stochastic RSI, Percentage Price Oscillator (PPO), Awesome Oscillator, Williams %R, Chande Momentum Oscillator (CMO), Connors RSI, Fisher Transform, TRIX, True Strength Index (TSI), SMI Ergodic Oscillator, Schaff Trend Cycle, Know Sure Thing (KST), Coppock Curve, Detrended Price Oscillator (DPO), Rate of Change (ROC), Ultimate Oscillator, Relative Vigor Index (RVI), Balance of Power, Elder Ray.
- **Volatility &amp; Channels (16):** Bollinger Bands, Average True Range (ATR), Bollinger Bands %B, Bollinger Bands Width, Keltner Channels, Donchian Channels, Chandelier Exit, Chande Kroll Stop, Relative Volatility Index, TTM Squeeze, Historical Volatility, Chaikin Volatility, Mass Index, Standard Deviation, Ulcer Index, Choppiness Index.
- **Volume &amp; Money Flow (17):** Volume, On Balance Volume (OBV), Visible Range Volume Profile (VPVR), Accumulation / Distribution, Chaikin Money Flow (CMF), Chaikin Oscillator, Ease of Movement, Force Index, Klinger Oscillator, Money Flow Index (MFI), Negative Volume Index (NVI), Positive Volume Index (PVI), Price Volume Trend (PVT), Volume Oscillator, Percentage Volume Oscillator, Volume Flow Indicator, Intraday Intensity.
- **Order Flow &amp; Volume Profiles (26):** Live Footprint Candle (standalone, works alongside regular candles), VWAP Bands, Cumulative Volume Delta (CVD), Volume Delta, Rolling Volume Profile, Visible Range Volume Tails, Rolling Volume Tails, Session Volume Tails, Fixed Range Volume Tails, Volume Bubbles, Trade Count, Trade Count Delta, Cumulative Trade Count Delta (CTCD), Bar Stats, Anchored VWAP (AVWAP), Session Volume Profile (SVP), Liquidity Heatmap, Liquidation Levels Heatmap, Fixed Range Volume Profile (FRVP), Footprint, Visible Range Footprint, Volume Nodes (HVN / LVN), Absorption &amp; Exhaustion, Delta Divergence (Price vs CVD), TPO / Market Profile, Time Price Opportunity (TPO Overlay).
- **Pine Script (SMC) &amp; Derived (5):** Ichimoku Cloud (`PineTS`), Market Structure / Order Blocks / FVG (`PineTS`), Liquidity Sweeps (`PineTS`), Machine Learning · k-NN Momentum (`PineTS`), Indicator on Indicator (`Derived` — e.g. SMA of RSI or Bollinger Bands of MACD).

</details>

## Run

Current work prioritizes the core chart, order-flow suite and AffenTerminal workstation: navigation, legal market data, indicators, drawings, watchlists and alerts. Live broker execution is intentionally excluded. See the [core verification record](docs/core-functions.md) for actual tests, browser checks and remaining limits.

```powershell
pnpm install
pnpm dev
```

Open [localhost:3000](http://localhost:3000). On Windows, double-click `Start-Affentrader.cmd` to run the production build. The launcher reports the URL if Affentrader is already running. For a production build manually:

```powershell
pnpm build
pnpm start
```

Use Node.js 22.12 or newer. Crypto, 24/7 tokenized US stocks, macro/bonds, FX strength and crypto options work immediately without any login or API key; for traditional exchanges (Xetra, EU, US stocks/ETFs/options), connect your own free Alpaca or Twelve Data key in **Menu → Market data connections**.

### Server key

Features that store data on, or send requests from, the server (server-side alerts, webhooks, push subscriptions, publishing scripts) require an access key. It is created on first use (or by `Start-Affentrader.cmd`, which prints it) and stored in `.data/access-key.txt`. Paste it into the **Server** field of the alert form or the Community scripts dialog. Keep `.data/` private and out of version control; it holds the key, alert rules, VAPID push keys, synced workspaces and published scripts. Set `AFFENTRADER_DATA` to move it.

If you expose the app beyond your own machine, put it behind HTTPS and an authenticating proxy: reading shared scripts and the key-based sync endpoint rely on unguessable keys unless personal user accounts are enabled.

## Support

TradingLook / Affentrader is completely free and open-source under GNU AGPL v3.0. If it saves you time or money and you'd like to help cover server costs, you can optionally support the project via **[Ko-fi](https://ko-fi.com/F8P32D63KK)** 💙 or **[PayPal](https://www.paypal.com/ncp/payment/LG9F4X575FJPS)** 💳.

## Beyond the original charting core

- **r/wallstreetbetsGER 100k Trading Challenge (`/challenge`):** Server-verified community paper-trading challenge with **`$100,000` starting capital**, **`5×` leverage**, Long &amp; Short, `0.1%` fee and a live **Leaderboard**. Automatically binds to your logged-in account across Phone &amp; PC, renders Challenge positions, pending orders and fills directly on the chart, routes Chart Buy/Sell buttons straight to the Challenge when active, and protects Reddit usernames via zero-API-key **Reddit Bio-Code verification** plus optional **Reddit OAuth 2.0**.
- **Personal Accounts, Password Recovery &amp; Automatic Cross-Device Sync:** Optional email/password accounts with **30-minute single-use password-reset recovery emails** and optional **Google OAuth**. Automatically synchronizes watchlists, layouts, drawings, alerts, Paper Trading accounts and Challenge sessions across desktop, tablet and mobile through the backend.
- **TradingView-Style Shortcuts (`?`), Watchlist Cycling &amp; Drawing Cloning:** Press `Space` / `Shift+Space` to cycle through your active watchlist, type any timeframe directly on the keyboard (`60`, `1h`, `1D`), and use familiar shortcuts (`Alt+T` trendline, `Alt+F` Fibonacci retracement, `Alt+H` horizontal line, `Alt+V` vertical line, `Alt+J` horizontal ray, `Alt+E` ray, `Alt+B` rectangle, `Alt+N` parallel channel, `Alt+R` reset chart &amp; Y-scale, `Alt+L` log scale, `Alt+Shift+P` % scale, `Alt+Shift+I` invert scale, `Alt+M` magnet, `Alt+S` snapshot, `Alt+Shift+H/L` hide/lock drawings, `Alt+Shift+F` Focus Mode). Clone drawings in place via **`Ctrl/Cmd+Drag`** or `Ctrl/Cmd+D`, view all hotkeys via `?`, and enjoy automatically sorted favorite timeframes (`12h` before `1D`).
- **Elliott Wave AI Pattern Recognition &amp; Multi-Scale Chart Patterns (`Alt+P` / `Alt+X`):** Classical rule-enforced Elliott Wave counts (5-wave impulses `0→1→2→3→4→5`, active Wave `4→(5)` setups with Fibonacci target boxes &amp; W1 invalidation, and `A-B-C` ZigZag corrections) alongside multi-scale chart formations (Cup &amp; Handle, Pennants, Broadening Wedge, measured-move targets) and volume-weighted candlestick scoring.
- **Instant Y-Axis Currency Switcher (`USD` / `EUR` / `CHF` / `GBP` / `JPY`):** Click the currency pill directly above the chart's Y-axis to convert the price scale, live price badge, crosshair and OHLC readout on the fly using ECB reference FX rates — ideal when reading USD/English articles and comparing prices in EUR (or vice versa) without reloading the chart.
- **Pinned Live Footprint Candle, LTF Intrabar Backfill &amp; FRVP Background Fill:** Pin the active Footprint candle (`📌`) at a constant readable size regardless of chart zoom or scroll position, load deeper Footprint history via automatic lower-timeframe intrabar backfill, and toggle an optional shaded range background for **Fixed Range Volume Profile (FRVP)**.
- **Modern Clean UI / Classic Overlay Toggle, Mobile Chart-Handel Bar &amp; Live Tab Price:** Streamlined, translucent desktop/tablet workspace with an instant **Modern (Clean) / Klassisches Overlay** switcher in the menu, a mobile quick-access trading &amp; portfolio bar when Chart-Handel is active, live price + daily `%` change right in the browser tab title, and an in-app **Feedback** modal.

- **Put &amp; Call Walls, Dealer GEX &amp; Options Suite:** Live **Put Wall**, **Call Wall**, **Gamma Flip (Zero Gamma)**, **Max Pain**, **Expected Move (±1σ)**, **25Δ Volatility Skew**, **Unusual Activity** and a full **Black-Scholes Greeks Chain (Δ/Γ/Θ)** for crypto (`BTC`, `ETH`, `SOL` via **Deribit Public** — zero API key) and US equities/ETFs (via your own free **Alpaca BYOK** key) — rendered directly on the chart via the **Walls** toolbar toggle (`Alt+W`) and in the full Optionsflow dashboard, with **1-click direct level alerts**. Automatically maps US underlying options walls onto tokenized equities, indices and commodities across **Hyperliquid** (`HL:xyz:NVDA`, `HL:xyz:XYZ100 → NDX`, `HL:xyz:GOLD → GLD` scaled), **Bybit**, **Binance** (`*B` tokenized stocks) and **Kraken**.
- **AI Chartanalyse v2 (Walk-Forward Backtested · Multi-Timeframe HTF Confluence · Zero API Key):** One-click chart analysis (`Alt+X`) that draws **Market Structure** (`BOS`/`CHoCH`, `HH`/`HL`/`LH`/`LL`), **Trendlines**, unmitigated **Order Blocks** (`DEMAND`/`SUPPLY`), unfilled **Fair Value Gaps (FVG)**, **Key S/R**, **Liquidity Pools (`BSL`/`SSL`)**, **Volume POC**, **Fibonacci Golden Pocket**, **Higher-Timeframe (HTF) Trend Confluence**, **Options Wall Confluence** and volatility-buffered `A+` / `B` / `WAIT` trade plans (`2.0× ATR` structural stop, 50% TP1 partial + `2.2× ATR` Chandelier runner) directly onto the chart, complete with **1-click Entry/SL/TP alerts** and a **live zero-look-ahead Walk-Forward Chart-Backtest** strip right inside the popover.
- **Direct Bookmarkable Symbol URLs (`/SPY`, `/SAP.DE`, `/BTCUSDT`, …):** Open and bookmark any ticker directly via clean URLs such as `/SPY`, `/NVDA`, `/SAP.DE`, `/BRK.B`, `/rheinmetall`, `/703000`, `/BTC`, `/BTCUSDT`, `/NVDABUSDT`, `/HL:xyz:NVDA`, or with a timeframe (`/SPY?tf=1D`). Automatically updates the browser title (`SPY · AffenTerminal`), keeps the address bar synced when switching symbols on a symbol route, rejects invalid routes with a real HTTP `404`, and includes a 1-click **„Bookmark-Link kopieren“** button in the venue switcher and Command Palette (`⌘K` / `Ctrl+K`).
- **Crisp Asset Badges, Smart Cross-Source Search &amp; 1-Click Venue Switcher:** Bespoke local SVG badges + open CoinCap crypto icons across Binance `*B` tokenized equities (`NVDABUSDT`, `TSLABUSDT`, `AAPLBUSDT`, …), Bybit/Kraken `*X` &amp; Ondo `*ON` listings; bidirectional Ticker ↔ Company Name ↔ **ISIN / WKN** search (`nvda` ↔ `nvidia` ↔ `US67066G1040`, `703000` → `RHM.DE`), typo-tolerance (Damerau-Levenshtein), Recents bar, and a **1-click Venue Switcher** right beside the active symbol pill.
- **Granular Volume Profile Controls &amp; 108 Built-in Studies:** Full native Vela catalog plus 25 real-time Order Flow / Volume Profile / Footprint / TPO / Liquidity &amp; Liquidation Heatmap studies (including standalone **Live Footprint Candle**), bundled PineTS v5/v6 scripts (Ichimoku, Market Structure/OB/FVG, Liquidity Sweeps, k-NN Momentum) and Indicator-on-Indicator chaining. **VPVR**, **Session Volume Profile** and **Rolling Volume Profile** expose independent toggles for **High Volume Nodes (HVN)**, **Low Volume Nodes (LVN)**, **HVN/LVN Labels**, **Histogram**, **POC**, **Value Area Shading**, **VAH/VAL Lines** and custom HVN/LVN colors.
- **Automatic Infinite Candle History &amp; Focus Mode:** Automatically loads deeper historical candles as you pan or zoom left (up to provider limits) without manual bar-limit toggles. Toggle distraction-free **Focus Mode** anytime with `Alt+Shift+F`.
- **German Timezone (`Europe/Berlin`) &amp; 30+ Zones:** Defaults to **`Europe/Berlin` (MEZ/MESZ)** with **`Deutschland (Berlin · MEZ/MESZ)`** pinned at the top of the timezone menu alongside local time, exchange time, UTC and 30 named zones.
- **Watchlist Sections with Naming, Renaming &amp; Drag &amp; Drop:** Virtualized watchlists up to 1,000 symbols now support freely named **Sections** (`Watchlist options → Add section`), inline section renaming, a section-level **+** button that opens symbol search directly targeting that section (`Add symbols to “<Section>”`), and **Drag &amp; Drop** of symbols onto any section header.
- **Android App &amp; iPhone / iPad Safari PWA:** Native [Android APK (`v1.0.1`)](https://github.com/Tackel0/Tradinglook/releases/latest) mit direktem Vollbild-Start und integrierter Fallback-Ansicht sowie eine installierbare iPhone/iPad-PWA mit automatischem **Safari-Install-Popup**, `?install=ios`-Deep-Link und **„Auf iPhone installieren (PWA)“** im Hauptmenü &amp; in der Command Palette.
- **Intervals and history:** any second, minute, hour, day, week, month or tick interval (`45s`, `7m`, `3D`, `2W`, `1M`, `100T`), favourites, up to 20,000 bars of history, and session and dividend-adjustment settings for stocks.
- **Chart styles:** bars, candles, hollow, volume candles, line variants, area, HLC area, baseline, columns, high-low, Heikin Ashi, Renko, line break, range bars, Kagi, Point & Figure, footprint and TPO.
- **Analysis:** compare overlays with formulas and spreads (`{HL:xyz:AAPL}/BTCUSDT`), indicators on indicators, candlestick and chart-pattern detection (`Alt+P`), an object tree with groups, strategy analytics and retrospective intrabar audit. Optional **Bar magnifier** feeds real lower-candle paths into the broker during execution, with up to 200,000 candles and explicit coverage/fallback reporting. See [execution and reproducible runtime details](docs/strategy-tester.md#bar-magnifier).
- **100% Legal Market Data &amp; Guided BYOK Wizard (Alpaca + Twelve Data):**
  - **Free &amp; Zero API Key (instant):** Binance spot &amp; tokenized equities, Hyperliquid perpetuals &amp; 24/7 tokenized US stocks/indices/metals (`HL:BTC`, `HL:xyz:NVDA`, `HL:xyz:US500`, `HL:xyz:GOLD`), Bybit spot &amp; linear perpetuals, Kraken spot, Deribit Public crypto options, FRED macro/sovereign bonds, ECB / Frankfurter G8 FX reference rates, U.S. Treasury yield curve, SEC EDGAR Form 4 &amp; XBRL filings, and Polymarket.
  - **Bring Your Own Key (BYOK) for traditional Stocks, ETFs, Indices &amp; US Options:** Open **Menu → Market data connections** for a 3-step guided setup with direct signup &amp; API-key links for **Alpaca Markets** (free US IEX real-time, delayed SIP &amp; US options) and **Twelve Data** (free Basic: 800 calls/day for US equities &amp; FX; European exchanges require Twelve Data Grow/Pro — supported EU tickers like `SAP.DE`, `ASML.AS`, `NOVO-B.CO` &amp; `NVD.DE` automatically redirect to their free NYSE/NASDAQ US listing on Free plans). Keys stay strictly in your browser (optional opt-in `localStorage`, never stored on the server or synced).
- **Overview tools:** market heatmaps (Hyperliquid XYZ tokenized equities &amp; Binance crypto sectors), a technicals gauge (oscillators and moving averages) for the charted symbol and interval.
- **Trading simulation:** paper account with market, limit and stop orders, brackets, DOM and chart trading, a separate replay account, and a portfolio tracker. Nothing connects to a real broker.
- **Screeners and feeds:** technical screener over Binance, Hyperliquid and BYOK stock universes, Pine screener, public RSS news, economic calendar, FRED macro &amp; U.S. Treasury yields.
- **Alerts:** composite condition trees evaluated in the browser, optionally on the server with signed webhooks and Web Push. Explicit trigger frequencies, UTC expiration and dynamic watchlist membership with independent per-symbol completion are implemented; see [scheduling semantics and limits](docs/alert-scheduling.md). [Movement operators](docs/alert-movement.md) compare price or indicator lines in absolute units or percent over a chosen bar lookback, with deeper-history loading and confirmed-close support.
- **Automatic alert stops:** [durable rolling limits](docs/alert-rate-limits.md) stop regular alerts or individual watchlist members at 15 triggers in three minutes, and a whole watchlist at 1,000. The manager displays stop reasons and supports explicit whole-alert/member restarts without clearing unrelated members' state.
- **Saved Pine alerts:** [independent subscriptions](docs/pine-alerts.md) freeze source, inputs and libraries; select named `alertcondition()` signals, script-owned `alert()` calls, strategy order fills or combined calls/fills. A bounded, verified observation journal restores variables, pending orders and live-only positions after a local cold restart, with atomic delivery cursors and visible storage/runtime errors. Order fills use the native broker emulator and are labeled; they do not execute at an exchange. Recovery needs matching local journals; portable runtime backup and distributed ownership remain open.
- **Drawing alerts:** [linked drawing subscriptions](docs/drawing-alerts.md) follow native lines, enabled Fib levels/zones, channels, rectangles and Anchored VWAP. Native Fibonacci tools have optional logarithmic construction shared with alerts, plus independently persisted chart log axes. Geometry/axis edits retain trigger counts and timing gates; missing drawings or disabled targets stop visibly. Browser/server calculations share matching prior price/geometry observations and authenticated geometry updates reject stale revisions.
- **Multiple browser tabs:** [exclusive browser alert ownership](docs/browser-alert-ownership.md) gives one main tab responsibility for alert evaluation and notifications, with automatic takeover when it leaves. Standby tabs can edit through serialized, atomic alert writes. Older drawing revisions are rejected rather than adopted silently.
- **Chart trading:** red Sell / blue Buy legend controls stage a fresh market ticket for the clicked chart. Native Trading settings control visibility and optional instant paper placement, with quantity entry and Replay separation; see [behavior and limits](docs/chart-trading.md).
- **Reverse positions:** chart, table and DOM controls submit one double-size opposite market order. Post-fill margin checks, protective-exit cancellation, changed-position guards and storage rollback are covered; Replay stays local. See [position management](docs/paper-trading.md#reverse-position).
- **Entry exit levels:** new order tickets and working-entry editors prepare up to four independently sized OCO exits, persisted with pending orders and activated on fill. Applying settings is separate from submitting an order. Legacy accounts migrate on their next serialized write to a guarded format; see [entry exits](docs/entry-exit-levels.md).
- **Position protection:** chart/table/DOM TP/SL dialogs configure up to four independently sized OCO exit levels on an open position, with coverage, replacement review, stale-order guards and atomic rollback. See [position protection](docs/position-protection.md).
- **Partial position closes:** with instant placement off, chart/table/DOM close controls preview the quantity, execution, fees and remaining exposure. Partial closes retain entry orders and cap protection, with changed-position guards and atomic rollback. See [reviewed closes](docs/paper-trading.md#reviewed-full-and-partial-position-closes).
- **Modify working orders:** chart, table and DOM editors change limit/stop prices, quantity and entry brackets with stale-revision/context guards, atomic persistence and immediate matching. Working chart lines now have direct edit/cancel controls; dragging proposes a price for review, including separate stop/limit legs. Protective OCO quantities stay paired; reduce-only exits recheck remaining exposure. See [order modifications](docs/paper-trading.md#working-order-modifications).
- **Paper trading across tabs:** [one live matcher and serialized account commands](docs/paper-trading.md) preserve fills, OCO brackets and cancellations across concurrent tabs. Replay accounts and tickets remain local; historical order times and incremental forming-bar matching avoid reusing earlier extrema for newer Replay orders. Tickets and fill history distinguish public prices, offline simulation and synthetic Replay; older fills retain unknown provenance. Fresh matching depth executes buys at ask and sells at bid, displays the spread, and marks long/short positions on the liquidation side; absent depth explicitly uses the last/bar-price model. Fill price bases are stored separately from feed provenance. Matching details distinguish local preparation from waiting and expose browser-reported access counts without assuming another holder is processing fills.
- **Alert lifetime:** [durable activity tracking](docs/alert-lifecycle.md) expires inactive browser/server subscriptions after over a year without saved edits or triggers. Legacy alerts receive a tracking grace period; expiry is checked again before delayed results can notify, and the manager explains how to renew an alert.
- **Sharing:** automatic cross-device cloud sync via personal account (including Paper Trading &amp; Challenge) or secret key, community script library (public or invite-only), pop-out windows linked by colour group, bookmarkable symbol URLs and an installable PWA (desktop, Android &amp; iPhone/iPad Safari).

Known limits: Hyperliquid keeps only the latest 5,000 candles per interval, and tick-bar history is built from the live stream because only Binance offers trade backfill; traditional equity feeds (Alpaca / Twelve Data BYOK) stream no full exchange order book depth or footprints, so DOM, time &amp; sales and footprints exist on Binance and Hyperliquid (and Alpaca IEX trades); tick, range and Renko axes count bars rather than time; the server alert loop polls every 15 s and evaluates Binance &amp; Hyperliquid markets; push notifications need HTTPS or localhost; sync, the script library and server alerts work through this server only.

## Core capabilities

Chart snapshots open a frozen preview before PNG download, with active-chart or visible-layout scope. Multi-chart PNGs preserve up to eight visible chart cells, with separate source/symbol/interval headers and a common UTC capture time. The image includes working-order price/quantity labels; Replay and synthetic inputs remain identified. Snapshot images stay out of local preferences and workspace backups. See [snapshot behavior and limits](docs/chart-snapshots.md).

- A compact single top toolbar, light/dark themes, matching chart colors and typography, dense watchlist rows, drawing rail, utility rail and a resizable details sidebar.
- Seven layouts from one to eight independent charts, active-pane toolbar routing, maximizing/restoring panes, and selectable symbol/interval/crosshair/time-range synchronization. Chart histories and classified trades are isolated by symbol.
- Named layout snapshots and indicator templates, persisted locally and included in validated workspace backup files. Default state can be exported before any LocalStorage keys exist.
- Actual Vela Bar Replay: historical start/seek, single stepping, play/pause, five speeds and exit to live mode. Study recomputation uses Vela's native replay pipeline; replay does not synthesize historical order flow or trigger Pine live signals.
- Searchable access to the installed Vela drawing catalog, PNG chart snapshots and OHLCV CSV exports from the active chart.
- A functional Pine strategy tester in a dedicated worker: Binance, Hyperliquid and BYOK equity historical adapters; provider currencies, contract point values and explicit tick/quantity overrides; custom time intervals; configurable capital, size, margin, pyramiding, slippage and commissions; frozen history; equity/drawdown curves, analytics, report comparison, trade/chart links and CSV/JSON exports. Provider history caps, estimated rules, missing funding and session-close precision are disclosed. See [strategy tester semantics](docs/strategy-tester.md).
- Native responsive Vela canvas, pan/zoom, crosshair readouts and a Zustand crosshair synchronization channel.
- Twenty chart types, from candles and Heikin Ashi to Renko, Kagi, Point &amp; Figure, Bid × Ask footprint and TPO (see the list above).
- All studies exposed by the installed Vela native catalog, with multiple instances where supported, persistent inputs, source selection, visibility, colors and line widths. Ichimoku runs through PineTS.
- An actual PineTS Web Worker, Pine v5/v6 editor, file import/export, user library registration through the official `importResolver`, runtime diagnostics and separately saved Pine alert subscriptions.
- Original, executable example scripts for structure/BOS, previous-candle order-block zones, FVGs, liquidity sweeps, k-NN momentum, Ichimoku and an EMA crossover.
- Public Binance historical REST data through a constrained Next.js route, combined trade/24-hour quote/depth WebSocket streams, exponential reconnect, trade-ID deduplication, stale-stream recovery and labeled offline simulation.
- Any second, minute, hour, day, week, month or tick interval, aggregated live from trades (or from candles on markets without a trade stream).
- Multiple named watchlists, create/rename/delete, drag ordering, price/change sorting, remove/add symbols, debounced exchange symbol search, categories, price pulses and recent tick sparklines.
- Price alerts: crossing, crossing up/down and entering/exiting band; Only once / Every time policies; technical rules also support once per bar, confirmed close or rolling minute. UTC expiration, pause/edit/delete, persistent trigger logs, visible threshold lines, chime, toast and optional browser notifications are included. Existing transition/close records retain their settings.
- Click or right-click the price scale to start an alert at that price.
- Native trendlines, horizontal rays, Fibonacci retracement, risk/reward positions, anchored VWAP, fixed-range profiles, undo/redo and per-symbol persisted drawings.
- Full native drawing rail: 79 registered tools in seven groups, a searchable catalog, floating favorites, magnet/stay modes, measure/eraser, native style settings and named templates. Preferences survive reload and workspace import; symbol archives retain complete provider-prefixed IDs. Bottom panels use a single-line strip with keyboard-accessible overflow. See [drawing workspace details](docs/drawing-workspace.md).
- [Date navigation](docs/chart-navigation.md) offers 1D, 5D, 1M, 3M, 6M, YTD, 1Y, 5Y and All with reference-matched standard intervals, a chart-zone date/custom-range dialog with explicit DST occurrence selection and Alt+G. Native dense framing fits the bounded loaded series; recent-view reset preserves the interval and revealed Replay cursor. All loads as many bars as the venue serves, up to 20,000 (Hyperliquid serves at most 5,000 per interval); this remains a bounded provider history window.
- Local workspace persistence and validated JSON backup import/export, including imported Pine libraries.

## Data semantics

For Binance spot (quoted in USDT) and Hyperliquid perpetuals (quoted in USD) the live source streams individual trades. Aggressor buy volume comes from trades whose buyer is not the maker; aggressor sell volume comes from trades whose buyer is the maker. Exchange depth is independent of trade classification.

Footprints, session profiles and CVD use the latest **5,000 classified trades per monitored symbol collected in this connection**, supplemented by automatic lower-timeframe intrabar backfill for historical Footprint bars when available, plus an optional **pinned live Footprint candle (`📌`)** that stays readable at any zoom level. CVD starts at the first collected bar. Footprint rows use diagonal 3:1 imbalances and adapt their price bucket size to the visible range. Every chart's Pine `request.footprint()` receives its own classified levels through the shared bridge adapter. Replay only uses order-flow records at or before its historical cursor; unavailable historical footprints remain absent.

The native visible/fixed-range volume profiles distribute OHLCV volume and are estimates; the separate session profile uses actual collected trades. TPO counts unique 30-minute periods whose observed bar ranges cover a price row, grouped by UTC day. It uses chart bars of 15 minutes or finer, automatically switching coarser intervals to 15m.

Simulation is synthetic, uses seed prices, and is marked per chart, in quote details, the footer and alert logs. Select the data mode in Main menu. Auto mode allows an initial connection grace period and never invents trades for an idle symbol while the exchange socket is healthy. Its synthetic high/low/change/volume statistics describe the simulated session. Historical real and simulated series are reset when their source changes, and alerts seed a new comparison sequence at that boundary. The service can display collected real candles if streaming works while historical REST is unavailable. An unavailable secondary series requested by a live script stays empty instead of silently becoming synthetic. No synthetic order book is presented as exchange depth.

Browser alerts run only while the tab is open. Server-side alerts (Binance and Hyperliquid markets) keep running while the server process runs, but this is a single local process, not a hosted, redundant notification service. Sound requires a user gesture, and operating-system notifications require the browser’s permission. Logs retain the most recent 200 triggers. Collected trades are session-only; workspace preferences, drawings, libraries, watchlists and alerts persist in LocalStorage.

## Pine compatibility and study provenance

The included structure, order-block-zone, FVG, liquidity and k-NN scripts are original Affentrader implementations. They are not the proprietary LuxAlgo SMC or paid indicator products. To use a LuxAlgo script, import/paste its available source and register any `Author/Library/Version` dependencies in **Pine editor → Manage Pine libraries**. PineTS compatibility determines which Pine features execute; arbitrary protected or unavailable source cannot be reproduced by a charting bridge.

The k-NN example uses RSI distance to classify historical next-bar outcomes; the training samples begin two bars back. Swing structure confirms pivots after the configured right-hand bars. The ZigZag’s unfinished leg and Ichimoku’s displaced plots retain their normal indicator semantics.

## Architecture

| Path                                                   | Responsibility                                                                              |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `types/trading.ts`                                     | Complete shared market, watchlist, study, orderflow and alert contracts                     |
| `stores/`                                              | Persisted chart/workspace, watchlist, alert and opt-in BYOK stores (`Alpaca`, `Twelve Data`) |
| `types/workspace.ts`, `stores/useWorkspaceStore.ts`    | Multi-chart configuration, synchronization, named templates, appearance and replay commands |
| `components/ChartGrid.tsx`, `components/ReplayBar.tsx` | Independent Vela instances and real native replay controls                                  |
| `lib/chart/`                                           | Shared theme and per-canvas market context                                                  |
| `lib/indicators/engineOptions.ts`                      | Identical Pine import/footprint adapters for every chart                                    |
| `lib/market/`                                          | Feed lifecycle, aggregation, BYOK header forwarding and simulation                          |
| `app/api/market/route.ts`                              | Allowlisted public exchange REST proxy                                                      |
| `lib/alerts/`                                          | Pure condition evaluator and browser notification/audio adapters                            |
| `lib/orderflow/`                                       | Classified-trade math and Vela native renderer plugins                                      |
| `lib/indicators/`                                      | Native study definitions and complete Pine sources                                          |
| `hooks/useVelaChart.ts`                                | Chart lifecycle, engine registration, studies, drawing persistence and scale interaction    |
| `hooks/useMarketData.ts`                               | Shared subscription orchestration and alert pipeline                                        |
| `components/`                                          | Application shell, BYOK wizard, watchlists, search, alerts, settings and Pine editor        |
| `lib/workspace.ts`                                     | Workspace backup validation before writing persistent state                                 |
| `lib/ta/`, `lib/patterns/`, `lib/screener/`            | Pure indicator, pattern and screener logic shared by the browser, workers and server        |
| `lib/trading/`, `lib/portfolio.ts`                     | Paper broker (orders, brackets, path-walking fills) and portfolio maths                     |
| `lib/server/`, `instrumentation-node.ts`               | Official public API clients (Binance, Hyperliquid, Deribit, FRED, ECB, SEC EDGAR, Twelve Data, Alpaca), accounts, Challenge engine, alerts, push &amp; sync |
| `app/api/`                                             | Market, Twelve Data, Alpaca, Options Chain, FX, Terminal Home, feeds, screener, alerts, push, sync, accounts, Challenge &amp; feedback |
| `lib/windowScope.ts`, `hooks/useWindowLink.ts`         | Pop-out windows, per-window storage, colour-group linking                                   |

## Verification

```powershell
pnpm typecheck
pnpm test
pnpm build
```

Verification commands above run the current suite; exact dated counts and browser evidence are recorded in `artifacts/verification.md`. Coverage includes technical indicators, chart transforms, compare formulas, patterns, alert rules and server evaluation, webhooks, push, sync, BYOK persistence &amp; routing, the script library, paper trading, DOM, portfolios, screeners, feeds, drawings, strategy analytics, multi-market strategy currencies/multipliers and window linking. The actual PineTS runtime is exercised for bundled scripts, library imports, order fills and strategy reports.

## License, upstream &amp; attribution

- **License:** This project is free software licensed under the **[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)**.
- **[Vela](https://github.com/luxalgo/vela)** — Apache-2.0, visible chart &amp; footer attribution retained. Full upstream notices in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
- **[Vela-PineTS](https://github.com/LuxAlgo/Vela-pinets)** and **[PineTS](https://github.com/LuxAlgo/PineTS)** — AGPL-3.0.
- **Official Public Data APIs:** Binance, Hyperliquid, Bybit, Kraken, Deribit Public, FRED, European Central Bank via Frankfurter (`api.frankfurter.dev`), U.S. Treasury, SEC EDGAR, Polymarket, Digitraffic Marine AIS (CC BY 4.0) &amp; Open-Meteo (CC BY 4.0).
- **BYOK Market Data Providers:** Alpaca Markets &amp; Twelve Data (via user-supplied API keys).

This application provides an independent open-source charting &amp; research workspace; it is not affiliated with TradingView and does not provide investment advice.
