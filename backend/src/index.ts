import { closeDb, getDb } from './db';
import { buildAuth } from './auth';
import { env } from './env';
import { assertProductionConfig } from './env-guard';
import { handleHttpRequest } from './http';
import { logger } from './log';
import { reportError } from './error-report';
import { startGuestReaper } from './guest-reaper';

function resolveClientIp(req: Request, server: { requestIP(req: Request): { address: string } | null }): string {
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

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  assertProductionConfig();

  const db = await getDb();
  const auth = buildAuth(db);
  logger.info('boot: db + auth ready', { mode: env.useEmbeddedDb ? 'pglite' : 'postgres' });

  // Sweep expired guest accounts at boot and hourly thereafter.
  const stopReaper = env.guestReaper ? startGuestReaper(db) : null;

  // ── HTTP + SSE subscriptions: BetterAuth + tRPC ────────────────────────
  const http = Bun.serve({
    port: env.apiPort,
    // 16 MiB covers the largest legitimate body: a 10 MB wallpaper data URL
    // (~13.4 MiB base64) inside a prefs mutation.
    maxRequestBodySize: 16 * 1024 * 1024,
    fetch(req, server) {
      const ip = resolveClientIp(req, server);
      return handleHttpRequest(req, { db, auth, ip });
    },
  });
  logger.info('boot: HTTP listening', { port: http.port, paths: ['/trpc', '/api/auth', '/health', '/ready', '/metrics'] });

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
      // Stop accepting new HTTP requests; no longer cancel in-flight ones.
      const httpDrain = Promise.resolve(http.stop(false)).catch((err) => {
        logger.warn('http drain error', { err });
      });
      await Promise.race([httpDrain, delay(5000)]);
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
