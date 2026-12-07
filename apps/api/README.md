# ModuQR optional API

The API is an optional server-side platform. Static QR generation, scanning, local projects, exports and the PWA remain independent of this service.

Phase 3A supplied the Node.js health API and checksum-protected PostgreSQL migrations. Phase 3B adds tenant bootstrap and scoped API-key lifecycle management. The Phase 3C work branch adds tenant-owned dynamic links, public 302 redirects and a noindex management dashboard. Phase 3D adds privacy-preserving daily redirect-request aggregates. These later phases remain unreleased until their full acceptance gates pass.

## Runtime

- Node.js 22.14 or newer
- PostgreSQL 15 or newer
- `psql`, used for bounded readiness probes and the explicit migration runner
- A validated PostgreSQL `DATABASE_URL`

Postgres.js 3.4.9 is the API's async PostgreSQL driver. The pool is bounded to 10 connections, uses a five-second connection timeout and disables prepared statements for compatibility with transaction poolers. Runtime queries use fixed SQL statements and bound parameters. Database credentials and query errors are never written to application logs.

## Local development

From the repository root:

~~~bash
cp .env.api.example .env.api
# Replace POSTGRES_PASSWORD with a URL-safe random value.
docker compose --env-file .env.api -f compose.api.yaml up --build -d
curl http://127.0.0.1:4100/health/live
curl http://127.0.0.1:4100/health/ready
~~~

The Compose stack binds the API to loopback only. PostgreSQL is not published to the host. A one-shot migration container completes before the API starts. The named PostgreSQL volume persists across normal restarts.

To stop without deleting data:

~~~bash
docker compose --env-file .env.api -f compose.api.yaml down
~~~

Removing the named volume is destructive. Do not run that operation unless the local database can be discarded.

## Environment

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| DATABASE_URL | Yes | — | PostgreSQL connection URL |
| HOST | No | 0.0.0.0 | HTTP bind address |
| PORT | No | 4100 | HTTP bind port |
| API_KEY_PEPPER | Yes | — | Stable HMAC secret; generate at least 32 random bytes |
| PUBLIC_REDIRECT_ORIGIN | For dynamic links | — | Canonical HTTPS origin used to build redirect URLs; localhost HTTP is allowed for development |
| API_CORS_ORIGINS | No | empty | Exact comma-separated HTTPS origins allowed to call the API from a browser; localhost HTTP is allowed for development |

Only PostgreSQL URLs are accepted. The current configuration supports a single `sslmode` URL parameter and rejects unknown options. Use an encrypted PostgreSQL connection for remote production databases. Never commit real credentials. The local Compose password is not a production secret-management strategy.

## API key pepper

Generate a stable secret before starting the API, for example `openssl rand -hex 32`, and set it as `API_KEY_PEPPER` in the protected environment file or secret manager. Keep it stable. Changing it invalidates every existing API key and requires reissuing credentials to all clients.

## Bootstrap the first tenant

Bootstrap is a one-time local/operational command. It is not an HTTP signup endpoint and only succeeds while no bootstrap-owner tenant exists.

~~~bash
docker compose --env-file .env.api -f compose.api.yaml run --rm api node dist/bootstrap.js "My Workspace"
~~~

This one-off command runs inside the Compose network, uses the API service's private database URL and does not publish a PostgreSQL host port. For a PostgreSQL instance reachable from the host, the equivalent workspace command is `DATABASE_URL=... pnpm --filter @moduqr/api bootstrap -- "My Workspace"`.

The command creates one active tenant and a 90-day owner API key. The full key is printed once to stdout. Store it immediately in a secret manager or another protected location. The database stores only an HMAC-SHA-256 digest keyed by `API_KEY_PEPPER` and the public lookup prefix; the original secret cannot be retrieved. Do not paste the token into issue trackers, chat, shell history, CI output or logs.

Bootstrap is serialized by a PostgreSQL advisory transaction lock and a partial unique index. Running it again fails without creating another owner tenant.

## Health contract

| Method | Path | Meaning |
| --- | --- | --- |
| GET, HEAD | /health/live | The HTTP process is alive; it does not contact PostgreSQL |
| GET, HEAD | /health/ready | PostgreSQL accepts a bounded `SELECT 1` query |

Readiness returns 503 when PostgreSQL is unavailable, authentication fails, `psql` is missing or the probe times out. Liveness remains independent so an unavailable database does not cause a healthy process to be restarted repeatedly.

## API key security

API keys use the format `mqk_live_<prefix>.<secret>`. The prefix is a lookup identifier; the 256-bit random secret is the credential. Each request must send the key in the `Authorization: Bearer` header. Query-string and body-based credentials are not accepted.

