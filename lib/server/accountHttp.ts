import { NextRequest, NextResponse } from "next/server";
import { ACCOUNT_SCOPE_COOKIE } from "@/lib/accountScope";
import {
  ACCOUNT_COOKIE,
  AccountError,
  changeAccountPassword,
  createAccountSession,
  createPasswordAccount,
  createPasswordResetToken,
  loginPasswordAccount,
  normalizeAccountEmail,
  readAccountSession,
  resetAccountPasswordWithToken,
  revokeAccountSession,
  revokeOtherAccountSessions,
  type Account,
} from "./accounts";
import { buildPasswordResetEmailContent, isTransactionalEmailConfigured, sendTransactionalEmail } from "./feedbackEmail";
import { isSameOriginRequest } from "./security";
import { matchesSitePassword, safeReturnPath, SESSION_SECONDS, SITE_COOKIE, siteAccessConfig, sitePasswordRequired, takeLoginAttempt } from "./siteAccess";
import { accountOverviewPage, siteLoginPage, type SignInMode } from "./siteLoginPage";

export const accountHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex, nofollow",
};

export function secureAccountRequest(request: NextRequest): boolean {
  return request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase() === "https";
}

export function accountOrigin(request: NextRequest): string {
  const host = request.headers.get("host") ?? request.nextUrl.host;
  if (!/^[a-z0-9.[\]:-]+$/i.test(host)) return request.nextUrl.origin;
  return `${secureAccountRequest(request) ? "https" : "http"}://${host}`;
}

export function accountHtml(html: string, status = 200) {
  return new NextResponse(html, { status, headers: { ...accountHeaders,
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; manifest-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  } });
}

export function googleSettings() {
  const clientId = process.env.AFFENTRADER_GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.AFFENTRADER_GOOGLE_CLIENT_SECRET?.trim();
  const configured = process.env.AFFENTRADER_GOOGLE_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !configured) return null;
  try {
    const redirect = new URL(configured);
    if ((redirect.protocol !== "https:" && !(redirect.protocol === "http:" && ["localhost", "127.0.0.1"].includes(redirect.hostname))) ||
      redirect.pathname !== "/api/account/google/callback" || redirect.username || redirect.password || redirect.search || redirect.hash) return null;
    return { clientId, clientSecret, redirect };
  } catch { return null; }
}

export function clearAccountCookies(response: NextResponse, request: NextRequest) {
  const settings = { secure: secureAccountRequest(request), sameSite: "lax", path: "/", maxAge: 0 } as const;
  response.cookies.set(ACCOUNT_COOKIE, "", { ...settings, httpOnly: true });
  response.cookies.set(ACCOUNT_SCOPE_COOKIE, "", settings);
}

export async function accountSignInResponse(request: NextRequest, user: Account, next: string, origin = accountOrigin(request)) {
  const token = await createAccountSession(user.id);
  await revokeAccountSession(request.cookies.get(ACCOUNT_COOKIE)?.value);
  return accountSessionResponse(request, user, token, next, origin);
}

function accountSessionResponse(request: NextRequest, user: Account, token: string, next: string, origin = accountOrigin(request)) {
  const response = NextResponse.redirect(new URL(safeReturnPath(next), origin), { status: 303, headers: accountHeaders });
  const settings = { secure: secureAccountRequest(request), sameSite: "lax", path: "/", maxAge: SESSION_SECONDS } as const;
  response.cookies.set(ACCOUNT_COOKIE, token, { ...settings, httpOnly: true });
  response.cookies.set(ACCOUNT_SCOPE_COOKIE, user.id, settings);
  response.cookies.set(SITE_COOKIE, "", { ...settings, httpOnly: true, maxAge: 0 });
  return response;
}

async function readAccountForm(request: NextRequest) {
  if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) throw new AccountError(400, "Ungültiges Formular.");
  const reader = request.body?.getReader();
  if (!reader) throw new AccountError(400, "Das Formular ist leer.");
  const values: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > 4096) { await reader.cancel(); throw new AccountError(413, "Die Eingabe ist zu lang."); }
    values.push(chunk.value);
  }
  return new URLSearchParams(Buffer.concat(values).toString("utf8"));
}

export async function passwordAccountForm(request: NextRequest, mode: Extract<SignInMode, "account" | "register">) {
  let next = "/";
  const passwordGate = sitePasswordRequired();
  const failure = (status: number, message: string) =>
    accountHtml(siteLoginPage(next, message, mode, Boolean(googleSettings()), passwordGate), status);
  const config = passwordGate ? siteAccessConfig() : null;
  if (passwordGate && !config) return failure(503, "Der Workspace-Zugang ist noch nicht eingerichtet.");
  if (!isSameOriginRequest(request, { allowMissingOrigin: false, fallbackHost: request.nextUrl.host })) return failure(403, "Öffne die Anmeldung auf diesem Workspace erneut.");
  if (!takeLoginAttempt()) return failure(429, "Zu viele Anmeldeversuche. Bitte warte eine Minute.");
  try {
    const form = await readAccountForm(request);
    next = safeReturnPath(form.get("next"));
    const email = form.get("email") ?? "", password = form.get("password") ?? "";
    if (mode === "register") {
      if (passwordGate && config && !await matchesSitePassword(form.get("invite") ?? "", config)) {
        return failure(403, "Das Website-Passwort zur Freischaltung ist ungültig.");
      }
      return await accountSignInResponse(request, await createPasswordAccount(email, password), next);
    }
    const session = await loginPasswordAccount(email, password);
    if (!session) return failure(401, "E-Mail oder Passwort ist ungültig.");
    await revokeAccountSession(request.cookies.get(ACCOUNT_COOKIE)?.value);
    return accountSessionResponse(request, session.user, session.token, next);
  } catch (error) {
    return error instanceof AccountError ? failure(error.status, error.message) : failure(503, "Das Konto ist vorübergehend nicht erreichbar.");
  }
}

