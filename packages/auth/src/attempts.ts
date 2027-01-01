// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { createHash } from 'node:crypto';
import type { Database } from '@kb/db';
import { sql } from 'kysely';

// FR-1.1: five wrong passwords in a row lock the account for 15 minutes.
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const FORGET_DAYS = 30;

const hashOf = (email: string) => createHash('sha256').update(email).digest('hex');

/**
 * Counts an attempt as failed before the password is checked, so that guesses sent at the same
 * time cannot all pass. Returns how many seconds to wait if the address is locked, otherwise 0.
 *
 * Addresses without an account are treated alike. The answer does not reveal which ones exist.
 */
export async function beginAttempt(db: Database, email: string): Promise<number> {
  await db
    .deleteFrom('sign_in_attempts')
    .where('updated_at', '<', sql<Date>`now() - make_interval(days => ${FORGET_DAYS})`)
    .execute();
  const { rows } = await sql`
    insert into sign_in_attempts as a (email_hash, failures) values (${hashOf(email)}, 1)
    on conflict (email_hash) do update set
      failures = case when a.locked_until is null then a.failures + 1 else 1 end,
      locked_until = case
        when a.locked_until is null and a.failures + 1 >= ${MAX_FAILURES}
        then now() + make_interval(mins => ${LOCK_MINUTES})
      end,
      updated_at = now()
    where a.locked_until is null or a.locked_until <= now()
    returning 1`.execute(db);
  if (rows.length > 0) return 0;
  const locked = await db
    .selectFrom('sign_in_attempts')
    .select(sql<number>`ceil(extract(epoch from locked_until - now()))::int`.as('seconds'))
    .where('email_hash', '=', hashOf(email))
    .executeTakeFirst();
  return Math.max(1, locked?.seconds ?? 1);
}

/** The password was right: start counting from zero. */
export async function clearAttempts(db: Database, email: string): Promise<void> {
  await db.deleteFrom('sign_in_attempts').where('email_hash', '=', hashOf(email)).execute();
}
