// @vitest-environment jsdom
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createPasswordAccount,
  createPasswordResetToken,
  loginPasswordAccount,
  readAccountSession,
  resetAccountPasswordWithToken,
  validatePasswordResetToken,
} from "@/lib/server/accounts";
import { buildPasswordResetEmailContent, sendTransactionalEmail } from "@/lib/server/feedbackEmail";
import { siteLoginPage } from "@/lib/server/siteLoginPage";
import { ChallengeService } from "@/lib/server/challenge";
import { ChartPositionBar } from "@/components/PositionActions";
import { tradeFromChart } from "@/lib/trading/chartTrading";
import { createWorkspaceBackup } from "@/lib/workspaceBackup";
import { parseWorkspace } from "@/lib/workspace";
import { createAccount, placeOrder } from "@/lib/trading/broker";
import { useChartStore } from "@/stores/useChartStore";
import { useChallengeStore } from "@/stores/useChallengeStore";
import { usePaperStore } from "@/stores/usePaperStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

let tempDir: string | null = null;

beforeEach(() => {
  useChartStore.setState(useChartStore.getInitialState(), true);
  usePaperStore.setState(usePaperStore.getInitialState(), true);
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  useChallengeStore.setState({
    hydrated: true,
    token: null,
    redditUsername: null,
    tradingMode: "paper",
    challenge: null,
    summary: null,
    leaderboard: [],
    me: null,
    loading: false,
    submitting: false,
    error: null,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
    tempDir = null;
  }
});

describe("Password Reset via Recovery Email", () => {
  it("issues single-use reset tokens, resets password, revokes prior sessions, and sends ACS email", async () => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), "affentrader-reset-"));
    vi.stubEnv("AFFENTRADER_DATA", tempDir);

    const created = await createPasswordAccount("trader@example.test", "OldSecretPassword123!");
    const oldLogin = await loginPasswordAccount("trader@example.test", "OldSecretPassword123!");
    expect(oldLogin?.user.id).toBe(created.id);
    expect(await readAccountSession(oldLogin!.token)).not.toBeNull();

    // Unknown email returns null without leaking account existence
    expect(await createPasswordResetToken("unknown@example.test")).toBeNull();

    const now = Date.now();
    const issued = await createPasswordResetToken("trader@example.test", now);
    expect(issued?.email).toBe("trader@example.test");
    expect(await validatePasswordResetToken(issued!.token, now + 5_000)).toEqual({
      email: "trader@example.test",
    });
    // Expired token is rejected
    expect(await validatePasswordResetToken(issued!.token, now + 31 * 60_000)).toBeNull();

    // Reset password succeeds, logs out old sessions, and invalidates token for reuse
    const reset = await resetAccountPasswordWithToken(issued!.token, "NewStrongPassword456!", now + 10_000);
    expect(reset.user.id).toBe(created.id);
    expect(await readAccountSession(oldLogin!.token)).toBeNull();
    expect(await readAccountSession(reset.token)).not.toBeNull();
    expect(await loginPasswordAccount("trader@example.test", "OldSecretPassword123!")).toBeNull();
    expect(await loginPasswordAccount("trader@example.test", "NewStrongPassword456!")).not.toBeNull();

    await expect(
      resetAccountPasswordWithToken(issued!.token, "AnotherPassword789!", now + 20_000),
    ).rejects.toThrow(/ungültig oder abgelaufen/i);

    // Transactional ACS email delivery & login page UI links
    const emailContent = buildPasswordResetEmailContent({
      email: "trader@example.test",
      resetUrl: "https://tradinglook.de/login?mode=reset&token=abc",
    });
    expect(emailContent.subject).toContain("Passwort zurücksetzen");
    expect(emailContent.html).toContain("Neues Passwort festlegen");

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 202, text: async () => "" });
    const delivery = await sendTransactionalEmail(
      { to: "trader@example.test", ...emailContent },
      {
        provider: "acs",
        endpoint: "https://example.europe.communication.azure.com",
        accessKey: Buffer.from("secret-key").toString("base64"),
        senderAddress: "DoNotReply@example.azurecomm.net",
        toAddress: "owner@example.test",
      },
      fetchMock as unknown as typeof fetch,
    );
    expect(delivery).toEqual({ sent: true, provider: "acs" });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const loginHtml = siteLoginPage("/", "", "account", false, false);
    expect(loginHtml).toContain("Passwort vergessen?");
    const forgotHtml = siteLoginPage("/", "", "forgot", false, false);
    expect(forgotHtml).toContain("/api/account/forgot-password");
    const resetHtml = siteLoginPage("/", "", "reset", false, false, { resetToken: "tok123" });
    expect(resetHtml).toContain("/api/account/reset-password");
    expect(resetHtml).toContain('value="tok123"');
  });
});

