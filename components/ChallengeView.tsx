"use client";
import { useEffect, useMemo, useState } from "react";
import {
  Trophy,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  KeyRound,
  ArrowRight,
  Search,
  Eye,
  EyeOff,
  LogOut,
  ShieldCheck,
  Flame,
  Users,
  Activity,
} from "lucide-react";
import { useChallengeStore } from "@/stores/useChallengeStore";
import { useChartStore } from "@/stores/useChartStore";
import { symbolLabel } from "@/lib/symbolId";
import {
  CHALLENGE_INITIAL_BALANCE,
  CHALLENGE_LEVERAGE,
  CHALLENGE_SUBREDDIT,
  isValidRedditUsername,
  normalizeRedditUsername,
} from "@/lib/challenge/types";

const fmtUsd = (value: number, digits = 0) =>
  Number.isFinite(value)
    ? `$${value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
    : "—";

const fmtSignedUsd = (value: number) =>
  Number.isFinite(value)
    ? `${value >= 0 ? "+" : "-"}$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
    : "—";

const fmtSignedPct = (value: number) =>
  Number.isFinite(value)
    ? `${value >= 0 ? "+" : ""}${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
    : "—";

const tone = (value: number) => (value > 0 ? "positive" : value < 0 ? "negative" : "");

const rankBadge = (rank: number) =>
  rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`;

