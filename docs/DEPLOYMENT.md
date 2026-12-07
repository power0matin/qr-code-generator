# Deployment

ModuQR has two independent deployment surfaces:

1. The static Next.js web application, which does not require the ModuQR API or PostgreSQL.
2. The optional self-hosted dynamic platform, which provides tenant security, dynamic QR redirects and aggregate analytics.

## Static web deployment

The static application can be built and served without configuring a ModuQR backend:

~~~bash
corepack prepare pnpm@10.15.0 --activate
corepack pnpm install --frozen-lockfile
corepack pnpm build
corepack pnpm --filter @moduqr/web start
~~~

Set `NEXT_PUBLIC_SITE_URL` to the public HTTPS origin **before running pnpm build** so canonical, sitemap, OpenGraph metadata and HTTPS-only security headers use the real production origin. This is a Next.js public build-time variable: rebuild the app whenever the public origin changes. Invalid/non-HTTP(S) values fall back to the localhost development origin instead of crashing metadata generation.

Set `NEXT_PUBLIC_REPOSITORY_URL` to the HTTPS GitHub repository URL if the header should expose the GitHub shortcut.

## Runtime requirements

Use Node.js 22.14 or newer and pnpm 10.15.0. Run the production server with `corepack pnpm --filter @moduqr/web start` after a successful workspace build. Place the app behind an HTTPS reverse proxy in production and forward the original host/protocol correctly.

## HTTPS and security headers

Use HTTPS in production. Service workers require a secure context outside localhost, and camera scanning also requires appropriate secure-context permission handling.

The Next.js configuration emits CSP, Referrer-Policy, X-Content-Type-Options, X-Frame-Options, Permissions-Policy, Cross-Origin-Opener-Policy and Cross-Origin-Resource-Policy headers. HSTS and `upgrade-insecure-requests` are emitted only when `NEXT_PUBLIC_SITE_URL` resolves to an HTTPS origin, so local production QA over `http://127.0.0.1` is not broken by forced upgrades. Review the CSP whenever a new third-party runtime dependency is introduced.

## PWA and service worker

Production mode registers the ModuQR service worker and warms the static Next.js assets already loaded by the current page. Development mode clears old ModuQR registrations/caches once per tab to prevent stale Next.js chunks from masking source changes without repeatedly fighting local PWA tests.

Navigation requests use network-first behavior with a cached Studio fallback. Static asset requests use cache-first behavior and are never answered with an HTML navigation fallback.

## Optional API and dynamic platform (v0.2.0)

The API is a separate, optional self-hosted service. Static QR generation, scanning, local projects, exports, PWA behavior and the static web deployment do not require this stack. Do not add `DATABASE_URL` to the static web deployment.

### Local/self-hosted startup

Requirements: Node.js 22.14+, PostgreSQL 15+ (the supplied Compose file uses PostgreSQL 17), Docker Compose and pnpm 10.15.0.

~~~bash
cp .env.api.example .env.api
# Set unique POSTGRES_PASSWORD and API_KEY_PEPPER values.
# Keep API_KEY_PEPPER stable; replacing it invalidates every existing API key.
docker compose --env-file .env.api -f compose.api.yaml up --build -d
curl http://127.0.0.1:4100/health/live
curl http://127.0.0.1:4100/health/ready
~~~

The Compose stack runs PostgreSQL, a one-shot migration container and the API. Migrations complete before the API starts. The API binds to `127.0.0.1` by default; PostgreSQL is not published on a host port. The named database volume persists across normal restarts. To stop without deleting data:

~~~bash
docker compose --env-file .env.api -f compose.api.yaml down
~~~

### First tenant and API key

Bootstrap the first tenant once. The command prints the owner key to stdout exactly once; store it in a secret manager immediately:

~~~bash
docker compose --env-file .env.api -f compose.api.yaml run --rm api node dist/bootstrap.js "My Workspace"
~~~

The database stores only the keyed HMAC-SHA-256 digest and public lookup prefix. The raw secret cannot be retrieved. Do not paste it into source control, chat, shell history, issue trackers or CI logs.

### Public redirects and ingress protection

Set `PUBLIC_REDIRECT_ORIGIN` to the canonical public **HTTPS** redirect origin (for example `https://links.example.com`). Plain HTTP is permitted only for localhost development. The public redirect path is `/r/{code}`.

The authenticated management API applies 60 requests per API key per fixed one-minute window. Anonymous `GET /r/{code}` and `HEAD /r/{code}` traffic is not rate-limited per visitor inside the application. Before public exposure, terminate TLS at a trusted reverse proxy and apply an ingress-level rate and burst limit to `/r/`. Example Nginx directives:

~~~nginx
# http context
limit_req_zone $binary_remote_addr zone=moduqr_redirects:10m rate=10r/s;

# TLS server context
location ^~ /r/ {
    limit_req zone=moduqr_redirects burst=30 nodelay;
    limit_req_status 429;
    proxy_pass http://127.0.0.1:4100;
}
~~~

Tune the limit for expected traffic and shared-NAT use. Keep the API bound to loopback and PostgreSQL private; do not expose either port directly. Do not trust client-supplied forwarding headers as a visitor identity source.

The destination validator accepts absolute HTTP(S) URLs and rejects credentials, local hostnames and non-public literal IP addresses. It does not resolve DNS names or fetch destinations; a hostname that later resolves to a private address is not detected by this validator. Apply your own domain policy where required.

### Browser dashboard and CORS

For a separate web/API origin, set `NEXT_PUBLIC_API_ORIGINS` to the exact API origin at the **web build time** and set `API_CORS_ORIGINS` to the exact web-app origin in the API environment. Both allowlists must match. Wildcard CORS is not supported. Same-origin reverse-proxy deployments can leave both empty.

The dashboard is noindex and stores the API key in page memory only. Do not put keys in query strings, localStorage, IndexedDB or source-controlled configuration.

### Analytics retention

Analytics are daily aggregate counts of successful HTTP GET redirect requests. They are not guaranteed human scans. HEAD requests do not count. The service does not persist visitor IP addresses, User-Agent values, referrers, fingerprints or per-request visitor identifiers. Aggregate-write failures do not interrupt a redirect and may cause under-counting.

Schedule the bounded 90-day retention command daily from your external scheduler:

~~~bash
docker compose --env-file .env.api -f compose.api.yaml run --rm api node dist/prune-analytics.js
~~~

### Operations

Use a protected secret manager/environment for database credentials and `API_KEY_PEPPER`. Replacing the pepper invalidates every existing API key and requires reissuing credentials. Configure monitoring for redirect volume, API 429/5xx responses, database health and aggregate-write failures. Confirm PostgreSQL backup and restore procedures before production use.

See [apps/api/README.md](../apps/api/README.md) for all endpoints, scopes, examples, migration behavior, analytics semantics and checks.
