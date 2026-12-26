import type { Account, NewOrder, Order, Prices } from "@/lib/trading/broker";

export const CHALLENGE_ID = "wsb-ger-s1";
export const CHALLENGE_TITLE = "r/wallstreetbetsGER 100k Challenge";
export const CHALLENGE_SUBREDDIT = "wallstreetbetsGER";
export const CHALLENGE_INITIAL_BALANCE = 100_000;
export const CHALLENGE_LEVERAGE = 5;
export const CHALLENGE_FEE_RATE = 0.001;
export const CHALLENGE_SLIPPAGE_BPS = 1;

export const REDDIT_USERNAME_RE = /^[A-Za-z0-9_-]{3,20}$/;

/** Strips optional leading `u/` or `/u/` and trims whitespace. */
export function normalizeRedditUsername(raw: string): string {
  return raw.trim().replace(/^\/?u\//i, "").trim();
}

export function isValidRedditUsername(raw: string): boolean {
  const clean = normalizeRedditUsername(raw);
  return REDDIT_USERNAME_RE.test(clean);
}

export interface ChallengeMeta {
  id: string;
  title: string;
  subreddit: string;
  initialBalance: number;
  leverage: number;
  feeRate: number;
  slippageBps: number;
  redditOAuthEnabled: boolean;
}

export interface ChallengeLeaderboardRow {
  rank: number;
  redditUsername: string;
  redditVerified?: boolean;
  equity: number;
  returnPct: number;
  realizedPnl: number;
  unrealizedPnl: number;
  cash: number;
  openPositions: number;
  tradesCount: number;
  winRate: number | null;
  maxDrawdown: number;
  topSymbol: string | null;
  joinedAt: string;
  lastTradeAt: string | null;
}

export interface ChallengeSummary {
  participantCount: number;
  activeTraders: number;
  totalTrades: number;
  combinedPnl: number;
  leader: { redditUsername: string; returnPct: number; equity: number } | null;
  updatedAt: string;
}

export interface ChallengeMeState {
  redditUsername: string;
  redditVerified: boolean;
  verifiedMethod?: "oauth" | "bio";
  verificationCode?: string;
  accountBound: boolean;
  joinedAt: string;
  rank: number;
  equity: number;
  returnPct: number;
  account: Account;
  marks: Prices;
}

export interface ChallengeSnapshot {
  challenge: ChallengeMeta;
  summary: ChallengeSummary;
  leaderboard: ChallengeLeaderboardRow[];
  me: ChallengeMeState | null;
}

export interface ChallengeJoinResponse extends ChallengeSnapshot {
  token: string;
  restored: boolean;
}

export type ChallengeOrderAction =
  | { action: "place"; order: NewOrder }
  | { action: "close"; symbol: string; quantity?: number }
  | { action: "reverse"; symbol: string }
  | { action: "cancel"; orderId: string }
  | { action: "cancelAll"; symbol?: string };

export interface ChallengeOrderResponse {
  ok: boolean;
  message?: string;
  order?: Order;
  me: ChallengeMeState;
  summary: ChallengeSummary;
  leaderboard: ChallengeLeaderboardRow[];
}
