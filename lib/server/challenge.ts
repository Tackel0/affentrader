import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { JsonStore, dataDir } from "@/lib/server/storage";
import { resolveChallengePrices } from "@/lib/server/challengePrices";
import { isSymbolId } from "@/lib/symbolId";
import {
  accountStats,
  cancelAll,
  cancelOrder,
  closePosition,
  createAccount,
  markToMarket,
  placeOrder,
  processPrice,
  reversePosition,
  type Account,
  type NewOrder,
  type Order,
  type Prices,
} from "@/lib/trading/broker";
import {
  CHALLENGE_FEE_RATE,
  CHALLENGE_ID,
  CHALLENGE_INITIAL_BALANCE,
  CHALLENGE_LEVERAGE,
  CHALLENGE_SLIPPAGE_BPS,
  CHALLENGE_SUBREDDIT,
  CHALLENGE_TITLE,
  isValidRedditUsername,
  normalizeRedditUsername,
  type ChallengeJoinResponse,
  type ChallengeLeaderboardRow,
  type ChallengeMeState,
  type ChallengeMeta,
  type ChallengeOrderAction,
  type ChallengeOrderResponse,
  type ChallengeSnapshot,
  type ChallengeSummary,
} from "@/lib/challenge/types";

export interface ChallengeParticipantRecord {
  id: string;
  redditUsername: string;
  usernameLower: string;
  tokenHash: string;
  accountId?: string;
  redditVerified?: boolean;
  verifiedMethod?: "oauth" | "bio";
  verificationCode?: string;
  joinedAt: string;
  lastTradeAt: string | null;
  account: Account;
}

export interface ChallengeDatabase {
  version: 1;
  challengeId: string;
  createdAt: string;
  participants: ChallengeParticipantRecord[];
}

export class ChallengeError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "ChallengeError";
  }
}

export type ChallengePriceResolver = (
  symbols: readonly string[],
  options?: { ttlMs?: number },
) => Promise<Prices>;

const MAX_PARTICIPANTS = 2_500;
const JOIN_RATE_WINDOW_MS = 60 * 60_000;
const JOIN_RATE_MAX_PER_IP = 5;

export function redditOAuthSettings(env: NodeJS.ProcessEnv = process.env) {
  const clientId = env.AFFENTRADER_REDDIT_CLIENT_ID?.trim();
  const clientSecret = env.AFFENTRADER_REDDIT_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const configuredRedirect = env.AFFENTRADER_REDDIT_REDIRECT_URI?.trim();
  if (configuredRedirect) {
    try {
      const redirect = new URL(configuredRedirect);
      if (
        (redirect.protocol !== "https:" &&
          !(redirect.protocol === "http:" && ["localhost", "127.0.0.1"].includes(redirect.hostname))) ||
        redirect.pathname !== "/api/challenge/reddit/callback" ||
        redirect.username ||
        redirect.password ||
        redirect.search ||
        redirect.hash
      ) {
        return null;
      }
      return { clientId, clientSecret, redirect };
    } catch {
      return null;
    }
  }
  return { clientId, clientSecret, redirect: null };
}

function challengeMeta(): ChallengeMeta {
  return {
    id: CHALLENGE_ID,
    title: CHALLENGE_TITLE,
    subreddit: CHALLENGE_SUBREDDIT,
    initialBalance: CHALLENGE_INITIAL_BALANCE,
    leverage: CHALLENGE_LEVERAGE,
    feeRate: CHALLENGE_FEE_RATE,
    slippageBps: CHALLENGE_SLIPPAGE_BPS,
    redditOAuthEnabled: Boolean(redditOAuthSettings()),
  };
}

function makeVerificationCode(id: string): string {
  return `TL-${createHash("sha256").update(`wsb-bio-v1:${id}`).digest("hex").slice(0, 6).toUpperCase()}`;
}

function hashToken(raw: string): string {
  return createHash("sha256").update(`wsb-challenge:v1:${raw.trim()}`).digest("hex");
}

function safeHashEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

function createChallengeAccount(): Account {
  return createAccount({
    initialBalance: CHALLENGE_INITIAL_BALANCE,
    cash: CHALLENGE_INITIAL_BALANCE,
    leverage: CHALLENGE_LEVERAGE,
    feeRate: CHALLENGE_FEE_RATE,
    slippageBps: CHALLENGE_SLIPPAGE_BPS,
  });
}

