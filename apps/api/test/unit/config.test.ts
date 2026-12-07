import { describe, expect, it } from 'vitest';
import { loadApiConfig, parseDatabaseUrl, parsePublicRedirectOrigin } from '../../src/config.js';

const testPepper = 'moduqr-unit-test-pepper-32-bytes-minimum';

describe('database configuration', () => {
  it('parses a PostgreSQL URL without logging or exposing credentials', () => {
    expect(
      parseDatabaseUrl('postgresql://api_user:p%40ss%2Fword@db.internal:5433/moduqr?sslmode=require'),
    ).toEqual({
      PGHOST: 'db.internal',
      PGPORT: '5433',
      PGUSER: 'api_user',
      PGPASSWORD: 'p@ss/word',
      PGDATABASE: 'moduqr',
      PGAPPNAME: 'moduqr-api',
      PGCONNECT_TIMEOUT: '2',
      PGSSLMODE: 'require',
    });
  });

  it('supports IPv6 database hosts', () => {
    expect(parseDatabaseUrl('postgresql://api_user:secret@[::1]:5432/moduqr')['PGHOST']).toBe('::1');
  });

  it.each([
    'https://db.internal/moduqr',
    'postgresql:///moduqr',
    'postgresql://api_user@db.internal/',
    'postgresql://api_user@db.internal/moduqr?sslmode=unknown',
    'postgresql://api_user@db.internal/moduqr?application_name=unreviewed',
  ])('rejects unsupported or incomplete database URLs', (databaseUrl) => {
    expect(() => parseDatabaseUrl(databaseUrl)).toThrow();
  });

  it('validates runtime port and requires a database URL', () => {
    expect(() => loadApiConfig({ PORT: '0' })).toThrow();
    expect(() =>
      loadApiConfig({
        DATABASE_URL: 'postgresql://api_user:secret@db.internal/moduqr',
        API_KEY_PEPPER: testPepper,
        PORT: '70000',
      }),
    ).toThrow();
  });

  it('requires a stable API-key pepper', () => {
    expect(() => loadApiConfig({ DATABASE_URL: 'postgresql://api_user:secret@db.internal/moduqr' })).toThrow(/API_KEY_PEPPER/);
    expect(() => loadApiConfig({ DATABASE_URL: 'postgresql://api_user:secret@db.internal/moduqr', API_KEY_PEPPER: 'short' })).toThrow(/API_KEY_PEPPER/);
  });

  it('accepts only a valid public redirect origin', () => {
    expect(parsePublicRedirectOrigin(undefined)).toBeNull();
    expect(parsePublicRedirectOrigin('')).toBeNull();
    expect(parsePublicRedirectOrigin('https://links.example.com')).toBe('https://links.example.com');
    expect(parsePublicRedirectOrigin('http://127.0.0.1:4100/')).toBe('http://127.0.0.1:4100');
    expect(() => parsePublicRedirectOrigin('javascript:alert(1)')).toThrow();
    expect(() => parsePublicRedirectOrigin('https://user:pass@links.example.com')).toThrow();
    expect(() => parsePublicRedirectOrigin('https://links.example.com/base')).toThrow();
  });

  it('uses an explicit, bounded API runtime configuration', () => {
    expect(
      loadApiConfig({
        DATABASE_URL: 'postgresql://api_user:secret@db.internal/moduqr',
        API_KEY_PEPPER: testPepper,
        PORT: '4400',
        HOST: '127.0.0.1',
        PUBLIC_REDIRECT_ORIGIN: 'https://links.example.test',
      }),
    ).toMatchObject({
      host: '127.0.0.1',
      port: 4400,
      apiKeyPepper: testPepper,
      publicRedirectOrigin: 'https://links.example.test',
      databaseEnvironment: {
        PGHOST: 'db.internal',
        PGPORT: '5432',
        PGUSER: 'api_user',
        PGDATABASE: 'moduqr',
      },
    });
  });
});
