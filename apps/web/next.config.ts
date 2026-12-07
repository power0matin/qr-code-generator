import type { NextConfig } from 'next';

const isDevelopment = process.env['NODE_ENV'] === 'development';

function hasHttpsPublicOrigin(): boolean {
  try {
    const configured = process.env['NEXT_PUBLIC_SITE_URL'];
    if (!configured) return false;
    const url = new URL(configured);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

const useHttpsOnlyHeaders = !isDevelopment && hasHttpsPublicOrigin();

function getApiOrigins(): string[] {
  const configured = process.env['NEXT_PUBLIC_API_ORIGINS'] ?? '';
  if (configured.trim().length === 0) return [];
  const values = configured.split(',').map((value) => value.trim());
  if (values.length > 20 || values.some((value) => value.length === 0)) {
    throw new Error('NEXT_PUBLIC_API_ORIGINS must contain up to 20 explicit origins');
  }
  const origins = values.map((value) => {
    let url: URL;
    try { url = new URL(value); } catch { throw new Error('NEXT_PUBLIC_API_ORIGINS contains an invalid URL'); }
    if (
      (url.protocol !== 'https:' && url.protocol !== 'http:') ||
      !url.hostname || url.username.length > 0 || url.password.length > 0 ||
      url.pathname !== '/' || url.search.length > 0 || url.hash.length > 0
    ) throw new Error('NEXT_PUBLIC_API_ORIGINS entries must be plain HTTP(S) origins');
    const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const local = hostname === 'localhost' || hostname.endsWith('.localhost') ||
      hostname === '127.0.0.1' || hostname === '::1';
    if (!isDevelopment && url.protocol !== 'https:') throw new Error('NEXT_PUBLIC_API_ORIGINS requires HTTPS outside development');
    if (url.protocol === 'http:' && !local) throw new Error('HTTP API origins are allowed only for localhost during development');
    return url.origin;
  });
  if (new Set(origins).size !== origins.length) throw new Error('NEXT_PUBLIC_API_ORIGINS contains duplicate origins');
  return origins;
}

const allowedApiOrigins = getApiOrigins();
const connectSource = ["'self'", ...allowedApiOrigins].join(' ');

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDevelopment ? " 'unsafe-eval'" : ''}`,
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  'connect-src ' + connectSource,
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(useHttpsOnlyHeaders ? ['upgrade-insecure-requests'] : []),
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  ...(useHttpsOnlyHeaders ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }] : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: { optimizePackageImports: ['lucide-react'] },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },
};

export default nextConfig;
