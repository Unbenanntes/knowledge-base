// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import {
  findSpaceAccess,
  mayInSpace,
  type Actor,
  type SpaceAccess,
  type SpaceAction,
} from '@kb/authz';
import type { Database } from '@kb/db';

/** Lets the changes of one space happen one after the other. */
export const lockSpace = (transaction: Database, spaceId: string) =>
  transaction.selectFrom('spaces').select('id').where('id', '=', spaceId).forUpdate().execute();

/**
 * Changes something in a space while nobody else does. It checks the permission again: the one of
 * the request can be out of date by then.
 */
export const inLockedSpace = <Result>(
  db: Database,
  { userId }: Actor,
  spaceId: string,
  action: SpaceAction,
  make: (transaction: Database, access: SpaceAccess) => Promise<Result>,
): Promise<Result | { status: 'not_found' | 'forbidden' }> =>
  db.transaction().execute(async (transaction) => {
    await lockSpace(transaction, spaceId);
    const access = await findSpaceAccess(transaction, userId, spaceId);
    if (!access) return { status: 'not_found' };
    if (!mayInSpace(access, action)) return { status: 'forbidden' };
    return make(transaction, access);
  });
