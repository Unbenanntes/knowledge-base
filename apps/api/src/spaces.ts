// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import {
  findSpaceAccess,
  gainsByLeaving,
  mayInSpace,
  spacesFor,
  type Actor,
  type SpaceAccess,
  type SpaceAction,
} from '@kb/authz';
import type { Database, DefaultSpaceRole, SpaceRole, SpaceVisibility } from '@kb/db';
import { sql } from 'kysely';

export interface SpaceSettings {
  name: string;
  icon: string | null;
  description: string | null;
  visibility: SpaceVisibility;
  defaultRole: DefaultSpaceRole;
}

export interface Space extends SpaceSettings {
  id: string;
  role: SpaceRole;
  isMember: boolean;
  isPinned: boolean;
  isArchived: boolean;
}

export interface SpaceMember {
  id: string;
  name: string;
  email: string;
  /** Null: joined without one, and has the default role. */
  role: SpaceRole | null;
  deactivatedAt: Date | null;
}

export interface SpaceChange {
  status:
    | 'done'
    /** Nobody would be left to manage the space. */
    | 'last_admin'
    | 'not_found'
    | 'forbidden'
    | 'deactivated'
    /** The space has somebody who manages it. */
    | 'has_admin';
}

const toColumns = ({ defaultRole, ...rest }: Partial<SpaceSettings>) => ({
  ...rest,
  ...(defaultRole && { default_role: defaultRole }),
});

/**
 * Each change checks the permission itself, while the space is locked: the one of the request can
 * be out of date by then.
 */
