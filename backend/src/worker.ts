import { RoomHubDO, DurableObjectHubBackend } from './cloudflare/room-hub';
import type { DurableObjectNamespaceLike } from './cloudflare/room-hub';
import { setHubBackend } from './trpc/hub';

export { RoomHubDO };

interface HyperdriveLike {
  connectionString: string;
}

interface AssetsBindingLike {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: AssetsBindingLike;
  ROOM_HUB: DurableObjectNamespaceLike;
  HYPERDRIVE?: HyperdriveLike;
  DATABASE_URL?: string;
  NODE_ENV?: string;
  [key: string]: unknown;
}

interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

interface WorkerRuntime {
  handleHttpRequest: typeof import('./http').handleHttpRequest;
  buildAuth: typeof import('./auth').buildAuth;
  createPostgresDb: typeof import('./db/postgres').createPostgresDb;
  tryWithAdvisoryPool: typeof import('./db/postgres').tryWithAdvisoryPool;
  purgeExpiredGuests: typeof import('./guests').purgeExpiredGuests;
  REAPER_LOCK_ID: number;
}

function syncEnv(workerEnv: WorkerEnv): string {
  const overrides: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(workerEnv)) {
    if (typeof value === 'string') overrides[key] = value;
  }
  const connectionString =
    workerEnv.HYPERDRIVE?.connectionString || workerEnv.DATABASE_URL || '';
  if (connectionString) overrides.DATABASE_URL = connectionString;
  overrides.CAFEY_WORKER = '1';
  overrides.NODE_ENV = workerEnv.NODE_ENV || 'production';
  // Migrations run outside the request path (see README / db:migrate); a Worker
  // request must never attempt DDL or read local migration files.
  overrides.DB_MIGRATE_ON_BOOT = 'false';
  overrides.GUEST_REAPER = 'false';
  (globalThis as { __CAFEY_ENV__?: Record<string, string | undefined> }).__CAFEY_ENV__ =
    overrides;
  return connectionString;
}

let hubConfigured = false;
function ensureHub(workerEnv: WorkerEnv): void {
  if (hubConfigured) return;
  setHubBackend(new DurableObjectHubBackend(workerEnv.ROOM_HUB));
  hubConfigured = true;
}

let runtimePromise: Promise<WorkerRuntime> | null = null;
function loadRuntime(): Promise<WorkerRuntime> {
  if (runtimePromise) return runtimePromise;
  const promise = (async () => {
    const [httpMod, authMod, pgMod, guardMod, guestsMod] = await Promise.all([
      import('./http'),
      import('./auth'),
      import('./db/postgres'),
      import('./env-guard'),
      import('./guests'),
    ]);
    guardMod.assertProductionConfig();
    return {
      handleHttpRequest: httpMod.handleHttpRequest,
      buildAuth: authMod.buildAuth,
      createPostgresDb: pgMod.createPostgresDb,
      tryWithAdvisoryPool: pgMod.tryWithAdvisoryPool,
      purgeExpiredGuests: guestsMod.purgeExpiredGuests,
      REAPER_LOCK_ID: guestsMod.REAPER_LOCK_ID,
    };
  })().catch((err) => {
    runtimePromise = null;
    throw err;
  });
  runtimePromise = promise;
  return promise;
}

function isApiPath(pathname: string): boolean {
  return (
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/trpc' ||
    pathname.startsWith('/trpc/') ||
    pathname === '/health' ||
    pathname === '/ready' ||
    pathname === '/metrics'
  );
}

function clientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  return cfIp || 'unknown';
}

function withCleanup(res: Response, close: () => Promise<void>): Response {
  if (!res.body) {
    void close().catch(() => {});
    return res;
  }
  const reader = res.body.getReader();
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    void close().catch(() => {});
  };
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          cleanup();
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (err) {
        cleanup();
        controller.error(err);
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } catch {
        /* ignore */
      }
      cleanup();
    },
  });
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
}

export default {
  async fetch(request: Request, workerEnv: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (!isApiPath(url.pathname)) {
      return workerEnv.ASSETS.fetch(request);
    }

    const connectionString = syncEnv(workerEnv);
    ensureHub(workerEnv);
    if (!connectionString) {
      return Response.json(
        { error: 'DATABASE_URL or HYPERDRIVE binding is not configured' },
        { status: 500 },
      );
    }

    try {
      const runtime = await loadRuntime();
      const handle = runtime.createPostgresDb(connectionString, { poolMax: 2 });
      const auth = runtime.buildAuth(handle.db);
      try {
        const res = await runtime.handleHttpRequest(request, {
          db: handle.db,
          auth,
          ip: clientIp(request),
        });
        return withCleanup(res, handle.close);
      } catch (err) {
        await handle.close().catch(() => {});
        throw err;
      }
    } catch (err) {
      console.error('worker request failed', err);
      const message = err instanceof Error ? err.message : String(err);
      return Response.json({ error: 'Worker request failed', message }, { status: 500 });
    }
  },

  async scheduled(
    _controller: unknown,
    workerEnv: WorkerEnv,
    ctx: ExecutionContextLike,
  ): Promise<void> {
    const connectionString = syncEnv(workerEnv);
    if (!connectionString) {
      console.error('scheduled purge skipped: DATABASE_URL/HYPERDRIVE is not configured');
      return;
    }
    const task = (async () => {
      const runtime = await loadRuntime();
      const handle = runtime.createPostgresDb(connectionString, { poolMax: 2 });
      try {
        await runtime.tryWithAdvisoryPool(handle.pool, runtime.REAPER_LOCK_ID, async () => {
          const result = await runtime.purgeExpiredGuests(handle.db);
          if (result.deleted.length > 0) {
            console.log('guest purge', {
              guests: result.deleted.length,
              rooms: result.rooms,
              messages: result.messages,
            });
          }
        });
      } finally {
        await handle.close().catch(() => {});
      }
    })().catch((err) => {
      console.error('guest purge failed', err);
    });
    ctx.waitUntil(task);
  },
};
