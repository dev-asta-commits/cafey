import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import nodemailer from 'nodemailer';
import { env } from './env';
import { sessionCookieAttributes } from './cookie-policy';
import { getDb, schema, type DB } from './db';
import { isGuestEmail } from './guests';
import { metrics } from './metrics';

function createMailer() {
  if (!env.smtpHost) return null;
  return nodemailer.createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: env.smtpSecure,
    auth: env.smtpUser ? { user: env.smtpUser, pass: env.smtpPass } : undefined,
  });
}

const mailer = createMailer();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function sendVerificationEmail({ user, url }: { user: { name: string; email: string }; url: string }) {
  // Guest accounts are internal throwaways — never send them email.
  if (isGuestEmail(user.email)) return;

  const subject = 'Verify your SyncFocus email';
  const text = [
    `Hi ${user.name || 'there'},`,
    '',
    'Confirm your email address to finish setting up your SyncFocus account:',
    url,
    '',
    'This link expires in 24 hours. If you did not create an account, you can ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#2b2118">
      <h2 style="margin:0 0 12px;font-size:20px">Verify your email</h2>
      <p style="margin:0 0 12px;line-height:1.5">Hi ${escapeHtml(user.name || 'there')},</p>
      <p style="margin:0 0 20px;line-height:1.5">
        Confirm your email address to finish setting up your SyncFocus account.
      </p>
      <p style="margin:0 0 20px">
        <a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#ff6b57;color:#fff;font-weight:600;text-decoration:none">
          Verify email
        </a>
      </p>
      <p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#6b5e52">
        Or copy and paste this link into your browser:<br />
        <a href="${escapeHtml(url)}" style="color:#c2412d;word-break:break-all">${escapeHtml(url)}</a>
      </p>
      <p style="margin:16px 0 0;font-size:12px;color:#8a7b6e">
        This link expires in 24 hours. If you did not create an account, you can ignore this email.
      </p>
    </div>
  `.trim();

  if (!mailer) {
    // Dev fallback when SMTP is not configured: print the verification link.
    console.info(`[email] SMTP not configured — verification link for ${user.email}: ${url}`);
    return;
  }

  await mailer.sendMail({
    from: env.smtpFrom,
    to: user.email,
    subject,
    text,
    html,
  });
}

/**
 * BetterAuth owns identity: email/password, OAuth, and session cookies. Guest
 * mode is modelled as a display-only `name` on the user record (no password)
 * and uses a throwaway local email that is auto-verified.
 */
function buildAuth(db: DB) {
  return betterAuth({
    secret: env.betterAuthSecret,
    baseURL: env.betterAuthUrl,
    basePath: '/api/auth',
    trustedOrigins: [env.frontendUrl, env.betterAuthUrl],
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    socialProviders: {
      ...(env.googleClientId && env.googleClientSecret
        ? {
            google: {
              clientId: env.googleClientId,
              clientSecret: env.googleClientSecret,
            },
          }
        : {}),
      ...(env.githubClientId && env.githubClientSecret
        ? {
            github: {
              clientId: env.githubClientId,
              clientSecret: env.githubClientSecret,
            },
          }
        : {}),
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24,
      sendVerificationEmail,
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // Guest accounts are synthetic and cannot receive mail.
            if (isGuestEmail(user.email)) {
              return { data: { ...user, emailVerified: true } };
            }
          },
          after: async (user) => {
            metrics.signupsTotal.inc({ kind: isGuestEmail(user.email) ? 'guest' : 'regular' });
          },
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    advanced: {
      // secure=true in production so the session cookie is HTTPS-only.
      defaultCookieAttributes: sessionCookieAttributes(env.isProduction),
    },
  });
}

export type AuthInstance = ReturnType<typeof buildAuth>;
let authInstance: AuthInstance | null = null;

export async function getAuth(): Promise<AuthInstance> {
  if (authInstance) return authInstance;
  authInstance = buildAuth(await getDb());
  return authInstance;
}

export type Auth = AuthInstance;
