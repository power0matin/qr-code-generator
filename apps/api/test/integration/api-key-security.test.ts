import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiDatabase } from '../../src/database-client.js';
import { runMigrations } from '../../src/migrate.js';
import { bootstrapTenant, createTenantApiKey } from '../../src/api-key-service.js';
import { createHealthServer } from '../../src/health-server.js';
import { handleApiRequest } from '../../src/api-router.js';
import { pruneDailyLinkAnalytics } from '../../src/analytics-retention.js';
import { consumeApiKeyRateLimit } from '../../src/api-rate-limit.js';
import {
  completeIdempotencyRecord,
  hashIdempotencyRequest,
  reserveIdempotencyRecord,
} from '../../src/idempotency.js';
import type { ApiDatabase } from '../../src/database-client.js';
import type { Server } from 'node:http';

const databaseUrl = process.env['DATABASE_URL'];
const testApiKeyPepper = 'moduqr-integration-test-pepper-32-bytes-minimum';
let database: ApiDatabase | undefined;
let server: Server | undefined;
let origin = '';
let bootstrapTenantId = '';
let secondaryTenantId = '';

async function listen(): Promise<void> {
  if (!database) throw new Error('Integration database is not initialized');
  server = createHealthServer({
    probeDatabase: async () => true,
    corsAllowedOrigins: ['https://studio.example.test'],
    handleApiRequest: (request, response, requestId) =>
      handleApiRequest(database as ApiDatabase, request, response, requestId, {
        apiKeyPepper: testApiKeyPepper,
        publicRedirectOrigin: 'https://links.example.test',
      }),
  });

  await new Promise<void>((resolve, reject) => {
    server?.once('error', reject);
    server?.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('API test server did not bind');
  origin = 'http://127.0.0.1:' + address.port;
}

async function apiRequest(
  path: string,
  options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.token) headers['authorization'] = 'Bearer ' + options.token;
  if (options.body !== undefined) headers['content-type'] = 'application/json';

  const init: RequestInit = {
    method: options.method ?? 'GET',
    headers,
    redirect: 'manual',
  };
  if (options.body !== undefined) init.body = JSON.stringify(options.body);
  return fetch(origin + path, init);
}

async function responseJson(response: Response): Promise<Record<string, unknown>> {
  return await response.json() as Record<string, unknown>;
}

beforeAll(async () => {
  if (!databaseUrl) throw new Error('DATABASE_URL must point to a disposable PostgreSQL database');
  await runMigrations(databaseUrl);
  database = createApiDatabase(databaseUrl);

  // The CI service is disposable. Reset only the single bootstrap fixture so this
  // test remains repeatable when the same integration database is reused locally.
  await database.unsafe('DELETE FROM moduqr.tenants WHERE is_bootstrap_owner = true');
}, 60_000);

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server?.close((error) => (error ? reject(error) : resolve()));
    });
  }
  if (database) {
    if (bootstrapTenantId) {
      await database.unsafe('DELETE FROM moduqr.tenants WHERE id = $1::uuid', [bootstrapTenantId]);
    }
    if (secondaryTenantId) {
      await database.unsafe('DELETE FROM moduqr.tenants WHERE id = $1::uuid', [secondaryTenantId]);
    }
    await database.end({ timeout: 5 });
  }
});

