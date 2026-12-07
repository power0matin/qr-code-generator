const createFields = new Set(['destinationUrl', 'label', 'expiresAt']);
const updateFields = new Set(['destinationUrl', 'label', 'expiresAt', 'status']);

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyFields(value, allowed) {
  return Object.keys(value).every((key) => allowed.has(key));
}

function printable(value, maximumLength) {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximumLength &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function httpDestination(value) {
  if (!printable(value, 2048) || value.trim() !== value) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.hostname.length > 0 &&
      url.username.length === 0 &&
      url.password.length === 0;
  } catch {
    return false;
  }
}

export function isValidIsoDateTime(value) {
  if (typeof value !== 'string' || value.length > 40) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[10] === undefined ? 0 : Number(match[10]);
  const offsetMinute = match[11] === undefined ? 0 : Number(match[11]);
  if (
    month < 1 || month > 12 || day < 1 || day > 31 ||
    hour > 23 || minute > 59 || second > 59 ||
    offsetHour > 23 || offsetMinute > 59
  ) return false;

  const calendar = new Date(0);
  calendar.setUTCHours(0, 0, 0, 0);
  calendar.setUTCFullYear(year, month - 1, day);
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day
  ) return false;

  return Number.isFinite(new Date(value).getTime());
}

export function parseCreateDynamicLinkRequest(value) {
  if (!isRecord(value) || !hasOnlyFields(value, createFields)) return null;
  if (!httpDestination(value.destinationUrl)) return null;
  if (Object.hasOwn(value, 'label') && value.label !== null &&
      (typeof value.label !== 'string' || value.label.length > 120 || /[\u0000-\u001f\u007f]/.test(value.label))) return null;
  if (Object.hasOwn(value, 'expiresAt') && value.expiresAt !== null && !isValidIsoDateTime(value.expiresAt)) return null;

  const result = { destinationUrl: value.destinationUrl };
  if (Object.hasOwn(value, 'label')) result.label = value.label;
  if (Object.hasOwn(value, 'expiresAt')) result.expiresAt = value.expiresAt;
  return result;
}

export function parseUpdateDynamicLinkRequest(value) {
  if (!isRecord(value) || Object.keys(value).length === 0 || !hasOnlyFields(value, updateFields)) return null;
  if (Object.hasOwn(value, 'destinationUrl') &&
      !httpDestination(value.destinationUrl)) return null;
  if (Object.hasOwn(value, 'label') && value.label !== null &&
      (typeof value.label !== 'string' || value.label.length > 120 || /[\u0000-\u001f\u007f]/.test(value.label))) return null;
  if (Object.hasOwn(value, 'expiresAt') && value.expiresAt !== null && !isValidIsoDateTime(value.expiresAt)) return null;
  if (Object.hasOwn(value, 'status') && value.status !== 'active' && value.status !== 'disabled') return null;
  return { ...value };
}

export function parseAnalyticsDays(value, repeated = false) {
  if (repeated) return null;
  if (value === null || value === undefined) return 30;
  if (typeof value !== 'string' || !/^\d{1,2}$/.test(value)) return null;
  const days = Number(value);
  return Number.isInteger(days) && days >= 1 && days <= 90 ? days : null;
}

