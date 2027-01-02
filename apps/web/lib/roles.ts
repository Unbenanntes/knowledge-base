// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Role, Space, SpaceRole, SpaceSettings, User } from './api.ts';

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

export const SPACE_ROLE_NAMES: Record<SpaceRole, string> = {
  admin: '空间管理员',
  editor: '编辑者',
  commenter: '评论者',
  viewer: '只读访客',
};

export const DEFAULT_ROLE_NAMES: Record<SpaceSettings['defaultRole'], string> = {
  viewer: '可以查看',
  editor: '可以编辑',
};

export const mayManage = ({ role }: Space): boolean => role === 'admin';
/** Also covers moving documents, and putting them into the recycle bin and back. */
export const mayEdit = ({ role, isArchived }: Space): boolean =>
  !isArchived && (role === 'editor' || role === 'admin');
export const mayPurge = (space: Space): boolean => mayManage(space) && !space.isArchived;
export const mayArchive = (user: User, space: Space): boolean =>
  mayManage(space) || (space.visibility === 'public' && isAdmin(user.role));
/** Nobody may leave a public space to get back more rights than an administrator gave them. */
export const mayLeave = ({ isMember, visibility, role, defaultRole }: Space): boolean =>
  isMember &&
  (visibility === 'private' || role === 'admin' || role === 'editor' || defaultRole === 'viewer');
