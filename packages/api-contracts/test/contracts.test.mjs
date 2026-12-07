import assert from 'node:assert/strict';
import test from 'node:test';
import {
  apiContractSchemas,
  isValidIsoDateTime,
  openApiDocument,
  parseAnalyticsDays,
  parseCreateDynamicLinkRequest,
  parseUpdateDynamicLinkRequest,
} from '../index.js';

test('create link contract rejects unknown fields and malformed shapes', () => {
  assert.deepEqual(parseCreateDynamicLinkRequest({
    destinationUrl: 'https://example.com/campaign',
    label: 'Launch',
    expiresAt: null,
  }), {
    destinationUrl: 'https://example.com/campaign',
    label: 'Launch',
    expiresAt: null,
  });
  assert.equal(parseCreateDynamicLinkRequest({ destinationUrl: 'https://example.com', tenantId: 'spoof' }), null);
  assert.equal(parseCreateDynamicLinkRequest({ destinationUrl: 'javascript:alert(1)' }), null);
  assert.equal(parseCreateDynamicLinkRequest({ destinationUrl: 'https://example.com\n' }), null);
  assert.equal(parseCreateDynamicLinkRequest({ destinationUrl: 'https://example.com', expiresAt: 'tomorrow' }), null);
  assert.equal(parseCreateDynamicLinkRequest({ destinationUrl: 'https://example.com', expiresAt: '2026-99-99T12:00:00Z' }), null);
  assert.equal(parseCreateDynamicLinkRequest({ destinationUrl: 'https://example.com', expiresAt: '2026-02-31T12:00:00Z' }), null);
  assert.equal(parseCreateDynamicLinkRequest({ destinationUrl: 'https://example.com', expiresAt: '2026-02-29T12:00:00Z' }), null);
  assert.deepEqual(parseCreateDynamicLinkRequest({ destinationUrl: 'https://example.com', expiresAt: '2024-02-29T12:00:00Z' }), {
    destinationUrl: 'https://example.com',
    expiresAt: '2024-02-29T12:00:00Z',
  });
  assert.equal(parseCreateDynamicLinkRequest({ destinationUrl: 'https://example.com', expiresAt: '2026-01-01T24:00:00Z' }), null);
  assert.equal(parseCreateDynamicLinkRequest([]), null);
});

test('update link contract accepts only explicit non-empty fields', () => {
  assert.deepEqual(parseUpdateDynamicLinkRequest({ status: 'disabled', label: null }), {
    status: 'disabled',
    label: null,
  });
  assert.equal(parseUpdateDynamicLinkRequest({}), null);
  assert.equal(parseUpdateDynamicLinkRequest({ status: 'deleted' }), null);
  assert.equal(parseUpdateDynamicLinkRequest({ tenantId: 'spoof', status: 'disabled' }), null);
  assert.equal(parseUpdateDynamicLinkRequest({ expiresAt: 'not-a-date' }), null);
});

test('shared ISO date-time validator rejects impossible calendar and clock values', () => {
  assert.equal(isValidIsoDateTime('2024-02-29T12:00:00Z'), true);
  assert.equal(isValidIsoDateTime('2026-02-29T12:00:00Z'), false);
  assert.equal(isValidIsoDateTime('2026-02-31T12:00:00Z'), false);
  assert.equal(isValidIsoDateTime('2026-01-01T24:00:00Z'), false);
  assert.equal(isValidIsoDateTime('2026-01-01T12:00:00+25:00'), false);
});

test('analytics range is shared by runtime validation and OpenAPI', () => {
  assert.equal(parseAnalyticsDays(null), 30);
  assert.equal(parseAnalyticsDays('90'), 90);
  assert.equal(parseAnalyticsDays('0'), null);
  assert.equal(parseAnalyticsDays('91'), null);
  assert.equal(parseAnalyticsDays('30', true), null);
  assert.equal(apiContractSchemas.DynamicLinkAnalytics.properties.days.maximum, 90);
});