describe("Reddit Challenge account-binding, bio verification & anti-squatting OAuth", () => {
  it("auto-restores across devices via accountId, verifies bio code, and lets Reddit OAuth reclaim squatted names", async () => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), "affentrader-challenge-"));
    const service = new ChallengeService({
      dir: () => tempDir!,
      priceResolver: async () => ({ BTCUSDT: 100_000, "YF:EURGBP=X": 0.85 }),
    });

    // Phone joins while logged into AffenTerminal account acc-1
    const joined = await service.joinOrRestore({
      redditUsername: "u/DiamondApe",
      ip: "1.2.3.4",
      accountId: "acc-1",
    });
    expect(joined.me?.redditUsername).toBe("DiamondApe");
    expect(joined.me?.accountBound).toBe(true);
    expect(joined.me?.redditVerified).toBe(false);
    expect(joined.me?.verificationCode).toMatch(/^TL-[A-F0-9]{6}$/);

    // PC opens Challenge with same AffenTerminal accountId and NO local token -> auto-restored!
    const pcSnapshot = await service.getSnapshot(null, "acc-1");
    expect(pcSnapshot.me?.redditUsername).toBe("DiamondApe");
    expect(pcSnapshot.me?.accountBound).toBe(true);

    // PC can place a Challenge order using only accountId cookie (no local token needed)
    const placed = await service.executeOrderAction(
      null,
      { action: "place", order: { symbol: "BTCUSDT", side: "buy", type: "market", quantity: 1 } },
      "acc-1",
    );
    expect(placed.ok).toBe(true);
    expect(placed.me.account.positions).toHaveLength(1);

    // Same AffenTerminal account cannot squat a second Reddit username
    await expect(
      service.joinOrRestore({ redditUsername: "SecondFakeName", ip: "1.2.3.4", accountId: "acc-1" }),
    ).rejects.toThrow(/nimmt bereits als u\/DiamondApe teil/i);

    // Zero-secret Reddit Bio verification flips redditVerified -> true
    const code = joined.me!.verificationCode!;
    const verified = await service.verifyRedditBio({
      accountId: "acc-1",
      fetcher: (async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({
            data: { name: "DiamondApe", subreddit: { public_description: `WSB ape ${code}` } },
          }),
        }) as unknown as Response) as typeof fetch,
    });
    expect(verified.me?.redditVerified).toBe(true);
    expect(verified.me?.verifiedMethod).toBe("bio");

    // Unverified squatter claims "RealOwner" (0 trades) -> real Reddit owner reclaims via OAuth!
    await service.joinOrRestore({ redditUsername: "RealOwner", ip: "5.6.7.8" });
    const reclaimed = await service.joinOrVerifyViaRedditOAuth({
      redditUsername: "RealOwner",
      accountId: "acc-real",
    });
    expect(reclaimed.me?.redditUsername).toBe("RealOwner");
    expect(reclaimed.me?.redditVerified).toBe(true);
    expect(reclaimed.me?.verifiedMethod).toBe("oauth");
  });
});

describe("Cross-device Paper sync & Chart Challenge visuals/routing", () => {
  it("syncs non-default paper trading accounts inside workspace backups while keeping defaults unchanged", () => {
    const defaultBackup = createWorkspaceBackup();
    expect(defaultBackup.paper).toBeUndefined();

    const traded = placeOrder(
      createAccount({ initialBalance: 100_000, leverage: 5 }),
      { symbol: "BTCUSDT", side: "buy", type: "market", quantity: 1 },
      { BTCUSDT: 50_000 },
      1_700_000_000_000,
      "market",
    ).account;
    usePaperStore.setState({ live: traded });

    const withPaper = createWorkspaceBackup();
    expect(withPaper.paper?.state.live.positions).toHaveLength(1);
    const parsed = parseWorkspace(JSON.stringify(withPaper));
    expect(parsed.paper?.state.live.positions[0]?.symbol).toBe("BTCUSDT");
    expect(parsed.paper?.state.live.leverage).toBe(5);
  });

  it("renders Challenge positions on the chart bar and routes chart instant orders to Challenge mode", async () => {
    const challengeAccount = placeOrder(
      createAccount({ initialBalance: 100_000, leverage: 5 }),
      { symbol: "YF:EURGBP=X", side: "buy", type: "market", quantity: 1000 },
      { "YF:EURGBP=X": 0.85 },
      1_700_000_000_000,
      "market",
    ).account;

    const placeOrderSpy = vi.fn().mockResolvedValue({
      ok: true,
      response: { order: { quantity: 100, fillPrice: 0.85 } },
    });

    useChartStore.setState({
      symbol: "YF:EURGBP=X",
      chartTrading: { ...useChartStore.getState().chartTrading, instantOrders: true },
    });
    useWorkspaceStore.setState({
      activeId: "c1",
      cells: [{ ...useWorkspaceStore.getState().cells[0]!, id: "c1", symbol: "YF:EURGBP=X" }],
    });
    usePaperStore.setState({
      mode: "live",
      prices: { "YF:EURGBP=X": 0.86 },
      ticket: { ...usePaperStore.getState().ticket, quantity: 100 },
    });
    useChallengeStore.setState({
      hydrated: true,
      token: "tok-1234567890123456",
      redditUsername: "DiamondApe",
      tradingMode: "challenge",
      me: {
        redditUsername: "DiamondApe",
        redditVerified: true,
        accountBound: true,
        joinedAt: new Date().toISOString(),
        rank: 1,
        equity: 100_010,
        returnPct: 0.01,
        account: challengeAccount,
        marks: { "YF:EURGBP=X": 0.86 },
      },
      placeOrder: placeOrderSpy,
    });

    render(<ChartPositionBar symbol="YF:EURGBP=X" cellId="c1" />);
    expect(screen.getByText(/🏆 LONG/i)).toBeTruthy();
    expect(screen.getByText(/USD/)).toBeTruthy();

    await tradeFromChart("YF:EURGBP=X", "c1", "buy");
    expect(placeOrderSpy).toHaveBeenCalledTimes(1);
    expect(placeOrderSpy).toHaveBeenCalledWith({
      symbol: "YF:EURGBP=X",
      side: "buy",
      type: "market",
      quantity: 100,
    });
    // Local paper account MUST stay untouched when trading in Challenge mode!
    expect(usePaperStore.getState().live.positions).toHaveLength(0);
  });
});