function symbolsForAccount(account: Account): string[] {
  const set = new Set<string>();
  for (const pos of account.positions) set.add(pos.symbol);
  for (const ord of account.orders) {
    if (ord.status === "working") set.add(ord.symbol);
  }
  return [...set];
}

function fallbackMarksForAccount(account: Account, livePrices: Prices): Prices {
  const out: Prices = { ...livePrices };
  for (const pos of account.positions) {
    if (!(pos.symbol in out) && Number.isFinite(pos.avgPrice) && pos.avgPrice > 0) {
      out[pos.symbol] = pos.avgPrice;
    }
  }
  return out;
}

function topSymbolForAccount(account: Account, marks: Prices): string | null {
  if (account.positions.length > 0) {
    let best = account.positions[0]!;
    let bestNotional = Math.abs(best.quantity) * (marks[best.symbol] ?? best.avgPrice);
    for (const pos of account.positions.slice(1)) {
      const notional = Math.abs(pos.quantity) * (marks[pos.symbol] ?? pos.avgPrice);
      if (notional > bestNotional) {
        best = pos;
        bestNotional = notional;
      }
    }
    return best.symbol;
  }
  const latestFill = account.fills[0];
  return latestFill ? latestFill.symbol : null;
}

function evaluateWorkingOrders(account: Account, livePrices: Prices, now: number): {
  account: Account;
  changed: boolean;
} {
  let next = account;
  let changed = false;
  const workingSymbols = new Set<string>();
  for (const o of next.orders) {
    if (o.status === "working") workingSymbols.add(o.symbol);
  }
  for (const sym of workingSymbols) {
    const price = livePrices[sym];
    if (!Number.isFinite(price) || price <= 0) continue;
    const processed = processPrice(next, sym, price, now, false, false, undefined, "market");
    if (processed.fills.length > 0) {
      next = processed.account;
      changed = true;
    }
  }
  if (changed) {
    next = markToMarket(next, fallbackMarksForAccount(next, livePrices), now);
  }
  return { account: next, changed };
}

function buildLeaderboard(
  participants: readonly ChallengeParticipantRecord[],
  livePrices: Prices,
): { leaderboard: ChallengeLeaderboardRow[]; summary: ChallengeSummary } {
  const rows: Omit<ChallengeLeaderboardRow, "rank">[] = [];
  let totalTrades = 0;
  let activeTraders = 0;
  let combinedPnl = 0;

  for (const participant of participants) {
    const marks = fallbackMarksForAccount(participant.account, livePrices);
    const stats = accountStats(participant.account, marks);
    const tradesCount = participant.account.fills.length;
    if (tradesCount > 0 || participant.account.positions.length > 0) {
      activeTraders += 1;
    }
    totalTrades += tradesCount;
    combinedPnl += stats.equity - participant.account.initialBalance;

    rows.push({
      redditUsername: participant.redditUsername,
      redditVerified: Boolean(participant.redditVerified),
      equity: Number(stats.equity.toFixed(2)),
      returnPct: Number(stats.returnPercent.toFixed(2)),
      realizedPnl: Number(stats.realized.toFixed(2)),
      unrealizedPnl: Number(stats.unrealized.toFixed(2)),
      cash: Number(stats.cash.toFixed(2)),
      openPositions: participant.account.positions.length,
      tradesCount,
      winRate: stats.winRate === null ? null : Number(stats.winRate.toFixed(1)),
      maxDrawdown: Number(stats.maxDrawdown.toFixed(2)),
      topSymbol: topSymbolForAccount(participant.account, marks),
      joinedAt: participant.joinedAt,
      lastTradeAt: participant.lastTradeAt,
    });
  }

  rows.sort((a, b) => {
    if (b.returnPct !== a.returnPct) return b.returnPct - a.returnPct;
    const aActive = a.tradesCount > 0 || a.openPositions > 0 ? 1 : 0;
    const bActive = b.tradesCount > 0 || b.openPositions > 0 ? 1 : 0;
    if (bActive !== aActive) return bActive - aActive;
    if (b.equity !== a.equity) return b.equity - a.equity;
    return a.joinedAt.localeCompare(b.joinedAt);
  });

  const leaderboard: ChallengeLeaderboardRow[] = rows.map((row, index) => ({
    ...row,
    rank: index + 1,
  }));

  const top = leaderboard[0] ?? null;
  const summary: ChallengeSummary = {
    participantCount: leaderboard.length,
    activeTraders,
    totalTrades,
    combinedPnl: Number(combinedPnl.toFixed(2)),
    leader: top
      ? {
          redditUsername: top.redditUsername,
          returnPct: top.returnPct,
          equity: top.equity,
        }
      : null,
    updatedAt: new Date().toISOString(),
  };

  return { leaderboard, summary };
}

