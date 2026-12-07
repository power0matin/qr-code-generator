# ModuQR Roadmap

> Roadmap phases describe product scope, not release version numbers. ModuQR follows Semantic Versioning independently; see docs/VERSIONING.md.

## Phase 1 — Foundation & Static QR Studio — Shipped in v0.1.0

The static foundation is included in the first public release: custom SVG renderer, image scanner, scan-safety v1, local projects, offline PWA, exports, accessibility and SEO.

## Phase 2 — Professional Designer — Implementation and validation complete

The Phase 2 implementation contains neighbour-aware Connected/Fluid rendering, independent finder controls, per-region styling, advanced gradients/frames, 60 searchable/favoritable presets, Surprise Me, project tags/search/duplicate/history, design-only sharing, schema-v3 migration, mockups, Print Safety Assistant, Scan Safety v2 simulations/Auto Fix, camera/upload/drop scanner flows, Scan → Redesign, and a local 500-row CSV/TSV/JSON batch pipeline with Worker preparation, templates, ZIP/PDF exports and capacity analysis.

The Phase 2 acceptance gate passed on 2026-11-06: frozen-lockfile install, lint, typecheck, unit tests, production build, bundle budget, production dependency audit, CodeQL, accessibility smoke coverage, and the five-project Playwright matrix all passed. The E2E run reported 217 passed, 8 intentionally skipped, and zero flaky tests. PR #15 contains batch-export hardening and regression coverage; PR #16 fixes the WebKit batch-editor hydration race. Both are merged into the released main branch.

## Phase 3 — Dynamic & Developer Platform — In progress

Architecture is documented in docs/architecture/PHASE3-DYNAMIC-PLATFORM.md. Phase 3 is additive: static mode must remain useful without the API or PostgreSQL.

### Phase 3A — API foundation — Completed and merged

- Independent Node.js/TypeScript API workspace.
- PostgreSQL connection configuration and bounded database-backed readiness.
- Liveness independent from database status.
- Structured JSON logs with a strict operational-field allowlist.
- Transactional, advisory-locked, checksum-verified SQL migration runner.
- Optional Docker Compose stack with persistent PostgreSQL storage and a one-shot migration service.
- Unit tests plus a real-PostgreSQL integration gate in CI.
- Static web build and browser acceptance remain independent of the API.

Phase 3A was merged in [PR #18](https://github.com/power0matin/qr-code-generator/pull/18) on 2026-11-06 (squash commit `493af9e`). The full acceptance gate passed: frozen install, lint, typecheck, unit tests, workspace production build, bundle budget, production dependency audit, release metadata verification, PostgreSQL integration from a fresh service (including migration idempotency and checksum-tamper rejection), production API container build, runtime ESM import smoke test, Compose validation, CodeQL, and the full five-project Playwright matrix. The strict E2E report gate also passed with zero unexpected tests and zero retry-flaky tests. See [CI run #86](https://github.com/power0matin/qr-code-generator/actions/runs/42288196004) and [CodeQL run #95](https://github.com/power0matin/qr-code-generator/actions/runs/42288195937).

Phase 3A is an optional server foundation only. It does not ship tenant authentication, API keys, dynamic link CRUD, public redirects, analytics, a management UI, or a production deployment; those remain subsequent phases.

### Phase 3B — Tenant and API-key security — Implementation in progress

The Phase 3B branch adds the security foundation without implementing dynamic links:

- One-time bootstrap command for the initial tenant; no public signup endpoint.
- High-entropy API key secrets with peppered HMAC-SHA-256 persistence and strict Bearer parsing.
- Explicit scopes, bounded expiry, key listing, atomic rotation and revocation.
- Tenant-scoped management queries and fixed-window per-key rate limiting.
- Tenant-scoped idempotency reservations bound to operation and request hash.
- Real PostgreSQL integration tests for tenant isolation, key lifecycle, replay conflicts and rate-limit behavior.

The management surface is limited to `/v1/api-keys`. Key creation/rotation secrets are returned once and are never replayed or stored in idempotency metadata. Expired idempotency records are pruned before new reservations for the same tenant.

Acceptance requires frozen install, lint, typecheck, unit tests, production build, PostgreSQL integration, runtime container load, Compose validation, CodeQL and no static web regression. The implementation is under review in PR #20; it remains unmerged and undeployed until the full acceptance gate passes.

### Phase 3C — Dynamic links and redirects — Implementation and automated validation complete; review pending

The `phase3/3c-dynamic-links` branch implements:

- Tenant-scoped create/list/read/update/disable routes with cursor pagination.
- Opaque 128-bit public codes with database-enforced uniqueness.
- HTTP(S)-only destination validation, local/private literal-IP rejection and no server-side URL fetching.
- Public temporary 302 redirects with no-store semantics; HEAD does not count as a redirect request.
- A noindex web dashboard whose API key is held in page memory only.
- An explicit CORS origin allowlist for cross-origin dashboard access.
- Responsive layout, horizontal-overflow and WCAG 2.1 A/AA browser checks.

The full automated acceptance gate passed on implementation commit `7d3741c465aaa0597cf86712e037dd7134c6bdab`: CI quality/API/E2E and CodeQL succeeded on both Push and Pull Request events. Each E2E run reported 217 passed, 8 intentionally skipped, 0 unexpected and 0 flaky tests. Security and operational review remain pending. The branch is not merged or deployed.

### Phase 3D — Privacy-respecting analytics — Implementation and automated validation complete; review pending

- Atomic daily tenant/link aggregates for successful GET redirect requests only.
- Tenant-scoped `analytics:read` endpoint and a minimal 30-day dashboard chart.
- No raw IP, User-Agent, referrer, fingerprint or per-request identifier is persisted.
- HEAD requests do not count. Metrics are labelled redirect requests, not guaranteed human scans.
- 90-day retention via a bounded, manually scheduled CLI task; link deletion cascades its aggregates.

Automated coverage for aggregation correctness, write-failure resilience, retention and tenant isolation passed as part of the Phase 3C branch CI and PostgreSQL integration gate. Privacy/security and operational review remain pending; this phase is not yet merged or deployed.

### Phase 3E — Developer platform — First HTTP-contract increment implemented; compatibility review pending

The current branch adds the first contract increment:

- Dedicated `packages/api-contracts` workspace with runtime request validators and shared OpenAPI 3.1 schemas.
- Public `GET /v1/openapi.json` endpoint; the API does not require a bearer key to retrieve the contract.
- Contract tests for create/update body validation, analytics range parsing and documented routes.
- API examples, scope requirements and error behavior in `apps/api/README.md`.
- API contract package, runtime integration and documented response schemas pass the current quality and PostgreSQL/API acceptance gates.

The HTTP contract is still not a stable public compatibility commitment. SDK, React helper, CLI, embed and MCP integrations stay deferred until the HTTP surface has received explicit compatibility/versioning review and is ready to be treated as a stable public contract.

Each phase is gated by regression, accessibility, performance, dependency, privacy, security and operational reviews.
