/**
 * Session-cookie attributes for BetterAuth (PRODUCTION.md Phase 2, R3).
 * `secure` is derived from the environment so the cookie is only ever sent
 * over HTTPS in production, while local dev over plain HTTP keeps working.
 */
export function sessionCookieAttributes(isProduction: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isProduction,
  };
}
