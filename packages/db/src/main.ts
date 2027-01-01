// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Prepares the database before the services start. It may run any number of times.
import { createLog } from '@kb/service';
import { createAppRole, migrate } from './migrate.ts';

const log = createLog('migrate');
try {
  const { DATABASE_OWNER_URL, DATABASE_APP_PASSWORD } = process.env;
  if (!DATABASE_OWNER_URL || !DATABASE_APP_PASSWORD) {
    throw new Error('DATABASE_OWNER_URL and DATABASE_APP_PASSWORD must be set');
  }
  await createAppRole(DATABASE_OWNER_URL, DATABASE_APP_PASSWORD);
  log.info({ migrations: await migrate(DATABASE_OWNER_URL) }, 'database is up to date');
} catch (error) {
  log.fatal({ err: error }, 'could not prepare the database');
  process.exitCode = 1;
}