export async function accountSecurityForm(request: NextRequest, action: "password" | "sessions") {
  const token = request.cookies.get(ACCOUNT_COOKIE)?.value;
  const user = await readAccountSession(token);
  const google = Boolean(googleSettings());
  const failure = (status: number, message: string) => accountHtml(accountOverviewPage(user, google, message), status);
  if (!token || !user) return accountHtml(siteLoginPage("/konto", "Melde dich mit deinem persönlichen Konto an.", "account", google), 401);
  if (!isSameOriginRequest(request, { allowMissingOrigin: false, fallbackHost: request.nextUrl.host })) return failure(403, "Öffne die Kontoseite erneut.");
  if (action === "password" && !takeLoginAttempt()) return failure(429, "Zu viele Versuche. Bitte warte eine Minute.");
  try {
    if (action === "sessions") {
      await revokeOtherAccountSessions(token);
      return NextResponse.redirect(new URL("/konto?updated=sessions", accountOrigin(request)), { status: 303, headers: accountHeaders });
    }
    const form = await readAccountForm(request);
    const current = form.get("current") ?? "", next = form.get("new") ?? "";
    if (next !== form.get("confirm")) return failure(400, "Die beiden neuen Passwörter stimmen nicht überein.");
    const changed = await changeAccountPassword(token, current, next);
    return accountSessionResponse(request, changed.user, changed.token, "/konto?updated=password");
  } catch (error) {
    return error instanceof AccountError ? failure(error.status, error.message) : failure(503, "Die Änderung konnte gerade nicht gespeichert werden.");
  }
}

export async function forgotPasswordForm(request: NextRequest) {
  let next = "/";
  const passwordGate = sitePasswordRequired();
  const google = Boolean(googleSettings());
  const renderForgot = (status: number, error = "", notice = "") =>
    accountHtml(siteLoginPage(next, error, "forgot", google, passwordGate, { notice }), status);
  if (!isSameOriginRequest(request, { allowMissingOrigin: false, fallbackHost: request.nextUrl.host })) {
    return renderForgot(403, "Öffne die Seite bitte erneut.");
  }
  if (!takeLoginAttempt()) {
    return renderForgot(429, "Zu viele Anfragen. Bitte warte eine Minute.");
  }
  if (!isTransactionalEmailConfigured()) {
    return renderForgot(503, "Der E-Mail-Versand ist auf dieser Instanz noch nicht eingerichtet.");
  }
  try {
    const form = await readAccountForm(request);
    next = safeReturnPath(form.get("next"));
    const email = normalizeAccountEmail(form.get("email"));
    if (!email) {
      return renderForgot(400, "Bitte gib eine gültige E-Mail-Adresse ein.");
    }
    const issued = await createPasswordResetToken(email);
    if (issued) {
      const origin = accountOrigin(request);
      const resetUrl = `${origin}/login?${new URLSearchParams({ mode: "reset", token: issued.token, next })}`;
      const content = buildPasswordResetEmailContent({ email: issued.email, resetUrl, expiresMinutes: 30 });
      const delivery = await sendTransactionalEmail({
        to: issued.email,
        subject: content.subject,
        plainText: content.plainText,
        html: content.html,
      });
      if (!delivery.sent) {
        console.error("[account] password reset email failed", delivery.error);
        return renderForgot(503, "Die Wiederherstellungs-E-Mail konnte gerade nicht versendet werden. Bitte versuche es in Kürze erneut.");
      }
    }
    return renderForgot(
      200,
      "",
      "Falls ein Konto mit dieser E-Mail existiert, haben wir dir gerade einen Link zum Zurücksetzen geschickt (30 Minuten gültig). Prüfe ggf. auch deinen Spam-Ordner.",
    );
  } catch (error) {
    return error instanceof AccountError
      ? renderForgot(error.status, error.message)
      : renderForgot(503, "Die Anfrage konnte gerade nicht verarbeitet werden.");
  }
}

export async function resetPasswordForm(request: NextRequest) {
  let next = "/";
  let token = "";
  const passwordGate = sitePasswordRequired();
  const google = Boolean(googleSettings());
  const renderReset = (status: number, error: string) =>
    accountHtml(siteLoginPage(next, error, "reset", google, passwordGate, { resetToken: token }), status);
  if (!isSameOriginRequest(request, { allowMissingOrigin: false, fallbackHost: request.nextUrl.host })) {
    return renderReset(403, "Öffne den Wiederherstellungs-Link bitte erneut.");
  }
  if (!takeLoginAttempt()) {
    return renderReset(429, "Zu viele Versuche. Bitte warte eine Minute.");
  }
  try {
    const form = await readAccountForm(request);
    next = safeReturnPath(form.get("next"));
    token = (form.get("token") ?? "").trim();
    const password = form.get("password") ?? "";
    const confirm = form.get("confirm") ?? "";
    if (password !== confirm) {
      return renderReset(400, "Die beiden Passwörter stimmen nicht überein.");
    }
    const result = await resetAccountPasswordWithToken(token, password);
    await revokeAccountSession(request.cookies.get(ACCOUNT_COOKIE)?.value);
    return accountSessionResponse(request, result.user, result.token, "/konto?updated=reset");
  } catch (error) {
    return error instanceof AccountError
      ? renderReset(error.status, error.message)
      : renderReset(503, "Das Passwort konnte gerade nicht zurückgesetzt werden.");
  }
}
