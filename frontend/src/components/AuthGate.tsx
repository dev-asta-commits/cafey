import { useEffect, useState } from 'react';
import { trpc } from '../trpc';
import {
  continueAsGuest,
  sendVerificationEmail,
  signIn,
  signInWithProvider,
  signUp,
  type SocialProvider,
} from '../auth-client';
import { LogoMark } from './icons';

type Mode = 'guest' | 'signin' | 'signup';

const MODES: { value: Mode; label: string }[] = [
  { value: 'guest', label: 'Guest' },
  { value: 'signin', label: 'Sign in' },
  { value: 'signup', label: 'Sign up' },
];

const PROVIDER_LABEL: Record<SocialProvider, string> = {
  google: 'Google',
  github: 'GitHub',
};

export function AuthGate() {
  const utils = trpc.useUtils();
  const providers = trpc.auth.providers.useQuery();
  const socialProviders = providers.data?.socialProviders ?? [];

  const [mode, setMode] = useState<Mode>('guest');
  const [name, setName] = useState('');
  const [signupName, setSignupName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Cafey · Sign in';
  }, []);

  async function afterAuth() {
    await utils.invalidate();
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setNotice(null);
    setUnverifiedEmail(null);
  }

  async function handleGuest(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    const res = await continueAsGuest(name.trim());
    setBusy(false);
    if (res.error) setError(res.error.message ?? 'Could not start a guest session');
    else await afterAuth();
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await signIn.email({ email, password });
    setBusy(false);
    if (res.error) {
      setError(res.error.message ?? 'Invalid credentials');
      const code = (res.error as { code?: string }).code;
      if (code === 'EMAIL_NOT_VERIFIED' || /verif/i.test(res.error.message ?? '')) {
        setUnverifiedEmail(email);
      }
    } else {
      await afterAuth();
    }
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    if (!signupName.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await signUp.email({
      email,
      password,
      name: signupName.trim(),
      callbackURL: window.location.origin,
    });
    setBusy(false);
    if (res.error) {
      setError(res.error.message ?? 'Could not create account');
      return;
    }
    setPendingEmail(email);
    await afterAuth();
  }

  async function resendVerification(targetEmail: string) {
    if (!targetEmail) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await sendVerificationEmail({
      email: targetEmail,
      callbackURL: window.location.origin,
    });
    setBusy(false);
    if (res.error) setError(res.error.message ?? 'Could not send verification email');
    else setNotice(`Verification email sent to ${targetEmail}.`);
  }

  async function handleSocial(provider: SocialProvider) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await signInWithProvider(provider);
    if (res?.error) {
      setBusy(false);
      setError(res.error.message ?? `Could not start ${PROVIDER_LABEL[provider]} sign-in`);
    }
  }

  return (
    <div className="grid min-h-dvh place-items-center px-4 py-3 lg:h-full lg:overflow-hidden">
      <div className="w-full max-w-md animate-rise">
        <div className="mb-3 text-center">
          <div className="mx-auto mb-2 grid h-11 w-11 place-items-center rounded-2xl border border-sand/15 bg-slatedark/70">
            <LogoMark />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-sand">Cafey</h1>
          <p className="mt-1 text-xs text-sand/55">
            Focus together. Start a room, invite friends, stay accountable.
          </p>
        </div>

        <div className="glass rounded-2xl p-4 shadow-xl">
          {pendingEmail ? (
            <div className="space-y-2.5 text-center">
              <div className="mx-auto grid h-9 w-9 place-items-center rounded-2xl bg-coral/15 text-coral">
                <MailIcon />
              </div>
              <div>
                <h2 className="text-base font-bold text-sand">Check your email</h2>
                <p className="mt-1 text-xs leading-relaxed text-sand/55">
                  We sent a verification link to{' '}
                  <span className="font-semibold text-sand/85">{pendingEmail}</span>. Click the
                  link to activate your account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void resendVerification(pendingEmail)}
                disabled={busy}
                className="btn-primary !py-2 text-sm"
              >
                {busy ? 'Sending…' : 'Resend verification email'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingEmail(null);
                  setError(null);
                  setNotice(null);
                  switchMode('signin');
                }}
                className="block w-full text-center text-xs font-semibold text-sand/45 transition hover:text-sand/80"
              >
                Back to sign in
              </button>
            </div>
          ) : (
            <>
              {socialProviders.length > 0 && (
                <div className="mb-3 space-y-1.5">
                  {socialProviders.map((provider) => (
                    <button
                      key={provider}
                      type="button"
                      onClick={() => void handleSocial(provider)}
                      disabled={busy}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-sand/15 bg-slatebg/50 px-3 py-2 text-xs font-semibold text-sand transition hover:border-sand/30 hover:bg-slatebg/80 disabled:opacity-50"
                    >
                      {provider === 'google' ? <GoogleMark /> : <GitHubMark />}
                      Continue with {PROVIDER_LABEL[provider]}
                    </button>
                  ))}
                  <div className="flex items-center gap-2 py-0.5">
                    <span className="h-px flex-1 bg-sand/10" />
                    <span className="text-[0.6875rem] font-semibold uppercase tracking-wide text-sand/35">
                      or
                    </span>
                    <span className="h-px flex-1 bg-sand/10" />
                  </div>
                </div>
              )}

              <div className="mb-2.5 grid grid-cols-3 gap-1 rounded-xl bg-slatebg/60 p-0.5">
                {MODES.map((m) => (
                  <button
                    key={m.value}
                    onClick={() => switchMode(m.value)}
                    className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                      mode === m.value
                        ? 'bg-slatelight text-sand'
                        : 'text-sand/50 hover:text-sand/80'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {mode === 'guest' ? (
                <form onSubmit={handleGuest} className="space-y-2.5">
                  <Field
                    label="Display name"
                    value={name}
                    onChange={setName}
                    placeholder="e.g. Ada"
                    autoFocus
                  />
                  <button type="submit" disabled={busy || !name.trim()} className="btn-primary !py-2 text-sm">
                    {busy ? 'Starting…' : 'Enter Cafey'}
                  </button>
                  <p className="text-center text-[0.6875rem] text-sand/40">
                    No email needed — a throwaway account is created for you.
                  </p>
                </form>
              ) : mode === 'signin' ? (
                <form onSubmit={handleSignIn} className="space-y-2.5">
                  <Field
                    label="Email"
                    type="email"
                    value={email}
                    onChange={setEmail}
                    placeholder="you@example.com"
                  />
                  <Field
                    label="Password"
                    type="password"
                    value={password}
                    onChange={setPassword}
                    placeholder="••••••••"
                  />
                  <button
                    type="submit"
                    disabled={busy || !email || !password}
                    className="btn-primary !py-2 text-sm"
                  >
                    {busy ? 'Signing in…' : 'Sign in'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleSignUp} className="space-y-2.5">
                  <Field
                    label="Name"
                    value={signupName}
                    onChange={setSignupName}
                    placeholder="e.g. Ada"
                    autoFocus
                  />
                  <Field
                    label="Email"
                    type="email"
                    value={email}
                    onChange={setEmail}
                    placeholder="you@example.com"
                  />
                  <Field
                    label="Password"
                    type="password"
                    value={password}
                    onChange={setPassword}
                    placeholder="At least 8 characters"
                  />
                  <button
                    type="submit"
                    disabled={busy || !signupName.trim() || !email || !password}
                    className="btn-primary !py-2 text-sm"
                  >
                    {busy ? 'Creating account…' : 'Create account'}
                  </button>
                  <p className="text-center text-[0.6875rem] text-sand/40">
                    We'll email you a verification link to activate your account.
                  </p>
                </form>
              )}
            </>
          )}

          {notice && (
            <p className="mt-2.5 rounded-lg border border-mint/30 bg-mint/10 px-3 py-1.5 text-xs text-mint">
              {notice}
            </p>
          )}

          {error && (
            <div className="mt-2.5 rounded-lg border border-coral/30 bg-coral/10 px-3 py-1.5 text-xs text-coral">
              <p>{error}</p>
              {unverifiedEmail && (
                <button
                  type="button"
                  onClick={() => void resendVerification(unverifiedEmail)}
                  disabled={busy}
                  className="mt-1.5 font-semibold underline underline-offset-2 transition hover:brightness-110 disabled:opacity-50"
                >
                  {busy ? 'Sending…' : 'Resend verification email'}
                </button>
              )}
            </div>
          )}
        </div>

        <p className="mt-2.5 text-center text-[0.625rem] text-sand/35">
          Demo build · data stored locally in an embedded database
        </p>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[0.625rem] font-semibold uppercase tracking-wide text-sand/45">
        {label}
      </span>
      <input
        type={type}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-sand/12 bg-slatebg/60 px-3 py-1.5 text-sm text-sand placeholder:text-sand/30 outline-none transition focus:border-coral/60 focus:ring-2 focus:ring-coral/25"
      />
    </label>
  );
}

function MailIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m3.5 7 8.5 6 8.5-6" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.55-5.17 3.55-8.87z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.95-2.9l-3.88-3c-1.08.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.95H1.26v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.3A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.37-2.3V6.6H1.26A12 12 0 0 0 0 12c0 1.94.46 3.77 1.26 5.4l4.01-3.1z" />
      <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.26 6.6l4.01 3.1C6.22 6.86 8.87 4.75 12 4.75z" />
    </svg>
  );
}

function GitHubMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5A11.5 11.5 0 0 0 .5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.29-1.69-1.29-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.78 1.2 1.78 1.2 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.43-2.69 5.4-5.25 5.69.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12 11.5 11.5 0 0 0 12 .5z" />
    </svg>
  );
}