function buildMeState(
  participant: ChallengeParticipantRecord,
  leaderboard: readonly ChallengeLeaderboardRow[],
  livePrices: Prices,
): ChallengeMeState {
  const marks = fallbackMarksForAccount(participant.account, livePrices);
  const stats = accountStats(participant.account, marks);
  const rank =
    leaderboard.find((row) => row.redditUsername === participant.redditUsername)?.rank ??
    leaderboard.length;
  return {
    redditUsername: participant.redditUsername,
    redditVerified: Boolean(participant.redditVerified),
    ...(participant.verifiedMethod ? { verifiedMethod: participant.verifiedMethod } : {}),
    ...(!participant.redditVerified
      ? { verificationCode: participant.verificationCode ?? makeVerificationCode(participant.id) }
      : {}),
    accountBound: Boolean(participant.accountId),
    joinedAt: participant.joinedAt,
    rank,
    equity: Number(stats.equity.toFixed(2)),
    returnPct: Number(stats.returnPercent.toFixed(2)),
    account: participant.account,
    marks,
  };
}

function sanitizeNewOrder(raw: unknown): NewOrder {
  if (!raw || typeof raw !== "object") {
    throw new ChallengeError("Ungültige Order-Daten.");
  }
  const obj = raw as Record<string, unknown>;
  const symbol = typeof obj.symbol === "string" ? obj.symbol.trim() : "";
  if (!isSymbolId(symbol)) {
    throw new ChallengeError("Ungültiges Handelssymbol.");
  }
  const side = obj.side === "buy" || obj.side === "sell" ? obj.side : null;
  if (!side) throw new ChallengeError("Order-Richtung muss Buy oder Sell sein.");
  const type =
    obj.type === "market" ||
    obj.type === "limit" ||
    obj.type === "stop" ||
    obj.type === "stop_limit"
      ? obj.type
      : null;
  if (!type) throw new ChallengeError("Ungültiger Order-Typ.");
  const quantity = Number(obj.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new ChallengeError("Menge muss größer als 0 sein.");
  }
  const optionalPositive = (v: unknown, label: string): number | undefined => {
    if (v === undefined || v === null || v === "") return undefined;
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) {
      throw new ChallengeError(`${label} muss größer als 0 sein.`);
    }
    return n;
  };
  return {
    symbol,
    side,
    type,
    quantity,
    price: optionalPositive(obj.price, "Limit-Preis"),
    stopPrice: optionalPositive(obj.stopPrice, "Stop-Preis"),
    takeProfit: optionalPositive(obj.takeProfit, "Take Profit"),
    stopLoss: optionalPositive(obj.stopLoss, "Stop Loss"),
    reduceOnly: Boolean(obj.reduceOnly),
  };
}

export class ChallengeService {
  private readonly store: JsonStore<ChallengeDatabase>;
  private readonly priceResolver: ChallengePriceResolver;
  private readonly joinIpHits = new Map<string, number[]>();

  constructor(options: { dir?: () => string; priceResolver?: ChallengePriceResolver } = {}) {
    this.store = new JsonStore<ChallengeDatabase>(
      "wsb-challenge",
      () => ({
        version: 1,
        challengeId: CHALLENGE_ID,
        createdAt: new Date().toISOString(),
        participants: [],
      }),
      options.dir ?? dataDir,
    );
    this.priceResolver = options.priceResolver ?? resolveChallengePrices;
  }

