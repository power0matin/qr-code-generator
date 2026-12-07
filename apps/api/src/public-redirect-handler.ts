import type { IncomingMessage, ServerResponse } from 'node:http';
import { findActiveDynamicLinkDestination, incrementDailyRedirectRequest } from './dynamic-link-service.js';
import { writeLog } from './logger.js';
import type { ApiDatabase } from './database-client.js';

const codePattern = /^[A-Za-z0-9_-]{22}$/;

function sendError(response: ServerResponse, statusCode: number, code: string, message: string, requestId: string, head: boolean): void {
  const body = JSON.stringify({
    error: { code, message },
    requestId,
  });
  response.statusCode = statusCode;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.setHeader('cache-control', 'no-store');
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('referrer-policy', 'no-referrer');
  response.setHeader('x-request-id', requestId);
  response.setHeader('content-length', String(Buffer.byteLength(body)));
  response.end(head ? undefined : body);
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
    sendError(response, 405, 'method_not_allowed', 'Method not allowed', requestId, method === 'HEAD');
    return;
  }

  let pathname: string;
  try {
    pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
  } catch {
    sendError(response, 404, 'link_not_found', 'This dynamic link is unavailable', requestId, method === 'HEAD');
    return;
  }

  const match = /^\/r\/([^/]+)$/.exec(pathname);
  const code = match?.[1];
  if (!code || !codePattern.test(code)) {
    sendError(response, 404, 'link_not_found', 'This dynamic link is unavailable', requestId, method === 'HEAD');
    return;
  }

  const link = await findActiveDynamicLinkDestination(database, code);
  if (!link) {
    sendError(response, 404, 'link_not_found', 'This dynamic link is unavailable', requestId, method === 'HEAD');
    return;
  }

  if (method === 'GET') {
    void incrementDailyRedirectRequest(database, link.tenantId, link.linkId)
      .catch(() => writeLog('warn', 'analytics_write_failed', { requestId }));
  }

  response.statusCode = 302;
  response.setHeader('location', link.destinationUrl);
  response.setHeader('cache-control', 'no-store');
  response.setHeader('referrer-policy', 'no-referrer');
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('x-request-id', requestId);
  response.setHeader('content-length', '0');
  response.end();
}