The database stores the prefix, HMAC-SHA-256 secret digest, tenant ID, scopes, created/expiry/last-used/revocation timestamps. It never stores the raw token. Treat `keys:manage` as tenant-administrator privilege: it can issue any supported scope and manage all keys within that tenant. The API prevents revoking or downgrading the last active `keys:manage` key; rotate it to a replacement that retains that scope instead. Authentication performs a constant-time HMAC digest comparison, checks tenant status and expiry, and updates last-use metadata at most once per minute.

Supported scopes:

- `links:read`
- `links:write`
- `links:delete`
- `analytics:read`
- `keys:manage`

The Phase 3B management routes are:

| Method | Path | Required scope | Purpose |
| --- | --- | --- | --- |
| GET | /v1/api-keys | keys:manage | List keys belonging to the authenticated tenant |
| POST | /v1/api-keys | keys:manage | Create a scoped key |
| POST | /v1/api-keys/{id}/rotate | keys:manage | Atomically revoke a key and issue its replacement |
| DELETE | /v1/api-keys/{id} | keys:manage | Revoke a key |

Create and rotate responses contain the new token once. Listing never returns a token or digest. Expiry defaults to 90 days; explicit expiry may be up to 365 days in the future, and `null` means no expiry. A revoked key cannot be reactivated. Rotation revokes the previous key and persists its replacement in a single transaction.

Every authenticated key is limited to 60 requests per fixed one-minute window. The response carries standard rate-limit headers; excess requests receive 429 and a `Retry-After` value. The window counter is tenant-key scoped and old windows for an active key are pruned as it is used.

Tenant IDs are taken only from the authenticated key record, never from request bodies or query parameters. List, rotate and revoke queries always include that tenant ID. Cross-tenant access is treated as not found.

The generic idempotency store is tenant-scoped and binds each idempotency key to a SHA-256 request hash and operation. Reusing a key with a different operation or body is a conflict. API-key create/rotate calls explicitly reject `Idempotency-Key`: returning a previous one-time secret would require storing or replaying the secret, which is prohibited by the hash-only storage policy.

## Dynamic links and redirects (Phase 3C)

The Phase 3C branch adds tenant-scoped management routes:

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| POST | /v1/links | links:write | Create a dynamic link |
| GET | /v1/links | links:read | Cursor-paginated tenant link list |
| GET | /v1/links/{id} | links:read | Read a tenant-owned link |
| PATCH | /v1/links/{id} | links:write | Update destination, label, expiry or status |
| DELETE | /v1/links/{id} | links:delete | Disable a tenant-owned link |
| GET | /v1/links/{id}/analytics | analytics:read | Read aggregate redirect-request counts |

A public `GET /r/{code}` resolves an active, unexpired code and sends a temporary 302 with `Cache-Control: no-store`. `HEAD` returns the redirect headers without adding to analytics. Only absolute HTTP(S) destinations are accepted; userinfo, control characters, local hostnames and non-public literal IPs are rejected. The service never fetches a destination URL. DNS names that later resolve to private addresses are not resolved or blocked by this validator.

The management dashboard at `/dynamic-qr-code` remains noindex and is an optional client for a separately configured API. Its API key is held in page memory only. For a cross-origin deployment, set `API_CORS_ORIGINS` to the exact HTTPS web-app origin. Never use a wildcard origin.

## Privacy-preserving analytics (Phase 3D)

Only successful public `GET` redirect requests increment a tenant/link/day counter. `HEAD` requests do not count. The API stores no raw IP, User-Agent, referrer, fingerprint or per-request identifier. Analytics are labelled as **redirect requests**, not guaranteed human scans. The default UI range is 30 days; the API accepts 1–90 days.

Aggregate rows older than 90 days are removed by a separately scheduled task. Run it daily from an external scheduler:

~~~bash
docker compose --env-file .env.api -f compose.api.yaml run --rm api node dist/prune-analytics.js
~~~

The retention command deletes in bounded batches. It does not run as an always-on worker. Removing a dynamic link cascades its aggregate rows; disabling a link preserves its historical totals.

## Public redirect production requirements

The application-level 60-request/minute limit protects authenticated API-key management routes. Anonymous `GET /r/{code}` and `HEAD /r/{code}` requests do not have an application-level per-IP limiter.

Before exposing the redirect path publicly:

- Terminate TLS at a trusted reverse proxy or load balancer and configure `PUBLIC_REDIRECT_ORIGIN` with the canonical HTTPS origin. Plain HTTP is accepted only for localhost development.
- Apply request-rate and burst limits specifically to `/r/` at the trusted ingress. Tune the threshold against expected traffic and shared-NAT use; do not assume the illustrative values below fit every deployment.
- Keep the Compose API port bound to loopback. Do not publish the Node API or PostgreSQL directly to the public internet.
- Configure monitoring for redirect volume, 429/5xx responses, database health and aggregate-write failures. Confirm PostgreSQL backup and restore procedures before production use.