export function ChallengeView({
  compact = false,
  onStartTrading,
  onJumpSymbol,
}: {
  compact?: boolean;
  onStartTrading?: () => void;
  onJumpSymbol?: (symbol: string) => void;
}) {
  const token = useChallengeStore((s) => s.token);
  const challengeMeta = useChallengeStore((s) => s.challenge);
  const me = useChallengeStore((s) => s.me);
  const leaderboard = useChallengeStore((s) => s.leaderboard);
  const summary = useChallengeStore((s) => s.summary);
  const loading = useChallengeStore((s) => s.loading);
  const submitting = useChallengeStore((s) => s.submitting);
  const error = useChallengeStore((s) => s.error);
  const tradingMode = useChallengeStore((s) => s.tradingMode);

  const [usernameInput, setUsernameInput] = useState("");
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreInput, setRestoreInput] = useState("");
  const [search, setSearch] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedVerify, setCopiedVerify] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [joinSuccess, setJoinSuccess] = useState<string | null>(null);

  useEffect(() => {
    const store = useChallengeStore.getState();
    store.hydrate();
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const oauthError = params.get("reddit_error");
      const oauthOk = params.get("reddit_verified");
      if (oauthError) {
        setLocalError(oauthError);
        params.delete("reddit_error");
      } else if (oauthOk === "1") {
        setJoinSuccess("Dein Reddit-Account wurde erfolgreich per OAuth verifiziert!");
        params.delete("reddit_verified");
      }
      if (oauthError || oauthOk) {
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
        try {
          window.history.replaceState(window.history.state, "", nextUrl);
        } catch {
          // ignore
        }
      }
    }
    void store.refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void useChallengeStore.getState().refresh({ silent: true });
      }
    }, 20_000);
    return () => window.clearInterval(timer);
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^\/?u\//, "");
    if (!q) return leaderboard;
    return leaderboard.filter((row) => row.redditUsername.toLowerCase().includes(q));
  }, [leaderboard, search]);

  const podium = useMemo(() => leaderboard.slice(0, 3), [leaderboard]);

  const handleJoin = async (event: React.FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    setJoinSuccess(null);
    const cleaned = normalizeRedditUsername(usernameInput);
    if (!isValidRedditUsername(cleaned)) {
      setLocalError("Reddit-Username muss 3–20 Zeichen lang sein (Buchstaben, Zahlen, _ oder -).");
      return;
    }
    const res = await useChallengeStore.getState().join(cleaned);
    if (!res.ok) {
      setLocalError(res.error ?? "Beitritt fehlgeschlagen.");
      return;
    }
    setUsernameInput("");
    setJoinSuccess(`Willkommen u/${cleaned}! Deine $100.000 sind startklar.`);
  };

  const handleRestore = async (event: React.FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    setJoinSuccess(null);
    if (restoreInput.trim().length < 16) {
      setLocalError("Bitte gib deinen vollständigen Zugangs-Code ein.");
      return;
    }
    const res = await useChallengeStore.getState().restore(restoreInput.trim());
    if (!res.ok) {
      setLocalError(res.error ?? "Zugangs-Code ungültig.");
      return;
    }
    setRestoreInput("");
    setRestoreOpen(false);
    setJoinSuccess("Challenge-Konto erfolgreich wiederhergestellt!");
  };

  const copyRecoveryCode = async () => {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2200);
    } catch {
      setShowToken(true);
    }
  };

  const copyVerifyCode = async () => {
    if (!me?.verificationCode) return;
    try {
      await navigator.clipboard.writeText(me.verificationCode);
      setCopiedVerify(true);
      window.setTimeout(() => setCopiedVerify(false), 2200);
    } catch {
      // ignore
    }
  };

  const handleBioVerify = async () => {
    setLocalError(null);
    setJoinSuccess(null);
    const res = await useChallengeStore.getState().verifyRedditBio();
    if (!res.ok) {
      setLocalError(res.error ?? "Verifizierung fehlgeschlagen.");
      return;
    }
    setJoinSuccess("Reddit-Account erfolgreich verifiziert! Du kannst den Code jetzt wieder aus deiner Bio entfernen.");
  };

  const copyShareLink = async () => {
    try {
      const url = `${window.location.origin}/challenge`;
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const openSymbol = (symbol: string) => {
    if (onJumpSymbol) {
      onJumpSymbol(symbol);
    } else if (compact) {
      useChartStore.getState().set({ symbol });
    } else {
      window.location.assign(`/?challenge=1`);
    }
  };

  const displayError = localError || error;

  return (
    <div className={`challenge-view ${compact ? "challenge-compact" : "challenge-full"}`}>
      <div className="challenge-top-bar">
        <div className="challenge-title-wrap">
          <span className="challenge-trophy-badge" aria-hidden="true">
            <Trophy size={compact ? 15 : 18} />
          </span>
          <div>
            <div className="challenge-heading-row">
              <h2>r/{CHALLENGE_SUBREDDIT} 100k Challenge</h2>
              <span className="challenge-rules-pill">
                ${(CHALLENGE_INITIAL_BALANCE / 1000).toFixed(0)}k Start · {CHALLENGE_LEVERAGE}× Hebel · Long &amp; Short
              </span>
            </div>
            {!compact ? (
              <p className="challenge-subtitle">
                Alle starten fair mit $100.000 virtuellem Kapital und echten Live-Kursen. Trades werden serverseitig geprüft – kein Reset, kein Faken.
              </p>
            ) : null}
          </div>
        </div>
        <div className="challenge-top-actions">
          <button
            type="button"
            className="button small"
            onClick={() => void useChallengeStore.getState().refresh()}
            disabled={loading}
            title="Leaderboard aktualisieren"
          >
            <RefreshCw size={13} className={loading ? "spin" : ""} />
            {compact ? "" : "Aktualisieren"}
          </button>
          <button type="button" className="button small" onClick={() => void copyShareLink()}>
            {copiedLink ? <Check size={13} /> : <Copy size={13} />}
            {copiedLink ? "Link kopiert" : "Link teilen"}
          </button>
          {compact ? (
            <a className="button small" href="/challenge" target="_blank" rel="noopener noreferrer">
              <ExternalLink size={13} />
              Vollbild
            </a>
          ) : null}
        </div>
      </div>

      {summary ? (
        <div className="challenge-stats-strip">
          <div className="challenge-stat-card">
            <span className="challenge-stat-label">
              <Users size={12} /> Teilnehmer
            </span>
            <strong className="mono">{summary.participantCount}</strong>
          </div>
          <div className="challenge-stat-card">
            <span className="challenge-stat-label">
              <Activity size={12} /> Trades gesamt
            </span>
            <strong className="mono">{summary.totalTrades}</strong>
          </div>
          <div className="challenge-stat-card">
            <span className="challenge-stat-label">
              <Flame size={12} /> Affen-Gesamt-P&amp;L
            </span>
            <strong className={`mono ${tone(summary.combinedPnl)}`}>
              {fmtSignedUsd(summary.combinedPnl)}
            </strong>
          </div>
          <div className="challenge-stat-card">
            <span className="challenge-stat-label">
              <Trophy size={12} /> Aktuell #1
            </span>
            <strong className="mono">
              {summary.leader
                ? `u/${summary.leader.redditUsername} (${fmtSignedPct(summary.leader.returnPct)})`
                : "Noch niemand"}
            </strong>
          </div>
        </div>
      ) : null}

      {me ? (
        <div className="challenge-me-card">
          <div className="challenge-me-main">
            <div className="challenge-me-identity">
              <span className="challenge-rank-pill">{rankBadge(me.rank)}</span>
              <div>
                <div className="challenge-me-name">
                  <strong>u/{me.redditUsername}</strong>
                  {me.redditVerified ? (
                    <span className="challenge-verified-chip" title="Echter Reddit-Account verifiziert">
                      <ShieldCheck size={12} /> Verifiziert
                    </span>
                  ) : (
                    <span className="challenge-unverified-chip" title="Noch nicht als Reddit-Besitzer bestätigt">
                      Unverifiziert
                    </span>
                  )}
                  {me.accountBound ? (
                    <span className="challenge-sync-chip" title="Automatisch über dein AffenTerminal-Konto auf Handy & PC synchronisiert">
                      Konto-Sync aktiv
                    </span>
                  ) : null}
                </div>
                <div className="challenge-me-metrics mono">
                  <span>Equity: <strong>{fmtUsd(me.equity, 2)}</strong></span>
                  <span className={tone(me.returnPct)}>
                    <strong>{fmtSignedPct(me.returnPct)}</strong>
                  </span>
                  <span>Offene Pos.: {me.account.positions.length}</span>
                  <span>Trades: {me.account.fills.length}</span>
                </div>
              </div>
            </div>
            <div className="challenge-me-actions">
              {compact ? (
                <button
                  type="button"
                  className="button primary small"
                  onClick={() => {
                    useChallengeStore.getState().setTradingMode("challenge");
                    onStartTrading?.();
                  }}
                >
                  {tradingMode === "challenge" ? "Challenge-Modus aktiv ✓" : "Im Challenge-Modus traden"}
                </button>
              ) : (
                <a className="button primary" href="/?challenge=1">
                  Jetzt im Chart traden
                  <ArrowRight size={15} />
                </a>
              )}
              <button
                type="button"
                className="button small"
                onClick={() => void copyRecoveryCode()}
                title="Zugangs-Code kopieren, um auf einem anderen Gerät weiterzutraden"
              >
                {copiedCode ? <Check size={13} /> : <KeyRound size={13} />}
                {copiedCode ? "Code kopiert!" : "Zugangs-Code kopieren"}
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={showToken ? "Zugangs-Code verbergen" : "Zugangs-Code anzeigen"}
                title={showToken ? "Zugangs-Code verbergen" : "Zugangs-Code anzeigen"}
                onClick={() => setShowToken((v) => !v)}
              >
                {showToken ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="Von diesem Gerät abmelden"
                title="Von diesem Gerät abmelden (Konto bleibt mit Zugangs-Code erhalten)"
                onClick={() => {
                  if (
                    window.confirm(
                      "Challenge-Sitzung auf diesem Gerät trennen? Stelle sicher, dass du deinen Zugangs-Code gespeichert hast, falls du später weitertraden willst.",
                    )
                  ) {
                    useChallengeStore.getState().leaveLocal();
                    setJoinSuccess(null);
                  }
                }}
              >
                <LogOut size={14} />
              </button>
            </div>
          </div>
          {!me.redditVerified ? (
            <div className="challenge-verify-box">
              <div className="challenge-verify-copy">
                <strong>Reddit-Besitz bestätigen (Schutz vor Fake-Accounts)</strong>
                {challengeMeta?.redditOAuthEnabled ? (
                  <span>Verbinde deinen echten Reddit-Account mit einem Klick, um das grüne Verifiziert-Abzeichen zu erhalten.</span>
                ) : (
                  <span>
                    Füge kurz den Code <code className="mono">{me.verificationCode}</code> in deine{" "}
                    <a href="https://www.reddit.com/settings/profile" target="_blank" rel="noopener noreferrer">
                      Reddit-Profilbeschreibung
                    </a>{" "}
                    ein und klicke auf „Jetzt prüfen“ (danach kannst du ihn wieder entfernen).
                  </span>
                )}
              </div>
              <div className="challenge-verify-actions">
                {challengeMeta?.redditOAuthEnabled ? (
                  <a
                    className="button small primary"
                    href={`/api/challenge/reddit/start?next=${encodeURIComponent(compact ? "/?challenge=1" : "/challenge")}`}
                  >
                    <ShieldCheck size={13} />
                    Mit Reddit verifizieren
                  </a>
                ) : (
                  <>
                    <button type="button" className="button small" onClick={() => void copyVerifyCode()}>
                      {copiedVerify ? <Check size={12} /> : <Copy size={12} />}
                      {copiedVerify ? "Code kopiert" : `${me.verificationCode ?? ""} kopieren`}
                    </button>
                    <button
                      type="button"
                      className="button small primary"
                      disabled={submitting}
                      onClick={() => void handleBioVerify()}
                    >
                      <ShieldCheck size={13} />
                      {submitting ? "Prüfe…" : "Jetzt prüfen"}
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : null}
          {showToken && token ? (
            <div className="challenge-token-box">
              <span>Dein persönlicher Zugangs-Code (nicht teilen):</span>
              <code className="mono">{token}</code>
            </div>
          ) : null}
          {displayError ? <p className="error-message challenge-error">{displayError}</p> : null}
          {joinSuccess ? <p className="challenge-success-note">{joinSuccess}</p> : null}
        </div>
      ) : (
        <div className="challenge-join-card">
          <form className="challenge-join-form" onSubmit={(e) => void handleJoin(e)}>
            <div className="challenge-join-copy">
              <strong>Jetzt mit deinem Reddit-Usernamen einsteigen</strong>
              <span>
                Du startest sofort mit <strong>$100.000</strong> (5× Hebel, alle Aktien, ETFs &amp; Krypto) und erscheinst direkt im Leaderboard.
              </span>
            </div>
            {challengeMeta?.redditOAuthEnabled ? (
              <div className="challenge-oauth-row">
                <a
                  className="button primary"
                  href={`/api/challenge/reddit/start?next=${encodeURIComponent(compact ? "/?challenge=1" : "/challenge")}`}
                >
                  <ShieldCheck size={15} />
                  Mit Reddit verifizieren &amp; starten (Empfohlen)
                </a>
              </div>
            ) : null}
            <div className="challenge-join-controls">
              <div className="challenge-username-field">
                <span className="challenge-u-prefix" aria-hidden="true">u/</span>
                <input
                  type="text"
                  aria-label="Reddit Username"
                  placeholder="dein_reddit_name"
                  maxLength={24}
                  autoComplete="off"
                  spellCheck={false}
                  value={usernameInput}
                  onChange={(e) => {
                    setUsernameInput(e.target.value);
                    setLocalError(null);
                  }}
                />
              </div>
              <button
                type="submit"
                className="button primary"
                disabled={submitting || !usernameInput.trim()}
              >
                {submitting ? "Starte Konto…" : "Mit $100k starten"}
              </button>
              <button
                type="button"
                className="link-button challenge-restore-toggle"
                onClick={() => {
                  setRestoreOpen((v) => !v);
                  setLocalError(null);
                }}
              >
                <KeyRound size={12} />
                {restoreOpen ? "Schließen" : "Schon dabei? Code eingeben"}
              </button>
            </div>
          </form>

          {restoreOpen ? (
            <form className="challenge-restore-form" onSubmit={(e) => void handleRestore(e)}>
              <input
                type="text"
                aria-label="Challenge Zugangs-Code"
                placeholder="Deinen gespeicherten Zugangs-Code einfügen…"
                value={restoreInput}
                onChange={(e) => {
                  setRestoreInput(e.target.value);
                  setLocalError(null);
                }}
              />
              <button type="submit" className="button small" disabled={submitting}>
                Wiederherstellen
              </button>
            </form>
          ) : null}

          {displayError ? <p className="error-message challenge-error">{displayError}</p> : null}
        </div>
      )}

      {!compact && podium.length > 0 ? (
        <div className="challenge-podium" aria-label="Top 3 Trader">
          {podium.map((entry) => (
            <div
              key={entry.redditUsername}
              className={`challenge-podium-card rank-${entry.rank} ${me?.redditUsername === entry.redditUsername ? "is-me" : ""}`}
            >
              <div className="challenge-podium-top">
                <span className="challenge-podium-medal">{rankBadge(entry.rank)}</span>
                <a
                  href={`https://www.reddit.com/user/${encodeURIComponent(entry.redditUsername)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="challenge-reddit-link"
                >
                  u/{entry.redditUsername}
                </a>
              </div>
              <div className={`challenge-podium-return mono ${tone(entry.returnPct)}`}>
                {fmtSignedPct(entry.returnPct)}
              </div>
              <div className="challenge-podium-meta mono">
                <span>{fmtUsd(entry.equity, 0)}</span>
                <span>{entry.tradesCount} Trades</span>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="challenge-board-wrap">
        <div className="challenge-board-header">
          <h3>Live-Leaderboard</h3>
          <div className="challenge-search-box">
            <Search size={13} aria-hidden="true" />
            <input
              type="search"
              aria-label="Reddit-Username suchen"
              placeholder="u/Username filtern…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="empty-table challenge-empty">
            {leaderboard.length === 0
              ? "Noch keine Affen im Leaderboard – trag oben deinen Reddit-Usernamen ein und schnapp dir Platz #1!"
              : "Kein Teilnehmer für diesen Filter gefunden."}
          </div>
        ) : (
          <div className="challenge-table-scroll">
            <table className="data-table challenge-table">
              <thead>
                <tr>
                  <th>Rang</th>
                  <th>Reddit</th>
                  <th>Equity</th>
                  <th>Rendite</th>
                  <th>Realisiert</th>
                  <th>Offen</th>
                  <th>Trades</th>
                  <th>Win-Rate</th>
                  <th>Top-Asset</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const isMe = me?.redditUsername === row.redditUsername;
                  return (
                    <tr key={row.redditUsername} className={isMe ? "challenge-row-me" : ""}>
                      <td className="mono challenge-rank-cell">{rankBadge(row.rank)}</td>
                      <td>
                        <a
                          href={`https://www.reddit.com/user/${encodeURIComponent(row.redditUsername)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="challenge-reddit-link"
                        >
                          u/{row.redditUsername}
                        </a>
                        {row.redditVerified ? (
                          <span className="challenge-verified-dot" title="Reddit-Account verifiziert" aria-label="Verifiziert">
                            ✓
                          </span>
                        ) : null}
                        {isMe ? <span className="challenge-you-tag">Du</span> : null}
                      </td>
                      <td className="mono">{fmtUsd(row.equity, 2)}</td>
                      <td className={`mono ${tone(row.returnPct)}`}>
                        <strong>{fmtSignedPct(row.returnPct)}</strong>
                      </td>
                      <td className={`mono ${tone(row.realizedPnl)}`}>
                        {fmtSignedUsd(row.realizedPnl)}
                      </td>
                      <td className={`mono ${tone(row.unrealizedPnl)}`}>
                        {row.openPositions > 0
                          ? `${fmtSignedUsd(row.unrealizedPnl)} (${row.openPositions})`
                          : "—"}
                      </td>
                      <td className="mono">{row.tradesCount}</td>
                      <td className="mono">
                        {row.winRate === null ? "—" : `${row.winRate.toFixed(0)}%`}
                      </td>
                      <td>
                        {row.topSymbol ? (
                          <button
                            type="button"
                            className="link-button mono"
                            onClick={() => openSymbol(row.topSymbol!)}
                          >
                            {symbolLabel(row.topSymbol)}
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!compact ? (
        <div className="challenge-rules-box">
          <h4>
            <ShieldCheck size={15} /> Challenge-Regeln &amp; Fair Play
          </h4>
          <ul>
            <li>
              <strong>$100.000 Startkapital</strong> für jeden Teilnehmer – handelbar auf allen Aktien (US &amp; DE), ETFs, Krypto &amp; Perps in AffenTerminal.
            </li>
            <li>
              <strong>5× Hebel &amp; Shorting erlaubt</strong> bei realistischen 0,1 % Ordergebühr und 1 bp Slippage.
            </li>
            <li>
              <strong>Serverseitig geprüft</strong>: Jede Order wird direkt am Server zum aktuellen Live-Marktkurs gebucht. Kein DevTools-Faken, kein Account-Reset.
            </li>
            <li>
              <strong>Gerätewechsel</strong>: Kopiere nach dem Start deinen persönlichen Zugangs-Code, um jederzeit auf Handy &amp; PC am selben Challenge-Konto weiterzutraden.
            </li>
          </ul>
        </div>
      ) : null}
    </div>
  );
}
