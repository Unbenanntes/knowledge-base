// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { sql } from 'kysely';
import pg from 'pg';
import { expect, it } from 'vitest';
import { migrate } from '../src/index.ts';
import { testDatabase } from '../src/testing.ts';

it('creates the tables once', async () => {
  await using database = await testDatabase();
  expect(await migrate(database.ownerUrl)).toEqual([]);
  expect(await database.db.selectFrom('users').selectAll().execute()).toEqual([]);
});

it('lets the services change rows, but not tables or the record of migrations', async () => {
  await using database = await testDatabase();
  const { db } = database;
  for (const statement of [
    sql`drop table users`,
    sql`create table other (id int)`,
    sql`alter table users add column other int`,
    sql`delete from kysely_migration`,
    sql`create role other`,
    sql`copy users to program 'cat'`,
  ]) {
    await expect(statement.execute(db)).rejects.toThrow(/permission denied|must be owner/);
  }
});

it('allows one owner per workspace', async () => {
  await using database = await testDatabase();
  const { db } = database;
  const { id } = await db
    .insertInto('workspaces')
    .values({ name: 'Test' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const users = await db
    .insertInto('users')
    .values(['a', 'b'].map((name) => ({ name, email: `${name}@example.org` })))
    .returning('id')
    .execute();
  const own = (user_id: string) =>
    db.insertInto('workspace_members').values({ workspace_id: id, user_id, role: 'ws_owner' });
  await own(users[0]?.id ?? '').execute();
  await expect(own(users[1]?.id ?? '').execute()).rejects.toThrow('workspace_has_one_owner');
});

it('orders documents by bytes in every language', async () => {
  await using database = await testDatabase();
  const { rows } = await sql`
    select collation_name from information_schema.columns
    where table_name = 'documents' and column_name = 'position'`.execute(database.db);
  expect(rows).toEqual([{ collation_name: 'C' }]);
});

it('announces every deleted session, also when its user is deleted', async () => {
  await using database = await testDatabase();
  const { db } = database;
  const listener = new pg.Client({ connectionString: database.url });
  await listener.connect();
  try {
    const revoked: (string | undefined)[] = [];
    listener.on('notification', ({ payload }) => revoked.push(payload));
    await listener.query('listen session_revoked');
    const user = await db
      .insertInto('users')
      .values({ name: 'a', email: 'a@example.org' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const sessions = await db
      .insertInto('sessions')
      .values(['one', 'two'].map((token) => ({ token, user_id: user.id, expires_at: new Date() })))
      .returning('id')
      .execute();
    await db.deleteFrom('sessions').where('token', '=', 'one').execute();
    await db.deleteFrom('users').execute();
    await expect.poll(() => revoked).toEqual(sessions.map(({ id }) => id));
  } finally {
    await listener.end();
  }
});
