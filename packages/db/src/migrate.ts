// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { Kysely, PostgresDialect, sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import pg from 'pg';
import { migrations } from './migrations/index.ts';

/** The role the services use. It can read and write rows, but not change tables. */
export const APP_ROLE = 'kb_app';

/** Creates the role of the services, or gives it a new password. `url` belongs to the owner. */
export async function createAppRole(url: string, password: string): Promise<void> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    const { rowCount } = await client.query('select from pg_roles where rolname = $1', [APP_ROLE]);
    const verb = rowCount ? 'alter' : 'create';
    await client.query(
      `${verb} role ${APP_ROLE} login nosuperuser nocreatedb nocreaterole password ${client.escapeLiteral(password)}`,
    );
  } finally {
    await client.end();
  }
}

/** Brings the tables up to date and returns the names of the migrations that ran. */
export async function migrate(url: string): Promise<string[]> {
  const pool = new pg.Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 5000 });
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
  try {
    const migrator = new Migrator({
      db,
      provider: { getMigrations: () => Promise.resolve(migrations) },
    });
    const { error, results = [] } = await migrator.migrateToLatest();
    if (error) {
      const failed = results.find(({ status }) => status === 'Error')?.migrationName;
      throw new Error(`migration ${failed ?? ''} failed`, { cause: error });
    }
    const role = sql.id(APP_ROLE);
    await db.transaction().execute(async (transaction) => {
      await sql`grant select, insert, update, delete on all tables in schema public to ${role}`.execute(
        transaction,
      );
      await sql`revoke all on kysely_migration, kysely_migration_lock from ${role}`.execute(
        transaction,
      );
    });
    return results.map(({ migrationName }) => migrationName);
  } finally {
    await db.destroy();
  }
}
