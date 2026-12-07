import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseAnalyticsDays, parseCreateDynamicLinkRequest, parseUpdateDynamicLinkRequest } from '@moduqr/api-contracts';
import { authenticateApiKey } from './api-key-auth.js';
import { hasApiKeyScope } from './api-key-crypto.js';
import { normalizeDestinationUrl } from './destination-url.js';
import {
  createTenantDynamicLink,
  decodeDynamicLinkCursor,
  getTenantDynamicLinkAnalytics,
  disableTenantDynamicLink,
  getTenantDynamicLink,
  listTenantDynamicLinks,
  updateTenantDynamicLink,
} from './dynamic-link-service.js';
import type { DynamicLinkPatch } from './dynamic-link-service.js';
import { consumeApiKeyRateLimit } from './api-rate-limit.js';
import {
  completeIdempotencyRecordInTransaction,
  hashIdempotencyRequest,
  reserveIdempotencyRecordInTransaction,
} from './idempotency.js';
import type { ApiDatabase } from './database-client.js';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const maximumBodyBytes = 8_192;
const rateLimitPerMinute = 60;
const maximumLinkLifetimeMs = 10 * 365 * 24 * 60 * 60 * 1_000;

type RequestBody = Record<string, unknown>;

class BodyTooLargeError extends Error {}
class InvalidBodyError extends Error {}
class UnsupportedContentTypeError extends Error {}

function sendJson(
  response: ServerResponse,
  statusCode: number,
  payload: Readonly<Record<string, unknown>>,
  requestId: string,
): void {
  const body = JSON.stringify({ ...payload, requestId });
  response.statusCode = statusCode;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.setHeader('cache-control', 'no-store');
  response.setHeader('pragma', 'no-cache');
  response.setHeader('vary', 'Origin, Authorization');
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('referrer-policy', 'no-referrer');
  response.setHeader('x-request-id', requestId);
  response.setHeader('content-length', String(Buffer.byteLength(body)));
  response.end(body);
}

async function readJsonBody(request: IncomingMessage): Promise<RequestBody> {
  const contentType = request.headers['content-type'];
  if (typeof contentType !== 'string' || !/^application\/json(?:\s*;|$)/i.test(contentType)) {
    throw new UnsupportedContentTypeError();
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.length;
    if (totalBytes > maximumBodyBytes) {
      request.resume();
      throw new BodyTooLargeError();
    }
    chunks.push(buffer);
  }

  if (totalBytes === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new InvalidBodyError();
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new InvalidBodyError();
  }
  return parsed as RequestBody;
}

function parseLabel(value: unknown): string | null | undefined {
  if (value === undefined) return null;
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > 120 || /[\u0000-\u001f\u007f]/.test(value)) return undefined;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function parseExpiry(value: unknown, allowUndefined: boolean): Date | null | undefined {
  if (value === undefined) return allowUndefined ? undefined : null;
  if (value === null) return null;
  if (
    typeof value !== 'string' ||
    value.length > 40 ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  ) return undefined;

  const expiresAt = new Date(value);
  const lifetime = expiresAt.getTime() - Date.now();
  if (!Number.isFinite(expiresAt.getTime()) || lifetime <= 0 || lifetime > maximumLinkLifetimeMs) {
    return undefined;
  }
  return expiresAt;
}

function sendBodyError(response: ServerResponse, error: unknown, requestId: string): void {
  const statusCode = error instanceof BodyTooLargeError ? 413 :
    error instanceof UnsupportedContentTypeError ? 415 : 400;
  const code = error instanceof BodyTooLargeError ? 'body_too_large' :
    error instanceof UnsupportedContentTypeError ? 'unsupported_media_type' : 'invalid_json';
  sendJson(response, statusCode, {
    error: { code, message: 'Request body is invalid' },
  }, requestId);
}

function setRateLimitHeaders(
  response: ServerResponse,
  limit: number,
  remaining: number,
  resetAt: Date,
): void {
  response.setHeader('ratelimit-limit', String(limit));
  response.setHeader('ratelimit-remaining', String(remaining));
  response.setHeader('ratelimit-reset', String(Math.max(0, Math.ceil((resetAt.getTime() - Date.now()) / 1_000))));
}