export const apiContractSchemas = {
  CreateDynamicLinkRequest: {
    type: 'object',
    additionalProperties: false,
    required: ['destinationUrl'],
    properties: {
      destinationUrl: { type: 'string', format: 'uri', pattern: '^https?://', minLength: 1, maxLength: 2048 },
      label: { type: ['string', 'null'], maxLength: 120 },
      expiresAt: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  UpdateDynamicLinkRequest: {
    type: 'object',
    additionalProperties: false,
    minProperties: 1,
    properties: {
      destinationUrl: { type: 'string', format: 'uri', pattern: '^https?://', minLength: 1, maxLength: 2048 },
      label: { type: ['string', 'null'], maxLength: 120 },
      expiresAt: { type: ['string', 'null'], format: 'date-time' },
      status: { type: 'string', enum: ['active', 'disabled'] },
    },
  },
  DynamicLink: {
    type: 'object',
    required: ['id', 'code', 'destinationUrl', 'label', 'status', 'expiresAt', 'createdAt', 'updatedAt', 'shortUrl'],
    properties: {
      id: { type: 'string', format: 'uuid' },
      code: { type: 'string', pattern: '^[A-Za-z0-9_-]{22}$' },
      destinationUrl: { type: 'string', format: 'uri' },
      label: { type: ['string', 'null'] },
      status: { type: 'string', enum: ['active', 'disabled'] },
      expiresAt: { type: ['string', 'null'], format: 'date-time' },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
      shortUrl: { type: 'string', format: 'uri' },
    },
  },
  DynamicLinkResponse: {
    type: 'object',
    required: ['data', 'requestId'],
    properties: {
      data: { $ref: '#/components/schemas/DynamicLink' },
      replayed: { type: 'boolean', description: 'Present and true when a create response replays an earlier idempotent request.' },
      requestId: { type: 'string' },
    },
  },
  DynamicLinkPage: {
    type: 'object',
    required: ['items', 'nextCursor'],
    properties: {
      items: { type: 'array', items: { $ref: '#/components/schemas/DynamicLink' } },
      nextCursor: { type: ['string', 'null'] },
    },
  },
  DynamicLinkPageResponse: {
    type: 'object',
    required: ['data', 'requestId'],
    properties: {
      data: { $ref: '#/components/schemas/DynamicLinkPage' },
      requestId: { type: 'string' },
    },
  },
  DailyRedirectRequestCount: {
    type: 'object',
    required: ['day', 'requestCount'],
    properties: {
      day: { type: 'string', format: 'date' },
      requestCount: { type: 'string', pattern: '^[0-9]+$' },
    },
  },
  DynamicLinkAnalytics: {
    type: 'object',
    required: ['linkId', 'days', 'totalRequests', 'daily'],
    properties: {
      linkId: { type: 'string', format: 'uuid' },
      days: { type: 'integer', minimum: 1, maximum: 90 },
      totalRequests: { type: 'string', pattern: '^[0-9]+$' },
      daily: { type: 'array', items: { $ref: '#/components/schemas/DailyRedirectRequestCount' } },
    },
  },
  DynamicLinkAnalyticsResponse: {
    type: 'object',
    required: ['data', 'requestId'],
    properties: {
      data: { $ref: '#/components/schemas/DynamicLinkAnalytics' },
      requestId: { type: 'string' },
    },
  },
  ApiKeyScopes: {
    type: 'array',
    minItems: 1,
    maxItems: 5,
    uniqueItems: true,
    items: { type: 'string', enum: ['links:read', 'links:write', 'links:delete', 'analytics:read', 'keys:manage'] },
  },
  ApiKeyCreateRequest: {
    type: 'object',
    additionalProperties: false,
    required: ['scopes'],
    properties: {
      scopes: { $ref: '#/components/schemas/ApiKeyScopes' },
      expiresAt: { type: ['string', 'null'], format: 'date-time', description: 'Null means no expiry. Omission defaults to 90 days.' },
    },
  },
  ApiKeyRotateRequest: {
    type: 'object',
    additionalProperties: false,
    properties: {
      scopes: { $ref: '#/components/schemas/ApiKeyScopes' },
      expiresAt: { type: ['string', 'null'], format: 'date-time', description: 'Null means no expiry. Omission defaults to 90 days.' },
    },
  },
  ApiKeyMetadata: {
    type: 'object',
    required: ['id', 'prefix', 'scopes', 'createdAt', 'expiresAt', 'lastUsedAt', 'revokedAt'],
    properties: {
      id: { type: 'string', format: 'uuid' },
      prefix: { type: 'string', pattern: '^[A-Za-z0-9_-]{12}$' },
      scopes: { $ref: '#/components/schemas/ApiKeyScopes' },
      createdAt: { type: 'string', format: 'date-time' },
      expiresAt: { type: ['string', 'null'], format: 'date-time' },
      lastUsedAt: { type: ['string', 'null'], format: 'date-time' },
      revokedAt: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  ApiKeyIssuedResponse: {
    type: 'object',
    required: ['data', 'requestId'],
    properties: {
      data: {
        allOf: [
          { $ref: '#/components/schemas/ApiKeyMetadata' },
          {
            type: 'object',
            required: ['token'],
            properties: {
              token: {
                type: 'string',
                pattern: '^mqk_live_[A-Za-z0-9_-]{12}[.][A-Za-z0-9_-]{43}$',
                description: 'One-time secret. Store it immediately; it is never returned again.',
              },
            },
          },
        ],
      },
      requestId: { type: 'string' },
    },
  },
  ApiKeyListResponse: {
    type: 'object',
    required: ['data', 'requestId'],
    properties: {
      data: { type: 'array', items: { $ref: '#/components/schemas/ApiKeyMetadata' } },
      requestId: { type: 'string' },
    },
  },
  ApiKeyRevokedResponse: {
    type: 'object',
    required: ['data', 'requestId'],
    properties: {
      data: {
        type: 'object',
        required: ['revoked'],
        properties: { revoked: { type: 'boolean', const: true } },
      },
      requestId: { type: 'string' },
    },
  },
  ApiError: {
    type: 'object',
    required: ['error', 'requestId'],
    properties: {
      error: {
        type: 'object',
        required: ['code', 'message'],
        properties: { code: { type: 'string' }, message: { type: 'string' } },
      },
      requestId: { type: 'string' },
    },
  },
};

const response = (description, schema, status = '200') => ({
  [status]: {
    description,
    content: {
      'application/json': {
        schema: schema ? { $ref: '#/components/schemas/' + schema } : { type: 'object' },
      },
    },
  },
});

const errorResponse = (description) => ({
  description,
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/ApiError' },
    },
  },
});

const bearer = [{ BearerAuth: [] }];
const parameter = (name, description, schema, required = true, location = 'path') => ({
  name, in: location, required, description, schema,
});

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'ModuQR API',
    version: '0.1.0',
    description: 'Optional server platform for tenant-scoped dynamic QR links. Static QR generation remains browser-only. Analytics count redirect HTTP GET requests, not guaranteed human scans.',
  },
  tags: [
    { name: 'Links', description: 'Tenant-scoped dynamic link management.' },
    { name: 'Redirects', description: 'Public temporary redirects.' },
    { name: 'Analytics', description: 'Privacy-preserving daily redirect-request aggregates.' },
    { name: 'API keys', description: 'One-time API key issuance and lifecycle management.' },
    { name: 'Health', description: 'Process and dependency health.' },
  ],
  paths: {
    '/health/live': {
      get: { tags: ['Health'], summary: 'Check process liveness', responses: { '200': { description: 'The API process is alive.' } } },
    },
    '/health/ready': {
      get: { tags: ['Health'], summary: 'Check database readiness', responses: { '200': { description: 'Database is ready.' }, '503': { description: 'Database is unavailable.' } } },
    },
    '/v1/openapi.json': {
      get: { tags: ['Health'], summary: 'Get this OpenAPI contract', responses: { '200': { description: 'OpenAPI 3.1 document.' } } },
    },
    '/v1/links': {
      get: {
        tags: ['Links'], summary: 'List tenant-owned dynamic links', security: bearer,
        parameters: [
          parameter('limit', 'Page size from 1 to 100.', { type: 'integer', minimum: 1, maximum: 100 }, false, 'query'),
          parameter('cursor', 'Opaque cursor from the previous page.', { type: 'string' }, false, 'query'),
        ],
        responses: {
          ...response('A page of links.', 'DynamicLinkPageResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:read.'),
          '400': errorResponse('Invalid limit, cursor or query parameter.'),
          '429': errorResponse('Per-key rate limit exceeded.'),
          '503': errorResponse('Dynamic links are not configured on this API instance.'),
        },
      },
      post: {
        tags: ['Links'], summary: 'Create a dynamic link', security: bearer,
        parameters: [parameter('Idempotency-Key', 'Optional idempotency key for safe retries.', { type: 'string', maxLength: 128 }, false, 'header')],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateDynamicLinkRequest' } } },
        },
        responses: {
          ...response('Created link. The short URL remains stable after destination updates.', 'DynamicLinkResponse', '201'),
          '400': errorResponse('Invalid body or destination.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:write.'),
          '409': errorResponse('Idempotency conflict.'),
          '413': errorResponse('Request body is too large.'),
          '415': errorResponse('Content-Type must be application/json.'),
          '429': errorResponse('Per-key rate limit exceeded.'),
          '503': errorResponse('Dynamic links are not configured on this API instance.'),
        },
      },
    },
    '/v1/links/{id}': {
      parameters: [parameter('id', 'Tenant-owned dynamic link UUID.', { type: 'string', format: 'uuid' })],
      get: {
        tags: ['Links'], summary: 'Read one dynamic link', security: bearer,
        responses: {
          ...response('The requested link.', 'DynamicLinkResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:read.'),
          '404': errorResponse('Link not found in this tenant.'),
          '503': errorResponse('Dynamic links are not configured on this API instance.'),
        },
      },
      patch: {
        tags: ['Links'], summary: 'Update a dynamic link', security: bearer,
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateDynamicLinkRequest' } } } },
        responses: {
          ...response('The updated link.', 'DynamicLinkResponse'),
          '400': errorResponse('Invalid update.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:write.'),
          '404': errorResponse('Link not found in this tenant.'),
          '413': errorResponse('Request body is too large.'),
          '415': errorResponse('Content-Type must be application/json.'),
          '503': errorResponse('Dynamic links are not configured on this API instance.'),
        },
      },
      delete: {
        tags: ['Links'], summary: 'Disable a dynamic link', security: bearer,
        responses: {
          ...response('The disabled link.', 'DynamicLinkResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:delete.'),
          '404': errorResponse('Link not found in this tenant.'),
          '503': errorResponse('Dynamic links are not configured on this API instance.'),
        },
      },
    },
    '/v1/links/{id}/analytics': {
      get: {
        tags: ['Analytics'], summary: 'Read daily redirect-request aggregates', security: bearer,
        parameters: [
          parameter('id', 'Tenant-owned dynamic link UUID.', { type: 'string', format: 'uuid' }),
          parameter('days', 'UTC day range from 1 to 90 (default 30).', { type: 'integer', minimum: 1, maximum: 90 }, false, 'query'),
        ],
        responses: {
          ...response('Daily redirect-request counts.', 'DynamicLinkAnalyticsResponse'),
          '400': errorResponse('Invalid analytics range.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks analytics:read.'),
          '404': errorResponse('Link not found in this tenant.'),
          '429': errorResponse('Per-key rate limit exceeded.'),
        },
      },
    },
    '/r/{code}': {
      get: {
        tags: ['Redirects'], summary: 'Resolve a public dynamic link',
        parameters: [parameter('code', 'Opaque public link code.', { type: 'string', pattern: '^[A-Za-z0-9_-]{22}$' })],
        responses: {
          '302': { description: 'Temporary redirect.', headers: { Location: { schema: { type: 'string', format: 'uri' } }, 'Cache-Control': { schema: { type: 'string', const: 'no-store' } } } },
          '404': errorResponse('Unknown, disabled or expired link.'),
        },
      },
      head: {
        tags: ['Redirects'], summary: 'Resolve redirect headers without recording analytics',
        parameters: [parameter('code', 'Opaque public link code.', { type: 'string', pattern: '^[A-Za-z0-9_-]{22}$' })],
        responses: {
          '302': { description: 'Redirect headers only; no aggregate is incremented.' },
          '404': errorResponse('Unknown, disabled or expired link.'),
        },
      },
    },
    '/v1/api-keys': {
      get: {
        tags: ['API keys'], summary: 'List API key metadata', security: bearer,
        responses: {
          ...response('Metadata only; raw secrets and digests are never returned.', 'ApiKeyListResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks keys:manage.'),
          '429': errorResponse('Per-key rate limit exceeded.'),
        },
      },
      post: {
        tags: ['API keys'], summary: 'Issue a tenant API key', security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ApiKeyCreateRequest' },
            },
          },
        },
        responses: {
          ...response('Full secret is returned once.', 'ApiKeyIssuedResponse', '201'),
          '400': errorResponse('Invalid key policy or unsupported Idempotency-Key.'),
          '413': errorResponse('Request body is too large.'),
          '415': errorResponse('Content-Type must be application/json.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks keys:manage.'),
        },
      },
    },
    '/v1/api-keys/{id}': {
      delete: {
        tags: ['API keys'], summary: 'Revoke an API key', security: bearer,
        parameters: [parameter('id', 'API key UUID.', { type: 'string', format: 'uuid' })],
        responses: {
          ...response('The key has been revoked.', 'ApiKeyRevokedResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks keys:manage.'),
          '404': errorResponse('Key not found in this tenant.'),
          '409': errorResponse('The last active managing key cannot be revoked.'),
          '429': errorResponse('Per-key rate limit exceeded.'),
        },
      },
    },
    '/v1/api-keys/{id}/rotate': {
      post: {
        tags: ['API keys'], summary: 'Atomically rotate an API key', security: bearer,
        parameters: [parameter('id', 'API key UUID.', { type: 'string', format: 'uuid' })],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ApiKeyRotateRequest' },
            },
          },
        },
        responses: {
          ...response('The replacement secret is returned once; store it immediately.', 'ApiKeyIssuedResponse', '201'),
          '400': errorResponse('Invalid key policy or unsupported Idempotency-Key.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks keys:manage.'),
          '404': errorResponse('Key not found in this tenant.'),
          '409': errorResponse('The last active managing key cannot be downgraded or revoked.'),
          '413': errorResponse('Request body is too large.'),
          '415': errorResponse('Content-Type must be application/json.'),
          '429': errorResponse('Per-key rate limit exceeded.'),
        },
      },
    },
  },
  components: {
    securitySchemes: { BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'ModuQR API key' } },
    schemas: apiContractSchemas,
  },
};
 },
      scopes: { $ref: '#/components/schemas/ApiKeyScopes' },
      createdAt: { type: 'string', format: 'date-time' },
      expiresAt: { type: ['string', 'null'], format: 'date-time' },
      lastUsedAt: { type: ['string', 'null'], format: 'date-time' },
      revokedAt: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  ApiKeyIssuedResponse: {
    type: 'object',
    required: ['data', 'requestId'],
    properties: {
      data: {
        allOf: [
          { $ref: '#/components/schemas/ApiKeyMetadata' },
          { type: 'object', required: ['token'], properties: { token: { type: 'string' } } },
        ],
      },
      requestId: { type: 'string' },
    },
  },
  ApiKeyListResponse: {
    type: 'object',
    required: ['data', 'requestId'],
    properties: {
      data: { type: 'array', items: { $ref: '#/components/schemas/ApiKeyMetadata' } },
      requestId: { type: 'string' },
    },
  },
  ApiError: {
    type: 'object',
    required: ['error', 'requestId'],
    properties: {
      error: {
        type: 'object',
        required: ['code', 'message'],
        properties: { code: { type: 'string' }, message: { type: 'string' } },
      },
      requestId: { type: 'string' },
    },
  },
};

