/**
 * Production configuration guard (PRODUCTION.md Phase 1/2, R1/R2).
 *
 * Every value in `env.ts` has a dev fallback so local development stays
 * zero-config. In production a missing or placeholder value is a hard boot
 * failure — otherwise the service would silently run on embedded PGlite, a
 * public secret, or localhost auth URLs.
 */
import { env, DEV_AUTH_SECRET } from './env';

export interface ProductionConfig {
  isProduction: boolean;
  betterAuthSecret: string;
  betterAuthUrl: string;
  frontendUrl: string;
  databaseUrl: string;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1']);

function isLocalOrInsecure(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol !== 'https:' || LOCAL_HOSTS.has(u.hostname) || u.hostname.endsWith('.local');
  } catch {
    return true;
  }
}

/** Returns human-readable errors; empty array means the config is valid. */
export function productionConfigErrors(cfg: ProductionConfig): string[] {
  if (!cfg.isProduction) return [];
  const errors: string[] = [];

  if (!cfg.betterAuthSecret) {
    errors.push('BETTER_AUTH_SECRET is unset');
  } else if (cfg.betterAuthSecret === DEV_AUTH_SECRET) {
    errors.push('BETTER_AUTH_SECRET is still the dev placeholder');
  } else if (cfg.betterAuthSecret.length < 32) {
    errors.push('BETTER_AUTH_SECRET must be at least 32 characters');
  }

  for (const [name, value] of [
    ['BETTER_AUTH_URL', cfg.betterAuthUrl],
    ['FRONTEND_URL', cfg.frontendUrl],
  ] as const) {
    if (!value) errors.push(`${name} is unset`);
    else if (isLocalOrInsecure(value)) {
      errors.push(`${name} must be the public https:// origin (got ${JSON.stringify(value)})`);
    }
  }

  if (!cfg.databaseUrl) {
    errors.push('DATABASE_URL is unset (production must not use embedded PGlite)');
  } else if (!/^postgres(ql)?:\/\//i.test(cfg.databaseUrl)) {
    errors.push('DATABASE_URL must be a postgres:// connection string');
  }

  return errors;
}

export function assertProductionConfig(cfg: ProductionConfig = env): void {
  const errors = productionConfigErrors(cfg);
  if (errors.length > 0) {
    throw new Error(`Invalid production configuration:\n - ${errors.join('\n - ')}`);
  }
}
