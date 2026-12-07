# Static web deployment

The current Next.js application has no required ModuQR backend for static QR generation.

~~~bash
corepack prepare pnpm@10.15.0 --activate
corepack pnpm install --frozen-lockfile
corepack pnpm build
corepack pnpm --filter @moduqr/web start
~~~

Set NEXT_PUBLIC_SITE_URL to the public HTTPS origin **before running pnpm build** so canonical, sitemap, OpenGraph metadata and HTTPS-only security headers use the real production origin. This is a Next.js public build-time variable: rebuild the app whenever the public origin changes. Invalid/non-HTTP(S) values fall back to the localhost development origin instead of crashing metadata generation.

Set NEXT_PUBLIC_REPOSITORY_URL to the HTTPS github.com repository URL if the header should expose the GitHub shortcut.

## Runtime requirements

Use Node.js 22.14 or newer and pnpm 10.15.0. Run the production server with corepack pnpm --filter @moduqr/web start after a successful workspace build. Place the app behind an HTTPS reverse proxy in production and forward the original host/protocol correctly.

## HTTPS

Use HTTPS in production. Service workers require a secure context outside localhost, and future camera scanning also requires appropriate secure-context permission handling.

## Service worker

Production mode registers the ModuQR service worker and warms the static Next.js assets already loaded by the current page. Development mode clears old ModuQR registrations/caches once per tab to prevent stale Next.js chunks from masking source changes without repeatedly fighting local PWA tests.

Navigation requests use network-first behavior with a cached Studio fallback. Static asset requests use cache-first behavior and are never answered with an HTML navigation fallback.

## Security headers

The Next.js configuration emits CSP, Referrer-Policy, X-Content-Type-Options, X-Frame-Options, Permissions-Policy, Cross-Origin-Opener-Policy and Cross-Origin-Resource-Policy headers. HSTS and upgrade-insecure-requests are emitted only when NEXT_PUBLIC_SITE_URL resolves to an HTTPS origin, so local production QA over http://127.0.0.1 is not broken by forced upgrades. Review the CSP whenever a new third-party runtime dependency is introduced.

## Optional API and dynamic links (Phase 3A–3D)

The API is a separate, optional service. Static QR generation, the scanner, local projects, PWA behavior and the static web deployment do not require this stack. Do not add `DATABASE_URL` to the static web deployment.

For local API development, copy `.env.api.example` to `.env.api`, replace the placeholder database password and generate a stable `API_KEY_PEPPER` using `openssl rand -hex 32`. Then run:

~~~
docker compose --env-file .env.api -f compose.api.yaml up --build -d
curl http://127.0.0.1:4100/health/live
curl http://127.0.0.1:4100/health/ready
~~~

The API is bound to 127.0.0.1 by default; PostgreSQL is not published on a host port. The Compose stack runs PostgreSQL, a one-shot migration container and the API. The named PostgreSQL volume persists across restarts. To stop without deleting data, use `docker compose --env-file .env.api -f compose.api.yaml down`.

The Phase 3C work branch adds scoped tenant link CRUD, stable public 302 redirects and a noindex management dashboard. The Phase 3D work branch adds daily aggregate redirect-request analytics with 90-day retention. Neither is released to the public `main` branch yet. Keep the service private/loopback-bound until the 3C/3D acceptance gates, public TLS, managed secrets, backups/restore, monitoring, abuse controls and operational review are complete.

For a cross-origin browser dashboard, set `NEXT_PUBLIC_API_ORIGINS` to the exact API origin at the **web build time** and set `API_CORS_ORIGINS` to the exact studio/web origin in the API environment. Both sides use explicit origin allowlists; wildcard CORS is not supported. The web CSP `connect-src` is built from `NEXT_PUBLIC_API_ORIGINS`, so adding only the API CORS value is insufficient. Same-origin reverse-proxy deployments can leave both lists empty. Dynamic links require `PUBLIC_REDIRECT_ORIGIN` to be set to the externally reachable redirect origin.

Run migrations once before adding/replacing API replicas:

~~~
docker compose --env-file .env.api -f compose.api.yaml run --rm migrate
~~~

Schedule aggregate retention daily with your deployment scheduler:

~~~
docker compose --env-file .env.api -f compose.api.yaml run --rm api node dist/prune-analytics.js
~~~

See `apps/api/README.md` for the full endpoint contract, bootstrap procedure, analytics semantics, privacy boundary and check commands.