const response = (description, schema, status = '200') => ({
  [status]: {
    description,
    content: {
      'application/json': {
        schema: schema ? { $ref: '#/components/schemas/' + schema } : { type: 'object' },
      },
    },
  },
});

const errorResponse = (description) => ({
  description,
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/ApiError' },
    },
  },
});

const bearer = [{ BearerAuth: [] }];
const parameter = (name, description, schema, required = true, location = 'path') => ({
  name, in: location, required, description, schema,
});

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'ModuQR API',
    version: '0.1.0',
    description: 'Optional server platform for tenant-scoped dynamic QR links. Static QR generation remains browser-only. Analytics count redirect HTTP GET requests, not guaranteed human scans.',
  },
  tags: [
    { name: 'Links', description: 'Tenant-scoped dynamic link management.' },
    { name: 'Redirects', description: 'Public temporary redirects.' },
    { name: 'Analytics', description: 'Privacy-preserving daily redirect-request aggregates.' },
    { name: 'API keys', description: 'One-time API key issuance and lifecycle management.' },
    { name: 'Health', description: 'Process and dependency health.' },
  ],
  paths: {
    '/health/live': {
      get: { tags: ['Health'], summary: 'Check process liveness', responses: { '200': { description: 'The API process is alive.' } } },
    },
    '/health/ready': {
      get: { tags: ['Health'], summary: 'Check database readiness', responses: { '200': { description: 'Database is ready.' }, '503': { description: 'Database is unavailable.' } } },
    },
    '/v1/openapi.json': {
      get: { tags: ['Health'], summary: 'Get this OpenAPI contract', responses: { '200': { description: 'OpenAPI 3.1 document.' } } },
    },
    '/v1/links': {
      get: {
        tags: ['Links'], summary: 'List tenant-owned dynamic links', security: bearer,
        parameters: [
          parameter('limit', 'Page size from 1 to 100.', { type: 'integer', minimum: 1, maximum: 100 }, false, 'query'),
          parameter('cursor', 'Opaque cursor from the previous page.', { type: 'string' }, false, 'query'),
        ],
        responses: {
          ...response('A page of links.', 'DynamicLinkPageResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:read.'),
          '429': errorResponse('Per-key rate limit exceeded.'),
        },
      },
      post: {
        tags: ['Links'], summary: 'Create a dynamic link', security: bearer,
        parameters: [parameter('Idempotency-Key', 'Optional idempotency key for safe retries.', { type: 'string', maxLength: 128 }, false, 'header')],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateDynamicLinkRequest' } } },
        },
        responses: {
          ...response('Created link. The short URL remains stable after destination updates.', 'DynamicLinkResponse', '201'),
          '400': errorResponse('Invalid body or destination.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:write.'),
          '409': errorResponse('Idempotency conflict.'),
          '429': errorResponse('Per-key rate limit exceeded.'),
        },
      },
    },
    '/v1/links/{id}': {
      parameters: [parameter('id', 'Tenant-owned dynamic link UUID.', { type: 'string', format: 'uuid' })],
      get: {
        tags: ['Links'], summary: 'Read one dynamic link', security: bearer,
        responses: {
          ...response('The requested link.', 'DynamicLinkResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:read.'),
          '404': errorResponse('Link not found in this tenant.'),
        },
      },
      patch: {
        tags: ['Links'], summary: 'Update a dynamic link', security: bearer,
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateDynamicLinkRequest' } } } },
        responses: {
          ...response('The updated link.', 'DynamicLinkResponse'),
          '400': errorResponse('Invalid update.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:write.'),
          '404': errorResponse('Link not found in this tenant.'),
        },
      },
      delete: {
        tags: ['Links'], summary: 'Disable a dynamic link', security: bearer,
        responses: {
          ...response('The disabled link.', 'DynamicLinkResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:delete.'),
          '404': errorResponse('Link not found in this tenant.'),
        },
      },
    },
    '/v1/links/{id}/analytics': {
      get: {
        tags: ['Analytics'], summary: 'Read daily redirect-request aggregates', security: bearer,
        parameters: [
          parameter('id', 'Tenant-owned dynamic link UUID.', { type: 'string', format: 'uuid' }),
          parameter('days', 'UTC day range from 1 to 90 (default 30).', { type: 'integer', minimum: 1, maximum: 90 }, false, 'query'),
        ],
        responses: {
          ...response('Daily redirect-request counts.', 'DynamicLinkAnalyticsResponse'),
          '400': errorResponse('Invalid analytics range.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks analytics:read.'),
          '404': errorResponse('Link not found in this tenant.'),
        },
      },
    },
    '/r/{code}': {
      get: {
        tags: ['Redirects'], summary: 'Resolve a public dynamic link',
        parameters: [parameter('code', 'Opaque public link code.', { type: 'string', pattern: '^[A-Za-z0-9_-]{22}$' })],
        responses: {
          '302': { description: 'Temporary redirect.', headers: { Location: { schema: { type: 'string', format: 'uri' } }, 'Cache-Control': { schema: { type: 'string', const: 'no-store' } } } },
          '404': errorResponse('Unknown, disabled or expired link.'),
        },
      },
      head: {
        tags: ['Redirects'], summary: 'Resolve redirect headers without recording analytics',
        parameters: [parameter('code', 'Opaque public link code.', { type: 'string', pattern: '^[A-Za-z0-9_-]{22}$' })],
        responses: {
          '302': { description: 'Redirect headers only; no aggregate is incremented.' },
          '404': errorResponse('Unknown, disabled or expired link.'),
        },
      },
    },
    '/v1/api-keys': {
      get: {
        tags: ['API keys'], summary: 'List API key metadata', security: bearer,
        responses: {
          ...response('Metadata only; raw secrets and digests are never returned.', 'ApiKeyListResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks keys:manage.'),
        },
      },
      post: {
        tags: ['API keys'], summary: 'Issue a tenant API key', security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                additionalProperties: false,
                required: ['scopes'],
                properties: {
                  scopes: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: ['links:read', 'links:write', 'links:delete', 'analytics:read', 'keys:manage'] } },
                  expiresAt: { type: ['string', 'null'], format: 'date-time' },
                },
              },
            },
          },
        },
        responses: {
          ...response('Full secret is returned once.', 'ApiKeyIssuedResponse', '201'),
          '400': errorResponse('Invalid key policy.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks keys:manage.'),
        },
      },
    },
    '/v1/api-keys/{id}': {
      delete: {
        tags: ['API keys'], summary: 'Revoke an API key', security: bearer,
        parameters: [parameter('id', 'API key UUID.', { type: 'string', format: 'uuid' })],
        responses: { '200': { description: 'The key was revoked.' }, '404': errorResponse('Key not found in this tenant.') },
      },
    },
    '/v1/api-keys/{id}/rotate': {
      post: {
        tags: ['API keys'], summary: 'Atomically rotate an API key', security: bearer,
        parameters: [parameter('id', 'API key UUID.', { type: 'string', format: 'uuid' })],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  scopes: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: ['links:read', 'links:write', 'links:delete', 'analytics:read', 'keys:manage'] } },
                  expiresAt: { type: ['string', 'null'], format: 'date-time' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'Replacement secret is returned once.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiKeyIssuedResponse' } } } },
          '404': errorResponse('Key not found in this tenant.'),
          '409': errorResponse('Last managing key cannot be downgraded or revoked.'),
        },
      },
    },
  },
  components: {
    securitySchemes: { BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'ModuQR API key' } },
    schemas: apiContractSchemas,
  },
};
, description: 'One-time secret. Store it immediately; it is never returned again.' } } },
        ],
      },
      requestId: { type: 'string' },
    },
  },
  ApiKeyListResponse: {
    type: 'object',
    required: ['data', 'requestId'],
    properties: {
      data: { type: 'array', items: { $ref: '#/components/schemas/ApiKeyMetadata' } },
      requestId: { type: 'string' },
    },
  },
  ApiError: {
    type: 'object',
    required: ['error', 'requestId'],
    properties: {
      error: {
        type: 'object',
        required: ['code', 'message'],
        properties: { code: { type: 'string' }, message: { type: 'string' } },
      },
      requestId: { type: 'string' },
    },
  },
};

