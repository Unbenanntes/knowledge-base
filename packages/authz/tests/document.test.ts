// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { randomUUID } from 'node:crypto';
import type { SpaceRole } from '@kb/db';
import { testDatabase } from '@kb/db/testing';
import { expect, it } from 'vitest';
import {
  findDocument,
  findDocumentAccess,
  findSpaceIds,
  mayWithDocument,
  SPACE_ACTIONS,
  type DocumentInSpace,
  type SpaceAction,
} from '../src/index.ts';

const ROLES: SpaceRole[] = ['admin', 'editor', 'commenter', 'viewer'];

it('leaves a document in the recycle bin to those who may restore it', () => {
  const allowed = (role: SpaceRole | null, fields: Partial<DocumentInSpace> = {}) => {
    const document: DocumentInSpace = {
      ...{ id: 'x', visibility: 'private', isArchived: false, workspaceRole: 'ws_owner' },
      ...{ role, isDeleted: true, ...fields },
    };
    return (Object.keys(SPACE_ACTIONS) as SpaceAction[]).filter((action) =>
      mayWithDocument(document, action),
    );
  };
  expect(allowed('admin')).toEqual(['documents.read', 'documents.delete', 'documents.purge']);
  expect(allowed('editor')).toEqual(['documents.read', 'documents.delete']);
  expect(allowed('commenter')).toEqual([]);
  expect(allowed('viewer')).toEqual([]);
  expect(allowed(null)).toEqual([]);
  expect(allowed('admin', { isArchived: true })).toEqual([]);
  expect(allowed('viewer', { isDeleted: false })).toEqual(['documents.read', 'documents.search']);
});

/** One document in a private space with somebody in each role, and a deleted one. */
async function setUp() {
  const database = await testDatabase();
  const { db } = database;
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'One' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const names = [...ROLES, 'stranger'];
  const users = await db
    .insertInto('users')
    .values(names.map((name) => ({ name, email: `${name}@example.org` })))
    .returning(['id', 'name'])
    .execute();
  const people = Object.fromEntries(users.map(({ id, name }) => [name, id])) as Record<
    SpaceRole | 'stranger',
    string
  >;
  await db
    .insertInto('workspace_members')
    .values(users.map(({ id }) => ({ workspace_id: workspace.id, user_id: id, role: 'ws_member' })))
    .execute();
  const space = await db
    .insertInto('spaces')
    .values({
      workspace_id: workspace.id,
      name: 'S',
      visibility: 'private',
      default_role: 'viewer',
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('space_members')
    .values(ROLES.map((role) => ({ space_id: space.id, user_id: people[role], role })))
    .execute();
  const [document, deleted] = [randomUUID(), randomUUID()];
  await db
    .insertInto('documents')
    .values(
      [document, deleted].map((id) => ({
        ...{ id, space_id: space.id, position: id, title: '', created_by: people.admin },
        ...(id === deleted && { deleted_at: new Date(), deleted_with: id }),
      })),
    )
    .execute();
  const accessOf = async (documentId: string) =>
    Object.fromEntries(
      await Promise.all(
        names.map(async (name) => {
          const userId = people[name as SpaceRole];
          return [name, (await findDocumentAccess(db, [{ userId, documentId }]))[0]] as const;
        }),
      ),
    );
  return {
    ...{ database, db, people, spaceId: space.id, document, deleted, accessOf },
    [Symbol.asyncDispose]: () => database[Symbol.asyncDispose](),
  };
}

it('opens a document for writing, for reading or not at all (FR-4.1)', async () => {
  await using test = await setUp();
  const { db, document, deleted, accessOf } = test;
  const none = { commenter: null, viewer: null, stranger: null };
  expect(await accessOf(document)).toEqual({
    ...{ admin: 'edit', editor: 'edit', commenter: 'read', viewer: 'read', stranger: null },
  });
  expect(await accessOf(deleted)).toEqual({ admin: 'read', editor: 'read', ...none });
  await db.updateTable('spaces').set({ archived_at: new Date() }).execute();
  expect(await accessOf(document)).toEqual({
    ...{ admin: 'read', editor: 'read', commenter: 'read', viewer: 'read', stranger: null },
  });
  expect(await accessOf(deleted)).toEqual({ admin: null, editor: null, ...none });
  await db.updateTable('users').set({ deactivated_at: new Date() }).execute();
  expect(await accessOf(document)).toEqual({ admin: null, editor: null, ...none });
});

it('answers many requests in their order', async () => {
  await using test = await setUp();
  const { db, people, document, deleted } = test;
  const ask = (...requests: [userId: string, documentId: string][]) =>
    findDocumentAccess(
      db,
      requests.map(([userId, documentId]) => ({ userId, documentId })),
    );
  expect(
    await ask(
      [people.viewer, document],
      [people.stranger, document],
      [people.editor, document],
      [people.editor, 'not an ID'],
      [people.editor, randomUUID()],
      [people.editor, deleted],
      [people.viewer, document],
    ),
  ).toEqual(['read', null, 'edit', null, null, 'read', 'read']);
  expect(await ask()).toEqual([]);
  expect(await ask([people.editor, ''], [people.editor, 'x'])).toEqual([null, null]);
  // The collaboration server would treat it as another document.
  expect(await ask([people.editor, document.toUpperCase()])).toEqual([null]);
});

it('finds documents and spaces only for people of the workspace', async () => {
  await using test = await setUp();
  const { db, people, spaceId, document, deleted } = test;
  expect(await findDocument(db, people.viewer, document)).toEqual({
    ...{ id: spaceId, visibility: 'private', isArchived: false, isDeleted: false },
    ...{ role: 'viewer', workspaceRole: 'ws_member' },
  });
  expect(await findDocument(db, people.stranger, deleted)).toMatchObject({
    ...{ role: null, isDeleted: true },
  });
  expect(await findDocument(db, people.viewer, randomUUID())).toBeNull();
  expect(await findDocument(db, people.viewer, 'not an ID')).toBeNull();
  expect(await findDocument(db, randomUUID(), document)).toBeNull();

  expect(await findSpaceIds(db, people.editor, 'documents.delete')).toEqual([spaceId]);
  expect(await findSpaceIds(db, people.viewer, 'documents.delete')).toEqual([]);
  expect(await findSpaceIds(db, people.viewer, 'documents.search')).toEqual([spaceId]);
  expect(await findSpaceIds(db, people.stranger, 'documents.search')).toEqual([]);
});

it('fails instead of guessing when the database does not answer', async () => {
  await using test = await setUp();
  const { database, db, people, document } = test;
  await database.asOwner('alter table space_members rename to gone');
  const userId = people.admin;
  await expect(findDocument(db, userId, document)).rejects.toThrow();
  await expect(findDocumentAccess(db, [{ userId, documentId: document }])).rejects.toThrow();
  await expect(findSpaceIds(db, userId, 'documents.read')).rejects.toThrow();
});
