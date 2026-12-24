import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ChallengeError, ChallengeService } from "@/lib/server/challenge";
import {
  CHALLENGE_INITIAL_BALANCE,
  CHALLENGE_LEVERAGE,
  isValidRedditUsername,
  normalizeRedditUsername,
} from "@/lib/challenge/types";
import { isValidSymbolRoutePath, resolveUrlSymbol } from "@/lib/market/symbolRoute";

describe("r/wallstreetbetsGER 100k Trading Challenge", () => {
  let tmpDir = "";
  let prices: Record<string, number> = {};
  let service: ChallengeService;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "wsb-challenge-test-"));
    prices = { "YF:NVDA": 100, BTCUSDT: 50_000, "YF:RHM.DE": 1_000 };
    service = new ChallengeService({
      dir: () => tmpDir,
      priceResolver: async (symbols) => {
        const out: Record<string, number> = {};
        for (const s of symbols) {
          if (s in prices) out[s] = prices[s]!;
        }
        return out;
      },
    });
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("validates and normalizes Reddit usernames and reserves /challenge route", () => {
    expect(normalizeRedditUsername("u/DeepFuckingAffe")).toBe("DeepFuckingAffe");
    expect(normalizeRedditUsername("/u/Hebel_Gott-99")).toBe("Hebel_Gott-99");
    expect(isValidRedditUsername("u/abc")).toBe(true);
    expect(isValidRedditUsername("u/ab")).toBe(false);
    expect(isValidRedditUsername("bad name!")).toBe(false);
    expect(resolveUrlSymbol("challenge")).toBeNull();
    expect(isValidSymbolRoutePath("/challenge")).toBe(false);
  });

  it("starts every participant at $100k with 5x leverage, enforces unique usernames, and restores by token", async () => {
    const joined = await service.joinOrRestore({ redditUsername: "u/HebelAffe", ip: "1.1.1.1" });
    expect(joined.restored).toBe(false);
    expect(joined.me?.redditUsername).toBe("HebelAffe");
    expect(joined.me?.account.initialBalance).toBe(CHALLENGE_INITIAL_BALANCE);
    expect(joined.me?.account.cash).toBe(CHALLENGE_INITIAL_BALANCE);
    expect(joined.me?.account.leverage).toBe(CHALLENGE_LEVERAGE);
    expect(joined.token.length).toBeGreaterThanOrEqual(24);

    // Case-insensitive duplicate blocked
    await expect(
      service.joinOrRestore({ redditUsername: "hebelaffe", ip: "1.1.1.2" }),
    ).rejects.toThrow(ChallengeError);

    // Restoring with valid token works
    const restored = await service.joinOrRestore({ token: joined.token });
    expect(restored.restored).toBe(true);
    expect(restored.me?.redditUsername).toBe("HebelAffe");

    // Invalid token rejected
    await expect(
      service.joinOrRestore({ token: "definitely-not-a-valid-token-12345" }),
    ).rejects.toThrow(ChallengeError);
  });

  it("executes server-verified 5x long/short trades and ranks the live leaderboard accurately", async () => {
    const bull = await service.joinOrRestore({ redditUsername: "NVDA_Bull", ip: "2.2.2.1" });
    const bear = await service.joinOrRestore({ redditUsername: "NVDA_Bear", ip: "2.2.2.2" });

    // Bull buys $300k notional of YF:NVDA (3x leverage, allowed up to 5x)
    const bullOrder = await service.executeOrderAction(bull.token, {
      action: "place",
      order: { symbol: "YF:NVDA", side: "buy", type: "market", quantity: 3_000, reduceOnly: false },
    });
    expect(bullOrder.ok).toBe(true);
    expect(bullOrder.me.account.positions).toHaveLength(1);
    expect(bullOrder.me.account.positions[0]?.quantity).toBe(3_000);

    // Bear shorts $200k notional of YF:NVDA (2x short)
    const bearOrder = await service.executeOrderAction(bear.token, {
      action: "place",
      order: { symbol: "YF:NVDA", side: "sell", type: "market", quantity: 2_000, reduceOnly: false },
    });
    expect(bearOrder.ok).toBe(true);
    expect(bearOrder.me.account.positions[0]?.quantity).toBe(-2_000);

    // Live price jumps from $100 -> $120 (+20% move => Bull ~+60% equity, Bear ~-40% equity)
    prices["YF:NVDA"] = 120;
    const snap = await service.getSnapshot(bull.token);
    expect(snap.leaderboard).toHaveLength(2);
    expect(snap.leaderboard[0]?.redditUsername).toBe("NVDA_Bull");
    expect(snap.leaderboard[0]?.rank).toBe(1);
    expect(snap.leaderboard[0]?.equity).toBeGreaterThan(155_000);
    expect(snap.leaderboard[0]?.returnPct).toBeGreaterThan(55);

    expect(snap.leaderboard[1]?.redditUsername).toBe("NVDA_Bear");
    expect(snap.leaderboard[1]?.rank).toBe(2);
    expect(snap.leaderboard[1]?.equity).toBeLessThan(65_000);
    expect(snap.leaderboard[1]?.returnPct).toBeLessThan(-35);

    // Close bull's winning position and verify realized profit persists
    const closed = await service.executeOrderAction(bull.token, {
      action: "close",
      symbol: "YF:NVDA",
    });
    expect(closed.ok).toBe(true);
    expect(closed.me.account.positions).toHaveLength(0);
    expect(closed.me.equity).toBeGreaterThan(155_000);
  });

  it("rejects unauthorized orders and orders exceeding 5x buying power", async () => {
    await expect(
      service.executeOrderAction("invalid-token-1234567890", {
        action: "place",
        order: { symbol: "YF:NVDA", side: "buy", type: "market", quantity: 10, reduceOnly: false },
      }),
    ).rejects.toThrow(ChallengeError);

    const ape = await service.joinOrRestore({ redditUsername: "MaxHebel", ip: "3.3.3.3" });
    // Trying to buy $600k notional (> 5x $100k buying power) must be rejected by broker
    const tooBig = await service.executeOrderAction(ape.token, {
      action: "place",
      order: { symbol: "YF:NVDA", side: "buy", type: "market", quantity: 6_000, reduceOnly: false },
    });
    expect(tooBig.ok).toBe(false);
    expect(tooBig.me.account.positions).toHaveLength(0);
  });
});
