// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Migration } from 'kysely/migration';
import * as accounts from './0001-accounts.ts';
import * as members from './0002-members.ts';
import * as spaces from './0003-spaces.ts';
import * as documents from './0004-documents.ts';

/** In order of their names. Never change one that has been released; add another. */
export const migrations: Record<string, Migration> = {
  '0001-accounts': accounts,
  '0002-members': members,
  '0003-spaces': spaces,
  '0004-documents': documents,
};
