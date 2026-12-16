# ModuQR

<div align="center">
  <img src="apps/web/public/icons/icon.svg" width="88" height="88" alt="ModuQR logo" />

<h1 align="center">ModuQR</h1>

<!-- repo-badges:start -->
<p align="center">
  <a href="https://github.com/power0matin/qr-code-generator/actions/workflows/ci.yml"><img src="https://github.com/power0matin/qr-code-generator/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"/></a>
  <a href="https://github.com/power0matin/qr-code-generator/releases/latest"><img src="https://img.shields.io/github/v/release/power0matin/qr-code-generator?style=flat-square&amp;label=Latest%20release&amp;labelColor=18181B&amp;color=0EA5E9" alt="Latest Release"/></a>
  <a href="https://github.com/power0matin/qr-code-generator/stargazers"><img src="https://img.shields.io/github/stars/power0matin/qr-code-generator?style=flat-square&amp;label=Stars&amp;labelColor=18181B&amp;color=F59E0B&amp;logo=github&amp;logoColor=white" alt="GitHub Stars"/></a>
  <a href="https://github.com/power0matin/qr-code-generator/forks"><img src="https://img.shields.io/github/forks/power0matin/qr-code-generator?style=flat-square&amp;label=Forks&amp;labelColor=18181B&amp;color=6366F1&amp;logo=github&amp;logoColor=white" alt="GitHub Forks"/></a>
  <a href="https://github.com/power0matin/qr-code-generator/issues"><img src="https://img.shields.io/github/issues/power0matin/qr-code-generator?style=flat-square&amp;label=Issues&amp;labelColor=18181B&amp;color=22C55E&amp;logo=github&amp;logoColor=white" alt="GitHub Issues"/></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/power0matin/qr-code-generator?style=flat-square&amp;label=License&amp;labelColor=18181B&amp;color=EF4444" alt="MIT License"/></a>
</p>
<!-- repo-badges:end -->

**Advanced QR Code Generator, Designer & Scanner**

A privacy-first, SVG-native QR studio with explainable scan-safety checks and an optional self-hosted dynamic QR platform.

