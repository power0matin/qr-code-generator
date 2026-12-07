import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiDatabase } from './database-client.js';
import { handleApiKeyRequest } from './api-key-handler.js';
import { handleDynamicLinkManagementRequest } from './dynamic-link-handler.js';
import { handlePublicRedirectRequest } from './public-redirect-handler.js';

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
