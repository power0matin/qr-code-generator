# ModuQR HTTP API

The API is optional. Static QR generation, local projects, scanning and export do not depend on it.

## Contract

The current API branch serves an OpenAPI 3.1 document at:

```
GET /v1/openapi.json
```

The document is public and does not require a bearer key. It is generated from the workspace package `@moduqr/api-contracts`, which also provides the runtime validators for dynamic-link create/update bodies and analytics ranges.

The contract is an implementation preview until the Phase 3B–3E branches pass their full acceptance gates and are merged. Do not treat its current `0.1.0` package version as a stable external compatibility promise.

## Browser origin allowlists

For a separate web and API origin, configure both sides explicitly:

- At web build time: `NEXT_PUBLIC_API_ORIGINS=https://api.example.com`. This restricts both the dashboard's API-origin input and the web CSP `connect-src`.
- In the API environment: `API_CORS_ORIGINS=https://studio.example.com`. This controls the API's CORS allowlist and preflight responses.

Origins must be exact. Production origins must use HTTPS. Wildcard origins, credentials in origin URLs and paths/query strings are rejected. For same-origin reverse-proxy deployments, leave both allowlists empty.

## Authentication and scopes

Send API keys only in the `Authorization` header:

```
Authorization: Bearer mqk_live_<prefix>.<secret>
```

Never send keys in a query parameter, URL path, QR payload or request body.

| Scope | Allows |
|---|---|
| `links:read` | Read and list links owned by the tenant |
| `links:write` | Create and update tenant links |
| `links:delete` | Disable tenant links |
| `analytics:read` | Read daily redirect-request aggregates |
| `keys:manage` | List, create, rotate and revoke API keys |

The tenant is derived from the authenticated key. Clients cannot select another tenant with a request field. Cross-tenant IDs return the same not-found response as missing resources.

## Dynamic link lifecycle

### Create

```bash
curl -fsS "$MODUQR_API_ORIGIN/v1/links" \
  -H "Authorization: Bearer $MODUQR_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: campaign-poster-2026-01" \
  --data '{"destinationUrl":"https://example.com/campaign","label":"Campaign poster","expiresAt":null}'
```

A successful response contains an opaque public code, link ID, canonical destination and a stable `shortUrl`. The public code is generated from cryptographically secure random bytes and has a database uniqueness constraint. Create operations may use `Idempotency-Key`; retrying with the same key and request returns the original resource, while a different payload returns 409.

### List and update

```bash
curl -fsS "$MODUQR_API_ORIGIN/v1/links?limit=25" \
  -H "Authorization: Bearer $MODUQR_API_KEY"

curl -fsS "$MODUQR_API_ORIGIN/v1/links/$LINK_ID" \
  -H "Authorization: Bearer $MODUQR_API_KEY"

curl -fsS -X PATCH "$MODUQR_API_ORIGIN/v1/links/$LINK_ID" \
  -H "Authorization: Bearer $MODUQR_API_KEY" \
  -H "Content-Type: application/json" \
  --data '{"destinationUrl":"https://example.com/new-campaign"}'
```

List pagination is cursor-based. Update fields are explicit: `destinationUrl`, `label`, `expiresAt` and `status`. `DELETE /v1/links/{id}` is a soft disable; it preserves aggregate analytics history.

### Redirect

A public `GET /r/{code}` returns a temporary 302 redirect and `Cache-Control: no-store`. `HEAD` returns the redirect status/headers but is not counted in analytics. Unknown, disabled and expired links return a generic 404. The redirect route never accepts a client-supplied destination or follows one server-side.

Destination validation accepts only absolute HTTP(S) URLs, rejects credentials, control characters, local hostnames and non-public literal IPs. It does not resolve DNS names; a hostname that later resolves to a private address is not blocked by this validator.

## Analytics

```bash
curl -fsS "$MODUQR_API_ORIGIN/v1/links/$LINK_ID/analytics?days=30" \
  -H "Authorization: Bearer $MODUQR_ANALYTICS_KEY"
```

The `analytics:read` scope is required. `days` is an integer from 1 to 90 (default 30). Results include zero-filled UTC daily buckets and a total.

Metrics are **redirect HTTP GET requests**, not guaranteed human scans. HEAD checks are excluded. The initial implementation stores no raw IP, User-Agent, referrer, fingerprint or per-request identifier. Aggregates older than 90 UTC days are removed by the separately scheduled `prune:analytics` task.

## Errors and limits

Responses include a request ID and use a stable `error.code`. Common statuses:

| Status | Meaning |
|---|---|
| 400 | Invalid JSON, unsupported fields, malformed URL, cursor or date range |
| 401 | Missing, invalid, expired or revoked API key |
| 403 | Authenticated key lacks the required scope |
| 404 | Unknown link or resource outside the authenticated tenant |
| 405 | Method is not supported on the requested route; check the `Allow` header |
| 409 | Idempotency conflict or attempt to remove the last managing key |
| 413 / 415 | Request body too large or unsupported media type |
| 429 | Per-key rate limit exceeded; check `Retry-After` and the `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` headers |
| 503 | The API service or a required dependency is unavailable |

Authenticated responses use `Cache-Control: no-store`. Keys are shown once and are never returned by listing endpoints.
