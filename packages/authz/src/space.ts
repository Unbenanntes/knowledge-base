// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Database, SpaceRole, SpaceVisibility, WorkspaceRole } from '@kb/db';
import { sql } from 'kysely';
import { isAtLeast } from './workspace.ts';

/** PRD 3.2: the lowest role that may do it. */
export const SPACE_ACTIONS = {
  'documents.read': 'viewer',
  'documents.search': 'viewer',
  'documents.edit': 'editor',
  'documents.move': 'editor',
  'documents.delete': 'editor',
  'documents.purge': 'admin',
  'versions.use': 'editor',
  'versions.restore': 'admin',
  'comments.write': 'commenter',
  'space.manage': 'admin',
  'space.archive': 'admin',
} as const satisfies Record<string, SpaceRole>;

export type SpaceAction = keyof typeof SPACE_ACTIONS;

/** What is left in an archived space. */
const IN_ARCHIVE: SpaceAction[] = [
  'documents.read',
  'documents.search',
  'space.manage',
  'space.archive',
];

const RANK: Record<SpaceRole, number> = { viewer: 1, commenter: 2, editor: 3, admin: 4 };

/** How somebody relates to a space. */
export interface SpaceAccess {
  id: string;
  visibility: SpaceVisibility;
  isArchived: boolean;
  /** Null: the space is private and they do not belong to it. */
  role: SpaceRole | null;
  workspaceRole: WorkspaceRole;
}

/**
 * Everybody who has an active account with every space of their workspace and the role there. This
 * is the only place that works out roles. Null: they have none.
 */
const spaceRoles = (db: Database) =>
  db
    .selectFrom('spaces')
    .innerJoin('workspace_members', 'workspace_members.workspace_id', 'spaces.workspace_id')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .leftJoin('space_members', (join) =>
      join
        .onRef('space_members.space_id', '=', 'spaces.id')
        .onRef('space_members.user_id', '=', 'users.id'),
    )
    .where('users.deactivated_at', 'is', null)
    .selectAll('spaces')
    .select([
      'users.id as userId',
      'workspace_members.role as workspaceRole',
      sql<boolean>`space_members.user_id is not null`.as('isMember'),
      sql<SpaceRole | null>`case
        when space_members.user_id is not null
          then coalesce(space_members.role, spaces.default_role)
        when spaces.visibility = 'public' then spaces.default_role
      end`.as('role'),
    ])
    .as('space');

const ACCESS = [
  'space.id',
  'space.visibility',
  sql<boolean>`space.archived_at is not null`.as('isArchived'),
  'space.role',
  'space.workspaceRole',
] as const;

/** All spaces of the workspace, also those without a role: filter them with `role`. */
export const spacesFor = (db: Database, userId: string) =>
  db.selectFrom(spaceRoles(db)).where('space.userId', '=', userId).select(ACCESS);

/** All documents with everybody who has an active account, and how they relate to the space. */
export const documentsFor = (db: Database) =>
  db
    .selectFrom('documents')
    .innerJoin(spaceRoles(db), 'space.id', 'documents.space_id')
    .select(ACCESS)
    .select(sql<boolean>`documents.deleted_at is not null`.as('isDeleted'));

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
/** The database fails on anything else. */
export const isId = (value: string): boolean => UUID.test(value);

/** Null: there is no such space. Fails if the database does not answer. */
export async function findSpaceAccess(
  db: Database,
  userId: string,
  spaceId: string,
): Promise<SpaceAccess | null> {
  if (!isId(spaceId)) return null;
  const access = await spacesFor(db, userId).where('space.id', '=', spaceId).executeTakeFirst();
  return access ?? null;
}

export function mayInSpace(access: SpaceAccess, action: SpaceAction): boolean {
  const { role, visibility, workspaceRole, isArchived } = access;
  // PRD 3.1: administrators of the workspace archive public spaces.
  if (
    action === 'space.archive' &&
    visibility === 'public' &&
    isAtLeast(workspaceRole, 'ws_admin')
  ) {
    return true;
  }
  if (!role || (isArchived && !IN_ARCHIVE.includes(action))) return false;
  return RANK[role] >= RANK[SPACE_ACTIONS[action]];
}

/** The spaces where somebody may do it. */
export async function findSpaceIds(
  db: Database,
  userId: string,
  action: SpaceAction,
): Promise<string[]> {
  const spaces = await spacesFor(db, userId).execute();
  return spaces.filter((space) => mayInSpace(space, action)).map(({ id }) => id);
}

/** Whether leaving a space would give somebody more rights than they have as a member. */
export const gainsByLeaving = (role: SpaceRole | null, defaultRole: SpaceRole): boolean =>
  role !== null && RANK[defaultRole] > RANK[role];