  private checkJoinRateLimit(ip: string, now = Date.now()) {
    const key = ip || "unknown";
    const fresh = (this.joinIpHits.get(key) ?? []).filter((t) => now - t < JOIN_RATE_WINDOW_MS);
    if (fresh.length >= JOIN_RATE_MAX_PER_IP) {
      this.joinIpHits.set(key, fresh);
      throw new ChallengeError(
        "Zu viele neue Challenge-Anmeldungen von dieser IP. Bitte später erneut versuchen.",
        429,
      );
    }
    fresh.push(now);
    this.joinIpHits.set(key, fresh);
  }

  private findByToken(
    participants: readonly ChallengeParticipantRecord[],
    rawToken: string | null | undefined,
  ): ChallengeParticipantRecord | null {
    if (!rawToken || rawToken.trim().length < 16) return null;
    const hashed = hashToken(rawToken);
    for (const p of participants) {
      if (safeHashEqual(p.tokenHash, hashed)) return p;
    }
    return null;
  }

  private findParticipant(
    participants: readonly ChallengeParticipantRecord[],
    rawToken: string | null | undefined,
    accountId?: string | null,
  ): ChallengeParticipantRecord | null {
    const byToken = this.findByToken(participants, rawToken);
    if (byToken) return byToken;
    if (accountId && accountId.trim().length > 0) {
      return participants.find((p) => p.accountId === accountId) ?? null;
    }
    return null;
  }

  async getSnapshot(rawToken?: string | null, accountId?: string | null): Promise<ChallengeSnapshot> {
    let db = await this.store.read();
    const symbols = new Set<string>();
    for (const p of db.participants) {
      for (const s of symbolsForAccount(p.account)) symbols.add(s);
    }
    const livePrices =
      symbols.size > 0 ? await this.priceResolver([...symbols], { ttlMs: 12_000 }) : {};

    // Trigger any resting limit / stop / TP / SL orders that crossed live market prices
    // and bind an existing token-based participant to the signed-in account automatically.
    const now = Date.now();
    const hasWorking = db.participants.some((p) =>
      p.account.orders.some((o) => o.status === "working" && o.symbol in livePrices),
    );
    const matchedByToken = this.findByToken(db.participants, rawToken);
    const shouldBindAccount = Boolean(
      accountId &&
        matchedByToken &&
        !matchedByToken.accountId &&
        !db.participants.some((p) => p.accountId === accountId),
    );
    if (hasWorking || shouldBindAccount) {
      db = await this.store.update((draft) => {
        if (shouldBindAccount && accountId) {
          const target = this.findByToken(draft.participants, rawToken);
          if (target && !target.accountId && !draft.participants.some((p) => p.accountId === accountId)) {
            target.accountId = accountId;
          }
        }
        if (hasWorking) {
          for (const p of draft.participants) {
            const prevFills = p.account.fills.length;
            const evaluated = evaluateWorkingOrders(p.account, livePrices, now);
            if (evaluated.changed) {
              p.account = evaluated.account;
              if (p.account.fills.length > prevFills) {
                p.lastTradeAt = new Date(now).toISOString();
              }
            }
          }
        }
      });
    }

    const { leaderboard, summary } = buildLeaderboard(db.participants, livePrices);
    const meRecord = this.findParticipant(db.participants, rawToken, accountId);
    return {
      challenge: challengeMeta(),
      summary,
      leaderboard,
      me: meRecord ? buildMeState(meRecord, leaderboard, livePrices) : null,
    };
  }

