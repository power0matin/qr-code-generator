# Changelog

All notable changes follow Keep a Changelog and Semantic Versioning.

## [Unreleased]

## [0.2.0] - 2026-12-07

### Added
- Optional Node.js/TypeScript API platform backed by PostgreSQL, with independent liveness/readiness contracts, bounded connections, structured operational logs and checksum-verified transactional migrations.
- Optional Docker Compose deployment with private PostgreSQL storage, a one-shot migration service and an API bound to loopback.
- Tenant bootstrap and scoped API-key lifecycle management, including cryptographically random 256-bit secrets, peppered HMAC-SHA-256 digest storage, strict Bearer authentication, expiry, rotation, revocation and key listing.
- Tenant isolation and a 60-request-per-minute fixed-window limit per API key, with standard rate-limit headers and Retry-After responses.
- Tenant-scoped dynamic QR link creation, listing, reading, updating and disabling with cursor pagination and opaque 128-bit public codes.
- Public temporary 302 redirects with no-store headers, destination normalization and HTTP(S)-only destination validation.
- Optional noindex dynamic-link dashboard with in-memory-only API-key handling.
- Privacy-preserving daily redirect-request aggregates, tenant-scoped analytics endpoints, a 30-day dashboard chart and a bounded 90-day retention command.
- Shared `@moduqr/api-contracts` workspace, runtime request validators and a public OpenAPI 3.1 document at `GET /v1/openapi.json`.

### Changed
- Preserved the browser-only static QR workflow: static generation, scanning, local projects, exports and PWA behavior do not depend on the API or PostgreSQL.
- Completed the Phase 3A–3E dynamic-platform scope as an optional self-hosted mode; SDK, React helper, CLI, embed and MCP integrations remain deferred until the HTTP contract receives a compatibility review.
- Restricted public redirect origins to HTTPS, allowing HTTP only for localhost development.
- Added documented reverse-proxy rate limiting for anonymous `/r/` traffic without persisting visitor IP addresses.

### Fixed
- Made idempotency reservation, dynamic-link insertion and replay metadata completion a single PostgreSQL transaction.
- Ensured concurrent requests with the same idempotency key receive the same created resource rather than generating duplicate links.
- Ensured a failed link insert rolls back its idempotency reservation so the same key can be retried safely.
- Made random public-code collision retries transaction-safe with `ON CONFLICT DO NOTHING`.
- Rejected normalized destination URLs longer than the database column limit, not only oversized raw input values.

### Security
- Persist API-key digests rather than raw key secrets; key creation/rotation returns each secret once.
- Keep tenant identifiers bound to the authenticated API-key record for every protected management query.
- Reject unsupported URL schemes, credentials, local hostnames and non-public literal IP destinations; never fetch user-supplied destinations server-side.
- Keep raw IP, User-Agent, referrer, fingerprint and per-request visitor identifiers out of analytics storage.
- Require explicit CORS origin allowlists and HTTPS for public redirect origins.
- Document ingress-level request limiting, trusted TLS termination, private service binding, secret handling, monitoring and database backup/restore requirements.

### Documentation
- Added endpoint, scope, bootstrap, analytics, retention, privacy and OpenAPI guidance in `apps/api/README.md`.
- Updated the deployment guide, roadmap, versioning policy and repository overview for the v0.2.0 optional dynamic platform.

### Tests
- Added PostgreSQL integration regressions for concurrent idempotent link creation and transaction rollback/retry.
- Added regressions for normalized URL-length limits and HTTPS-only public redirect origins.
- Preserved the Phase 2 scanner, renderer, export, accessibility and responsive browser regression matrix.

## [0.1.0] - 2026-11-06

### Added
- pnpm monorepo with separated web, core, renderer, preset, scan-validation, and shared packages.
- Ten static payload types with Smart Detect parsing and editable structured inputs.
- ModuQR-owned SVG renderer with square, rounded, dot/circle, diamond, pixel, Connected, and Fluid module styles.
- Independent finder overrides and multi-stop module/background gradients.
- Sanitized PNG/JPEG/WebP/SVG logo support, center cutout, advanced frames, per-region styling, and 60 searchable/favoritable data-defined presets.
- Scan Safety v2 with deterministic scoring, browser-rasterized decode verification, blur/scale/rotation/contrast simulations and scan-first Auto Fix.
- SVG, PNG, JPEG, WebP, and PDF export with preflight and post-compression decode checks where applicable.
- Local camera/upload/drop/paste scanner, privacy-safe Scan → Redesign, IndexedDB project tags/revision history, design-only share URLs, versioned JSON portability, PWA/offline behavior, SEO pages, accessibility checks, CI, CodeQL, and release gates.
- Design schema v3 with transparent migration from schema v1 and v2.
- Local batch generator for up to 500 CSV/TSV/JSON rows with template variables, Worker preparation, verified SVG/PNG ZIP export and PDF sheets.
- Mockup Preview, Print Safety Assistant, print-size/module calculator, scan-distance planning heuristic and local small-file QR capacity analysis.

