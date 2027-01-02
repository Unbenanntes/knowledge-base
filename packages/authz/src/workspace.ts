// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Database, WorkspaceRole } from '@kb/db';

/** PRD 3.1: the lowest role that may do it. */
export const WORKSPACE_ACTIONS = {
  'people.read': 'ws_member',
  'spaces.list': 'ws_member',
  'spaces.create': 'ws_member',
  'trash.list': 'ws_member',
  'members.read': 'ws_admin',
  'members.invite': 'ws_admin',
  'members.deactivate': 'ws_admin',
  'members.reset_password': 'ws_admin',
  'members.change_role': 'ws_owner',
  'workspace.transfer': 'ws_owner',
  'spaces.assign_admin': 'ws_owner',
} as const satisfies Record<string, WorkspaceRole>;

export type WorkspaceAction = keyof typeof WORKSPACE_ACTIONS;

const RANK: Record<WorkspaceRole, number> = { ws_member: 1, ws_admin: 2, ws_owner: 3 };

/** Somebody who is signed in and belongs to a workspace. */
export interface Actor {
  userId: string;
  workspaceId: string;
  role: WorkspaceRole;
}

/** The role of an active account, or null. Fails if the database does not answer. */
export async function findActor(db: Database, userId: string): Promise<Actor | null> {
  const row = await db
    .selectFrom('workspace_members')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .select(['workspace_members.workspace_id', 'workspace_members.role'])
    .where('workspace_members.user_id', '=', userId)
    .where('users.deactivated_at', 'is', null)
    .executeTakeFirst();
  return row ? { userId, workspaceId: row.workspace_id, role: row.role } : null;
}

export const isAtLeast = (role: WorkspaceRole, other: WorkspaceRole): boolean =>
  RANK[role] >= RANK[other];

export function mayDo(role: WorkspaceRole, action: WorkspaceAction): boolean {
  return isAtLeast(role, WORKSPACE_ACTIONS[action]);
}

/**
 * Whether a role stands above another one. Without this, an administrator could take over the
 * account of the owner with a link that resets its password.
 */
export function mayManage(actor: WorkspaceRole, target: WorkspaceRole): boolean {
  return actor !== 'ws_member' && RANK[actor] > RANK[target];
}

/** Whether somebody may give a role to others. Nobody can give more than they have. */
export function mayAssign(actor: WorkspaceRole, role: WorkspaceRole): boolean {
  return role !== 'ws_owner' && mayManage(actor, role);
}