export function createSpaces(db: Database) {
  const change = (
    { userId }: Actor,
    spaceId: string,
    action: SpaceAction,
    make: (
      transaction: Database,
      access: SpaceAccess,
    ) => Promise<Exclude<SpaceChange['status'], 'done'> | null>,
  ): Promise<SpaceChange> =>
    db.transaction().execute(async (transaction) => {
      await lock(transaction, spaceId);
      const access = await findSpaceAccess(transaction, userId, spaceId);
      if (!access) return { status: 'not_found' };
      if (!mayInSpace(access, action)) return { status: 'forbidden' };
      return { status: (await make(transaction, access)) ?? 'done' };
    });

  const lock = (transaction: Database, spaceId: string) =>
    transaction.selectFrom('spaces').select('id').where('id', '=', spaceId).forUpdate().execute();

  const activeAdmins = (connection: Database) =>
    connection
      .selectFrom('space_members')
      .innerJoin('users', 'users.id', 'space_members.user_id')
      .select('space_members.space_id')
      .where('space_members.role', '=', 'admin')
      .where('users.deactivated_at', 'is', null);

  const hasOtherAdmin = async (transaction: Database, spaceId: string, userId: string) =>
    Boolean(
      await activeAdmins(transaction)
        .where('space_members.space_id', '=', spaceId)
        .where('space_members.user_id', '!=', userId)
        .executeTakeFirst(),
    );

  /** Somebody of the same workspace who can use their account. */
  const findPerson = async (
    transaction: Database,
    spaceId: string,
    userId: string,
  ): Promise<'not_found' | 'deactivated' | null> => {
    const person = await transaction
      .selectFrom('workspace_members')
      .innerJoin('spaces', 'spaces.workspace_id', 'workspace_members.workspace_id')
      .innerJoin('users', 'users.id', 'workspace_members.user_id')
      .select('users.deactivated_at')
      .where('spaces.id', '=', spaceId)
      .where('users.id', '=', userId)
      .executeTakeFirst();
    if (!person) return 'not_found';
    return person.deactivated_at ? 'deactivated' : null;
  };

  const setMember = (
    transaction: Database,
    spaceId: string,
    userId: string,
    role: SpaceRole | null,
  ) =>
    transaction
      .insertInto('space_members')
      .values({ space_id: spaceId, user_id: userId, role })
      .onConflict((conflict) => conflict.columns(['space_id', 'user_id']).doUpdateSet({ role }))
      .execute();

  const deleteMember = (transaction: Database, spaceId: string, userId: string) =>
    transaction
      .deleteFrom('space_members')
      .where('space_id', '=', spaceId)
      .where('user_id', '=', userId)
      .returning('role')
      .executeTakeFirst();

  const membersOf = (connection: Database) =>
    connection
      .selectFrom('space_members')
      .innerJoin('users', 'users.id', 'space_members.user_id')
      .select([
        'users.id',
        'users.name',
        'users.email',
        'space_members.role',
        'users.deactivated_at as deactivatedAt',
      ])
      .orderBy('users.name')
      .orderBy('users.id');

  const visibleTo = (userId: string) =>
    spacesFor(db, userId)
      .select([
        'space.name',
        'space.icon',
        'space.description',
        'space.default_role as defaultRole',
        'space.isMember',
      ])
      .select((expression) =>
        expression
          .exists(
            expression
              .selectFrom('space_pins')
              .select('space_id')
              .whereRef('space_id', '=', 'space.id')
              .where('user_id', '=', userId),
          )
          .$castTo<boolean>()
          .as('isPinned'),
      )
      .where('space.role', 'is not', null)
      .$narrowType<{ role: SpaceRole }>();

  const toSpace = ({ workspaceRole, ...space }: Space & { workspaceRole: unknown }): Space => space;

  return {
    /** Every space that somebody may read, the pinned ones first. */
    async list({ userId }: Actor): Promise<Space[]> {
      const rows = await visibleTo(userId)
        .orderBy('isPinned', 'desc')
        .orderBy('space.name')
        .orderBy('space.id')
        .execute();
      return rows.map(toSpace);
    },

    async get({ userId }: Actor, spaceId: string): Promise<Space | null> {
      const row = await visibleTo(userId).where('space.id', '=', spaceId).executeTakeFirst();
      return row ? toSpace(row) : null;
    },

    /** Whoever creates a space manages it. */
    create: ({ userId, workspaceId }: Actor, settings: SpaceSettings): Promise<string> =>
      db.transaction().execute(async (transaction) => {
        const { id } = await transaction
          .insertInto('spaces')
          .values({
            workspace_id: workspaceId,
            name: settings.name,
            icon: settings.icon,
            description: settings.description,
            visibility: settings.visibility,
            default_role: settings.defaultRole,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await setMember(transaction, id, userId, 'admin');
        return id;
      }),

    update: (actor: Actor, spaceId: string, settings: Partial<SpaceSettings>) =>
      change(actor, spaceId, 'space.manage', async (transaction) => {
        const columns = toColumns(settings);
        if (Object.keys(columns).length > 0) {
          await transaction.updateTable('spaces').set(columns).where('id', '=', spaceId).execute();
        }
        return null;
      }),

    setArchived: (actor: Actor, spaceId: string, isArchived: boolean) =>
      change(actor, spaceId, 'space.archive', async (transaction) => {
        await transaction
          .updateTable('spaces')
          .set({ archived_at: isArchived ? sql<Date>`coalesce(archived_at, now())` : null })
          .where('id', '=', spaceId)
          .execute();
        return null;
      }),

    async setPinned({ userId }: Actor, spaceId: string, isPinned: boolean): Promise<void> {
      if (isPinned) {
        await db
          .insertInto('space_pins')
          .values({ space_id: spaceId, user_id: userId })
          .onConflict((conflict) => conflict.doNothing())
          .execute();
      } else {
        await db
          .deleteFrom('space_pins')
          .where('space_id', '=', spaceId)
          .where('user_id', '=', userId)
          .execute();
      }
    },

    /** Somebody who joins a public space stays in it when it becomes private. */
    join: (actor: Actor, spaceId: string) =>
      change(actor, spaceId, 'documents.read', async (transaction) => {
        await transaction
          .insertInto('space_members')
          .values({ space_id: spaceId, user_id: actor.userId, role: null })
          .onConflict((conflict) => conflict.doNothing())
          .execute();
        return null;
      }),

    leave: (actor: Actor, spaceId: string) =>
      change(actor, spaceId, 'documents.read', async (transaction, { role, visibility }) => {
        const { default_role } = await transaction
          .selectFrom('spaces')
          .select('default_role')
          .where('id', '=', spaceId)
          .executeTakeFirstOrThrow();
        if (visibility === 'public' && gainsByLeaving(role, default_role)) return 'forbidden';
        if (role === 'admin' && !(await hasOtherAdmin(transaction, spaceId, actor.userId))) {
          return 'last_admin';
        }
        const row = await deleteMember(transaction, spaceId, actor.userId);
        return row ? null : 'not_found';
      }),

    members: (spaceId: string): Promise<SpaceMember[]> =>
      membersOf(db).where('space_members.space_id', '=', spaceId).execute(),

    /** Adds somebody, or changes their role. */
    setMember: (actor: Actor, spaceId: string, userId: string, role: SpaceRole) =>
      change(actor, spaceId, 'space.manage', async (transaction) => {
        const problem = await findPerson(transaction, spaceId, userId);
        if (problem) return problem;
        if (role !== 'admin' && !(await hasOtherAdmin(transaction, spaceId, userId))) {
          return 'last_admin';
        }
        await setMember(transaction, spaceId, userId, role);
        return null;
      }),

    removeMember: (actor: Actor, spaceId: string, userId: string) =>
      change(actor, spaceId, 'space.manage', async (transaction) => {
        if (!(await hasOtherAdmin(transaction, spaceId, userId))) return 'last_admin';
        const row = await deleteMember(transaction, spaceId, userId);
        return row ? null : 'not_found';
      }),

    /** PRD 3.2: spaces whose administrators are all gone. Only names and members. */
    async listOrphaned({ workspaceId }: Actor) {
      const spaces = await db
        .selectFrom('spaces')
        .select(['id', 'name', 'visibility'])
        .where('workspace_id', '=', workspaceId)
        .where('id', 'not in', activeAdmins(db))
        .orderBy('name')
        .orderBy('id')
        .execute();
      if (spaces.length === 0) return [];
      const members = await membersOf(db)
        .select('space_members.space_id')
        .where(
          'space_members.space_id',
          'in',
          spaces.map(({ id }) => id),
        )
        .execute();
      return spaces.map((space) => ({
        ...space,
        members: members
          .filter(({ space_id }) => space_id === space.id)
          .map(({ space_id, ...member }): SpaceMember => member),
      }));
    },

    /** PRD 3.2: the owner of the workspace appoints somebody for a space like that. */
    assignAdmin: ({ workspaceId }: Actor, spaceId: string, userId: string): Promise<SpaceChange> =>
      db.transaction().execute(async (transaction) => {
        await lock(transaction, spaceId);
        const space = await transaction
          .selectFrom('spaces')
          .select('id')
          .where('id', '=', spaceId)
          .where('workspace_id', '=', workspaceId)
          .executeTakeFirst();
        if (!space) return { status: 'not_found' };
        const admin = await activeAdmins(transaction)
          .where('space_members.space_id', '=', spaceId)
          .executeTakeFirst();
        if (admin) return { status: 'has_admin' };
        const problem = await findPerson(transaction, spaceId, userId);
        if (problem) return { status: problem };
        await setMember(transaction, spaceId, userId, 'admin');
        return { status: 'done' };
      }),

    /** Everybody who can be added to a space. */
    people: ({ workspaceId }: Actor) =>
      db
        .selectFrom('workspace_members')
        .innerJoin('users', 'users.id', 'workspace_members.user_id')
        .select(['users.id', 'users.name', 'users.email'])
        .where('workspace_members.workspace_id', '=', workspaceId)
        .where('users.deactivated_at', 'is', null)
        .orderBy('users.name')
        .orderBy('users.id')
        .execute(),
  };
}

export type Spaces = ReturnType<typeof createSpaces>;