### Changed
- Added neighbour-aware Connected/Fluid rendering and richer Phase 2 finder/gradient controls.
- Kept finder patterns solid under module gradients to preserve locator reliability.
- Refined the home hero preview to use the real renderer without hard-coded preset or numeric safety claims.
- Local Playwright uses the system Chrome channel; CI retains the full managed Chromium/Firefox/WebKit matrix, and local QA can explicitly exercise the built production server without downloading managed browsers.
- Local project reopening now passes only an IndexedDB project ID between routes instead of duplicating the whole design in session storage.
- Production PWA registration warms the currently loaded Next.js static assets for stronger first-session offline behavior.
- Batch is now a real indexed static tool; Dynamic remains a `noindex` Phase 3 roadmap route.
- Design tabs now use a keyboard-friendly roving tab stop with Arrow/Home/End navigation, and advanced range controls match the renderer/import schema limits.

### Fixed
- Parse CSV/TSV/JSON batch rows into prototype-free records so untrusted `__proto__` and inherited-property names remain ordinary data.
- Decode-check rasterized batch PNG/PDF content before packaging or embedding it in a PDF sheet.
- Replaced the removed Lucide GitHub brand export with a dependency-independent accessible repository icon.
- Added real web-package unit coverage for public URL/repository normalization so the workspace test command no longer fails on an empty Vitest suite.
- Moved the web Vitest config to native ESM (`vitest.config.mjs`) to avoid the CommonJS/ESM config-loader warning.
- Made project and Scan → Redesign session handoffs resilient to React development remounts by consuming session storage only after the handoff is successfully applied.
- Added explicit accessible names to scanner/render error regions and to WiFi security/password controls so browser tests and assistive technology can target the intended controls without colliding with Next.js route announcers, option text, or helper copy.
- Prevented over-capacity payloads from crashing the Studio and blocked export when encoding fails.
- Preserved favorites across project load/edit/save and resolved IndexedDB writes only after transaction commit.
- Prevented stale scanner operations from overwriting newer results, validated raster dimensions before browser image decoding, and stripped URL credentials from explicit external-open targets.
- Hardened phone, WiFi, vCard, geolocation, WhatsApp, and iCalendar parsing/serialization edge cases.
- Kept visual frames fully outside the QR square and quiet zone.
- Expanded logo cutout geometry to account for the complete logo box, including padding and border footprint.
- Expanded Safety checks to include inherited/custom finder contrast and full logo-footprint risk without incorrectly treating raster export resolution as reduced obstruction.
- Fixed strict TypeScript, React Hooks, accessibility, color-contrast, local Playwright, and Windows Corepack issues found during QA.
- Guarded same-tab project/redesign handoff when session storage is unavailable instead of allowing storage exceptions to break the UI.
- Prevented batch preparation before the dataset editor is hydrated and removed the silent fallback to the two-row sample dataset when the textarea ref is unavailable.
- Made development service-worker cleanup one-time per tab so stale caches are removed without breaking local offline tests after reload.
- Enabled HSTS and `upgrade-insecure-requests` only for a configured HTTPS public origin, preserving local production/CI testing over HTTP.
- Normalized public metadata origins and repository links and removed obsolete OpenGraph SVG artwork.

### Security
- Centralized raster signature/dimension inspection across design imports, logo uploads, scanner inputs, and renderer runtime defenses.
- Validated uploaded raster signatures and sanitized SVGs through an explicit tag/attribute allowlist.
- Revalidated imported design JSON, colors, logo MIME/data pairs, raster dimensions, and SVG references before loading.
- Added renderer-level defense in depth for unsafe runtime paint/logo values and oversized raster-logo dimensions.
- Tightened production CSP, Referrer-Policy, `nosniff`, frame protection, Permissions-Policy, COOP, and CORP; HTTPS-only headers are conditional on an HTTPS public origin.
- Release and CI installs use the committed lockfile with `--frozen-lockfile`; release verification also runs the production dependency audit, and CI uses bounded job timeouts with stale-run cancellation.

### Tests
- Added batch regressions for prototype-sensitive headers, PNG ZIP/PDF raster verification, and a full 500-row verified SVG ZIP export.
- Added regressions for v1/v2→v3 migration/import safety, payload edge cases, QR capacity failure, favorite/history persistence, logo MIME/SVG hardening, region/frame rendering, design-share privacy, batch parsing/limits, print planning, Auto Fix, resolution-invariant obstruction scoring, finder/gradient contrast, runtime renderer hardening, PWA behavior, dynamic-roadmap `noindex`, keyboard tab navigation, RTL and responsive overflow.
- Browser QA covers renderer→scanner round trips, all shipped presets, advanced styles, exports, accessibility, and mobile/desktop behavior.

> ModuQR `v0.1.0` is a pre-1.0 static web application release. The Dynamic server platform is not included. Roadmap phase numbers do not determine SemVer major versions.
