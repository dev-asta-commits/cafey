/**
 * Pluggable error reporter (PRODUCTION.md Phase 2).
 *
 * Every unexpected error funnels through `reportError()`: tRPC internal
 * errors, HTTP handler failures, process-level handlers and background jobs.
 * The default implementation logs a structured line; a Sentry (or similar)
 * transport can be installed with `setErrorReporter()` without touching call
 * sites.
 */
import { createLogger, serializeError, type Logger } from './log';

const log: Logger = createLogger().child({ component: 'error-reporter' });

export type ErrorReporter = (error: unknown, context?: Record<string, unknown>) => void;

const defaultReporter: ErrorReporter = (error, context = {}) => {
  log.error('unhandled error', { ...context, err: serializeError(error) });
};

let reporter: ErrorReporter = defaultReporter;

export function setErrorReporter(next: ErrorReporter): void {
  reporter = next;
}

export function resetErrorReporter(): void {
  reporter = defaultReporter;
}

export function reportError(error: unknown, context: Record<string, unknown> = {}): void {
  try {
    reporter(error, context);
  } catch (err) {
    log.error('error reporter failed', { err: serializeError(err) });
  }
}