const response = (description, schema, status = '200') => ({
  [status]: {
    description,
    content: {
      'application/json': {
        schema: schema ? { $ref: '#/components/schemas/' + schema } : { type: 'object' },
      },
    },
  },
});

const errorResponse = (description) => ({
  description,
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/ApiError' },
    },
  },
});

const bearer = [{ BearerAuth: [] }];
const parameter = (name, description, schema, required = true, location = 'path') => ({
  name, in: location, required, description, schema,
});

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'ModuQR API',
    version: '0.1.0',
    description: 'Optional server platform for tenant-scoped dynamic QR links. Static QR generation remains browser-only. Analytics count redirect HTTP GET requests, not guaranteed human scans.',
  },
  tags: [
    { name: 'Links', description: 'Tenant-scoped dynamic link management.' },
    { name: 'Redirects', description: 'Public temporary redirects.' },
    { name: 'Analytics', description: 'Privacy-preserving daily redirect-request aggregates.' },
    { name: 'API keys', description: 'One-time API key issuance and lifecycle management.' },
    { name: 'Health', description: 'Process and dependency health.' },
  ],
  paths: {
    '/health/live': {
      get: { tags: ['Health'], summary: 'Check process liveness', responses: { '200': { description: 'The API process is alive.' } } },
    },
    '/health/ready': {
      get: { tags: ['Health'], summary: 'Check database readiness', responses: { '200': { description: 'Database is ready.' }, '503': { description: 'Database is unavailable.' } } },
    },
    '/v1/openapi.json': {
      get: { tags: ['Health'], summary: 'Get this OpenAPI contract', responses: { '200': { description: 'OpenAPI 3.1 document.' } } },
    },
    '/v1/links': {
      get: {
        tags: ['Links'], summary: 'List tenant-owned dynamic links', security: bearer,
        parameters: [
          parameter('limit', 'Page size from 1 to 100.', { type: 'integer', minimum: 1, maximum: 100 }, false, 'query'),
          parameter('cursor', 'Opaque cursor from the previous page.', { type: 'string' }, false, 'query'),
        ],
        responses: {
          ...response('A page of links.', 'DynamicLinkPageResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:read.'),
          '429': errorResponse('Per-key rate limit exceeded.'),
        },
      },
      post: {
        tags: ['Links'], summary: 'Create a dynamic link', security: bearer,
        parameters: [parameter('Idempotency-Key', 'Optional idempotency key for safe retries.', { type: 'string', maxLength: 128 }, false, 'header')],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateDynamicLinkRequest' } } },
        },
        responses: {
          ...response('Created link. The short URL remains stable after destination updates.', 'DynamicLinkResponse', '201'),
          '400': errorResponse('Invalid body or destination.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:write.'),
          '409': errorResponse('Idempotency conflict.'),
          '429': errorResponse('Per-key rate limit exceeded.'),
        },
      },
    },
    '/v1/links/{id}': {
      parameters: [parameter('id', 'Tenant-owned dynamic link UUID.', { type: 'string', format: 'uuid' })],
      get: {
        tags: ['Links'], summary: 'Read one dynamic link', security: bearer,
        responses: {
          ...response('The requested link.', 'DynamicLinkResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:read.'),
          '404': errorResponse('Link not found in this tenant.'),
        },
      },
      patch: {
        tags: ['Links'], summary: 'Update a dynamic link', security: bearer,
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateDynamicLinkRequest' } } } },
        responses: {
          ...response('The updated link.', 'DynamicLinkResponse'),
          '400': errorResponse('Invalid update.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:write.'),
          '404': errorResponse('Link not found in this tenant.'),
        },
      },
      delete: {
        tags: ['Links'], summary: 'Disable a dynamic link', security: bearer,
        responses: {
          ...response('The disabled link.', 'DynamicLinkResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:delete.'),
          '404': errorResponse('Link not found in this tenant.'),
        },
      },
    },
    '/v1/links/{id}/analytics': {
      get: {
        tags: ['Analytics'], summary: 'Read daily redirect-request aggregates', security: bearer,
        parameters: [
          parameter('id', 'Tenant-owned dynamic link UUID.', { type: 'string', format: 'uuid' }),
          parameter('days', 'UTC day range from 1 to 90 (default 30).', { type: 'integer', minimum: 1, maximum: 90 }, false, 'query'),
        ],
        responses: {
          ...response('Daily redirect-request counts.', 'DynamicLinkAnalyticsResponse'),
          '400': errorResponse('Invalid analytics range.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks analytics:read.'),
          '404': errorResponse('Link not found in this tenant.'),
        },
      },
    },
    '/r/{code}': {
      get: {
        tags: ['Redirects'], summary: 'Resolve a public dynamic link',
        parameters: [parameter('code', 'Opaque public link code.', { type: 'string', pattern: '^[A-Za-z0-9_-]{22}$' })],
        responses: {
          '302': { description: 'Temporary redirect.', headers: { Location: { schema: { type: 'string', format: 'uri' } }, 'Cache-Control': { schema: { type: 'string', const: 'no-store' } } } },
          '404': errorResponse('Unknown, disabled or expired link.'),
        },
      },
      head: {
        tags: ['Redirects'], summary: 'Resolve redirect headers without recording analytics',
        parameters: [parameter('code', 'Opaque public link code.', { type: 'string', pattern: '^[A-Za-z0-9_-]{22}$' })],
        responses: {
          '302': { description: 'Redirect headers only; no aggregate is incremented.' },
          '404': errorResponse('Unknown, disabled or expired link.'),
        },
      },
    },
    '/v1/api-keys': {
      get: {
        tags: ['API keys'], summary: 'List API key metadata', security: bearer,
        responses: {
          ...response('Metadata only; raw secrets and digests are never returned.', 'ApiKeyListResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks keys:manage.'),
        },
      },
      post: {
        tags: ['API keys'], summary: 'Issue a tenant API key', security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                additionalProperties: false,
                required: ['scopes'],
                properties: {
                  scopes: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: ['links:read', 'links:write', 'links:delete', 'analytics:read', 'keys:manage'] } },
                  expiresAt: { type: ['string', 'null'], format: 'date-time' },
                },
              },
            },
          },
        },
        responses: {
          ...response('Full secret is returned once.', 'ApiKeyIssuedResponse', '201'),
          '400': errorResponse('Invalid key policy.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks keys:manage.'),
        },
      },
    },
    '/v1/api-keys/{id}': {
      delete: {
        tags: ['API keys'], summary: 'Revoke an API key', security: bearer,
        parameters: [parameter('id', 'API key UUID.', { type: 'string', format: 'uuid' })],
        responses: { '200': { description: 'The key was revoked.' }, '404': errorResponse('Key not found in this tenant.') },
      },
    },
    '/v1/api-keys/{id}/rotate': {
      post: {
        tags: ['API keys'], summary: 'Atomically rotate an API key', security: bearer,
        parameters: [parameter('id', 'API key UUID.', { type: 'string', format: 'uuid' })],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  scopes: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: ['links:read', 'links:write', 'links:delete', 'analytics:read', 'keys:manage'] } },
                  expiresAt: { type: ['string', 'null'], format: 'date-time' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'Replacement secret is returned once.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiKeyIssuedResponse' } } } },
          '404': errorResponse('Key not found in this tenant.'),
          '409': errorResponse('Last managing key cannot be downgraded or revoked.'),
        },
      },
    },
  },
  components: {
    securitySchemes: { BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'ModuQR API key' } },
    schemas: apiContractSchemas,
  },
};
 },
      scopes: { $ref: '#/components/schemas/ApiKeyScopes' },
      createdAt: { type: 'string', format: 'date-time' },
      expiresAt: { type: ['string', 'null'], format: 'date-time' },
      lastUsedAt: { type: ['string', 'null'], format: 'date-time' },
      revokedAt: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  ApiKeyIssuedResponse: {
    type: 'object',
    required: ['data', 'requestId'],
    properties: {
      data: {
        allOf: [
          { $ref: '#/components/schemas/ApiKeyMetadata' },
          { type: 'object', required: ['token'], properties: { token: { type: 'string' } } },
        ],
      },
      requestId: { type: 'string' },
    },
  },
  ApiKeyListResponse: {
    type: 'object',
    required: ['data', 'requestId'],
    properties: {
      data: { type: 'array', items: { $ref: '#/components/schemas/ApiKeyMetadata' } },
      requestId: { type: 'string' },
    },
  },
  ApiError: {
    type: 'object',
    required: ['error', 'requestId'],
    properties: {
      error: {
        type: 'object',
        required: ['code', 'message'],
        properties: { code: { type: 'string' }, message: { type: 'string' } },
      },
      requestId: { type: 'string' },
    },
  },
};

