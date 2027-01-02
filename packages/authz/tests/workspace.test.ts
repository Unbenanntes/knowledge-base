// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { WorkspaceRole } from '@kb/db';
import { testDatabase } from '@kb/db/testing';
import { describe, expect, it } from 'vitest';
import { findActor, mayAssign, mayDo, mayManage, WORKSPACE_ACTIONS } from '../src/index.ts';

const ROLES: WorkspaceRole[] = ['ws_owner', 'ws_admin', 'ws_member'];

it('allows each role exactly what PRD 3.1 says', () => {
  const allowed = Object.fromEntries(
    ROLES.map((role) => [
      role,
      (Object.keys(WORKSPACE_ACTIONS) as (keyof typeof WORKSPACE_ACTIONS)[]).filter((action) =>
        mayDo(role, action),
      ),
    ]),
  );
  const member = ['people.read', 'spaces.list', 'spaces.create', 'trash.list'];
  const admin = [
    ...member,
    'members.read',
    'members.invite',
    'members.deactivate',
    'members.reset_password',
  ];
  expect(allowed).toEqual({
    ws_owner: [...admin, 'members.change_role', 'workspace.transfer', 'spaces.assign_admin'],
    ws_admin: admin,
    ws_member: member,
  });
});

it('lets nobody manage somebody of the same or a higher role', () => {
  const pairs = (test: (a: WorkspaceRole, b: WorkspaceRole) => boolean) =>
    ROLES.flatMap((a) => ROLES.filter((b) => test(a, b)).map((b) => `${a} > ${b}`));
  const expected = ['ws_owner > ws_admin', 'ws_owner > ws_member', 'ws_admin > ws_member'];
  expect(pairs(mayManage)).toEqual(expected);
  expect(pairs(mayAssign)).toEqual(expected);
});

describe('findActor', () => {
  it('finds only active members', async () => {
    await using database = await testDatabase();
    const { db } = database;
    const workspace = await db
      .insertInto('workspaces')
      .values({ name: 'Test' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const [member, stranger] = await db
      .insertInto('users')
      .values(['a', 'b'].map((name) => ({ name, email: `${name}@example.org` })))
      .returning('id')
      .execute();
    const userId = member?.id ?? '';
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: workspace.id, user_id: userId, role: 'ws_admin' })
      .execute();
    expect(await findActor(db, userId)).toEqual({
      userId,
      workspaceId: workspace.id,
      role: 'ws_admin',
    });
    expect(await findActor(db, stranger?.id ?? '')).toBeNull();
    await db.updateTable('users').set({ deactivated_at: new Date() }).execute();
    expect(await findActor(db, userId)).toBeNull();
  });

  it('fails instead of guessing when the database does not answer', async () => {
    await using database = await testDatabase();
    await database.asOwner('alter table workspace_members rename to gone');
    await expect(findActor(database.db, crypto.randomUUID())).rejects.toThrow();
  });
});
