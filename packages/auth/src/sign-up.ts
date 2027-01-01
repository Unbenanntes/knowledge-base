// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Database, WorkspaceRole } from '@kb/db';
import { sql } from 'kysely';
import { hashPassword } from './password.ts';
import { sha256 } from './tokens.ts';

export interface SignUpInput {
  name: string;
  email: string;
  /** Must have passed isStrongPassword(). */
  password: string;
  /** From an invitation link. It is for one address. */
  invitation?: string | undefined;
  inviteCode?: string | undefined;
}

export type SignUpResult =
  | { status: 'created'; userId: string; role: WorkspaceRole }
  | { status: 'closed' }
  | { status: 'invitation_invalid' }
  | { status: 'email_taken' };

export interface SignUpOptions {
  /** There is no account yet: the next one will own the workspace. */
  firstUser: boolean;
  open: boolean;
  inviteCode: boolean;
}

const findWorkspace = (db: Database) =>
  db
    .selectFrom('workspaces')
    .select(['id', 'name', 'invite_code'])
    .orderBy('created_at')
    .executeTakeFirst();

const findInvitation = (db: Database, token: string) =>
  db
    .selectFrom('invitations')
    .innerJoin('workspaces', 'workspaces.id', 'invitations.workspace_id')
    .select(['invitations.id', 'invitations.email', 'invitations.role', 'workspaces.name'])
    .where('token_hash', '=', sha256(token))
    .where('expires_at', '>', sql<Date>`now()`)
    .executeTakeFirst();

export async function getSignUpOptions(
  db: Database,
  allowPublicSignup: boolean,
): Promise<SignUpOptions> {
  const workspace = await findWorkspace(db);
  return {
    firstUser: !workspace,
    open: !workspace || allowPublicSignup,
    inviteCode: Boolean(workspace?.invite_code),
  };
}

/** What the page behind an invitation link shows, or null if the link is not valid. */
export async function readInvitation(
  db: Database,
  token: string,
): Promise<{ email: string; workspace: string } | null> {
  const found = await findInvitation(db, token);
  return found ? { email: found.email, workspace: found.name } : null;
}

/** Creates an account. The first one also creates the workspace and owns it. */
export async function signUp(
  db: Database,
  allowPublicSignup: boolean,
  input: SignUpInput,
): Promise<SignUpResult> {
  const email = input.email.toLowerCase();

  /** The role that this person gets, or why they cannot join. */
  const admit = async (connection: Database) => {
    const workspace = await findWorkspace(connection);
    if (!workspace) return { workspace, role: 'ws_owner' as const };
    if (input.invitation !== undefined) {
      const invitation = await findInvitation(connection, input.invitation);
      if (invitation?.email !== email) return { refused: 'invitation_invalid' as const };
      return { workspace, role: invitation.role };
    }
    if (input.inviteCode !== undefined) {
      if (workspace.invite_code !== input.inviteCode.toUpperCase()) {
        return { refused: 'invitation_invalid' as const };
      }
      return { workspace, role: 'ws_member' as const };
    }
    if (!allowPublicSignup) return { refused: 'closed' as const };
    return { workspace, role: 'ws_member' as const };
  };

  // Before the hash, which is slow on purpose.
  const early = await admit(db);
  if (early.refused) return { status: early.refused };
  const password = await hashPassword(input.password);

  return db.transaction().execute(async (transaction) => {
    // One at a time, or two people could both be the first, or use the same invitation.
    await sql`select pg_advisory_xact_lock(hashtext('sign-up'))`.execute(transaction);
    const admission = await admit(transaction);
    if (admission.refused) return { status: admission.refused };
    const { role } = admission;
    const user = await transaction
      .insertInto('users')
      .values({ name: input.name, email })
      .onConflict((conflict) => conflict.column('email').doNothing())
      .returning('id')
      .executeTakeFirst();
    if (!user) return { status: 'email_taken' };
    await transaction
      .insertInto('accounts')
      .values({ user_id: user.id, provider_id: 'credential', account_id: user.id, password })
      .execute();
    const workspace =
      admission.workspace ??
      (await transaction
        .insertInto('workspaces')
        .values({ name: 'Workspace' })
        .returning('id')
        .executeTakeFirstOrThrow());
    await transaction
      .insertInto('workspace_members')
      .values({ workspace_id: workspace.id, user_id: user.id, role })
      .execute();
    // Whichever way they came, an open invitation for this address is now used.
    await transaction.deleteFrom('invitations').where('email', '=', email).execute();
    return { status: 'created', userId: user.id, role };
  });
}
