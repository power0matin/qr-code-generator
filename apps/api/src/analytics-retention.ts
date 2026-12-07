import type { ApiDatabase } from './database-client.js';

const batchSize = 5_000;
const maximumBatches = 100;

export async function pruneDailyLinkAnalytics(
  database: ApiDatabase,
  retentionDays = 90,
  now = new Date(),
): Promise<number> {
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3_650) {
    throw new Error('Analytics retention must be between 1 and 3650 days');
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error('Analytics retention date is invalid');
  }

  const cutoff = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() - retentionDays,
  )).toISOString().slice(0, 10);

  let deleted = 0;
  for (let batch = 0; batch < maximumBatches; batch += 1) {
    const rows = await database.unsafe(
      'WITH stale AS (' +
      'SELECT ctid FROM moduqr.link_clicks_daily WHERE day < $1::date LIMIT $2' +
      ') DELETE FROM moduqr.link_clicks_daily AS analytics ' +
      'USING stale WHERE analytics.ctid = stale.ctid RETURNING 1',
      [cutoff, batchSize],
    );
    deleted += rows.length;
    if (rows.length < batchSize) return deleted;
  }

  return deleted;
}
