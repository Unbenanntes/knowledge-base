// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { connect, type Database } from './database.ts';
import { APP_ROLE, migrate } from './migrate.ts';

/** The password of the services' role on the test server, which listens on this computer only. */
export const TEST_APP_PASSWORD = 'test';

export interface TestDatabase extends AsyncDisposable {
  /** Connected as the services are. */
  readonly db: Database;
  readonly url: string;
  /** Connected as the owner, who may change tables. */
  readonly ownerUrl: string;
  asOwner(statement: string): Promise<void>;
}

async function run(server: string, statement: string): Promise<void> {
  const client = new pg.Client({ connectionString: server });
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

/** A new database with all tables on the server that tests/postgres.ts starts. */
export async function testDatabase(): Promise<TestDatabase> {
  const server = process.env.TEST_DATABASE_URL;
  if (!server) throw new Error('TEST_DATABASE_URL is not set; run the tests with `pnpm test`');
  const name = `test_${randomBytes(8).toString('hex')}`;
  const ownerUrl = new URL(server);
  ownerUrl.pathname = name;
  const url = new URL(ownerUrl);
  url.username = APP_ROLE;
  url.password = TEST_APP_PASSWORD;
  await run(server, `create database ${name}`);
  const drop = () => run(server, `drop database if exists ${name} with (force)`);
  try {
    await migrate(ownerUrl.href);
  } catch (error) {
    await drop();
    throw error;
  }
  // `drop ... with (force)` ends the connections, which the pool reports.
  const db = connect(url.href, () => undefined);
  return {
    db,
    url: url.href,
    ownerUrl: ownerUrl.href,
    asOwner: (statement) => run(ownerUrl.href, statement),
    async [Symbol.asyncDispose]() {
      await db.destroy();
      await drop();
    },
  };
}
