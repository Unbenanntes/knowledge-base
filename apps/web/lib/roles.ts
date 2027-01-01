// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Role } from './api.ts';

export const ROLE_NAMES: Record<Role, string> = {
  ws_owner: '所有者',
  ws_admin: '管理员',
  ws_member: '成员',
};

const RANK: Record<Role, number> = { ws_member: 1, ws_admin: 2, ws_owner: 3 };

// Only decides what is shown. The API checks every request itself.
export const isAdmin = (role: Role | null): boolean => role !== null && RANK[role] >= 2;
export const isAbove = (role: Role | null, other: Role): boolean =>
  isAdmin(role) && RANK[role ?? 'ws_member'] > RANK[other];