describe('Phase 3B tenant API-key security', () => {
  it('enforces tenant isolation, key lifecycle, rate limits and idempotency', async () => {
    if (!database) throw new Error('Integration database is not initialized');

    const bootstrap = await bootstrapTenant(database, 'ModuQR security integration', testApiKeyPepper);
    bootstrapTenantId = bootstrap.tenantId;
    expect(bootstrap.apiKey.token).toMatch(/^mqk_live_/);
    await expect(bootstrapTenant(database, 'Duplicate bootstrap', testApiKeyPepper)).rejects.toThrow(
      'A bootstrap tenant already exists',
    );

    secondaryTenantId = randomUUID();
    await database.unsafe(
      'INSERT INTO moduqr.tenants (id, name, status, is_bootstrap_owner) ' +
      'VALUES ($1::uuid, $2, \'active\', false)',
      [secondaryTenantId, 'Secondary integration tenant'],
    );

    const secondaryKey = await createTenantApiKey(
      database,
      secondaryTenantId,
      ['keys:manage'],
      new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000),
      testApiKeyPepper,
    );

    await listen();

    const allowedPreflight = await fetch(origin + '/v1/links', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://studio.example.test',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type,idempotency-key',
      },
    });
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers.get('access-control-allow-origin')).toBe('https://studio.example.test');
    expect(allowedPreflight.headers.get('access-control-allow-headers')).toContain('Idempotency-Key');

    const deniedPreflight = await fetch(origin + '/v1/links', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://untrusted.example.test',
        'access-control-request-method': 'POST',
      },
    });
    expect(deniedPreflight.status).toBe(403);

    const openApiResponse = await apiRequest('/v1/openapi.json');
    expect(openApiResponse.status).toBe(200);
    expect(openApiResponse.headers.get('content-type')).toContain('application/vnd.oai.openapi+json');
    const openApi = await responseJson(openApiResponse);
    expect(openApi['openapi']).toBe('3.1.0');
    expect(openApi['paths']).toHaveProperty('/v1/links/{id}/analytics');
    expect(openApi['paths']).toHaveProperty('/r/{code}');

    const unauthenticated = await apiRequest('/v1/api-keys');
    expect(unauthenticated.status).toBe(401);

    const invalidToken = await apiRequest('/v1/api-keys', { token: 'mqk_live_invalid.invalid' });
    expect(invalidToken.status).toBe(401);

    const firstList = await apiRequest('/v1/api-keys', { token: bootstrap.apiKey.token });
    expect(firstList.status).toBe(200);
    expect(firstList.headers.get('cache-control')).toBe('no-store');
    expect(firstList.headers.get('ratelimit-limit')).toBe('60');
    const firstListBody = await responseJson(firstList);
    const firstListData = firstListBody['data'] as Array<Record<string, unknown>>;
    expect(firstListData).toHaveLength(1);
    expect(firstListData[0]?.['id']).toBe(bootstrap.apiKey.id);
    expect(firstListData[0]).not.toHaveProperty('token');
    expect(firstListData[0]).not.toHaveProperty('secretHash');

    const restrictedCreate = await apiRequest('/v1/api-keys', {
      method: 'POST',
      token: bootstrap.apiKey.token,
      body: { scopes: ['links:read'], expiresAt: null },
    });
    expect(restrictedCreate.status).toBe(201);
    const restrictedBody = await responseJson(restrictedCreate);
    const restrictedKey = restrictedBody['data'] as { id: string; token: string; scopes: string[] };
    expect(restrictedKey.token).toMatch(/^mqk_live_/);
    expect(restrictedKey.scopes).toEqual(['links:read']);

    const lastOwnerRevoke = await apiRequest('/v1/api-keys/' + bootstrap.apiKey.id, {
      method: 'DELETE',
      token: bootstrap.apiKey.token,
    });
    expect(lastOwnerRevoke.status).toBe(409);
    expect((await responseJson(lastOwnerRevoke))['error']).toMatchObject({ code: 'last_managing_key' });

    const lastOwnerDowngrade = await apiRequest('/v1/api-keys/' + bootstrap.apiKey.id + '/rotate', {
      method: 'POST',
      token: bootstrap.apiKey.token,
      body: { scopes: ['links:read'] },
    });
    expect(lastOwnerDowngrade.status).toBe(409);

    const tenantSpoof = await apiRequest('/v1/api-keys', {
      method: 'POST',
      token: bootstrap.apiKey.token,
      body: { tenantId: secondaryTenantId, scopes: ['keys:manage'] },
    });
    expect(tenantSpoof.status).toBe(400);

    const replaySecret = await apiRequest('/v1/api-keys', {
      method: 'POST',
      token: bootstrap.apiKey.token,
      headers: { 'idempotency-key': 'should-not-replay-secret' },
      body: { scopes: ['links:read'] },
    });
    expect(replaySecret.status).toBe(400);

    const restrictedList = await apiRequest('/v1/api-keys', { token: restrictedKey.token });
    expect(restrictedList.status).toBe(403);

    const secondarySelfRevoke = await apiRequest('/v1/api-keys/' + secondaryKey.id, {
      method: 'DELETE',
      token: secondaryKey.token,
    });
    expect(secondarySelfRevoke.status).toBe(409);

    const secondaryList = await apiRequest('/v1/api-keys', { token: secondaryKey.token });
    expect(secondaryList.status).toBe(200);
    const secondaryBody = await responseJson(secondaryList);
    const secondaryData = secondaryBody['data'] as Array<Record<string, unknown>>;
    expect(secondaryData).toHaveLength(1);
    expect(secondaryData[0]?.['id']).toBe(secondaryKey.id);
    expect(secondaryData[0]?.['id']).not.toBe(bootstrap.apiKey.id);

    const crossTenantRevoke = await apiRequest('/v1/api-keys/' + secondaryKey.id, {
      method: 'DELETE',
      token: bootstrap.apiKey.token,
    });
    expect(crossTenantRevoke.status).toBe(404);

    const rotation = await apiRequest('/v1/api-keys/' + bootstrap.apiKey.id + '/rotate', {
      method: 'POST',
      token: bootstrap.apiKey.token,
      body: { expiresAt: null },
    });
    expect(rotation.status).toBe(201);
    const rotationBody = await responseJson(rotation);
    const rotated = rotationBody['data'] as { id: string; token: string; scopes: string[] };
    expect(rotated.token).toMatch(/^mqk_live_/);
    expect(rotated.id).not.toBe(bootstrap.apiKey.id);
    expect(rotated.scopes).toContain('keys:manage');

    const oldOwnerKey = await apiRequest('/v1/api-keys', { token: bootstrap.apiKey.token });
    expect(oldOwnerKey.status).toBe(401);

    const revoked = await apiRequest('/v1/api-keys/' + restrictedKey.id, {
      method: 'DELETE',
      token: rotated.token,
    });
    expect(revoked.status).toBe(200);
    const revokedUse = await apiRequest('/v1/api-keys', { token: restrictedKey.token });
    expect(revokedUse.status).toBe(401);

    const windowStart = new Date('2026-11-07T12:00:00.000Z');
    const limitOne = await consumeApiKeyRateLimit(database, secondaryKey.id, 2, windowStart);
    const limitTwo = await consumeApiKeyRateLimit(database, secondaryKey.id, 2, new Date(windowStart.getTime() + 1_000));
    const limitThree = await consumeApiKeyRateLimit(database, secondaryKey.id, 2, new Date(windowStart.getTime() + 2_000));
    expect(limitOne.allowed).toBe(true);
    expect(limitOne.remaining).toBe(1);
    expect(limitTwo.allowed).toBe(true);
    expect(limitTwo.remaining).toBe(0);
    expect(limitThree.allowed).toBe(false);
    expect(limitThree.remaining).toBe(0);

    const idempotencyKey = 'integration-' + randomUUID();
    const requestHash = hashIdempotencyRequest('POST /v1/links {"destination":"https://example.com"}');
    const reserved = await reserveIdempotencyRecord(database, bootstrapTenantId, idempotencyKey, 'link.create', requestHash);
    expect(reserved.state).toBe('created');

    const completed = await completeIdempotencyRecord(
      database,
      bootstrapTenantId,
      idempotencyKey,
      'link.create',
      requestHash,
      201,
      { resourceId: randomUUID() },
    );
    expect(completed).toBe(true);

    const replay = await reserveIdempotencyRecord(database, bootstrapTenantId, idempotencyKey, 'link.create', requestHash);
    expect(replay.state).toBe('replay');
    if (replay.state === 'replay') {
      expect(replay.responseStatus).toBe(201);
      expect(replay.responseMetadata).toHaveProperty('resourceId');
    }

    const conflictingReplay = await reserveIdempotencyRecord(
      database,
      bootstrapTenantId,
      idempotencyKey,
      'link.create',
      hashIdempotencyRequest('POST /v1/links {"destination":"https://other.example"}'),
    );
    expect(conflictingReplay.state).toBe('conflict');

    const separateTenantKey = await reserveIdempotencyRecord(
      database,
      secondaryTenantId,
      idempotencyKey,
      'link.create',
      requestHash,
    );
    expect(separateTenantKey.state).toBe('created');

    const reusableIdempotencyKey = 'expired-' + randomUUID();
    const firstReservation = await reserveIdempotencyRecord(
      database,
      bootstrapTenantId,
      reusableIdempotencyKey,
      'link.create',
      requestHash,
    );
    expect(firstReservation.state).toBe('created');
    await database.unsafe(
      "UPDATE moduqr.idempotency_records SET created_at = now() - interval '2 seconds', " +
      "expires_at = now() - interval '1 second' " +
      'WHERE tenant_id = $1::uuid AND idempotency_key = $2',
      [bootstrapTenantId, reusableIdempotencyKey],
    );
    const reusedReservation = await reserveIdempotencyRecord(
      database,
      bootstrapTenantId,
      reusableIdempotencyKey,
      'link.create',
      hashIdempotencyRequest('a fresh request'),
    );
    expect(reusedReservation.state).toBe('created');

    const linkCreateKey = 'dynamic-' + randomUUID();
    const createLink = await apiRequest('/v1/links', {
      method: 'POST',
      token: rotated.token,
      headers: { 'idempotency-key': linkCreateKey },
      body: {
        destinationUrl: 'https://example.com/original?campaign=summer',
        label: 'Launch campaign',
      },
    });
    expect(createLink.status).toBe(201);
    const createdBody = await responseJson(createLink);
    const createdLink = createdBody['data'] as {
      id: string;
      code: string;
      destinationUrl: string;
      label: string | null;
      shortUrl: string;
      status: string;
    };
    expect(createdLink.code).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(createdLink.destinationUrl).toBe('https://example.com/original?campaign=summer');
    expect(createdLink.shortUrl).toBe('https://links.example.test/r/' + createdLink.code);
    expect(createdLink.status).toBe('active');

    const replayLink = await apiRequest('/v1/links', {
      method: 'POST',
      token: rotated.token,
      headers: { 'idempotency-key': linkCreateKey },
      body: {
        destinationUrl: 'https://example.com/original?campaign=summer',
        label: 'Launch campaign',
      },
    });
    expect(replayLink.status).toBe(201);
    expect((await responseJson(replayLink))['replayed']).toBe(true);

    const concurrentIdempotencyKey = 'concurrent-' + randomUUID();
    const concurrentDestination = 'https://example.net/concurrent';
    await database.unsafe(`
      CREATE OR REPLACE FUNCTION moduqr.integration_delay_dynamic_link_insert()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $
      BEGIN
        PERFORM pg_sleep(0.2);
        RETURN NEW;
      END;
      $
    `);
    await database.unsafe(
      'CREATE TRIGGER moduqr_integration_delay_dynamic_link_insert ' +
      'BEFORE INSERT ON moduqr.dynamic_links FOR EACH ROW ' +
      'EXECUTE FUNCTION moduqr.integration_delay_dynamic_link_insert()',
    );
    try {
      const concurrentResponses = await Promise.all([
        apiRequest('/v1/links', {
          method: 'POST',
          token: rotated.token,
          headers: { 'idempotency-key': concurrentIdempotencyKey },
          body: { destinationUrl: concurrentDestination, label: 'Concurrent create' },
        }),
        apiRequest('/v1/links', {
          method: 'POST',
          token: rotated.token,
          headers: { 'idempotency-key': concurrentIdempotencyKey },
          body: { destinationUrl: concurrentDestination, label: 'Concurrent create' },
        }),
      ]);
      expect(concurrentResponses.map((response) => response.status)).toEqual([201, 201]);
      const concurrentPayloads = await Promise.all(concurrentResponses.map(responseJson));
      const concurrentLinks = concurrentPayloads.map((payload) =>
        payload['data'] as { id: string; code: string },
      );
      expect(concurrentLinks[0]?.id).toBe(concurrentLinks[1]?.id);
      expect(concurrentPayloads.filter((payload) => payload['replayed'] === true)).toHaveLength(1);
      const concurrentLinkRows = await database.unsafe(
        'SELECT count(*)::text AS count FROM moduqr.dynamic_links ' +
        'WHERE tenant_id = $1::uuid AND destination_url = $2',
        [bootstrapTenantId, concurrentDestination],
      ) as Array<{ count: string }>;
      expect(concurrentLinkRows[0]?.count).toBe('1');
    } finally {
      await database.unsafe('DROP TRIGGER IF EXISTS moduqr_integration_delay_dynamic_link_insert ON moduqr.dynamic_links');
      await database.unsafe('DROP FUNCTION IF EXISTS moduqr.integration_delay_dynamic_link_insert()');
    }

    const rollbackIdempotencyKey = 'rollback-' + randomUUID();
    const rollbackDestination = 'https://example.net/transaction-rollback';
    await database.unsafe(`
      CREATE OR REPLACE FUNCTION moduqr.integration_fail_dynamic_link_insert()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $
      BEGIN
        RAISE EXCEPTION 'intentional integration failure';
      END;
      $
    `);
    await database.unsafe(
      'CREATE TRIGGER moduqr_integration_fail_dynamic_link_insert ' +
      'BEFORE INSERT ON moduqr.dynamic_links FOR EACH ROW ' +
      'EXECUTE FUNCTION moduqr.integration_fail_dynamic_link_insert()',
    );
    try {
      const failedCreate = await apiRequest('/v1/links', {
        method: 'POST',
        token: rotated.token,
        headers: { 'idempotency-key': rollbackIdempotencyKey },
        body: { destinationUrl: rollbackDestination },
      });
      expect(failedCreate.status).toBe(503);
      const rolledBackRecords = await database.unsafe(
        'SELECT count(*)::text AS count FROM moduqr.idempotency_records ' +
        'WHERE tenant_id = $1::uuid AND idempotency_key = $2',
        [bootstrapTenantId, rollbackIdempotencyKey],
      ) as Array<{ count: string }>;
      expect(rolledBackRecords[0]?.count).toBe('0');
    } finally {
      await database.unsafe('DROP TRIGGER IF EXISTS moduqr_integration_fail_dynamic_link_insert ON moduqr.dynamic_links');
      await database.unsafe('DROP FUNCTION IF EXISTS moduqr.integration_fail_dynamic_link_insert()');
    }
    const retryAfterRollback = await apiRequest('/v1/links', {
      method: 'POST',
      token: rotated.token,
      headers: { 'idempotency-key': rollbackIdempotencyKey },
      body: { destinationUrl: rollbackDestination },
    });
    expect(retryAfterRollback.status).toBe(201);

    const conflictingLinkReplay = await apiRequest('/v1/links', {
      method: 'POST',
      token: rotated.token,
      headers: { 'idempotency-key': linkCreateKey },
      body: { destinationUrl: 'https://example.com/a-different-campaign' },
    });
    expect(conflictingLinkReplay.status).toBe(409);

    const unsafeDestination = await apiRequest('/v1/links', {
      method: 'POST',
      token: rotated.token,
      body: { destinationUrl: 'http://127.0.0.1/admin' },
    });
    expect(unsafeDestination.status).toBe(400);

    const unsafeScheme = await apiRequest('/v1/links', {
      method: 'POST',
      token: rotated.token,
      body: { destinationUrl: 'javascript:alert(1)' },
    });
    expect(unsafeScheme.status).toBe(400);

    const firstRedirect = await apiRequest('/r/' + createdLink.code + '?url=https%3A%2F%2Fevil.example');
    expect(firstRedirect.status).toBe(302);
    expect(firstRedirect.headers.get('location')).toBe('https://example.com/original?campaign=summer');
    expect(firstRedirect.headers.get('cache-control')).toBe('no-store');

    const headRedirect = await apiRequest('/r/' + createdLink.code, { method: 'HEAD' });
    expect(headRedirect.status).toBe(302);
    expect(headRedirect.headers.get('location')).toBe('https://example.com/original?campaign=summer');
    expect(await headRedirect.text()).toBe('');

    const changedDestination = await apiRequest('/v1/links/' + createdLink.id, {
      method: 'PATCH',
      token: rotated.token,
      body: { destinationUrl: 'https://example.net/updated', label: null },
    });
    expect(changedDestination.status).toBe(200);
    const changedBody = await responseJson(changedDestination);
    expect((changedBody['data'] as { shortUrl: string }).shortUrl).toBe(createdLink.shortUrl);
    const updatedRedirect = await apiRequest('/r/' + createdLink.code);
    expect(updatedRedirect.status).toBe(302);
    expect(updatedRedirect.headers.get('location')).toBe('https://example.net/updated');

    let analytics: {
      linkId: string;
      days: number;
      totalRequests: string;
      daily: Array<{ day: string; requestCount: string }>;
    } | undefined;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const analyticsResponse = await apiRequest('/v1/links/' + createdLink.id + '/analytics?days=30', {
        token: rotated.token,
      });
      expect(analyticsResponse.status).toBe(200);
      const analyticsBody = await responseJson(analyticsResponse);
      analytics = analyticsBody['data'] as typeof analytics;
      if (analytics?.totalRequests === '2') break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(analytics).toBeDefined();
    expect(analytics?.linkId).toBe(createdLink.id);
    expect(analytics?.days).toBe(30);
    expect(analytics?.totalRequests).toBe('2');
    expect(analytics?.daily).toHaveLength(30);
    expect(analytics?.daily.at(-1)?.requestCount).toBe('2');

    const invalidAnalyticsRange = await apiRequest('/v1/links/' + createdLink.id + '/analytics?days=0', {
      token: rotated.token,
    });
    expect(invalidAnalyticsRange.status).toBe(400);

    const linkReadKey = await createTenantApiKey(
      database,
      secondaryTenantId,
      ['links:read'],
      new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000),
      testApiKeyPepper,
    );
    const crossTenantRead = await apiRequest('/v1/links/' + createdLink.id, { token: linkReadKey.token });
    expect(crossTenantRead.status).toBe(404);

    const restrictedWriteKey = await createTenantApiKey(
      database,
      secondaryTenantId,
      ['links:read'],
      new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000),
      testApiKeyPepper,
    );
    const deniedCreate = await apiRequest('/v1/links', {
      method: 'POST',
      token: restrictedWriteKey.token,
      body: { destinationUrl: 'https://example.org/' },
    });
    expect(deniedCreate.status).toBe(403);

    const disabledLink = await apiRequest('/v1/links/' + createdLink.id, {
      method: 'DELETE',
      token: rotated.token,
    });
    expect(disabledLink.status).toBe(200);
    expect((await responseJson(disabledLink))['data']).toMatchObject({ status: 'disabled' });
    const disabledRedirect = await apiRequest('/r/' + createdLink.code);
    expect(disabledRedirect.status).toBe(404);

    const unknownRedirect = await apiRequest('/r/' + 'A'.repeat(22));
    expect(unknownRedirect.status).toBe(404);

    const secondLinkResponse = await apiRequest('/v1/links', {
      method: 'POST',
      token: rotated.token,
      body: { destinationUrl: 'https://example.org/second-link', label: 'Second link' },
    });
    expect(secondLinkResponse.status).toBe(201);
    const secondLinkBody = await responseJson(secondLinkResponse);
    const secondLink = secondLinkBody['data'] as { id: string; code: string };

    const firstPageResponse = await apiRequest('/v1/links?limit=1', { token: rotated.token });
    expect(firstPageResponse.status).toBe(200);
    const firstPageBody = await responseJson(firstPageResponse);
    const firstPage = firstPageBody['data'] as { items: Array<{ id: string }>; nextCursor: string | null };
    expect(firstPage.items).toHaveLength(1);
    expect(firstPage.nextCursor).toEqual(expect.any(String));

    const secondPageResponse = await apiRequest('/v1/links?limit=1&cursor=' + encodeURIComponent(firstPage.nextCursor ?? ''), {
      token: rotated.token,
    });
    expect(secondPageResponse.status).toBe(200);
    const secondPageBody = await responseJson(secondPageResponse);
    const secondPage = secondPageBody['data'] as { items: Array<{ id: string }>; nextCursor: string | null };
    expect(secondPage.items).toHaveLength(1);
    expect(secondPage.items[0]?.id).not.toBe(firstPage.items[0]?.id);

    const otherTenantSecondLink = await apiRequest('/v1/links/' + secondLink.id, { token: linkReadKey.token });
    expect(otherTenantSecondLink.status).toBe(404);

    const insufficientAnalyticsScope = await apiRequest('/v1/links/' + createdLink.id + '/analytics', {
      token: linkReadKey.token,
    });
    expect(insufficientAnalyticsScope.status).toBe(403);

    const secondaryAnalyticsKey = await createTenantApiKey(
      database,
      secondaryTenantId,
      ['analytics:read'],
      new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000),
      testApiKeyPepper,
    );
    const crossTenantAnalytics = await apiRequest('/v1/links/' + createdLink.id + '/analytics', {
      token: secondaryAnalyticsKey.token,
    });
    expect(crossTenantAnalytics.status).toBe(404);

    await database.unsafe(
      "INSERT INTO moduqr.link_clicks_daily (tenant_id, link_id, day, click_count) " +
      "VALUES ($1::uuid, $2::uuid, CURRENT_DATE - 100, 7)",
      [bootstrapTenantId, createdLink.id],
    );
    const prunedRows = await pruneDailyLinkAnalytics(database, 90);
    expect(prunedRows).toBe(1);
    const oldAnalytics = await database.unsafe(
      "SELECT count(*)::text AS count FROM moduqr.link_clicks_daily " +
      "WHERE tenant_id = $1::uuid AND link_id = $2::uuid AND day < CURRENT_DATE - 90",
      [bootstrapTenantId, createdLink.id],
    ) as Array<{ count: string }>;
    expect(oldAnalytics[0]?.count).toBe('0');

    await database.unsafe(
      "UPDATE moduqr.tenants SET status = 'disabled' WHERE id = $1::uuid",
      [bootstrapTenantId],
    );
    const inactiveTenantRedirect = await apiRequest('/r/' + secondLink.code);
    expect(inactiveTenantRedirect.status).toBe(404);
    await database.unsafe(
      "UPDATE moduqr.tenants SET status = 'active' WHERE id = $1::uuid",
      [bootstrapTenantId],
    );

  }, 60_000);
});
