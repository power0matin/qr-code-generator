import { createApiDatabase } from './database-client.js';
import { parseDatabaseUrl } from './config.js';
import { pruneDailyLinkAnalytics } from './analytics-retention.js';
import { writeLog } from './logger.js';
import type { ApiDatabase } from './database-client.js';

async function main(): Promise<void> {
  let database: ApiDatabase | undefined;
  try {
    const databaseUrl = process.env['DATABASE_URL'] ?? '';
    parseDatabaseUrl(databaseUrl);
    database = createApiDatabase(databaseUrl);
    const deleted = await pruneDailyLinkAnalytics(database);
    writeLog('info', 'analytics_retention_pruned', { count: deleted });
  } catch {
    writeLog('error', 'analytics_retention_failed');
    process.exitCode = 1;
  } finally {
    await database?.end({ timeout: 5 }).catch(() => {
      process.exitCode = 1;
    });
  }
}

void main();
