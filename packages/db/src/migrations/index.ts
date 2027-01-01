// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Migration } from 'kysely/migration';
import * as accounts from './0001-accounts.ts';

/** In order of their names. Never change one that has been released; add another. */
export const migrations: Record<string, Migration> = {
  '0001-accounts': accounts,
};