  async joinOrRestore(input: {
    redditUsername?: string;
    token?: string;
    ip?: string;
    accountId?: string | null;
  }): Promise<ChallengeJoinResponse> {
    if (input.token && input.token.trim().length >= 16) {
      const cleanToken = input.token.trim();
      const snapshot = await this.getSnapshot(cleanToken, input.accountId);
      if (!snapshot.me) {
        throw new ChallengeError("Zugangs-Code wurde nicht gefunden. Bitte prüfen.", 404);
      }
      return {
        ...snapshot,
        token: cleanToken,
        restored: true,
      };
    }

    const cleanName = normalizeRedditUsername(input.redditUsername ?? "");
    if (!isValidRedditUsername(cleanName)) {
      throw new ChallengeError(
        "Bitte einen gültigen Reddit-Usernamen eingeben (3–20 Zeichen, nur Buchstaben, Zahlen, _ oder -).",
        400,
      );
    }
    const lower = cleanName.toLowerCase();
    const rawToken = randomBytes(24).toString("base64url");
    const tokenHash = hashToken(rawToken);
    const nowIso = new Date().toISOString();

    this.checkJoinRateLimit(input.ip ?? "unknown");

    await this.store.update((draft) => {
      if (draft.participants.length >= MAX_PARTICIPANTS) {
        throw new ChallengeError("Die maximale Teilnehmerzahl dieser Saison ist erreicht.", 409);
      }
      if (input.accountId) {
        const existingForAccount = draft.participants.find((p) => p.accountId === input.accountId);
        if (existingForAccount) {
          throw new ChallengeError(
            `Dein AffenTerminal-Konto nimmt bereits als u/${existingForAccount.redditUsername} teil.`,
            409,
          );
        }
      }
      if (draft.participants.some((p) => p.usernameLower === lower)) {
        throw new ChallengeError(
          `u/${cleanName} ist bereits in der Challenge registriert. Nutze deinen Zugangs-Code oder melde dich mit deinem verknüpften Konto an.`,
          409,
        );
      }
      const id = randomBytes(8).toString("hex");
      draft.participants.push({
        id,
        redditUsername: cleanName,
        usernameLower: lower,
        tokenHash,
        ...(input.accountId ? { accountId: input.accountId } : {}),
        redditVerified: false,
        verificationCode: makeVerificationCode(id),
        joinedAt: nowIso,
        lastTradeAt: null,
        account: createChallengeAccount(),
      });
    });

    const snapshot = await this.getSnapshot(rawToken, input.accountId);
    return {
      ...snapshot,
      token: rawToken,
      restored: false,
    };
  }

  /**
   * Cryptographically verified Reddit OAuth join/reclaim.
   * Prevents squatting: if an unverified user claimed the same Reddit username earlier,
   * the verified Reddit owner reclaims u/<name> cleanly.
   */
  async joinOrVerifyViaRedditOAuth(input: {
    redditUsername: string;
    accountId?: string | null;
  }): Promise<ChallengeJoinResponse> {
    const cleanName = normalizeRedditUsername(input.redditUsername);
    if (!isValidRedditUsername(cleanName)) {
      throw new ChallengeError("Reddit hat keinen gültigen Benutzernamen geliefert.", 400);
    }
    const lower = cleanName.toLowerCase();
    const rawToken = randomBytes(24).toString("base64url");
    const tokenHash = hashToken(rawToken);
    const nowIso = new Date().toISOString();
    let restored = false;

    await this.store.update((draft) => {
      const existingByName = draft.participants.find((p) => p.usernameLower === lower);
      const existingByAccount = input.accountId
        ? draft.participants.find((p) => p.accountId === input.accountId)
        : undefined;

      if (existingByName) {
        const ownedBySameUser =
          Boolean(existingByName.redditVerified) ||
          (Boolean(input.accountId) && existingByName.accountId === input.accountId);
        if (ownedBySameUser) {
          existingByName.redditUsername = cleanName;
          existingByName.redditVerified = true;
          existingByName.verifiedMethod = "oauth";
          existingByName.tokenHash = tokenHash;
          if (input.accountId && !existingByName.accountId && !existingByAccount) {
            existingByName.accountId = input.accountId;
          }
          restored = true;
          return;
        }
        // Unverified squatter: reclaim u/<name> for the real Reddit owner.
        const hasActivity = existingByName.account.fills.length > 0 || existingByName.account.positions.length > 0;
        if (hasActivity) {
          const fallbackName = `${existingByName.redditUsername.slice(0, 12)}_${existingByName.id.slice(0, 4)}`;
          existingByName.redditUsername = fallbackName;
          existingByName.usernameLower = fallbackName.toLowerCase();
        } else {
          draft.participants = draft.participants.filter((p) => p.id !== existingByName.id);
        }
      }

      // If this signed-in account already had an unverified entry, upgrade it to the verified Reddit name.
      if (existingByAccount && !existingByAccount.redditVerified) {
        existingByAccount.redditUsername = cleanName;
        existingByAccount.usernameLower = lower;
        existingByAccount.redditVerified = true;
        existingByAccount.verifiedMethod = "oauth";
        existingByAccount.tokenHash = tokenHash;
        restored = true;
        return;
      }

      if (draft.participants.length >= MAX_PARTICIPANTS) {
        throw new ChallengeError("Die maximale Teilnehmerzahl dieser Saison ist erreicht.", 409);
      }
      const id = randomBytes(8).toString("hex");
      draft.participants.push({
        id,
        redditUsername: cleanName,
        usernameLower: lower,
        tokenHash,
        ...(input.accountId && !existingByAccount ? { accountId: input.accountId } : {}),
        redditVerified: true,
        verifiedMethod: "oauth",
        joinedAt: nowIso,
        lastTradeAt: null,
        account: createChallengeAccount(),
      });
    });

    const snapshot = await this.getSnapshot(rawToken, input.accountId);
    return {
      ...snapshot,
      token: rawToken,
      restored,
    };
  }