test('OpenAPI contract documents the runtime link and analytics routes', () => {
  assert.equal(openApiDocument.openapi, '3.1.0');
  assert.ok(openApiDocument.paths['/v1/links']);
  assert.ok(openApiDocument.paths['/v1/links/{id}/analytics']);
  assert.ok(openApiDocument.paths['/r/{code}']);
  assert.ok(openApiDocument.components.securitySchemes.BearerAuth);
  assert.equal(
    openApiDocument.paths['/v1/links'].get.responses['200'].content['application/json'].schema.$ref,
    '#/components/schemas/DynamicLinkPageResponse',
  );
  assert.equal(
    openApiDocument.paths['/v1/links'].post.responses['201'].content['application/json'].schema.$ref,
    '#/components/schemas/DynamicLinkResponse',
  );
  assert.equal(
    openApiDocument.paths['/v1/api-keys'].post.requestBody.content['application/json'].schema.$ref,
    '#/components/schemas/ApiKeyCreateRequest',
  );
  assert.equal(
    openApiDocument.paths['/v1/api-keys/{id}/rotate'].post.requestBody.content['application/json'].schema.$ref,
    '#/components/schemas/ApiKeyRotateRequest',
  );
  assert.equal(
    openApiDocument.paths['/v1/api-keys/{id}'].delete.responses['200'].content['application/json'].schema.$ref,
    '#/components/schemas/ApiKeyRevokedResponse',
  );
  assert.ok(openApiDocument.paths['/v1/api-keys/{id}/rotate'].post.responses['429']);
  assert.ok(openApiDocument.paths['/v1/links'].post.responses['413']);
  assert.ok(openApiDocument.paths['/v1/links'].post.responses['415']);
  assert.ok(openApiDocument.paths['/v1/links'].post.responses['503']);
});

test('OpenAPI documents runtime method, rate-limit and dependency errors', () => {
  const protectedOperations = [
    ['/v1/links', 'get'],
    ['/v1/links', 'post'],
    ['/v1/links/{id}', 'get'],
    ['/v1/links/{id}', 'patch'],
    ['/v1/links/{id}', 'delete'],
    ['/v1/links/{id}/analytics', 'get'],
    ['/v1/api-keys', 'get'],
    ['/v1/api-keys', 'post'],
    ['/v1/api-keys/{id}', 'delete'],
    ['/v1/api-keys/{id}/rotate', 'post'],
  ];

  for (const [path, method] of protectedOperations) {
    const operation = openApiDocument.paths[path][method];
    const pathDescription = openApiDocument.paths[path].description;
    assert.match(pathDescription, /405/);
    assert.match(pathDescription, /Allow/);
    assert.equal(operation.responses['405'], undefined, '405 belongs to unsupported path methods, not this allowed operation');
    assert.ok(operation.responses['429'], `${method.toUpperCase()} ${path} documents 429`);
    assert.ok(operation.responses['503'], `${method.toUpperCase()} ${path} documents 503`);
    assert.ok(operation.responses['429'].headers['Retry-After']);
    assert.equal(
      operation.responses['503'].content['application/json'].schema.$ref,
      '#/components/schemas/ApiError',
    );
  }
});

test('OpenAPI includes supported HEAD methods and path-level method constraints', () => {
  for (const path of ['/health/live', '/health/ready', '/v1/openapi.json']) {
    assert.ok(openApiDocument.paths[path].head);
    assert.match(openApiDocument.paths[path].description, /405/);
    assert.match(openApiDocument.paths[path].description, /Allow/);
  }

  const redirect = openApiDocument.paths['/r/{code}'];
  assert.match(redirect.description, /GET and HEAD/);
  assert.match(redirect.description, /405/);
  assert.equal(redirect.get.responses['405'], undefined);
  assert.equal(redirect.head.responses['405'], undefined);
  for (const method of ['get', 'head']) {
    const headers = redirect[method].responses['302'].headers;
    assert.equal(headers['Cache-Control'].schema.const, 'no-store');
    assert.equal(headers['Referrer-Policy'].schema.const, 'no-referrer');
    assert.equal(headers['X-Content-Type-Options'].schema.const, 'nosniff');
  }
});