Example Nginx directives (the zone belongs in the `http` context; the location belongs in the relevant TLS `server` block):

```nginx
limit_req_zone $binary_remote_addr zone=moduqr_redirects:10m rate=10r/s;

location ^~ /r/ {
    limit_req zone=moduqr_redirects burst=30 nodelay;
    limit_req_status 429;
    proxy_pass http://127.0.0.1:4100;
}
```

These settings are an example starting point, not a universal traffic policy. The API does not persist visitor IP addresses; rate limiting belongs at the ingress where the trusted client address is known. Do not trust client-supplied forwarding headers.

## Browser access and CORS

For a separate web/API origin, set `NEXT_PUBLIC_API_ORIGINS` to the exact API origin at web build time and set `API_CORS_ORIGINS` to the exact web origin in the API environment. The first value populates the web Content Security Policy `connect-src` and dashboard origin validation; the second controls API CORS responses and OPTIONS preflights. Both must match. Production origins require HTTPS and wildcard CORS is not supported.

For a same-origin reverse proxy, leave both values empty.

## OpenAPI and HTTP examples

The live contract is served without authentication at `GET /v1/openapi.json`. It is an OpenAPI 3.1 document built from the same package that exports the runtime request validators:

~~~bash
curl -fsS "$MODUQR_API_ORIGIN/v1/openapi.json" -o openapi.json
~~~

For interactive API clients, import that document into a compatible OpenAPI viewer. The canonical route paths and scopes are also listed above. Do not copy a live bearer key into saved examples or checked-in files.

Create a dynamic link with an idempotency key:

~~~bash
curl -fsS "$MODUQR_API_ORIGIN/v1/links" \
  -H "Authorization: Bearer $MODUQR_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: campaign-poster-2026-01" \
  --data '{"destinationUrl":"https://example.com/campaign","label":"Campaign poster","expiresAt":null}'
~~~

List tenant links, read one link and update its destination:

~~~bash
curl -fsS "$MODUQR_API_ORIGIN/v1/links?limit=25" \
  -H "Authorization: Bearer $MODUQR_API_KEY"

curl -fsS "$MODUQR_API_ORIGIN/v1/links/$LINK_ID" \
  -H "Authorization: Bearer $MODUQR_API_KEY"

curl -fsS -X PATCH "$MODUQR_API_ORIGIN/v1/links/$LINK_ID" \
  -H "Authorization: Bearer $MODUQR_API_KEY" \
  -H "Content-Type: application/json" \
  --data '{"destinationUrl":"https://example.com/new-campaign"}'
~~~

The returned `shortUrl` remains unchanged after a destination update. Disable a link with `DELETE /v1/links/{id}`; this is a soft disable, not a hard delete.

Read the last 30 UTC days of aggregate redirect requests:

~~~bash
curl -fsS "$MODUQR_API_ORIGIN/v1/links/$LINK_ID/analytics?days=30" \
  -H "Authorization: Bearer $MODUQR_ANALYTICS_KEY"
~~~

The analytics key needs `analytics:read`. Results count successful HTTP GET redirect requests, not guaranteed human scans. HEAD requests are not counted. The service does not persist visitor IP addresses, User-Agent values, referrers, fingerprints or per-request identifiers.

Errors use a stable machine-readable `error.code` and a `requestId`. Typical statuses are 400 for invalid input, 401 for missing/invalid credentials, 403 for insufficient scope, 404 for missing tenant-owned resources, 409 for idempotency conflicts or last-manager protection, and 429 for per-key rate limits. Responses include `Cache-Control: no-store`.

## Migrations

Migrations are sorted files matching `NNNN_name.sql`. Each migration runs in a transaction and takes a PostgreSQL transaction-scoped advisory lock. The runner records a SHA-256 checksum and refuses to continue if an applied migration has been edited. It is safe to run the runner more than once.

Run migrations as a one-off release step before adding/replacing API replicas:

~~~bash
docker compose --env-file .env.api -f compose.api.yaml run --rm migrate
~~~

Do not edit an applied migration. Add a new numbered migration.

## Checks

~~~bash
pnpm --filter @moduqr/api lint
pnpm --filter @moduqr/api typecheck
pnpm --filter @moduqr/api test
pnpm --filter @moduqr/api build
~~~

PostgreSQL integration tests require `psql` and a disposable database:

~~~bash
DATABASE_URL=postgresql://moduqr:local-test-password@127.0.0.1:5432/moduqr_test pnpm --filter @moduqr/api test:integration
~~~

Never point integration tests at production data.
