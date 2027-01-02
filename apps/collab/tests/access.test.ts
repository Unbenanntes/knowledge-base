// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import type { SpaceRole } from '@kb/db';
import { expect, it, vi } from 'vitest';
import { insertion, type Client } from './client.ts';
import { testCollab } from './server.ts';

const LIMIT = 5000;

/** Two documents in a private space, with somebody who manages it and somebody who may edit. */
async function setUp() {
  const server = await testCollab();
  const { db } = server.database;
  const owner = await server.person('owner');
  const ada = await server.person('ada');
  const { workspace_id } = await db
    .selectFrom('workspace_members')
    .select('workspace_id')
    .where('user_id', '=', owner.id)
    .executeTakeFirstOrThrow();
  const { id: spaceId } = await db
    .insertInto('spaces')
    .values({ workspace_id, name: 'S', visibility: 'private', default_role: 'viewer' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const setRole = (user_id: string, role: SpaceRole) =>
    db
      .insertInto('space_members')
      .values({ space_id: spaceId, user_id, role })
      .onConflict((conflict) => conflict.columns(['space_id', 'user_id']).doUpdateSet({ role }))
      .execute();
  await setRole(owner.id, 'admin');
  await setRole(ada.id, 'editor');
  const documents = await db
    .insertInto('documents')
    .values(
      ['a0', 'a1'].map((position) => ({
        ...{ space_id: spaceId, position, title: '', created_by: owner.id },
      })),
    )
    .returning('id')
    .execute();
  const [one = '', two = ''] = documents.map(({ id }) => id);
  return {
    ...{ server, db, owner, ada, one, two, setRole },
    [Symbol.asyncDispose]: () => server[Symbol.asyncDispose](),
  };
}

const untilClosed = async (client: Client, count: number) => {
  const startedAt = performance.now();
  await vi.waitFor(
    () => {
      expect(client.closedDocuments).toHaveLength(count);
    },
    { timeout: 8000, interval: 10 },
  );
  expect(performance.now() - startedAt).toBeLessThan(LIMIT);
};

/** Opens a document again and waits for the answer. */
const reopen = async (client: Client, document: string) => {
  client.answers.delete(document);
  client.open(document);
  return vi.waitFor(() => {
    const answer = client.answers.get(document);
    if (!answer) throw new Error('no answer yet');
    return answer;
  });
};

it('opens documents as the role in the space allows (FR-4.1)', async () => {
  await using test = await setUp();
  const { server, owner, ada, one, setRole } = test;
  const answerFor = async (cookie: string, document = one) =>
    (await server.connect(cookie, document)).answers.get(document);
  expect(await answerFor(owner.cookie)).toBe('read-write');
  expect(await answerFor(ada.cookie)).toBe('read-write');
  await setRole(ada.id, 'commenter');
  expect(await answerFor(ada.cookie)).toBe('readonly');
  await setRole(ada.id, 'viewer');
  expect(await answerFor(ada.cookie)).toBe('readonly');
  const stranger = await server.person('bob');
  expect(await answerFor(stranger.cookie)).toBe('denied');
  for (const document of [randomUUID(), one.toUpperCase(), 'any', "' or true --"]) {
    expect(await answerFor(owner.cookie, document)).toBe('denied');
  }
});

it('closes the documents of somebody who may do less than before', async () => {
  await using test = await setUp();
  const { server, db, owner, ada, one, two, setRole } = test;
  const observer = await server.connect(owner.cookie, one, two);
  const client = await server.connect(ada.cookie, one, two);
  client.socket.send(insertion(one, 'before'));
  await vi.waitFor(() => {
    expect(observer.textOf(one)).toBe('before');
  });

  await setRole(ada.id, 'viewer');
  await untilClosed(client, 2);
  expect(client.closedDocuments.map(([, reason]) => reason)).toEqual([
    'access_changed',
    'access_changed',
  ]);
  // Neither before nor after opening it again does anything arrive from them.
  client.socket.send(insertion(one, 'after'));
  expect(await reopen(client, one)).toBe('readonly');
  client.socket.send(insertion(one, 'later'));
  await wait(300);
  expect(observer.textOf(one)).toBe('before');

  await db.deleteFrom('space_members').where('user_id', '=', ada.id).execute();
  await untilClosed(client, 3);
  expect(await reopen(client, one)).toBe('denied');
  // Only the documents were closed, and only theirs.
  expect(client.closed).toBeNull();
  expect(observer.closed).toBeNull();
  expect(observer.closedDocuments).toEqual([]);
});

it('closes a document that is deleted, and opens it again for those who may edit more', async () => {
  await using test = await setUp();
  const { server, db, owner, ada, one, two, setRole } = test;
  const admin = await server.connect(owner.cookie, one, two);
  await setRole(ada.id, 'viewer');
  const viewer = await server.connect(ada.cookie, one, two);
  await db
    .updateTable('documents')
    .set({ deleted_at: new Date(), deleted_with: one })
    .where('id', '=', one)
    .execute();
  await Promise.all([untilClosed(admin, 1), untilClosed(viewer, 1)]);
  expect(admin.closedDocuments[0]?.[0]).toBe(one);
  expect(await reopen(admin, one)).toBe('readonly');
  expect(await reopen(viewer, one)).toBe('denied');

  await setRole(ada.id, 'editor');
  await untilClosed(viewer, 2);
  expect(viewer.closedDocuments[1]?.[0]).toBe(two);
  expect(await reopen(viewer, two)).toBe('read-write');
});

it('cuts off everybody when the access cannot be read any more', async () => {
  await using test = await setUp();
  const { server, owner, one } = test;
  const client = await server.connect(owner.cookie, one);
  await server.database.asOwner('alter table documents rename to gone');
  const startedAt = performance.now();
  await vi.waitFor(
    () => {
      expect(client.closed?.code).toBe(1013);
    },
    { timeout: 8000, interval: 10 },
  );
  expect(performance.now() - startedAt).toBeLessThan(LIMIT);
  // They can come back, but open nothing.
  await expect
    .poll(() => server.dial({ cookie: owner.cookie }).status, { timeout: 5000 })
    .toBe(101);
  const again = await server.connect(owner.cookie, one);
  expect(again.answers.get(one)).toBe('denied');
});

it('cuts off everybody when the access is checked for too long', async () => {
  let isStuck = false;
  await using server = await testCollab((requests) =>
    isStuck ? new Promise(() => undefined) : Promise.resolve(requests.map(() => 'edit')),
  );
  const { cookie } = await server.person('owner');
  const client = await server.connect(cookie, 'one');
  isStuck = true;
  const startedAt = performance.now();
  await vi.waitFor(
    () => {
      expect(client.closed?.code).toBe(1013);
    },
    { timeout: 8000, interval: 10 },
  );
  expect(performance.now() - startedAt).toBeLessThan(LIMIT);
  isStuck = false;
  await expect.poll(() => server.dial({ cookie }).status, { timeout: 5000 }).toBe(101);
});
