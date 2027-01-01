// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import {
  findActor,
  mayAssign,
  mayDo,
  mayManage,
  type Actor,
  type WorkspaceAction,
} from '@kb/authz';
import type { Database, InvitableRole, WorkspaceRole } from '@kb/db';
import { sql } from 'kysely';
import { createReset } from './password-reset.ts';
import { createInviteCode, createToken } from './tokens.ts';

const INVITATION_DAYS = 7;
const ASSIGNABLE: InvitableRole[] = ['ws_admin', 'ws_member'];

export interface Member {
  id: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  joinedAt: Date;
  deactivatedAt: Date | null;
}

export interface Invitation {
  id: string;
  email: string;
  role: InvitableRole;
  createdBy: string;
  expiresAt: Date;
}

export type InviteResult =
  | { email: string; status: 'invited'; token: string }
  | { email: string; status: 'has_account' }
  | { email: string; status: 'forbidden' };

/** Why nothing was changed. */
export type Refusal = 'not_found' | 'forbidden' | 'deactivated';
export type Change = { status: 'done' } | { status: Refusal };

/**
 * Everything around the people of a workspace. Each function checks the permission itself, inside
 * the transaction that makes the change: the role of the request can be out of date by then.
 */
export function createMembers(db: Database) {
  /** Runs `change` while the role of the actor cannot change. Null: they may not do this. */
  const act = <T>(
    { userId }: Actor,
    action: WorkspaceAction,
    change: (transaction: Database, actor: Actor) => Promise<T>,
  ): Promise<T | null> =>
    db.transaction().execute(async (transaction) => {
      await transaction
        .selectFrom('workspace_members')
        .select('role')
        .where('user_id', '=', userId)
        .forShare()
        .execute();
      const actor = await findActor(transaction, userId);
      return actor && mayDo(actor.role, action) ? change(transaction, actor) : null;
    });

  /** Runs `change` on somebody whom the actor may manage. */
  const manage = async (
    actor: Actor,
    action: WorkspaceAction,
    targetId: string,
    change: (transaction: Database, target: Member) => Promise<Refusal | null>,
  ): Promise<Change> => {
    const refusal = await act(actor, action, async (transaction, { role, workspaceId }) => {
      const target = await membersOf(transaction, workspaceId)
        .where('users.id', '=', targetId)
        .forUpdate()
        .executeTakeFirst();
      if (!target) return 'not_found' as const;
      if (!mayManage(role, target.role)) return 'forbidden' as const;
      return (await change(transaction, target)) ?? ('done' as const);
    });
    return { status: refusal ?? 'forbidden' };
  };

  const membersOf = (connection: Database, workspaceId: string) =>
    connection
      .selectFrom('workspace_members as member')
      .innerJoin('users', 'users.id', 'member.user_id')
      .select([
        'users.id',
        'users.name',
        'users.email',
        'member.role',
        'member.created_at as joinedAt',
        'users.deactivated_at as deactivatedAt',
      ])
      .where('member.workspace_id', '=', workspaceId);

  const deleteInvitationsBy = (transaction: Database, userId: string) =>
    transaction.deleteFrom('invitations').where('created_by', '=', userId).execute();

  return {
    list: ({ workspaceId }: Actor): Promise<Member[]> =>
      membersOf(db, workspaceId).orderBy('users.name').orderBy('users.id').execute(),

    /** Creates one link for each address. A new invitation replaces an open one. */
    invite: (by: Actor, addresses: string[], role: InvitableRole): Promise<InviteResult[] | null> =>
      act(by, 'members.invite', async (transaction, actor) => {
        if (!mayAssign(actor.role, role)) return null;
        const results: InviteResult[] = [];
        // In a fixed order, or two administrators could wait for each other.
        for (const email of [
          ...new Set(addresses.map((address) => address.toLowerCase())),
        ].sort()) {
          const user = await transaction
            .selectFrom('users')
            .select('id')
            .where('email', '=', email)
            .executeTakeFirst();
          if (user) {
            results.push({ email, status: 'has_account' });
            continue;
          }
          const { token, hash } = createToken();
          const row = {
            role,
            token_hash: hash,
            created_by: actor.userId,
            created_at: sql<Date>`now()`,
            expires_at: sql<Date>`now() + make_interval(days => ${INVITATION_DAYS})`,
          };
          const replaceable = ASSIGNABLE.filter((other) => mayAssign(actor.role, other));
          const created = await transaction
            .insertInto('invitations')
            .values({ workspace_id: actor.workspaceId, email, ...row })
            .onConflict((conflict) =>
              conflict
                .columns(['workspace_id', 'email'])
                .doUpdateSet(row)
                .where('invitations.role', 'in', replaceable),
            )
            .returning('id')
            .executeTakeFirst();
          results.push(
            created ? { email, status: 'invited', token } : { email, status: 'forbidden' },
          );
        }
        return results;
      }),

    listInvitations: ({ workspaceId }: Actor): Promise<Invitation[]> =>
      db
        .selectFrom('invitations')
        .select(['id', 'email', 'role', 'created_by as createdBy', 'expires_at as expiresAt'])
        .where('workspace_id', '=', workspaceId)
        .where('expires_at', '>', sql<Date>`now()`)
        .orderBy('email')
        .execute(),

    async withdrawInvitation(by: Actor, id: string): Promise<Change> {
      const status = await act(by, 'members.invite', async (transaction, actor) => {
        const invitation = await transaction
          .selectFrom('invitations')
          .select('role')
          .where('id', '=', id)
          .where('workspace_id', '=', actor.workspaceId)
          .forUpdate()
          .executeTakeFirst();
        if (!invitation) return 'not_found' as const;
        if (!mayAssign(actor.role, invitation.role)) return 'forbidden' as const;
        await transaction.deleteFrom('invitations').where('id', '=', id).execute();
        return 'done' as const;
      });
      return { status: status ?? 'forbidden' };
    },

    async getInviteCode({ workspaceId }: Actor): Promise<string | null> {
      const workspace = await db
        .selectFrom('workspaces')
        .select('invite_code')
        .where('id', '=', workspaceId)
        .executeTakeFirstOrThrow();
      return workspace.invite_code;
    },

    /** Turns the code on or off. Turning it on again replaces it. Null: not allowed. */
    setInviteCode: (by: Actor, on: boolean): Promise<{ code: string | null } | null> =>
      act(by, 'members.invite', async (transaction, { workspaceId }) => {
        const code = on ? createInviteCode() : null;
        await transaction
          .updateTable('workspaces')
          .set({ invite_code: code })
          .where('id', '=', workspaceId)
          .execute();
        return { code };
      }),

    /** FR-1.2: ends all sessions. What the person wrote keeps their name. */
    deactivate: (by: Actor, targetId: string): Promise<Change> =>
      manage(by, 'members.deactivate', targetId, async (transaction, target) => {
        if (target.deactivatedAt) return null;
        await transaction
          .updateTable('users')
          .set({ deactivated_at: sql<Date>`now()` })
          .where('id', '=', targetId)
          .execute();
        await transaction.deleteFrom('sessions').where('user_id', '=', targetId).execute();
        await transaction.deleteFrom('password_resets').where('user_id', '=', targetId).execute();
        await deleteInvitationsBy(transaction, targetId);
        return null;
      }),

    reactivate: (by: Actor, targetId: string): Promise<Change> =>
      manage(by, 'members.deactivate', targetId, async (transaction) => {
        await transaction
          .updateTable('users')
          .set({ deactivated_at: null })
          .where('id', '=', targetId)
          .execute();
        return null;
      }),

    changeRole: (by: Actor, targetId: string, role: InvitableRole): Promise<Change> =>
      manage(by, 'members.change_role', targetId, async (transaction) => {
        await transaction
          .updateTable('workspace_members')
          .set({ role })
          .where('user_id', '=', targetId)
          .execute();
        // Their links would still let people in.
        if (role === 'ws_member') await deleteInvitationsBy(transaction, targetId);
        return null;
      }),

    /** Makes somebody else the owner. The old owner stays as an administrator. */
    transfer: (by: Actor, targetId: string): Promise<Change> =>
      manage(by, 'workspace.transfer', targetId, async (transaction, target) => {
        if (target.deactivatedAt) return 'deactivated';
        const setRole = (userId: string, role: WorkspaceRole) =>
          transaction
            .updateTable('workspace_members')
            .set({ role })
            .where('user_id', '=', userId)
            .execute();
        await setRole(by.userId, 'ws_admin');
        await setRole(targetId, 'ws_owner');
        return null;
      }),

    async createResetToken(
      by: Actor,
      targetId: string,
    ): Promise<{ status: 'done'; token: string } | { status: Refusal }> {
      let token = '';
      const { status } = await manage(
        by,
        'members.reset_password',
        targetId,
        async (transaction, target) => {
          if (target.deactivatedAt) return 'deactivated';
          token = await createReset(transaction, targetId);
          return null;
        },
      );
      return status === 'done' ? { status, token } : { status };
    },
  };
}