const response = (description, schema, status = '200') => ({
  [status]: {
    description,
    content: {
      'application/json': {
        schema: schema ? { $ref: '#/components/schemas/' + schema } : { type: 'object' },
      },
    },
  },
});

const errorResponse = (description) => ({
  description,
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/ApiError' },
    },
  },
});

const bearer = [{ BearerAuth: [] }];
const parameter = (name, description, schema, required = true, location = 'path') => ({
  name, in: location, required, description, schema,
});

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'ModuQR API',
    version: '0.1.0',
    description: 'Optional server platform for tenant-scoped dynamic QR links. Static QR generation remains browser-only. Analytics count redirect HTTP GET requests, not guaranteed human scans.',
  },
  tags: [
    { name: 'Links', description: 'Tenant-scoped dynamic link management.' },
    { name: 'Redirects', description: 'Public temporary redirects.' },
    { name: 'Analytics', description: 'Privacy-preserving daily redirect-request aggregates.' },
    { name: 'API keys', description: 'One-time API key issuance and lifecycle management.' },
    { name: 'Health', description: 'Process and dependency health.' },
  ],
  paths: {
    '/health/live': {
      get: { tags: ['Health'], summary: 'Check process liveness', responses: { '200': { description: 'The API process is alive.' } } },
    },
    '/health/ready': {
      get: { tags: ['Health'], summary: 'Check database readiness', responses: { '200': { description: 'Database is ready.' }, '503': { description: 'Database is unavailable.' } } },
    },
    '/v1/openapi.json': {
      get: { tags: ['Health'], summary: 'Get this OpenAPI contract', responses: { '200': { description: 'OpenAPI 3.1 document.' } } },
    },
    '/v1/links': {
      get: {
        tags: ['Links'], summary: 'List tenant-owned dynamic links', security: bearer,
        parameters: [
          parameter('limit', 'Page size from 1 to 100.', { type: 'integer', minimum: 1, maximum: 100 }, false, 'query'),
          parameter('cursor', 'Opaque cursor from the previous page.', { type: 'string' }, false, 'query'),
        ],
        responses: {
          ...response('A page of links.', 'DynamicLinkPageResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:read.'),
          '429': errorResponse('Per-key rate limit exceeded.'),
        },
      },
      post: {
        tags: ['Links'], summary: 'Create a dynamic link', security: bearer,
        parameters: [parameter('Idempotency-Key', 'Optional idempotency key for safe retries.', { type: 'string', maxLength: 128 }, false, 'header')],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateDynamicLinkRequest' } } },
        },
        responses: {
          ...response('Created link. The short URL remains stable after destination updates.', 'DynamicLinkResponse', '201'),
          '400': errorResponse('Invalid body or destination.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:write.'),
          '409': errorResponse('Idempotency conflict.'),
          '429': errorResponse('Per-key rate limit exceeded.'),
        },
      },
    },
    '/v1/links/{id}': {
      parameters: [parameter('id', 'Tenant-owned dynamic link UUID.', { type: 'string', format: 'uuid' })],
      get: {
        tags: ['Links'], summary: 'Read one dynamic link', security: bearer,
        responses: {
          ...response('The requested link.', 'DynamicLinkResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:read.'),
          '404': errorResponse('Link not found in this tenant.'),
        },
      },
      patch: {
        tags: ['Links'], summary: 'Update a dynamic link', security: bearer,
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateDynamicLinkRequest' } } } },
        responses: {
          ...response('The updated link.', 'DynamicLinkResponse'),
          '400': errorResponse('Invalid update.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:write.'),
          '404': errorResponse('Link not found in this tenant.'),
        },
      },
      delete: {
        tags: ['Links'], summary: 'Disable a dynamic link', security: bearer,
        responses: {
          ...response('The disabled link.', 'DynamicLinkResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks links:delete.'),
          '404': errorResponse('Link not found in this tenant.'),
        },
      },
    },
    '/v1/links/{id}/analytics': {
      get: {
        tags: ['Analytics'], summary: 'Read daily redirect-request aggregates', security: bearer,
        parameters: [
          parameter('id', 'Tenant-owned dynamic link UUID.', { type: 'string', format: 'uuid' }),
          parameter('days', 'UTC day range from 1 to 90 (default 30).', { type: 'integer', minimum: 1, maximum: 90 }, false, 'query'),
        ],
        responses: {
          ...response('Daily redirect-request counts.', 'DynamicLinkAnalyticsResponse'),
          '400': errorResponse('Invalid analytics range.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks analytics:read.'),
          '404': errorResponse('Link not found in this tenant.'),
        },
      },
    },
    '/r/{code}': {
      get: {
        tags: ['Redirects'], summary: 'Resolve a public dynamic link',
        parameters: [parameter('code', 'Opaque public link code.', { type: 'string', pattern: '^[A-Za-z0-9_-]{22}$' })],
        responses: {
          '302': { description: 'Temporary redirect.', headers: { Location: { schema: { type: 'string', format: 'uri' } }, 'Cache-Control': { schema: { type: 'string', const: 'no-store' } } } },
          '404': errorResponse('Unknown, disabled or expired link.'),
        },
      },
      head: {
        tags: ['Redirects'], summary: 'Resolve redirect headers without recording analytics',
        parameters: [parameter('code', 'Opaque public link code.', { type: 'string', pattern: '^[A-Za-z0-9_-]{22}$' })],
        responses: {
          '302': { description: 'Redirect headers only; no aggregate is incremented.' },
          '404': errorResponse('Unknown, disabled or expired link.'),
        },
      },
    },
    '/v1/api-keys': {
      get: {
        tags: ['API keys'], summary: 'List API key metadata', security: bearer,
        responses: {
          ...response('Metadata only; raw secrets and digests are never returned.', 'ApiKeyListResponse'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks keys:manage.'),
        },
      },
      post: {
        tags: ['API keys'], summary: 'Issue a tenant API key', security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                additionalProperties: false,
                required: ['scopes'],
                properties: {
                  scopes: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: ['links:read', 'links:write', 'links:delete', 'analytics:read', 'keys:manage'] } },
                  expiresAt: { type: ['string', 'null'], format: 'date-time' },
                },
              },
            },
          },
        },
        responses: {
          ...response('Full secret is returned once.', 'ApiKeyIssuedResponse', '201'),
          '400': errorResponse('Invalid key policy.'),
          '401': errorResponse('Missing or invalid bearer key.'),
          '403': errorResponse('The key lacks keys:manage.'),
        },
      },
    },
    '/v1/api-keys/{id}': {
      delete: {
        tags: ['API keys'], summary: 'Revoke an API key', security: bearer,
        parameters: [parameter('id', 'API key UUID.', { type: 'string', format: 'uuid' })],
        responses: { '200': { description: 'The key was revoked.' }, '404': errorResponse('Key not found in this tenant.') },
      },
    },
    '/v1/api-keys/{id}/rotate': {
      post: {
        tags: ['API keys'], summary: 'Atomically rotate an API key', security: bearer,
        parameters: [parameter('id', 'API key UUID.', { type: 'string', format: 'uuid' })],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  scopes: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: ['links:read', 'links:write', 'links:delete', 'analytics:read', 'keys:manage'] } },
                  expiresAt: { type: ['string', 'null'], format: 'date-time' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'Replacement secret is returned once.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiKeyIssuedResponse' } } } },
          '404': errorResponse('Key not found in this tenant.'),
          '409': errorResponse('Last managing key cannot be downgraded or revoked.'),
        },
      },
    },
  },
  components: {
    securitySchemes: { BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'ModuQR API key' } },
    schemas: apiContractSchemas,
  },
};
