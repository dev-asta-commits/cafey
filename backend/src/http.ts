import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import { appRouter } from './trpc/router';
import type { DB } from './db/types';
import { pingDb } from './db/postgres';
import type { Auth } from './auth';
import { env } from './env';
import { logger } from './log';
import { metrics, renderMetrics } from './metrics';
import { authLimiter } from './limiters';
import { reportError } from './error-report';
import { isExpiredGuest } from './guests';
import type { Context } from './trpc/init';

const ALLOWED_ORIGINS = new Set([env.frontendUrl, env.betterAuthUrl].map(normalizeOrigin));

export interface HttpRuntime {
  db: DB;
  auth: Auth;
  /** Resolved client IP for rate limiting. */
  ip: string;
}

function normalizeOrigin(raw: string): string {
  try {
    return new URL(raw).origin;
  } catch {
    return raw.replace(/\/+$/, '');
  }
}

function corsHeadersFor(req: Request): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'content-type,authorization,cookie,x-request-id',
    Vary: 'Origin',
  };
  const origin = req.headers.get('origin');
  if (origin && ALLOWED_ORIGINS.has(normalizeOrigin(origin))) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

/**
 * CSRF guard for cookie-authenticated routes: any state-changing request
 * carrying a foreign Origin (or marked cross-site by the browser) is rejected.
 * Same-origin browser requests always send Origin on POST, so they pass.
 */
function isCrossSiteRequest(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return false;
  const origin = req.headers.get('origin');
  if (origin) return !ALLOWED_ORIGINS.has(normalizeOrigin(origin));
  return req.headers.get('sec-fetch-site') === 'cross-site';
}

type RouteLabel = 'auth' | 'trpc' | 'health' | 'ready' | 'metrics' | 'not_found';

function routeOf(pathname: string): RouteLabel {
  if (pathname.startsWith('/api/auth')) return 'auth';
  if (pathname.startsWith('/trpc')) return 'trpc';
  if (pathname === '/health') return 'health';
  if (pathname === '/ready') return 'ready';
  if (pathname === '/metrics') return 'metrics';
  return 'not_found';
}

async function resolveSession(auth: Auth, headers: Headers) {
  try {
    const session = await auth.api.getSession({ headers });
    if (!session?.user) return null;
    const u = session.user;
    // A guest past its 30-day TTL is signed out immediately, even if the
    // background reaper has not swept the row yet.
    if (isExpiredGuest(u.createdAt, u.email)) return null;
    return {
      sessionId: session.session.id,
      user: { id: u.id, name: u.name, email: u.email, image: u.image ?? null },
    };
  } catch {
    return null;
  }
}

async function buildContext(
  db: DB,
  auth: Auth,
  headers: Headers,
  meta: { requestId?: string; ip?: string } = {},
): Promise<Context> {
  const identity = await resolveSession(auth, headers);
  return { db, auth, user: identity?.user ?? null, sessionId: identity?.sessionId, ...meta };
}

/** Readiness probe: verifies the database round-trips a trivial query. */
async function readiness(db: DB): Promise<Response> {
  const started = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      pingDb(db),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('database ping timed out')), 2000);
      }),
    ]);
    return Response.json({ ok: true, db: 'ok', latencyMs: Math.round(performance.now() - started) });
  } catch (err) {
    reportError(err, { probe: 'ready' });
    return Response.json({ ok: false, db: 'down' }, { status: 503 });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function handleHttpRequest(req: Request, runtime: HttpRuntime): Promise<Response> {
  const { db, auth, ip } = runtime;
  const url = new URL(req.url);
  const requestId = crypto.randomUUID();
  const started = performance.now();
  const route = routeOf(url.pathname);
  let status = 500;

  const finalize = (res: Response): Response => {
    status = res.status;
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(corsHeadersFor(req))) {
      if (!headers.has(k)) headers.set(k, v);
    }
    headers.set('x-request-id', requestId);
    headers.set('x-content-type-options', 'nosniff');
    headers.set('referrer-policy', 'strict-origin-when-cross-origin');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  };

  try {
    let res: Response;
    if (req.method === 'OPTIONS') {
      res = new Response(null, { status: 204 });
    } else if (route !== 'health' && route !== 'ready' && isCrossSiteRequest(req)) {
      res = Response.json({ error: 'Cross-site request rejected' }, { status: 403 });
    } else if (url.pathname === '/health') {
      // Liveness: process is up. Does not touch the database.
      res = Response.json({ ok: true, ts: Date.now() });
    } else if (url.pathname === '/ready') {
      res = await readiness(db);
    } else if (url.pathname === '/metrics') {
      const metricsToken = env.metricsToken;
      const bearer = req.headers.get('authorization');
      const allowed = metricsToken
        ? bearer === `Bearer ${metricsToken}` || url.searchParams.get('token') === metricsToken
        : !env.isProduction;
      if (!allowed) {
        res = Response.json(
          { error: metricsToken ? 'Unauthorized' : 'Not found' },
          { status: metricsToken ? 401 : 404 },
        );
      } else {
        res = new Response(renderMetrics(), {
          headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' },
        });
      }
    } else if (url.pathname.startsWith('/api/auth')) {
      const limited = authLimiter.check(ip);
      if (!limited.allowed) {
        metrics.rateLimitedTotal.inc({ scope: 'auth' });
        res = Response.json(
          { error: 'Too many requests' },
          {
            status: 429,
            headers: { 'retry-after': String(Math.max(1, Math.ceil(limited.retryAfterMs / 1000))) },
          },
        );
      } else {
        res = await auth.handler(req);
      }
    } else if (url.pathname.startsWith('/trpc')) {
      res = await fetchRequestHandler({
        endpoint: '/trpc',
        req,
        router: appRouter,
        createContext: async ({ info }) => {
          const headers = new Headers(req.headers);
          // Browser EventSource sends same-origin cookies; non-browser clients
          // can pass the session cookie through connectionParams.
          const cookie = info.connectionParams?.cookie;
          if (!headers.has('cookie') && cookie) headers.set('cookie', cookie);
          return buildContext(db, auth, headers, { requestId, ip });
        },
      });
    } else {
      res = Response.json({ error: 'Not found' }, { status: 404 });
    }
    return finalize(res);
  } catch (err) {
    reportError(err, { requestId, route, method: req.method, path: url.pathname });
    return finalize(
      Response.json({ error: 'Internal server error', requestId }, { status: 500 }),
    );
  } finally {
    const durationMs = performance.now() - started;
    metrics.httpRequestsTotal.inc({ method: req.method, route, status: String(status) });
    metrics.httpRequestDurationSeconds.observe(durationMs / 1000, { route });
    const fields = {
      requestId,
      method: req.method,
      route,
      status,
      durationMs: Math.round(durationMs * 10) / 10,
      ip,
    };
    // Health probes are high-frequency and low-signal — keep them out of
    // normal info logs.
    const quiet = route === 'health' || route === 'ready' || route === 'metrics';
    if (status >= 500) logger.error('http request', fields);
    else if (status >= 400 && !quiet) logger.warn('http request', fields);
    else if (quiet) logger.debug('http request', fields);
    else logger.info('http request', fields);
  }
}