  /** Zero-API-key ownership check: verifies the participant's code in their public Reddit profile bio. */
  async verifyRedditBio(input: {
    rawToken?: string | null;
    accountId?: string | null;
    fetcher?: typeof fetch;
  }): Promise<ChallengeSnapshot> {
    const db = await this.store.read();
    const record = this.findParticipant(db.participants, input.rawToken, input.accountId);
    if (!record) {
      throw new ChallengeError("Challenge-Sitzung nicht gefunden.", 401);
    }
    if (record.redditVerified) {
      return this.getSnapshot(input.rawToken, input.accountId);
    }
    const code = (record.verificationCode ?? makeVerificationCode(record.id)).toUpperCase();
    const fetcher = input.fetcher ?? fetch;
    let res: Response;
    try {
      res = await fetcher(
        `https://www.reddit.com/user/${encodeURIComponent(record.redditUsername)}/about.json`,
        {
          headers: {
            "User-Agent": "AffenTerminal/1.0 (+https://tradinglook.de)",
            Accept: "application/json",
          },
          cache: "no-store",
          signal: AbortSignal.timeout(8_000),
        },
      );
    } catch {
      throw new ChallengeError("Reddit-Profil konnte gerade nicht abgerufen werden. Bitte kurz erneut versuchen.", 503);
    }
    if (res.status === 404) {
      throw new ChallengeError(`Der Reddit-Account u/${record.redditUsername} wurde auf Reddit nicht gefunden.`, 404);
    }
    if (!res.ok) {
      throw new ChallengeError("Reddit blockiert gerade die Profilabfrage. Nutze alternativ Reddit-OAuth oder versuche es später erneut.", 503);
    }
    const json = (await res.json().catch(() => null)) as {
      data?: {
        name?: string;
        subreddit?: { public_description?: string; title?: string };
      };
    } | null;
    const bio = `${json?.data?.subreddit?.public_description ?? ""}\n${json?.data?.subreddit?.title ?? ""}`.toUpperCase();
    if (!bio.includes(code)) {
      throw new ChallengeError(
        `Code ${code} wurde in der Profilbeschreibung von u/${record.redditUsername} noch nicht gefunden. Bitte speichern und 10 Sekunden warten.`,
        400,
      );
    }
    await this.store.update((draft) => {
      const target = draft.participants.find((p) => p.id === record.id);
      if (!target) return;
      target.redditVerified = true;
      target.verifiedMethod = "bio";
      if (json?.data?.name && json.data.name.toLowerCase() === target.usernameLower) {
        target.redditUsername = json.data.name;
      }
    });
    return this.getSnapshot(input.rawToken, input.accountId);
  }

