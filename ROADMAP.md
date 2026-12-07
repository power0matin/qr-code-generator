# ModuQR Roadmap

> Roadmap phases describe product scope, not release version numbers. ModuQR follows Semantic Versioning independently; see [docs/VERSIONING.md](docs/VERSIONING.md).

## Phase 1 — Foundation & Static QR Studio — Shipped in v0.1.0

The first public release established the browser-only foundation: custom SVG rendering, image scanning, scan-safety checks, local projects, offline PWA behavior, exports, accessibility and SEO.

## Phase 2 — Professional Designer — Shipped in v0.1.0

The complete Phase 2 implementation ships neighbour-aware Connected/Fluid rendering, independent finder controls, per-region styling, advanced gradients and frames, 60 searchable/favoritable presets, Surprise Me, project tags/search/duplicate/history, design-only sharing, schema-v3 migration, mockups, Print Safety Assistant, Scan Safety v2 simulations/Auto Fix, camera/upload/drop scanner flows, Scan → Redesign, and a local 500-row CSV/TSV/JSON batch pipeline with Worker preparation, templates, ZIP/PDF exports and capacity analysis.

The Phase 2 acceptance gate passed on 2026-11-06. The final browser report recorded 217 passed, 8 intentionally skipped, zero unexpected and zero flaky tests.

## Phase 3 — Dynamic & Developer Platform — Shipped in v0.2.0

Phase 3 adds an optional self-hosted server platform. It is additive: static QR generation, scanning, local projects, exports and PWA behavior remain useful without the API or PostgreSQL service.

### Phase 3A — API foundation — Completed

- Independent Node.js/TypeScript API workspace and bounded PostgreSQL connection configuration.
- Liveness independent from database readiness.
- Structured JSON logs with an operational-field allowlist.
- Transactional, advisory-locked, checksum-verified SQL migration runner.
- Optional Docker Compose stack with persistent PostgreSQL storage and a one-shot migration service.
- Unit tests and real-PostgreSQL integration checks.

Phase 3A was merged through [PR #18](https://github.com/power0matin/qr-code-generator/pull/18) on 2026-11-06.

### Phase 3B — Tenant and API-key security — Shipped

- One-time bootstrap command for the initial tenant; no public signup endpoint.
- Cryptographically random 256-bit API-key secrets; only peppered HMAC-SHA-256 digests are persisted.
- Strict Bearer authentication, explicit scopes, bounded expiry, key listing, transactional rotation and revocation.
- Tenant-scoped management queries and a 60-request/minute fixed-window limit per API key.
- Tenant-bound idempotency records, conflict/replay handling and expiry cleanup.
- Real PostgreSQL integration coverage for tenant isolation, key lifecycle, scopes, rate limits and idempotency.

Merged to `main` through [PR #20](https://github.com/power0matin/qr-code-generator/pull/20) on 2026-12-07.

### Phase 3C — Dynamic links and redirects — Shipped

- Tenant-scoped create/list/read/update/disable routes with cursor pagination.
- Opaque 128-bit public codes with database-enforced uniqueness.
- HTTP(S)-only destination normalization, local/private literal-IP rejection and no server-side URL fetching.
- Public temporary 302 redirects with no-store semantics; HEAD requests are not counted.
- Optional noindex management dashboard. API keys are held in page memory only.
- Explicit CORS and CSP origin configuration.
- Responsive layout, no-horizontal-overflow and WCAG 2.1 A/AA browser checks.
- Atomic idempotency across reservation, link creation and replay metadata, with concurrent-request and rollback regression tests.

### Phase 3D — Privacy-preserving analytics — Shipped

- Daily tenant/link aggregates for successful public GET redirect requests.
- Tenant-scoped analytics endpoint and a 30-day dashboard chart.
- No raw IP, User-Agent, referrer, fingerprint or per-request visitor identifier is persisted.
- Metrics are redirect-request counts, not guaranteed human scans; HEAD requests do not count.
- Bounded 90-day retention command designed to run from an external scheduler.

### Phase 3E — HTTP contract — Shipped

- Shared `@moduqr/api-contracts` workspace with runtime request validators and OpenAPI 3.1 schemas.
- Public `GET /v1/openapi.json` contract endpoint.
- Strict ISO date-time validation and documented response/error semantics.
- API examples, scope requirements and operational notes in `apps/api/README.md`.

SDK, React helper, CLI, embed and MCP integrations remain deferred until the HTTP contract has a compatibility/versioning review and is ready to become a stable public commitment.

## Operational readiness

The v0.2.0 API is an optional self-hosted service, not a hosted ModuQR offering. Before exposing it publicly:

- Terminate TLS at a trusted reverse proxy and use an HTTPS `PUBLIC_REDIRECT_ORIGIN`.
- Apply request-rate and burst limits specifically to the anonymous `/r/` route at the ingress.
- Keep the API bound to loopback and PostgreSQL private; do not expose either port directly.
- Store `API_KEY_PEPPER` and database credentials in a secret manager or protected environment. Replacing the pepper invalidates every existing API key.
- Configure monitoring and confirm PostgreSQL backup/restore procedures.
- Schedule the analytics-retention command daily.

See [apps/api/README.md](apps/api/README.md) and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) before self-hosting.
