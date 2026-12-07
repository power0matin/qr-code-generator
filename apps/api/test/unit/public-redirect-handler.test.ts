import { describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { createHealthServer } from '../../src/health-server.js';
import { handlePublicRedirectRequest } from '../../src/public-redirect-handler.js';
import type { ApiDatabase } from '../../src/database-client.js';

describe('public dynamic redirects', () => {
  it('keeps GET redirects available when analytics writes fail and excludes HEAD', async () => {
    const statements: string[] = [];
    const database = {
      unsafe: async (statement: string) => {
        statements.push(statement);
        if (statement.includes('FROM moduqr.dynamic_links')) {
          return [{
            linkId: '550e8400-e29b-41d4-a716-446655440000',
            tenantId: '550e8400-e29b-41d4-a716-446655440001',
            destinationUrl: 'https://example.com/campaign',
          }];
        }
        if (statement.includes('INSERT INTO moduqr.link_clicks_daily')) {
          throw new Error('analytics storage unavailable');
        }
        return [];
      },
    } as unknown as ApiDatabase;

    const server = createHealthServer({
      probeDatabase: async () => true,
      handleApiRequest: (request, response, requestId) =>
        handlePublicRedirectRequest(database, request, response, requestId),
      log: () => undefined,
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });

    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('The redirect test server did not bind');
    }
    const origin = 'http://127.0.0.1:' + address.port;
    const code = 'A'.repeat(22);

    try {
      const getResponse = await fetch(origin + '/r/' + code, { redirect: 'manual' });
      expect(getResponse.status).toBe(302);
      expect(getResponse.headers.get('location')).toBe('https://example.com/campaign');
      expect(getResponse.headers.get('cache-control')).toBe('no-store');

      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(statements.filter((statement) => statement.includes('INSERT INTO moduqr.link_clicks_daily'))).toHaveLength(1);

      const headResponse = await fetch(origin + '/r/' + code, {
        method: 'HEAD',
        redirect: 'manual',
      });
      expect(headResponse.status).toBe(302);
      expect(headResponse.headers.get('location')).toBe('https://example.com/campaign');
      expect(await headResponse.text()).toBe('');

      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(statements.filter((statement) => statement.includes('INSERT INTO moduqr.link_clicks_daily'))).toHaveLength(1);

      const unsupportedMethod = await fetch(origin + '/r/' + code, { method: 'POST' });
      expect(unsupportedMethod.status).toBe(405);
      expect(unsupportedMethod.headers.get('allow')).toBe('GET, HEAD');
      const unsupportedBody = await unsupportedMethod.json() as { error?: { code?: string } };
      expect(unsupportedBody.error?.code).toBe('method_not_allowed');
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});
