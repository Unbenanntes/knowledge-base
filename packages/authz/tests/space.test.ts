// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { SpaceRole } from '@kb/db';
import { testDatabase } from '@kb/db/testing';
import { describe, expect, it } from 'vitest';
import {
  findSpaceAccess,
  gainsByLeaving,
  mayInSpace,
  spacesFor,
  type SpaceAccess,
  type SpaceAction,
} from '../src/index.ts';

const ROLES: SpaceRole[] = ['admin', 'editor', 'commenter', 'viewer'];
const access: SpaceAccess = {
  id: 'x',
  visibility: 'private',
  isArchived: false,
  role: null,
  workspaceRole: 'ws_member',
};

/** The table of PRD 3.2, cell by cell, in the order of ROLES. The last row is not in it. */
const MATRIX: [SpaceAction, string][] = [
  ['documents.read', 'yes yes yes yes'],
  ['documents.search', 'yes yes yes yes'],
  ['documents.edit', 'yes yes no no'],
  ['documents.move', 'yes yes no no'],
  ['documents.delete', 'yes yes no no'],
  ['documents.purge', 'yes no no no'],
  ['versions.use', 'yes yes no no'],
  ['versions.restore', 'yes no no no'],
  ['comments.write', 'yes yes yes no'],
  ['space.manage', 'yes no no no'],
  ['space.archive', 'yes no no no'],
];

describe.each(MATRIX)('%s', (action, row) => {
  it.each(ROLES.map((role, index) => [role, row.split(' ')[index]] as const))(
    'for %s: %s',
    (role, answer) => {
      expect(mayInSpace({ ...access, role }, action)).toBe(answer === 'yes');
    },
  );

  it('is not for people without a role, whatever they are in the workspace', () => {
    for (const workspaceRole of ['ws_owner', 'ws_admin', 'ws_member'] as const) {
      expect(mayInSpace({ ...access, workspaceRole }, action)).toBe(false);
    }
  });
});

it('leaves an archived space readable and manageable only', () => {
  const allowed = (role: SpaceRole) =>
    MATRIX.map(([action]) => action).filter((action) =>
      mayInSpace({ ...access, role, isArchived: true }, action),
    );
  expect(allowed('admin')).toEqual([
    'documents.read',
    'documents.search',
    'space.manage',
    'space.archive',
  ]);
  expect(allowed('editor')).toEqual(['documents.read', 'documents.search']);
});

it('lets administrators of the workspace archive public spaces (PRD 3.1)', () => {
  const may = (fields: Partial<SpaceAccess>) =>
    mayInSpace({ ...access, role: 'viewer', ...fields }, 'space.archive');
  expect(may({ visibility: 'public', workspaceRole: 'ws_admin' })).toBe(true);
  expect(may({ visibility: 'public', workspaceRole: 'ws_owner' })).toBe(true);
  expect(may({ visibility: 'public', workspaceRole: 'ws_member' })).toBe(false);
  expect(may({ visibility: 'private', workspaceRole: 'ws_owner' })).toBe(false);
});

it('knows when somebody would gain rights by leaving', () => {
  expect(gainsByLeaving('viewer', 'editor')).toBe(true);
  expect(gainsByLeaving('commenter', 'editor')).toBe(true);
  expect(gainsByLeaving('editor', 'editor')).toBe(false);
  expect(gainsByLeaving('commenter', 'viewer')).toBe(false);
  expect(gainsByLeaving(null, 'editor')).toBe(false);
});

describe('findSpaceAccess', () => {
  const setUp = async () => {
    const database = await testDatabase();
    const { db } = database;
    const workspaces = await db
      .insertInto('workspaces')
      .values([{ name: 'One' }, { name: 'Two' }])
      .returning('id')
      .execute();
    const [one = '', two = ''] = workspaces.map(({ id }) => id);
    const people = await db
      .insertInto('users')
      .values(['a', 'b'].map((name) => ({ name, email: `${name}@example.org` })))
      .returning('id')
      .execute();
    const [userId = '', stranger = ''] = people.map(({ id }) => id);
    await db
      .insertInto('workspace_members')
      .values([
        { workspace_id: one, user_id: userId, role: 'ws_member' },
        { workspace_id: two, user_id: stranger, role: 'ws_owner' },
      ])
      .execute();
    const createSpace = async (
      visibility: 'private' | 'public',
      default_role: 'editor' | 'viewer' = 'viewer',
      role?: SpaceRole | null,
    ) => {
      const { id } = await db
        .insertInto('spaces')
        .values({ workspace_id: one, name: 'S', visibility, default_role })
        .returning('id')
        .executeTakeFirstOrThrow();
      if (role !== undefined) {
        await db
          .insertInto('space_members')
          .values({ space_id: id, user_id: userId, role })
          .execute();
      }
      return id;
    };
    const roleIn = async (id: string, who = userId) => (await findSpaceAccess(db, who, id))?.role;
    return {
      ...{ database, db, userId, stranger, createSpace, roleIn },
      [Symbol.asyncDispose]: () => database[Symbol.asyncDispose](),
    };
  };

  it('uses the role of a member, and otherwise the default of a public space', async () => {
    await using test = await setUp();
    const { createSpace, roleIn } = test;
    expect(await roleIn(await createSpace('private'))).toBeNull();
    expect(await roleIn(await createSpace('private', 'viewer', 'editor'))).toBe('editor');
    expect(await roleIn(await createSpace('private', 'editor', null))).toBe('editor');
    expect(await roleIn(await createSpace('public', 'viewer'))).toBe('viewer');
    expect(await roleIn(await createSpace('public', 'editor'))).toBe('editor');
    // Somebody can also be given less than everybody else has.
    expect(await roleIn(await createSpace('public', 'editor', 'viewer'))).toBe('viewer');
    expect(await roleIn(await createSpace('public', 'viewer', 'admin'))).toBe('admin');
  });

  it('finds nothing for people of other workspaces and deactivated accounts', async () => {
    await using test = await setUp();
    const { db, userId, stranger, createSpace, roleIn } = test;
    const id = await createSpace('public', 'editor', 'admin');
    expect(await roleIn(id, stranger)).toBeUndefined();
    expect(await roleIn(crypto.randomUUID())).toBeUndefined();
    expect(await spacesFor(db, userId).execute()).toHaveLength(1);
    await db.updateTable('users').set({ deactivated_at: new Date() }).execute();
    expect(await roleIn(id)).toBeUndefined();
    expect(await spacesFor(db, userId).execute()).toEqual([]);
  });

  it('fails instead of guessing when the database does not answer', async () => {
    await using test = await setUp();
    const { database, db, userId } = test;
    await database.asOwner('alter table space_members rename to gone');
    await expect(findSpaceAccess(db, userId, crypto.randomUUID())).rejects.toThrow();
  });
});
