import { randomBytes, randomUUID } from 'node:crypto';
import type { ApiDatabase } from './database-client.js';

export interface DynamicLink {
  readonly id: string;
  readonly code: string;
  readonly destinationUrl: string;
  readonly label: string | null;
  readonly status: 'active' | 'disabled';
  readonly expiresAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface DynamicLinkWithUrl extends DynamicLink {
  readonly shortUrl: string;
}

interface DynamicLinkRow {
  readonly id: string;
  readonly code: string;
  readonly destinationUrl: string;
  readonly label: string | null;
  readonly status: 'active' | 'disabled';
  readonly expiresAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface DynamicLinkCursor {
  readonly createdAt: Date;
  readonly id: string;
}

function toLink(row: DynamicLinkRow): DynamicLink {
  return {
    id: row.id,
    code: row.code,
    destinationUrl: row.destinationUrl,
    label: row.label,
    status: row.status,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function encodeDynamicLinkCursor(cursor: DynamicLinkCursor): string {
  return Buffer.from(JSON.stringify({
    createdAt: cursor.createdAt.toISOString(),
    id: cursor.id,
  }), 'utf8').toString('base64url');
}

export function decodeDynamicLinkCursor(value: string): DynamicLinkCursor | null {
  if (value.length < 20 || value.length > 256 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const bytes = Buffer.from(value, 'base64url');
    if (bytes.toString('base64url') !== value) return null;
    const parsed: unknown = JSON.parse(bytes.toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const candidate = parsed as Record<string, unknown>;
    if (
      typeof candidate['createdAt'] !== 'string' ||
      typeof candidate['id'] !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate['id'])
    ) return null;
    const createdAt = new Date(candidate['createdAt']);
    if (!Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== candidate['createdAt']) return null;
    return { createdAt, id: candidate['id'].toLowerCase() };
  } catch {
    return null;
  }
}

function toPublicLink(row: DynamicLinkRow, redirectOrigin: string): DynamicLinkWithUrl {
  return {
    ...toLink(row),
    shortUrl: redirectOrigin + '/r/' + row.code,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

const selectColumns =
  'id::text AS "id", code, destination_url AS "destinationUrl", label, status, ' +
  'expires_at AS "expiresAt", created_at AS "createdAt", updated_at AS "updatedAt"';

export async function createTenantDynamicLink(
  database: ApiDatabase,
  tenantId: string,
  destinationUrl: string,
  label: string | null,
  expiresAt: Date | null,
  redirectOrigin: string,
): Promise<DynamicLinkWithUrl> {
  const id = randomUUID();

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = randomBytes(16).toString('base64url');
    try {
      const rows = await database.unsafe(
        'INSERT INTO moduqr.dynamic_links (id, tenant_id, code, destination_url, label, expires_at) ' +
        "SELECT $1::uuid, tenants.id, $3, $4, $5, $6 FROM moduqr.tenants " +
        "WHERE tenants.id = $2::uuid AND tenants.status = 'active' " +
        'RETURNING ' + selectColumns,
        [id, tenantId, code, destinationUrl, label, expiresAt],
      ) as DynamicLinkRow[];

      const row = rows[0];
      if (!row) throw new Error('Tenant is unavailable');
      return toPublicLink(row, redirectOrigin);
    } catch (error) {
      if (!isUniqueViolation(error) || attempt === 2) throw error;
    }
  }

  throw new Error('A unique dynamic link code could not be generated');
}

export async function listTenantDynamicLinks(
  database: ApiDatabase,
  tenantId: string,
  limit: number,
  cursor: DynamicLinkCursor | null,
  redirectOrigin: string,
): Promise<{ items: DynamicLinkWithUrl[]; nextCursor: string | null }> {
  if (cursor) {
    const rows = await database.unsafe(
      'SELECT ' + selectColumns + ' FROM moduqr.dynamic_links ' +
      'WHERE tenant_id = $1::uuid AND (created_at, id) < ($2::timestamptz, $3::uuid) ' +
      'ORDER BY created_at DESC, id DESC LIMIT $4',
      [tenantId, cursor.createdAt, cursor.id, limit + 1],
    ) as DynamicLinkRow[];
    return buildPage(rows, limit, redirectOrigin);
  }

  const rows = await database.unsafe(
    'SELECT ' + selectColumns + ' FROM moduqr.dynamic_links ' +
    'WHERE tenant_id = $1::uuid ORDER BY created_at DESC, id DESC LIMIT $2',
    [tenantId, limit + 1],
  ) as DynamicLinkRow[];
  return buildPage(rows, limit, redirectOrigin);
}

function buildPage(
  rows: DynamicLinkRow[],
  limit: number,
  redirectOrigin: string,
): { items: DynamicLinkWithUrl[]; nextCursor: string | null } {
  const hasNext = rows.length > limit;
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => toPublicLink(row, redirectOrigin)),
    nextCursor: hasNext && last
      ? encodeDynamicLinkCursor({ createdAt: last.createdAt, id: last.id })
      : null,
  };
}

export async function getTenantDynamicLink(
  database: ApiDatabase,
  tenantId: string,
  linkId: string,
  redirectOrigin: string,
): Promise<DynamicLinkWithUrl | null> {
  const rows = await database.unsafe(
    'SELECT ' + selectColumns + ' FROM moduqr.dynamic_links ' +
    'WHERE id = $1::uuid AND tenant_id = $2::uuid LIMIT 1',
    [linkId, tenantId],
  ) as DynamicLinkRow[];
  const row = rows[0];
  return row ? toPublicLink(row, redirectOrigin) : null;
}

export interface DynamicLinkPatch {
  readonly destinationUrl?: string;
  readonly label?: string | null;
  readonly expiresAt?: Date | null;
  readonly status?: 'active' | 'disabled';
}

export async function updateTenantDynamicLink(
  database: ApiDatabase,
  tenantId: string,
  linkId: string,
  patch: DynamicLinkPatch,
  redirectOrigin: string,
): Promise<DynamicLinkWithUrl | null> {
  const hasLabel = Object.prototype.hasOwnProperty.call(patch, 'label');
  const hasExpiry = Object.prototype.hasOwnProperty.call(patch, 'expiresAt');
  const rows = await database.unsafe(
    'UPDATE moduqr.dynamic_links SET ' +
    'destination_url = COALESCE($3, destination_url), ' +
    'label = CASE WHEN $4::boolean THEN $5::varchar(120) ELSE label END, ' +
    'expires_at = CASE WHEN $6::boolean THEN $7::timestamptz ELSE expires_at END, ' +
    'status = COALESCE($8, status), updated_at = now() ' +
    'WHERE id = $1::uuid AND tenant_id = $2::uuid ' +
    'RETURNING ' + selectColumns,
    [
      linkId,
      tenantId,
      patch.destinationUrl ?? null,
      hasLabel,
      patch.label ?? null,
      hasExpiry,
      patch.expiresAt ?? null,
      patch.status ?? null,
    ],
  ) as DynamicLinkRow[];
  const row = rows[0];
  return row ? toPublicLink(row, redirectOrigin) : null;
}

export async function disableTenantDynamicLink(
  database: ApiDatabase,
  tenantId: string,
  linkId: string,
  redirectOrigin: string,
): Promise<DynamicLinkWithUrl | null> {
  return updateTenantDynamicLink(database, tenantId, linkId, { status: 'disabled' }, redirectOrigin);
}

export interface ActiveDynamicLinkDestination {
  readonly linkId: string;
  readonly tenantId: string;
  readonly destinationUrl: string;
}

export async function findActiveDynamicLinkDestination(
  database: ApiDatabase,
  code: string,
): Promise<ActiveDynamicLinkDestination | null> {
  const rows = await database.unsafe(
    "SELECT dynamic_links.id::text AS \"linkId\", dynamic_links.tenant_id::text AS \"tenantId\", dynamic_links.destination_url AS \"destinationUrl\" " +
    "FROM moduqr.dynamic_links " +
    "INNER JOIN moduqr.tenants ON tenants.id = dynamic_links.tenant_id AND tenants.status = 'active' " +
    "WHERE dynamic_links.code = $1 AND dynamic_links.status = 'active' " +
    'AND (dynamic_links.expires_at IS NULL OR dynamic_links.expires_at > now()) LIMIT 1',
    [code],
  ) as ActiveDynamicLinkDestination[];
  return rows[0] ?? null;
}

export async function incrementDailyRedirectRequest(
  database: ApiDatabase,
  tenantId: string,
  linkId: string,
  now = new Date(),
): Promise<void> {
  const day = now.toISOString().slice(0, 10);
  await database.unsafe(
    'INSERT INTO moduqr.link_clicks_daily (tenant_id, link_id, day, click_count) ' +
    'VALUES ($1::uuid, $2::uuid, $3::date, 1) ' +
    'ON CONFLICT (tenant_id, link_id, day) DO UPDATE ' +
    'SET click_count = moduqr.link_clicks_daily.click_count + 1, updated_at = now()',
    [tenantId, linkId, day],
  );
}

export interface DailyRedirectRequestCount {
  readonly day: string;
  readonly requestCount: string;
}

export interface DynamicLinkAnalytics {
  readonly linkId: string;
  readonly days: number;
  readonly totalRequests: string;
  readonly daily: readonly DailyRedirectRequestCount[];
}

export async function getTenantDynamicLinkAnalytics(
  database: ApiDatabase,
  tenantId: string,
  linkId: string,
  days: number,
  now = new Date(),
): Promise<DynamicLinkAnalytics | null> {
  if (!Number.isInteger(days) || days < 1 || days > 90) {
    throw new Error('Analytics range must be between 1 and 90 days');
  }

  const owned = await database.unsafe(
    'SELECT id FROM moduqr.dynamic_links WHERE id = $1::uuid AND tenant_id = $2::uuid LIMIT 1',
    [linkId, tenantId],
  );
  if (owned.length === 0) return null;

  const endDay = now.toISOString().slice(0, 10);
  const rows = await database.unsafe(
    "SELECT to_char(calendar.day::date, 'YYYY-MM-DD') AS day, " +
    'COALESCE(clicks.click_count, 0)::text AS "requestCount" ' +
    'FROM generate_series($3::date - ($4::integer - 1), $3::date, interval \'1 day\') AS calendar(day) ' +
    'LEFT JOIN moduqr.link_clicks_daily AS clicks ' +
    'ON clicks.tenant_id = $1::uuid AND clicks.link_id = $2::uuid AND clicks.day = calendar.day::date ' +
    'ORDER BY calendar.day ASC',
    [tenantId, linkId, endDay, days],
  ) as DailyRedirectRequestCount[];

  const totalRequests = rows.reduce((total, row) => total + BigInt(row.requestCount), 0n).toString();
  return { linkId, days, totalRequests, daily: rows };
}
