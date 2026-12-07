import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiDatabase } from './database-client.js';
import { handleApiKeyRequest } from './api-key-handler.js';
import { handleDynamicLinkManagementRequest } from './dynamic-link-handler.js';
import { handlePublicRedirectRequest } from './public-redirect-handler.js';
import { openApiDocument } from '@moduqr/api-contracts';

export interface ApiRequestConfig {
  readonly apiKeyPepper: string;
  readonly publicRedirectOrigin: string | null;
}

export async function handleApiRequest(
  database: ApiDatabase,
  request: IncomingMessage,
  response: ServerResponse,
  requestId: string,
  config: ApiRequestConfig,
): Promise<void> {
  let pathname: string;
  try {
    pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
  } catch {
    pathname = '/';
  }

  if (pathname === '/v1/openapi.json') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.statusCode = 405;
      response.setHeader('allow', 'GET, HEAD');
      response.setHeader('cache-control', 'no-store');
      response.setHeader('content-length', '0');
      response.end();
      return;
    }
    const body = JSON.stringify(openApiDocument);
    response.statusCode = 200;
    response.setHeader('content-type', 'application/vnd.oai.openapi+json;version=3.1');
    response.setHeader('cache-control', 'no-store');
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('x-request-id', requestId);
    response.setHeader('content-length', String(Buffer.byteLength(body)));
    response.end(request.method === 'HEAD' ? undefined : body);
    return;
  }

  if (pathname === '/r' || pathname.startsWith('/r/')) {
    await handlePublicRedirectRequest(database, request, response, requestId);
    return;
  }
  if (pathname === '/v1/links' || pathname.startsWith('/v1/links/')) {
    await handleDynamicLinkManagementRequest(
      database,
      request,
      response,
      requestId,
      config.apiKeyPepper,
      config.publicRedirectOrigin,
    );
    return;
  }
  await handleApiKeyRequest(database, request, response, requestId, config.apiKeyPepper);
}
