// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

export { connect, type Database } from './database.ts';
export { APP_ROLE, createAppRole, migrate } from './migrate.ts';
export type {
  DefaultSpaceRole,
  InvitableRole,
  SpaceRole,
  SpaceVisibility,
  Tables,
  WorkspaceRole,
} from './schema.ts';
