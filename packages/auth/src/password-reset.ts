// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Database } from '@kb/db';
import { sql } from 'kysely';
import { clearAttempts } from './attempts.ts';
import { hashPassword } from './password.ts';
import { createToken, sha256 } from './tokens.ts';

/** A link that people ask for themselves and get by mail. */
const MAIL_LINK_HOURS = 1;
/** A link that an administrator passes on by hand. */
const MANUAL_LINK_HOURS = 24;
/** Nobody can fill the mailbox of somebody else. */
const MAIL_PAUSE_MINUTES = 5;

const hours = (count: number) => sql<Date>`now() + make_interval(hours => ${count})`;

/** A link for an administrator, who may manage the account. It replaces the last one. */
export async function createReset(db: Database, userId: string): Promise<string> {
  const { token, hash } = createToken();
  const row = {
    token_hash: hash,
    created_at: sql<Date>`now()`,
    expires_at: hours(MANUAL_LINK_HOURS),
  };
  await db
    .insertInto('password_resets')
    .values({ user_id: userId, ...row })
    .onConflict((conflict) => conflict.column('user_id').doUpdateSet(row))
    .execute();
  return token;
}

/**
 * A link for somebody who forgot the password. Null if the address has no active account, or got
 * a link a moment ago. The caller must not reveal which.
 */
export async function requestReset(
  db: Database,
  address: string,
): Promise<{ userId: string; email: string; token: string } | null> {
  const user = await db
    .selectFrom('users')
    .select(['id', 'email'])
    .where('email', '=', address.toLowerCase())
    .where('deactivated_at', 'is', null)
    .executeTakeFirst();
  if (!user) return null;
  const { token, hash } = createToken();
  const row = {
    token_hash: hash,
    created_at: sql<Date>`now()`,
    expires_at: hours(MAIL_LINK_HOURS),
  };
  const created = await db
    .insertInto('password_resets')
    .values({ user_id: user.id, ...row })
    .onConflict((conflict) =>
      conflict
        .column('user_id')
        .doUpdateSet(row)
        .where(
          'password_resets.created_at',
          '<',
          sql<Date>`now() - make_interval(mins => ${MAIL_PAUSE_MINUTES})`,
        ),
    )
    .returning('user_id')
    .executeTakeFirst();
  return created ? { userId: user.id, email: user.email, token } : null;
}

/**
 * Sets a new password, ends all sessions and opens a locked account. Returns the user ID, or null
 * if the link is not valid. `password` must have passed isStrongPassword().
 */
export async function resetPassword(
  db: Database,
  token: string,
  password: string,
): Promise<string | null> {
  const matches = (connection: Database) =>
    connection
      .selectFrom('password_resets')
      .innerJoin('users', 'users.id', 'password_resets.user_id')
      .select(['users.id', 'users.email'])
      .where('token_hash', '=', sha256(token))
      .where('expires_at', '>', sql<Date>`now()`)
      .where('users.deactivated_at', 'is', null);
  // Before the hash, which is slow on purpose.
  if (!(await matches(db).executeTakeFirst())) return null;
  const hash = await hashPassword(password);
  return db.transaction().execute(async (transaction) => {
    const user = await matches(transaction).forUpdate().executeTakeFirst();
    if (!user) return null;
    await transaction.deleteFrom('password_resets').where('user_id', '=', user.id).execute();
    await transaction
      .updateTable('accounts')
      .set({ password: hash, updated_at: sql<Date>`now()` })
      .where('user_id', '=', user.id)
      .where('provider_id', '=', 'credential')
      .executeTakeFirstOrThrow();
    await transaction.deleteFrom('sessions').where('user_id', '=', user.id).execute();
    await clearAttempts(transaction, user.email);
    return user.id;
  });
}
