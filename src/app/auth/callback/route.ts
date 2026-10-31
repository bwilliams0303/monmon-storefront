import { after, NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/lib/auth/config";
import { clearAuthTx, readAuthTx, writeAuthTx, writeSessionCookies } from "@/lib/auth/cookies";
import { syncCustomerOnLogin } from "@/lib/auth/customer";
import { buildAuthorizeUrl, completeLogin } from "@/lib/auth/login";
import { sameOriginRedirectUrl } from "@/lib/auth/return-to";
import { signInRateLimitResponse } from "@/lib/auth/sign-in-limit";
import { idTokenVerifier } from "@/lib/auth/verifier";
import { getDb } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { logSecurityEvent, reportError } from "@/lib/monitoring";
import { siteUrl } from "@/lib/site";
import { getStripe } from "@/lib/stripe";
import { ensureWelcomeOffer } from "@/lib/welcome/offer";

function redirectTo(path: string) {
  const response = NextResponse.redirect(sameOriginRedirectUrl(path, siteUrl()));
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/**
 * Cognito sends the browser back here with `?code=&state=`. The state must
 * match the cookie set by /auth/login; the code is exchanged server to server
 * with the PKCE verifier; the ID token is verified before anything is stored.
 */
export async function GET(request: NextRequest) {
  const limited = await signInRateLimitResponse();
  if (limited) {
    await clearAuthTx();
    return limited;
  }

  const config = authConfig();
  const tx = await readAuthTx();
  const result = await completeLogin(Object.fromEntries(request.nextUrl.searchParams), tx, {
    config,
    verifier: idTokenVerifier(),
  });

  if (result.kind === "retry") {
    await writeAuthTx(result.tx);
    return NextResponse.redirect(buildAuthorizeUrl(config, result.tx));
  }

  await clearAuthTx();
  if (result.kind === "error") {
    logSecurityEvent({ event: "sign_in_failed", reason: result.reason });
    return redirectTo("/auth/error");
  }

  try {
    const { customer, created } = await syncCustomerOnLogin(getDb(), result.session, config.adminEmails);
    // After the redirect is sent, so a slow Stripe or email never slows sign-in. Never throws.
    after(() =>
      ensureWelcomeOffer(
        {
          db: getDb(),
          stripe: getStripe(),
          sendEmail,
          secret: env().PASSWORD_RESET_SECRET,
          adminEmails: config.adminEmails,
        },
        customer,
        { isNewCustomer: created },
      ),
    );
  } catch (error) {
    // Sign-in itself succeeded; the customer row is created on demand by requireCustomer().
    reportError(error, { label: "Could not sync customer on login", path: "/auth/callback", method: "GET" });
  }
  await writeSessionCookies(result.tokens);
  return redirectTo(result.returnTo);
}
