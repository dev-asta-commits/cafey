import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import { applyWSSHandler, type CreateWSSContextFnOptions } from '@trpc/server/adapters/ws';
import { WebSocketServer, type WebSocket } from 'ws';
import { appRouter } from './trpc/router';
import { closeDb, getDb, pingDb, type DB } from './db';
import { getAuth, type Auth } from './auth';
import { env } from './env';
import { assertProductionConfig } from './env-guard';
import { logger } from './log';
import { metrics, renderMetrics } from './metrics';
import { authLimiter } from './limiters';
import { reportError } from './error-report';
import { isExpiredGuest, startGuestReaper } from './guests';
import type { Context, SessionUser } from './trpc/init';

const ALLOWED_ORIGINS = new Set([env.frontendUrl, env.betterAuthUrl].map(normalizeOrigin));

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

function isLoopback(addr: string | undefined): boolean {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

/** Resolves the client IP, trusting proxy headers only when configured to. */
function clientIp(req: Request, server: { requestIP(req: Request): { address: string } | null }): string {
  const peer = server.requestIP(req)?.address;
  if (env.trustProxy) {
    const xff = req.headers.get('x-forwarded-for');
    const first = xff?.split(',')[0]?.trim();
    if (first) return first;
    const real = req.headers.get('x-real-ip')?.trim();
    if (real) return real;
  }
  return peer ?? 'unknown';
}

async function resolveUser(auth: Auth, headers: Headers): Promise<SessionUser | null> {
  try {
    const session = await auth.api.getSession({ headers });
    if (!session?.user) return null;
    const u = session.user;
    // A guest past its 30-day TTL is signed out immediately, even if the
    // background reaper has not swept the row yet.
    if (isExpiredGuest(u.createdAt, u.email)) return null;
    return { id: u.id, name: u.name, email: u.email, image: u.image ?? null };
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
  return { db, auth, user: await resolveUser(auth, headers), ...meta };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

async function main() {
  assertProductionConfig();

  const db = await getDb();
  const auth = await getAuth();
  logger.info('boot: db + auth ready', { mode: env.useEmbeddedDb ? 'pglite' : 'postgres' });

  // Sweep expired guest accounts at boot and hourly thereafter.
  const stopReaper = env.guestReaper ? startGuestReaper(db) : null;

  // ── HTTP: BetterAuth + tRPC (queries & mutations) ─────────────────────
  const http = Bun.serve({
    port: env.apiPort,
    // 16 MiB covers the largest legitimate body: a 10 MB wallpaper data URL
    // (~13.4 MiB base64) inside a prefs mutation.
    maxRequestBodySize: 16 * 1024 * 1024,
    async fetch(req, server) {
      const url = new URL(req.url);
      const requestId = crypto.randomUUID();
      const started = performance.now();
      const ip = clientIp(req, server);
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
          res = new Response(renderMetrics(), {
            headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' },
          });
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
            createContext: async () => buildContext(db, auth, req.headers, { requestId, ip }),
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
    },
  });
  logger.info('boot: HTTP listening', { port: http.port, paths: ['/trpc', '/api/auth', '/health', '/ready', '/metrics'] });

  // ── WebSocket: tRPC subscriptions (live room channel) ─────────────────
  const wss = new WebSocketServer({ port: env.wsPort, maxPayload: 64 * 1024 });
  const alive = new WeakMap<WebSocket, boolean>();
  wss.on('connection', (ws) => {
    metrics.wsConnections.inc();
    metrics.wsConnectionsTotal.inc();
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
    ws.once('close', () => metrics.wsConnections.dec());
  });
  // Reap half-open sockets so the active-connection gauge stays truthful.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.get(ws)) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      try {
        ws.ping();
      } catch {
        /* socket already gone */
      }
    }
  }, 30_000);
  heartbeat.unref?.();

  applyWSSHandler({
    wss,
    router: appRouter,
    createContext: async ({ req, info }: CreateWSSContextFnOptions) => {
      // tRPC's ws adapter nests the client's connectionParams under `info`.
      const params = info?.connectionParams as { cookie?: string } | null | undefined;
      const cookie = params?.cookie || req.headers.cookie || '';
      return buildContext(db, auth, new Headers({ cookie }), { requestId: crypto.randomUUID() });
    },
  });
  logger.info('boot: WS listening', { port: env.wsPort, path: '/ws (via proxy)' });

  // ── Graceful shutdown: stop accepting → drain → close DB → exit ────────
  let shuttingDown = false;
  const shutdown = async (signal: string, exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('shutdown started', { signal, exitCode });
    const force = setTimeout(() => {
      logger.error('shutdown timed out; forcing exit', { signal });
      process.exit(1);
    }, 10_000);
    force.unref?.();

    try {
      stopReaper?.();
      clearInterval(heartbeat);

      // Stop accepting new HTTP requests; no longer cancel in-flight ones.
      const httpDrain = Promise.resolve(http.stop(false)).catch((err) => {
        logger.warn('http drain error', { err });
      });
      for (const ws of wss.clients) {
        try {
          ws.close(1001, 'Server shutting down');
        } catch {
          /* ignore */
        }
      }
      const wsDrain = new Promise<void>((resolve) => wss.close(() => resolve()));

      await Promise.race([httpDrain, delay(5000)]);
      await Promise.race([wsDrain, delay(5000)]);
      await closeDb();
      logger.info('shutdown complete', { signal });
    } catch (err) {
      logger.error('shutdown error', { err });
    } finally {
      clearTimeout(force);
      process.exit(exitCode);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    reportError(reason, { kind: 'unhandledRejection' });
  });
  process.on('uncaughtException', (err) => {
    reportError(err, { kind: 'uncaughtException' });
    void shutdown('uncaughtException', 1);
  });
}

main().catch((err) => {
  // Config/boot failure: structured fatal log, then non-zero exit.
  logger.error('fatal boot error', { err });
  process.exit(1);
});
