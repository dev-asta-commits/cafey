import { createAuthClient } from 'better-auth/react';

/**
 * BetterAuth client. Requests are same-origin (Vite proxies /api → API), so no
 * absolute base URL and no CORS handling are required in dev or prod.
 */
export const authClient = createAuthClient({});

export const { useSession, signIn, signUp, signOut, sendVerificationEmail } = authClient;

export type SocialProvider = 'google' | 'github';

/** Redirect the browser to an OAuth provider, then back to the app. */
export async function signInWithProvider(provider: SocialProvider) {
  return signIn.social({ provider, callbackURL: window.location.origin });
}

/** Guest mode = an auto-provisioned email/password account with a display name. */
export async function continueAsGuest(name: string) {
  const slug = Math.random().toString(36).slice(2, 10);
  const email = `guest_${slug}@syncfocus.local`;
  const password = `guest-${slug}-${Math.random().toString(36).slice(2)}`;
  const res = await signUp.email({ email, password, name });
  if (res.error) return res;
  // Guest identities are auto-verified server-side, but required email
  // verification still suppresses the sign-up session — sign in explicitly.
  const token = (res.data as { token?: string | null } | null)?.token;
  if (token) return res;
  return signIn.email({ email, password });
}

/** Dev convenience: sign into a named throwaway account (deterministic slug). */
export async function signInAs(name: string) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user';
  const email = `guest_${slug}@syncfocus.local`;
  const res = await signIn.email({ email, password: `guest-${slug}-0000` });
  if (res.error) {
    await signUp.email({ email, password: `guest-${slug}-0000`, name });
  }
}
