import type { IncomingMessage, ServerResponse } from 'node:http';
import { findActiveDynamicLinkDestination } from './dynamic-link-service.js';
import type { ApiDatabase } from './database-client.js';

const codePattern = /^[A-Za-z0-9_-]{22}$/;

function sendNotFound(response: ServerResponse, requestId: string): void {
  const body = JSON.stringify({
    error: { code: 'link_not_found', message: 'This dynamic link is unavailable' },
    requestId,
  });
  response.statusCode = 404;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.setHeader('cache-control', 'no-store');
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('referrer-policy', 'no-referrer');
  response.setHeader('x-request-id', requestId);
  response.setHeader('content-length', String(Buffer.byteLength(body)));
  response.end(body);
}

export async function handlePublicRedirectRequest(
  database: ApiDatabase,
  request: IncomingMessage,
  response: ServerResponse,
  requestId: string,
): Promise<void> {
  const method = request.method ?? 'UNKNOWN';
  if (method !== 'GET' && method !== 'HEAD') {
    response.setHeader('allow', 'GET, HEAD');
    sendNotFound(response, requestId);
    response.statusCode = 405;
    return;
  }

  let pathname: string;
  try {
    pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
  } catch {
    sendNotFound(response, requestId);
    return;
  }

  const match = /^\/r\/([^/]+)$/.exec(pathname);
  const code = match?.[1];
  if (!code || !codePattern.test(code)) {
    sendNotFound(response, requestId);
    return;
  }

  const destination = await findActiveDynamicLinkDestination(database, code);
  if (!destination) {
    sendNotFound(response, requestId);
    return;
  }

  response.statusCode = 302;
  response.setHeader('location', destination);
  response.setHeader('cache-control', 'no-store');
  response.setHeader('referrer-policy', 'no-referrer');
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('x-request-id', requestId);
  response.setHeader('content-length', '0');
  response.end();
}