![Status](https://img.shields.io/badge/status-pre--1.0-5b4cf0)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Static privacy](https://img.shields.io/badge/static%20payloads-local-0c7a52)
![Node.js](https://img.shields.io/badge/Node.js-22.14%2B-339933)
![pnpm](https://img.shields.io/badge/pnpm-10.15.0-F69220)

[Designer](#designer) · [Dynamic QR](#dynamic-qr-platform) · [Scan safety](#scan-safety) · [Architecture](docs/architecture/README.md) · [Deploy](docs/DEPLOYMENT.md) · [Testing](docs/TESTING.md) · [Versioning](docs/VERSIONING.md) · [Roadmap](ROADMAP.md) · [فارسی](docs/fa/README.md)
</div>

*Latest release:* [`v0.2.0`](https://github.com/power0matin/qr-code-generator/releases/tag/v0.2.0). It includes the static QR studio and an optional self-hosted dynamic platform for tenant-scoped links, redirects, analytics and an OpenAPI 3.1 contract.

<p align="center">
  <a href="https://matinshahabadi.ir/projects/qr-code-generator/"><img src="https://img.shields.io/badge/Portfolio-View%20project-0EA5E9?style=for-the-badge&amp;logo=googlechrome&amp;logoColor=white" alt="View project on Matin Shahabadi's portfolio"></a>
</p>

## Why ModuQR?

Most QR tools couple encoding and decoration. ModuQR keeps them separate: the encoder produces a boolean matrix; ModuQR owns the visual SVG layer. That makes styling testable without turning the project into a wrapper around a QR styling library.

The second rule is privacy. Static payloads, WiFi credentials, logos, scanned images and saved projects are processed in the browser. A ModuQR application server is not required for static QR generation. The optional dynamic mode is separate: link destinations and management metadata are stored by the operator's PostgreSQL-backed API.

## Designer

The current static studio includes the Phase 1 foundation and the complete Phase 2 professional-designer feature set:

- URL, text, email, phone, SMS, WhatsApp, WiFi, vCard, geolocation and iCalendar payloads
- Smart input detection plus editable parsing for structured WiFi, vCard, calendar and messaging payloads
- ModuQR-owned SVG rendering over a raw QR matrix
- square, rounded, extra-rounded, dot/circle, diamond, soft-square, pixel, Connected and Fluid module styles
- neighbour-aware Connected/Fluid rendering
- square, rounded and circular finder rendering with independent top-left, top-right and bottom-left overrides
- solid colors, multi-stop linear/radial module gradients, independent background gradients, per-region data/timing/alignment styling, quiet-zone and error-correction controls
- PNG, JPEG, WebP and sanitized SVG logos with protected finder regions and center cutout
- minimal, rounded, badge, label and sticker-style frames kept outside the QR square
- 60 data-defined presets with search, category filters and local favorites; every preset is covered by automated decode regression tests
- live preview, advanced Undo/Redo, Reset, Surprise Me, keyboard shortcuts, project tags, duplicate/search and 40-revision local design history
- versioned JSON design import/export with explicit v1/v2 → v3 project migration plus privacy-safe design-only share URLs
- custom raster export from 256–8192 px plus 512/1024/2048/4096 presets
- SVG, PNG, JPEG, WebP and PDF export through the same renderer
- mockup preview, printer-aware sizing guidance, Scan Safety v2 stress simulations and deterministic scan-first Auto Fix
- local CSV/TSV/JSON batch generation up to 500 rows with templates, Worker preparation, ZIP exports and PDF sheets

### Scan → Redesign

The local scanner accepts live camera input plus uploaded, dropped or pasted raster images. It detects the decoded content type, previews normalized HTTP(S) URLs before navigation, and can send the payload into the Designer using same-tab `sessionStorage` instead of putting sensitive content into the URL.

## Dynamic QR platform

The v0.2.0 optional server mode adds:

- Tenant-scoped dynamic link create/list/read/update/disable operations.
- Stable public short links backed by opaque random codes and temporary 302 redirects.
- Scoped API keys with one-time secret display, expiry, rotation and revocation.
- Daily aggregate redirect-request analytics with 90-day retention.
- An OpenAPI 3.1 contract at `GET /v1/openapi.json`.
- A noindex management dashboard with an in-memory-only API key.

This is a self-hosted platform, not a hosted ModuQR service. It runs separately from the static studio and requires PostgreSQL. Read [the API guide](apps/api/README.md) and [Deployment](docs/DEPLOYMENT.md) before enabling public redirects.

## Scan safety

Scan Safety v2 is deterministic and explainable. It evaluates contrast, weakest gradient-stop contrast, finder and per-region contrast, quiet zone, QR density/version, output module size, logo pressure, higher-risk geometry, encoding failure and — most importantly — whether the final browser-rasterized SVG can actually be decoded. Optional local degradation tests exercise blur, down/up-scaling, rotation and reduced contrast; Auto Fix applies conservative styling changes and is regression-tested to improve deliberately risky designs.

Every export performs a decode preflight. Raster exports are checked again after image compression before the download is allowed. The score is a risk signal, not a guarantee for every printer, surface, camera or lighting condition.

See [Scan Safety](docs/SCAN_SAFETY.md).

## Local projects

Projects are stored in IndexedDB and carry an explicit document schema version. The Projects view supports search across names/tags/content, sorting, tags, favorites, rename, duplicate, delete and reopen. Saved edits retain the latest 40 local revisions for explicit restore-as-working-copy history. Transactions are treated as complete only after IndexedDB commits them. JSON export is the portable backup format.

## Privacy & security

- No account is required for static generation.
- Static QR payloads, WiFi credentials, uploaded logos, scanner images and saved projects stay in the browser and are not sent to a ModuQR backend.
- Dynamic-link destinations, labels, status and expiry are stored in the operator's PostgreSQL database when the optional API is enabled.
- API-key secrets are returned once; only keyed HMAC-SHA-256 digests are stored.
- Analytics store daily aggregate redirect-request counts only; no raw IP, User-Agent, referrer, fingerprint or per-request visitor identifier is persisted.
- The validator rejects unsafe schemes, credentials, local hostnames and non-public literal IP destinations. It does not resolve DNS names or fetch destinations.
- Anonymous `/r/` requests require ingress-level rate limiting before public exposure.
- Logo files are validated by MIME/signature and bounded decoded dimensions; SVG logos pass a strict allowlist sanitizer before embedding.
- Imported design JSON is schema-validated and rejects unsafe paint values, mismatched logo MIME data and unsafe SVG content.
- Scanned URLs are normalized and never opened automatically.
- Production web headers include CSP, Referrer-Policy, `nosniff`, frame protection, Permissions-Policy, COOP and CORP; HSTS is enabled when the configured public origin is HTTPS.

Read [SECURITY.md](SECURITY.md) and the in-app Privacy page before changing these boundaries.

## PWA & offline behavior

The production web app includes a manifest, install icons, a service worker and an explicit offline state. Static routes/assets already cached while online can be reused offline; QR encoding/rendering itself has no server dependency. Development mode intentionally unregisters old ModuQR service workers so stale Next.js assets cannot interfere with local work.

## Architecture

```text
apps/
  api/               optional Node.js API, PostgreSQL migrations, tenant keys, dynamic links, redirects and analytics
  web/               Next.js studio, dashboard, IndexedDB, scanner and export orchestration
packages/
  api-contracts/     runtime request validators and OpenAPI 3.1 schemas
  core/              payload schemas, Smart Detect, encoding boundary
  renderer/          custom SVG renderer over boolean QR matrices
  presets/           data-defined design presets
  scan-validator/    deterministic safety analysis
  shared/            cross-package contracts and document schema version
```

Future SDK, React helper, CLI, embed and MCP integrations are deliberately deferred until the HTTP contract is stable enough for a compatibility commitment.

## Development

Requirements: Node.js 22.14+ and pnpm 10.15.0 through Corepack.

A setup that also works on Windows machines where `corepack enable` cannot write into `Program Files`:

```bash
corepack prepare pnpm@10.15.0 --activate
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

Quality gates:

```bash
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
corepack pnpm --filter @moduqr/web test:a11y
corepack pnpm --filter @moduqr/web test:e2e
corepack pnpm audit:prod
```

Local Playwright runs use the system-installed Google Chrome channel, so a Playwright browser download is not required for normal local QA. CI performs the wider Chromium, Firefox, WebKit and mobile-emulation matrix after a production build. API integration tests require a disposable PostgreSQL database; never point them at production data.

Set `NEXT_PUBLIC_SITE_URL` to the public HTTPS origin before a production deployment. `NEXT_PUBLIC_REPOSITORY_URL` enables the repository link in the header and defaults to the official GitHub repository in `.env.example`.

## Testing

Vitest covers payloads, v1/v2→v3 project migration/import boundaries, renderer behavior, 60 presets, batch parsing/limits, ZIP generation, design-only sharing, print planning and safety scoring. API tests cover key lifecycle, tenant isolation, dynamic-link management, idempotency, redirects, analytics retention, runtime contracts and PostgreSQL migrations. Playwright covers decode round trips, Phase 2 preset scans, safety simulations/Auto Fix, camera permission handling, batch Worker preparation, export preflight, PWA behavior, accessibility smoke tests, project persistence/history/tags, over-capacity payload handling, RTL/touch behavior and horizontal-overflow checks at 320, 375, 390, 430, 768, 1024, 1280, 1440 and 1920 CSS pixels.

A new visual style is not releasable merely because it looks good: it must survive automated decode regression coverage.

## SEO

Static feature pages that actually ship are indexed. The dynamic dashboard remains noindex and is excluded from the sitemap. Metadata includes canonical URLs, sitemap, robots, raster OpenGraph/Twitter artwork and structured SoftwareApplication/FAQ data.

## Roadmap and versioning

Roadmap phases are product milestones, **not SemVer major versions**. v0.2.0 ships Phase 3A–3E as an optional self-hosted platform. ModuQR remains pre-1.0 while public APIs and the design schema continue to evolve; `1.0.0` is reserved for a genuine compatibility commitment.

See [VERSIONING.md](docs/VERSIONING.md) for the release policy and [ROADMAP.md](ROADMAP.md) for product milestones.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Conventional Commits are required and scanability/security implications belong in every renderer or payload PR.

## License

MIT. “QR Code” is a registered trademark of DENSO WAVE INCORPORATED.

## Contact

**Matin Shahabadi**

- Website: [matinshahabadi.ir](https://matinshahabadi.ir)
- Email: [me@matinshahabadi.ir](mailto:me@matinshahabadi.ir)
- GitHub: [power0matin](https://github.com/power0matin)
- LinkedIn: [matin-shahabadi](https://www.linkedin.com/in/matin-shahabadi)

<p align="center">
  <b>If this helped you, consider giving it a star!</b><br>
  <sub>Your support keeps the project alive and helps others find it.</sub>
</p>

<p align="center">
  Created by <a href="https://github.com/power0matin">power0matin</a>
</p>
