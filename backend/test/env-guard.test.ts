import { describe, expect, test } from 'bun:test';
import { DEV_AUTH_SECRET } from '../src/env';
import { assertProductionConfig, productionConfigErrors, type ProductionConfig } from '../src/env-guard';
import { sessionCookieAttributes } from '../src/cookie-policy';

const validProd: ProductionConfig = {
  isProduction: true,
  betterAuthSecret: 'x'.repeat(48),
  betterAuthUrl: 'https://app.syncfocus.dev',
  frontendUrl: 'https://app.syncfocus.dev',
  databaseUrl: 'postgres://user:pass@db.example.com:5432/syncfocus?sslmode=require',
};

describe('production config guard', () => {
  test('accepts a valid production configuration', () => {
    expect(productionConfigErrors(validProd)).toEqual([]);
    expect(() => assertProductionConfig(validProd)).not.toThrow();
  });

  test('dev configuration is never rejected', () => {
    const dev: ProductionConfig = {
      isProduction: false,
      betterAuthSecret: DEV_AUTH_SECRET,
      betterAuthUrl: 'http://localhost:3000',
      frontendUrl: 'http://localhost:5173',
      databaseUrl: '',
    };
    expect(productionConfigErrors(dev)).toEqual([]);
    expect(() => assertProductionConfig(dev)).not.toThrow();
  });

  test('rejects the dev secret placeholder and short secrets', () => {
    expect(productionConfigErrors({ ...validProd, betterAuthSecret: DEV_AUTH_SECRET })).toContain(
      'BETTER_AUTH_SECRET is still the dev placeholder',
    );
    expect(productionConfigErrors({ ...validProd, betterAuthSecret: 'short' })).toContain(
      'BETTER_AUTH_SECRET must be at least 32 characters',
    );
    expect(productionConfigErrors({ ...validProd, betterAuthSecret: '' })).toContain(
      'BETTER_AUTH_SECRET is unset',
    );
  });

  test('rejects non-https / localhost public origins', () => {
    const errors = productionConfigErrors({
      ...validProd,
      betterAuthUrl: 'http://localhost:3000',
      frontendUrl: 'http://app.syncfocus.dev',
    });
    expect(errors.some((e) => e.startsWith('BETTER_AUTH_URL must be the public https:// origin'))).toBe(true);
    expect(errors.some((e) => e.startsWith('FRONTEND_URL must be the public https:// origin'))).toBe(true);
    expect(productionConfigErrors({ ...validProd, frontendUrl: '' })).toContain('FRONTEND_URL is unset');
  });

  test('rejects missing or non-postgres DATABASE_URL', () => {
    expect(productionConfigErrors({ ...validProd, databaseUrl: '' }).some((e) => e.startsWith('DATABASE_URL is unset'))).toBe(true);
    expect(productionConfigErrors({ ...validProd, databaseUrl: 'file:./db.sqlite' }).some((e) => e.startsWith('DATABASE_URL must be a postgres://'))).toBe(true);
  });

  test('assertProductionConfig throws with all errors listed', () => {
    expect(() =>
      assertProductionConfig({
        isProduction: true,
        betterAuthSecret: DEV_AUTH_SECRET,
        betterAuthUrl: 'http://localhost:3000',
        frontendUrl: 'http://localhost:5173',
        databaseUrl: '',
      }),
    ).toThrow(/Invalid production configuration/);
  });
});

describe('session cookie policy', () => {
  test('production cookies are Secure, HttpOnly, SameSite=Lax', () => {
    expect(sessionCookieAttributes(true)).toEqual({ httpOnly: true, sameSite: 'lax', secure: true });
  });

  test('dev cookies work over plain HTTP', () => {
    expect(sessionCookieAttributes(false)).toEqual({ httpOnly: true, sameSite: 'lax', secure: false });
  });
});
