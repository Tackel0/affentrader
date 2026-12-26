import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ACCOUNT_COOKIE, readAccountSession } from "./accounts";
import { accountHeaders, accountOrigin, secureAccountRequest } from "./accountHttp";
import { ChallengeError, getChallengeService, redditOAuthSettings } from "./challenge";
import { safeReturnPath, siteSessionSecret, takeLoginAttempt } from "./siteAccess";

const HANDSHAKE_COOKIE = "affentrader-reddit-handshake";
const HANDSHAKE_PATH = "/api/challenge/reddit";
const LIFETIME = 600;

interface RedditHandshake {
  state: string;
  next: string;
  expires: number;
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(`affentrader-reddit-v1:${payload}`).digest("hex");
}

function readHandshake(cookie: string | undefined, secret: string): RedditHandshake | null {
  const match = /^([A-Za-z0-9_-]{1,800})\.([a-f0-9]{64})$/.exec(cookie ?? "");
  if (!match) return null;
  const expected = Buffer.from(sign(match[1], secret), "hex");
  const actual = Buffer.from(match[2], "hex");
  if (expected.length !== actual.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const flow = JSON.parse(Buffer.from(match[1], "base64url").toString("utf8")) as RedditHandshake;
    return Number.isSafeInteger(flow.expires) &&
      flow.expires > Date.now() &&
      /^[A-Za-z0-9_-]{32}$/.test(flow.state) &&
      typeof flow.next === "string"
      ? flow
      : null;
  } catch {
    return null;
  }
}

function cookieOptions(request: NextRequest, maxAge: number) {
  return {
    httpOnly: true,
    secure: secureAccountRequest(request),
    sameSite: "lax" as const,
    path: HANDSHAKE_PATH,
    maxAge,
  };
}

function resolveRedirectUri(request: NextRequest, configured: URL | null): string {
  if (configured) return configured.href;
  return `${accountOrigin(request)}/api/challenge/reddit/callback`;
}

export async function beginRedditChallengeOAuth(request: NextRequest) {
  const reddit = redditOAuthSettings();
  const origin = accountOrigin(request);
  const next = safeReturnPath(request.nextUrl.searchParams.get("next") || "/challenge");
  if (!reddit) {
    return NextResponse.redirect(
      new URL(`/challenge?reddit_error=${encodeURIComponent("Reddit-OAuth ist auf dieser Instanz noch nicht aktiviert.")}`, origin),
      { status: 303, headers: accountHeaders },
    );
  }
  if (!takeLoginAttempt()) {
    return NextResponse.redirect(
      new URL(`/challenge?reddit_error=${encodeURIComponent("Zu viele Versuche. Bitte warte kurz.")}`, origin),
      { status: 303, headers: accountHeaders },
    );
  }
  const secret = siteSessionSecret();
  const handshake: RedditHandshake = {
    state: randomBytes(24).toString("base64url"),
    next,
    expires: Date.now() + LIFETIME * 1000,
  };
  const payload = Buffer.from(JSON.stringify(handshake)).toString("base64url");
  const url = new URL("https://www.reddit.com/api/v1/authorize");
  url.search = new URLSearchParams({
    client_id: reddit.clientId,
    response_type: "code",
    state: handshake.state,
    redirect_uri: resolveRedirectUri(request, reddit.redirect),
    duration: "temporary",
    scope: "identity",
  }).toString();

  const response = NextResponse.redirect(url, { status: 303, headers: accountHeaders });
  response.cookies.set(HANDSHAKE_COOKIE, `${payload}.${sign(payload, secret)}`, cookieOptions(request, LIFETIME));
  return response;
}

export async function finishRedditChallengeOAuth(request: NextRequest, fetcher: typeof fetch = fetch) {
  const reddit = redditOAuthSettings();
  const origin = accountOrigin(request);
  const secret = siteSessionSecret();
  const flow = readHandshake(request.cookies.get(HANDSHAKE_COOKIE)?.value, secret);
  const clear = (response: NextResponse) => {
    response.cookies.set(HANDSHAKE_COOKIE, "", cookieOptions(request, 0));
    return response;
  };
  const fail = (message: string) =>
    clear(
      NextResponse.redirect(
        new URL(`/challenge?reddit_error=${encodeURIComponent(message)}`, origin),
        { status: 303, headers: accountHeaders },
      ),
    );

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  if (!reddit || !flow || !code || code.length > 1024 || state !== flow.state) {
    return fail("Die Reddit-Anmeldung ist abgelaufen oder wurde abgebrochen. Bitte erneut starten.");
  }

  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
    const basic = Buffer.from(`${reddit.clientId}:${reddit.clientSecret}`).toString("base64");
    const tokenRes = await fetcher("https://www.reddit.com/api/v1/access_token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "AffenTerminal/1.0 (+https://tradinglook.de)",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: resolveRedirectUri(request, reddit.redirect),
      }),
      signal,
      cache: "no-store",
    });
    if (!tokenRes.ok) {
      await tokenRes.body?.cancel().catch(() => {});
      return fail("Reddit konnte die Anmeldung nicht bestätigen.");
    }
    const tokenJson = (await tokenRes.json()) as { access_token?: unknown };
    const bearer = typeof tokenJson.access_token === "string" ? tokenJson.access_token : "";
    if (!bearer || bearer.length > 2048) {
      return fail("Reddit hat kein gültiges Zugriffstoken geliefert.");
    }

    const meRes = await fetcher("https://oauth.reddit.com/api/v1/me", {
      headers: {
        Authorization: `Bearer ${bearer}`,
        "User-Agent": "AffenTerminal/1.0 (+https://tradinglook.de)",
      },
      signal,
      cache: "no-store",
    });
    if (!meRes.ok) {
      await meRes.body?.cancel().catch(() => {});
      return fail("Dein Reddit-Profil konnte nicht abgerufen werden.");
    }
    const profile = (await meRes.json()) as { name?: unknown };
    const redditUsername = typeof profile.name === "string" ? profile.name.trim() : "";
    if (!redditUsername) {
      return fail("Reddit hat keinen Benutzernamen geliefert.");
    }

    const account = await readAccountSession(request.cookies.get(ACCOUNT_COOKIE)?.value).catch(() => null);
    const joined = await getChallengeService().joinOrVerifyViaRedditOAuth({
      redditUsername,
      accountId: account?.id ?? null,
    });

    const destination = new URL(safeReturnPath(flow.next || "/challenge"), origin);
    destination.searchParams.set("reddit_verified", "1");
    // Pass token in URL hash fragment only (never sent to servers or logged in Referer headers).
    destination.hash = `reddit_token=${encodeURIComponent(joined.token)}`;
    return clear(NextResponse.redirect(destination, { status: 303, headers: accountHeaders }));
  } catch (error) {
    if (error instanceof ChallengeError) return fail(error.message);
    console.error("[challenge] reddit oauth failed", error);
    return fail("Die Reddit-Anmeldung ist vorübergehend nicht erreichbar.");
  }
}