function routeError(response: ServerResponse, statusCode: number, code: string, message: string, requestId: string): void {
  sendJson(response, statusCode, { error: { code, message } }, requestId);
}

export async function handleDynamicLinkManagementRequest(
  database: ApiDatabase,
  request: IncomingMessage,
  response: ServerResponse,
  requestId: string,
  pepper: string,
  redirectOrigin: string | null,
): Promise<void> {
  let url: URL;
  try {
    url = new URL(request.url ?? '/', 'http://localhost');
  } catch {
    routeError(response, 400, 'invalid_request', 'Invalid request path', requestId);
    return;
  }

  const match = /^\/v1\/links(?:\/([^/]+)(?:\/(analytics))?)?$/.exec(url.pathname);
  if (!match || (match[1] && !uuidPattern.test(match[1]))) {
    routeError(response, 404, 'not_found', 'Route not found', requestId);
    return;
  }

  const linkId = match[1]?.toLowerCase();
  const analyticsRoute = match[2] === 'analytics';
  const method = request.method ?? 'UNKNOWN';
  const allowedMethod = analyticsRoute
    ? Boolean(linkId) && method === 'GET'
    : linkId
      ? method === 'GET' || method === 'PATCH' || method === 'DELETE'
      : method === 'GET' || method === 'POST';

  if (!allowedMethod) {
    response.setHeader('allow', analyticsRoute ? 'GET' : linkId ? 'GET, PATCH, DELETE' : 'GET, POST');
    routeError(response, 405, 'method_not_allowed', 'Method not allowed', requestId);
    return;
  }

  const requiredScope = analyticsRoute ? 'analytics:read' : method === 'GET' ? 'links:read' :
    method === 'DELETE' ? 'links:delete' : 'links:write';
  const identity = await authenticateApiKey(database, request.headers, pepper);
  if (!identity) {
    response.setHeader('www-authenticate', 'Bearer');
    routeError(response, 401, 'unauthorized', 'A valid API key is required', requestId);
    return;
  }

  const rateLimit = await consumeApiKeyRateLimit(database, identity.id, rateLimitPerMinute);
  setRateLimitHeaders(response, rateLimit.limit, rateLimit.remaining, rateLimit.resetAt);
  if (!rateLimit.allowed) {
    response.setHeader('retry-after', String(Math.max(1, Math.ceil((rateLimit.resetAt.getTime() - Date.now()) / 1_000))));
    routeError(response, 429, 'rate_limit_exceeded', 'Rate limit exceeded', requestId);
    return;
  }

  if (!hasApiKeyScope(identity.scopes, requiredScope)) {
    routeError(response, 403, 'insufficient_scope', 'The API key lacks the required scope', requestId);
    return;
  }

  if (analyticsRoute && linkId && method === 'GET') {
    const allowedQuery = ['days'];
    if ([...url.searchParams.keys()].some((key) => !allowedQuery.includes(key))) {
      routeError(response, 400, 'invalid_query', 'Only days is supported', requestId);
      return;
    }
    const daysValues = url.searchParams.getAll('days');
    const days = parseAnalyticsDays(daysValues[0] ?? null, daysValues.length > 1);
    if (days === null) {
      routeError(response, 400, 'invalid_days', 'Days must be an integer from 1 to 90', requestId);
      return;
    }
    const analytics = await getTenantDynamicLinkAnalytics(database, identity.tenantId, linkId, days);
    if (!analytics) {
      routeError(response, 404, 'not_found', 'Link not found', requestId);
      return;
    }
    sendJson(response, 200, { data: analytics }, requestId);
    return;
  }

  if (!linkId && method === 'GET') {
    const allowedQuery = ['limit', 'cursor'];
    if ([...url.searchParams.keys()].some((key) => !allowedQuery.includes(key))) {
      routeError(response, 400, 'invalid_query', 'Only limit and cursor are supported', requestId);
      return;
    }
    const limits = url.searchParams.getAll('limit');
    const cursors = url.searchParams.getAll('cursor');
    if (limits.length > 1 || cursors.length > 1) {
      routeError(response, 400, 'invalid_query', 'Query parameters must not be repeated', requestId);
      return;
    }
    const rawLimit = limits[0] ?? '25';
    if (!/^\d{1,3}$/.test(rawLimit)) {
      routeError(response, 400, 'invalid_limit', 'Limit must be an integer from 1 to 100', requestId);
      return;
    }
    const limit = Number(rawLimit);
    if (limit < 1 || limit > 100) {
      routeError(response, 400, 'invalid_limit', 'Limit must be an integer from 1 to 100', requestId);
      return;
    }
    if (!redirectOrigin) {
      routeError(response, 503, 'redirect_origin_not_configured', 'Dynamic links are not configured on this API instance', requestId);
      return;
    }
    const rawCursor = cursors[0];
    const cursor = rawCursor === undefined ? null : decodeDynamicLinkCursor(rawCursor);
    if (rawCursor !== undefined && !cursor) {
      routeError(response, 400, 'invalid_cursor', 'The pagination cursor is invalid', requestId);
      return;
    }
    const page = await listTenantDynamicLinks(database, identity.tenantId, limit, cursor, redirectOrigin);
    sendJson(response, 200, { data: page }, requestId);
    return;
  }

  if (!linkId && method === 'POST') {
    if (!redirectOrigin) {
      routeError(response, 503, 'redirect_origin_not_configured', 'Dynamic links are not configured on this API instance', requestId);
      return;
    }

    let body: RequestBody;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendBodyError(response, error, requestId);
      return;
    }
    const contract = parseCreateDynamicLinkRequest(body);
    if (!contract) {
      routeError(response, 400, 'invalid_fields', 'Only destinationUrl, label and expiresAt are accepted with valid types', requestId);
      return;
    }

    const destinationUrl = normalizeDestinationUrl(contract.destinationUrl, redirectOrigin);
    const label = parseLabel(contract.label);
    const expiresAt = parseExpiry(contract.expiresAt, false);
    if (!destinationUrl || label === undefined || expiresAt === undefined) {
      routeError(response, 400, 'invalid_link', 'Destination, label or expiry is invalid', requestId);
      return;
    }

    const idempotencyHeader = request.headers['idempotency-key'];
    if (Array.isArray(idempotencyHeader)) {
      routeError(response, 400, 'invalid_idempotency_key', 'Use a single Idempotency-Key value', requestId);
      return;
    }
    const idempotencyKey = idempotencyHeader;
    if (idempotencyKey !== undefined) {
      if (!/^[A-Za-z0-9._:-]{1,128}$/.test(idempotencyKey)) {
        routeError(response, 400, 'invalid_idempotency_key', 'The Idempotency-Key is invalid', requestId);
        return;
      }
      const requestHash = hashIdempotencyRequest(JSON.stringify({
        operation: 'link.create',
        destinationUrl,
        label,
        expiresAt: expiresAt?.toISOString() ?? null,
      }));

      // Keep reservation, resource creation and the replay result in one
      // transaction so concurrent retries cannot observe a committed pending key.
      const outcome = await database.begin(async (transaction) => {
        const reservation = await reserveIdempotencyRecordInTransaction(
          transaction,
          identity.tenantId,
          idempotencyKey,
          'link.create',
          requestHash,
        );
        if (reservation.state === 'conflict') return { state: 'conflict' as const };
        if (reservation.state === 'replay') {
          const resourceId = reservation.responseMetadata['resourceId'];
          if (reservation.responseStatus === null || typeof resourceId !== 'string' || !uuidPattern.test(resourceId)) {
            return { state: 'in_progress' as const };
          }
          const existing = await getTenantDynamicLink(transaction, identity.tenantId, resourceId, redirectOrigin);
          if (!existing) return { state: 'unavailable' as const };
          return {
            state: 'replay' as const,
            responseStatus: reservation.responseStatus,
            data: existing,
          };
        }

        const created = await createTenantDynamicLink(
          transaction,
          identity.tenantId,
          destinationUrl,
          label,
          expiresAt,
          redirectOrigin,
        );
        const completed = await completeIdempotencyRecordInTransaction(
          transaction,
          identity.tenantId,
          idempotencyKey,
          'link.create',
          requestHash,
          201,
          { resourceId: created.id },
        );
        if (!completed) throw new Error('Idempotency record could not be completed');
        return { state: 'created' as const, data: created };
      });

      if (outcome.state === 'conflict') {
        routeError(response, 409, 'idempotency_conflict', 'The Idempotency-Key was already used for a different request', requestId);
        return;
      }
      if (outcome.state === 'in_progress') {
        routeError(response, 409, 'idempotency_in_progress', 'A request using this Idempotency-Key is still being processed', requestId);
        return;
      }
      if (outcome.state === 'unavailable') {
        routeError(response, 409, 'idempotency_result_unavailable', 'The original request result is no longer available', requestId);
        return;
      }
      sendJson(
        response,
        outcome.state === 'replay' ? outcome.responseStatus : 201,
        {
          data: outcome.data,
          ...(outcome.state === 'replay' ? { replayed: true } : {}),
        },
        requestId,
      );
      return;
    }

    const created = await createTenantDynamicLink(
      database,
      identity.tenantId,
      destinationUrl,
      label,
      expiresAt,
      redirectOrigin,
    );
    sendJson(response, 201, { data: created }, requestId);
    return;
  }

  if (linkId && method === 'GET') {
    if (!redirectOrigin) {
      routeError(response, 503, 'redirect_origin_not_configured', 'Dynamic links are not configured on this API instance', requestId);
      return;
    }
    const link = await getTenantDynamicLink(database, identity.tenantId, linkId, redirectOrigin);
    if (!link) {
      routeError(response, 404, 'not_found', 'Link not found', requestId);
      return;
    }
    sendJson(response, 200, { data: link }, requestId);
    return;
  }

  if (linkId && method === 'PATCH') {
    if (!redirectOrigin) {
      routeError(response, 503, 'redirect_origin_not_configured', 'Dynamic links are not configured on this API instance', requestId);
      return;
    }
    let body: RequestBody;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendBodyError(response, error, requestId);
      return;
    }
    const contract = parseUpdateDynamicLinkRequest(body);
    if (!contract) {
      routeError(response, 400, 'invalid_fields', 'Provide valid destinationUrl, label, expiresAt or status fields', requestId);
      return;
    }

    const patch: DynamicLinkPatch = {};
    if (Object.prototype.hasOwnProperty.call(contract, 'destinationUrl')) {
      const destinationUrl = normalizeDestinationUrl(contract.destinationUrl, redirectOrigin);
      if (!destinationUrl) {
        routeError(response, 400, 'invalid_destination', 'Destination URL is invalid', requestId);
        return;
      }
      Object.assign(patch, { destinationUrl });
    }
    if (Object.prototype.hasOwnProperty.call(contract, 'label')) {
      const label = parseLabel(contract.label);
      if (label === undefined) {
        routeError(response, 400, 'invalid_label', 'Label must contain at most 120 printable characters', requestId);
        return;
      }
      Object.assign(patch, { label });
    }
    if (Object.prototype.hasOwnProperty.call(contract, 'expiresAt')) {
      const expiresAt = parseExpiry(contract.expiresAt, true);
      if (expiresAt === undefined) {
        routeError(response, 400, 'invalid_expiry', 'Expiry must be a future ISO-8601 timestamp or null', requestId);
        return;
      }
      Object.assign(patch, { expiresAt });
    }
    if (Object.prototype.hasOwnProperty.call(contract, 'status')) {
      if (contract.status !== 'active' && contract.status !== 'disabled') {
        routeError(response, 400, 'invalid_status', 'Status must be active or disabled', requestId);
        return;
      }
      Object.assign(patch, { status: contract.status });
    }

    const updated = await updateTenantDynamicLink(database, identity.tenantId, linkId, patch, redirectOrigin);
    if (!updated) {
      routeError(response, 404, 'not_found', 'Link not found', requestId);
      return;
    }
    sendJson(response, 200, { data: updated }, requestId);
    return;
  }

  if (linkId && method === 'DELETE') {
    if (!redirectOrigin) {
      routeError(response, 503, 'redirect_origin_not_configured', 'Dynamic links are not configured on this API instance', requestId);
      return;
    }
    const disabled = await disableTenantDynamicLink(database, identity.tenantId, linkId, redirectOrigin);
    if (!disabled) {
      routeError(response, 404, 'not_found', 'Link not found', requestId);
      return;
    }
    sendJson(response, 200, { data: disabled }, requestId);
  }
}
