import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import { applyWSSHandler, type CreateWSSContextFnOptions } from '@trpc/server/adapters/ws';
import { WebSocketServer } from 'ws';
import { appRouter } from './trpc/router';
import { getDb, type DB } from './db';
import { getAuth, type Auth } from './auth';
import { env } from './env';
import { assertProductionConfig } from './env-guard';
import { isExpiredGuest, startGuestReaper } from './guests';
import type { Context, SessionUser } from './trpc/init';

const cors = {
  'Access-Control-Allow-Origin': env.frontendUrl,
  'Access-Control-Allow-Credentials': 'true',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'content-type,authorization,cookie',
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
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

async function buildContext(db: DB, auth: Auth, headers: Headers): Promise<Context> {
  return { db, auth, user: await resolveUser(auth, headers) };
}

async function main() {
  assertProductionConfig();
  const db = await getDb();
  const auth = await getAuth();
  console.log('[boot] db + auth ready');

  // Sweep expired guest accounts at boot and hourly thereafter.
  startGuestReaper(db);

  // ── HTTP: BetterAuth + tRPC (queries & mutations) ─────────────────────
  const http = Bun.serve({
    port: env.apiPort,
    async fetch(req) {
      const url = new URL(req.url);

      if (req.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: cors });
      }

      if (url.pathname.startsWith('/api/auth')) {
        return withCors(await auth.handler(req));
      }

      if (url.pathname.startsWith('/trpc') || url.pathname === '/health') {
        if (url.pathname === '/health') {
          return withCors(Response.json({ ok: true, ts: Date.now() }));
        }
        const res = await fetchRequestHandler({
          endpoint: '/trpc',
          req,
          router: appRouter,
          createContext: () => buildContext(db, auth, req.headers),
        });
        return withCors(res);
      }

      return withCors(Response.json({ error: 'Not found' }, { status: 404 }));
    },
  });
  console.log(`[boot] HTTP  http://localhost:${http.port}  (/trpc, /api/auth)`);

  // ── WebSocket: tRPC subscriptions (live room channel) ─────────────────
  const wss = new WebSocketServer({ port: env.wsPort });
  applyWSSHandler({
    wss,
    router: appRouter,
    createContext: async ({ req, info }: CreateWSSContextFnOptions) => {
      // tRPC's ws adapter nests the client's connectionParams under `info`.
      const params = info?.connectionParams as { cookie?: string } | null | undefined;
      const cookie = params?.cookie || req.headers.cookie || '';
      return buildContext(db, auth, new Headers({ cookie }));
    },
  });
  console.log(`[boot] WS    ws://localhost:${env.wsPort}  (subscriptions)`);

  const shutdown = async () => {
    console.log('\n[shutdown] closing…');
    http.stop();
    wss.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});