  async executeOrderAction(
    rawToken: string | null | undefined,
    action: ChallengeOrderAction,
    accountId?: string | null,
  ): Promise<ChallengeOrderResponse> {
    const initialDb = await this.store.read();
    const current = this.findParticipant(initialDb.participants, rawToken, accountId);
    if (!current) {
      throw new ChallengeError(
        "Challenge-Sitzung ungültig. Bitte melde dich mit deinem Reddit-Usernamen oder Zugangs-Code an.",
        401,
      );
    }

    const targetSymbols = new Set<string>();
    for (const p of initialDb.participants) {
      for (const s of symbolsForAccount(p.account)) targetSymbols.add(s);
    }

    let requiredLiveSymbol: string | null = null;
    let parsedOrder: NewOrder | null = null;
    if (action.action === "place") {
      parsedOrder = sanitizeNewOrder(action.order);
      targetSymbols.add(parsedOrder.symbol);
      requiredLiveSymbol = parsedOrder.symbol;
    } else if (action.action === "close" || action.action === "reverse") {
      if (!isSymbolId(action.symbol)) {
        throw new ChallengeError("Ungültiges Handelssymbol.");
      }
      targetSymbols.add(action.symbol);
      requiredLiveSymbol = action.symbol;
    }

    const livePrices =
      targetSymbols.size > 0
        ? await this.priceResolver([...targetSymbols], { ttlMs: 3_000 })
        : {};

    if (
      requiredLiveSymbol &&
      (!Number.isFinite(livePrices[requiredLiveSymbol]) || livePrices[requiredLiveSymbol]! <= 0)
    ) {
      throw new ChallengeError(
        `Für ${requiredLiveSymbol} konnte gerade kein aktueller Live-Marktkurs abgerufen werden. Bitte kurz erneut versuchen.`,
        503,
      );
    }

    const now = Date.now();
    let ok = true;
    let message: string | undefined;
    let resultOrder: Order | undefined;
    let updatedParticipant: ChallengeParticipantRecord | null = null;

    const updatedDb = await this.store.update((draft) => {
      const record = this.findParticipant(draft.participants, rawToken, accountId);
      if (!record) {
        throw new ChallengeError("Challenge-Sitzung nicht mehr vorhanden.", 401);
      }

      // First evaluate any resting orders against latest live prices
      const pre = evaluateWorkingOrders(record.account, livePrices, now);
      let nextAccount = pre.account;
      const beforeFills = record.account.fills.length;
      const marks = fallbackMarksForAccount(nextAccount, livePrices);

      if (action.action === "place" && parsedOrder) {
        const placed = placeOrder(nextAccount, parsedOrder, marks, now, "market");
        nextAccount = markToMarket(placed.account, marks, now);
        resultOrder = placed.order;
        ok = placed.order.status !== "rejected";
        message = placed.order.reason;
      } else if (action.action === "close") {
        const qty =
          action.quantity === undefined
            ? undefined
            : Number.isFinite(Number(action.quantity)) && Number(action.quantity) > 0
              ? Number(action.quantity)
              : undefined;
        const closed = closePosition(nextAccount, action.symbol, marks, now, "market", undefined, qty);
        if (!closed) {
          ok = false;
          message = "Keine offene Position für dieses Symbol gefunden.";
        } else {
          nextAccount = markToMarket(closed.account, marks, now);
          resultOrder = closed.order;
          ok = closed.order.status !== "rejected";
          message = closed.order.reason;
        }
      } else if (action.action === "reverse") {
        const reversed = reversePosition(nextAccount, action.symbol, marks, now, "market");
        if (!reversed) {
          ok = false;
          message = "Keine offene Position zum Drehen gefunden.";
        } else {
          nextAccount = markToMarket(reversed.account, marks, now);
          resultOrder = reversed.order;
          ok = reversed.order.status !== "rejected";
          message = reversed.order.reason;
        }
      } else if (action.action === "cancel") {
        nextAccount = cancelOrder(nextAccount, String(action.orderId ?? ""));
      } else if (action.action === "cancelAll") {
        nextAccount = cancelAll(
          nextAccount,
          action.symbol && isSymbolId(action.symbol) ? action.symbol : undefined,
        );
      }

      record.account = nextAccount;
      if (nextAccount.fills.length > beforeFills) {
        record.lastTradeAt = new Date(now).toISOString();
      }
      updatedParticipant = record;
    });

    const { leaderboard, summary } = buildLeaderboard(updatedDb.participants, livePrices);
    const meRecord = updatedParticipant ?? this.findParticipant(updatedDb.participants, rawToken, accountId);
    if (!meRecord) {
      throw new ChallengeError("Teilnehmerkonto konnte nicht geladen werden.", 500);
    }

    return {
      ok,
      ...(message ? { message } : {}),
      ...(resultOrder ? { order: resultOrder } : {}),
      me: buildMeState(meRecord, leaderboard, livePrices),
      summary,
      leaderboard,
    };
  }
}

let singleton: ChallengeService | null = null;

export function getChallengeService(): ChallengeService {
  singleton ??= new ChallengeService();
  return singleton;
}
