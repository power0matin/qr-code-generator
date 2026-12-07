import { createApiDatabase } from './database-client.js';
import { parseDatabaseUrl } from './config.js';
import { pruneDailyLinkAnalytics } from './analytics-retention.js';
import { writeLog } from './logger.js';

async function main(): Promise<void> {
  const databaseUrl = process.env['DATABASE_URL'] ?? '';
  const databaseEnvironment = parseDatabaseUrl(databaseUrl);
  const database = createApiDatabase(databaseUrl);
  try {
    const deleted = await pruneDailyLinkAnalytics(database);
    writeLog('info', 'analytics_retention_pruned', { count: deleted });
  } catch {
    writeLog('error', 'analytics_retention_failed', { reason: 'database_migration_error' });
    process.exitCode = 1;
  } finally {
    await database.end({ timeout: 5 }).catch(() => {
      process.exitCode = 1;
    });
  }
}

void main();
