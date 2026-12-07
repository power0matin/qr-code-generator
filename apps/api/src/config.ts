const allowedSslModes = new Set([
  'disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full',
]);

export interface ApiRuntimeConfig {
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly apiKeyPepper: string;
  readonly publicRedirectOrigin: string | null;
  readonly corsAllowedOrigins: readonly string[];
  readonly databaseEnvironment: NodeJS.ProcessEnv;
}

export function parseDatabaseUrl(value: string): NodeJS.ProcessEnv {
  if (value.length === 0 || value.length > 2048) {
    throw new Error('DATABASE_URL is missing or invalid');
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL');
  }

  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must use the PostgreSQL protocol');
  }
  if (!url.hostname || !url.username || url.hash) {
    throw new Error('DATABASE_URL is missing required connection fields');
  }

  const databaseName = decodeURIComponent(url.pathname.slice(1));
  if (!databaseName || databaseName.includes('/')) {
    throw new Error('DATABASE_URL must identify exactly one database');
  }

  const port = url.port === '' ? 5432 : Number(url.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DATABASE_URL contains an invalid port');
  }

  for (const parameter of url.searchParams.keys()) {
    if (parameter !== 'sslmode') {
      throw new Error('DATABASE_URL contains an unsupported connection option');
    }
  }

  const sslModes = url.searchParams.getAll('sslmode');
  if (sslModes.length > 1 || (sslModes[0] !== undefined && !allowedSslModes.has(sslModes[0]))) {
    throw new Error('DATABASE_URL contains an invalid SSL mode');
  }

  let username: string;
  let password: string;
  try {
    username = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
  } catch {
    throw new Error('DATABASE_URL contains invalid credential encoding');
  }

  if (!username) {
    throw new Error('DATABASE_URL must include a database username');
  }

  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!host) {
    throw new Error('DATABASE_URL must include a database host');
  }

  const environment: NodeJS.ProcessEnv = {
    PGHOST: host,
    PGPORT: String(port),
    PGUSER: username,
    PGPASSWORD: password,
    PGDATABASE: databaseName,
    PGAPPNAME: 'moduqr-api',
    PGCONNECT_TIMEOUT: '2',
  };

  const sslMode = sslModes[0];
  if (sslMode) environment['PGSSLMODE'] = sslMode;
  return environment;
}

export function parsePublicRedirectOrigin(value: string | undefined): string | null {
  if (value === undefined || value.length === 0) return null;
  if (value.length > 512) throw new Error('PUBLIC_REDIRECT_ORIGIN is invalid');
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('PUBLIC_REDIRECT_ORIGIN is invalid'); }
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    !url.hostname ||
    url.username.length > 0 ||
    url.password.length > 0 ||
    url.pathname !== '/' ||
    url.search.length > 0 ||
    url.hash.length > 0
  ) throw new Error('PUBLIC_REDIRECT_ORIGIN must be an HTTP(S) origin without credentials, path, query or fragment');
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const loopback = hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '127.0.0.1' || hostname === '::1';
  if (url.protocol === 'http:' && !loopback) {
    throw new Error('PUBLIC_REDIRECT_ORIGIN must use HTTPS except for localhost development origins');
  }
  return url.origin;
}

export function parseCorsAllowedOrigins(value: string | undefined): string[] {
  if (value === undefined || value.trim().length === 0) return [];
  const values = value.split(',').map((item) => item.trim());
  if (values.length > 20 || values.some((item) => item.length === 0)) {
    throw new Error('API_CORS_ORIGINS must contain up to 20 comma-separated HTTPS origins');
  }
  const origins = values.map((item) => {
    const parsed = parsePublicRedirectOrigin(item);
    if (!parsed) throw new Error('API_CORS_ORIGINS contains an invalid origin');
    const host = new URL(parsed).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const local = host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '::1';
    if (!local && !parsed.startsWith('https://')) {
      throw new Error('API_CORS_ORIGINS requires HTTPS outside localhost');
    }
    return parsed;
  });
  if (new Set(origins).size !== origins.length) throw new Error('API_CORS_ORIGINS contains duplicate origins');
  return origins;
}

export function loadApiConfig(environment: NodeJS.ProcessEnv): ApiRuntimeConfig {
  const databaseUrl = environment['DATABASE_URL'];
  if (!databaseUrl) throw new Error('DATABASE_URL is required');

  const apiKeyPepper = environment['API_KEY_PEPPER'];
  if (
    !apiKeyPepper ||
    Buffer.byteLength(apiKeyPepper, 'utf8') < 32 ||
    Buffer.byteLength(apiKeyPepper, 'utf8') > 256 ||
    /[\u0000-\u001f\u007f]/.test(apiKeyPepper)
  ) {
    throw new Error('API_KEY_PEPPER must contain 32 to 256 printable bytes');
  }

  const portValue = environment['PORT'] ?? '4100';
  if (!/^\d+$/.test(portValue)) throw new Error('PORT must be a valid TCP port');

  const port = Number(portValue);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be between 1 and 65535');
  }

  const host = environment['HOST'] ?? '0.0.0.0';
  if (host.trim().length === 0 || host.length > 255) throw new Error('HOST is invalid');

  return {
    host,
    port,
    databaseUrl,
    apiKeyPepper,
    publicRedirectOrigin: parsePublicRedirectOrigin(environment['PUBLIC_REDIRECT_ORIGIN']),
    corsAllowedOrigins: parseCorsAllowedOrigins(environment['API_CORS_ORIGINS']),
    databaseEnvironment: parseDatabaseUrl(databaseUrl),
  };
}
