// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

export type Role = 'ws_owner' | 'ws_admin' | 'ws_member';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role | null;
}

export interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  joinedAt: string;
  deactivatedAt: string | null;
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
}

export type SpaceRole = 'admin' | 'editor' | 'commenter' | 'viewer';

export interface SpaceSettings {
  name: string;
  icon: string | null;
  description: string | null;
  visibility: 'private' | 'public';
  /** What everybody else may do in a public space. */
  defaultRole: 'viewer' | 'editor';
}

export interface Space extends SpaceSettings {
  id: string;
  role: SpaceRole;
  isMember: boolean;
  isPinned: boolean;
  isArchived: boolean;
}

export interface Person {
  id: string;
  name: string;
  email: string;
}

export interface SpaceMember extends Person {
  /** Null: joined without one, and has the default role. */
  role: SpaceRole | null;
  deactivatedAt: string | null;
}

export interface OrphanedSpace {
  id: string;
  name: string;
  members: SpaceMember[];
}

export interface TreeNode {
  id: string;
  parentId: string | null;
  title: string;
}

export interface Document extends TreeNode {
  spaceId: string;
  /** Whether it is in the recycle bin. */
  isDeleted: boolean;
}

/** What somebody deleted at once. */
export interface TrashEntry {
  id: string;
  spaceId: string;
  title: string;
  deletedAt: string;
  /** How many documents below it went with it. */
  descendants: number;
}

export interface Options {
  signUp: { firstUser: boolean; open: boolean; inviteCode: boolean };
  mail: boolean;
}

export interface Failure {
  ok: false;
  code: string;
  retryAfter: number;
}

export type Result<T> = { ok: true; data: T } | Failure;

type Method = 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT';

/** Calls the API. It never throws: every failure has a code for messageOf(). */
export async function call<T = null>(
  method: Method,
  path: string,
  body?: object,
): Promise<Result<T>> {
  try {
    const response = await fetch(`/api${path}`, {
      method,
      ...(body && {
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      }),
    });
    const text = await response.text();
    const data = (text ? JSON.parse(text) : null) as unknown;
    if (response.ok) return { ok: true, data: data as T };
    const { code = 'internal' } = (data ?? {}) as { code?: string };
    return { ok: false, code, retryAfter: Number(response.headers.get('retry-after') ?? 0) };
  } catch {
    return { ok: false, code: 'offline', retryAfter: 0 };
  }
}

const MESSAGES: Record<string, string> = {
  bad_request: '有一项填写不正确，请检查后再试。',
  cycle: '不能把文档移到它自己的下级。',
  deactivated: '这个账号已停用。如需恢复，请联系工作区管理员。',
  email_taken: '这个邮箱已有账号，请直接登录。',
  forbidden: '你没有权限做这项操作。',
  has_admin: '这个空间已经有管理员了。请刷新页面。',
  last_admin: '空间至少要有一名管理员。请先指定另一位管理员。',
  link_invalid: '链接或邀请码无效：可能已用过、已过期或已更换。请向管理员要一个新的。',
  no_mail: '系统没有配置邮件。请联系工作区管理员，由他们生成重置链接。',
  not_found: '找不到这一项，可能已被别人删除。请刷新页面。',
  offline: '连接不上服务器。请检查网络后再试。',
  sign_up_closed: '注册需要邀请。请向工作区管理员要邀请链接。',
  signed_out: '登录已失效，请重新登录。',
  tree_changed: '目录刚被别人改动，这次操作没有完成。请看一下现在的目录，再试一次。',
  weak_password: '密码至少 8 个字符，并且同时包含字母和数字。',
  wrong_credentials: '邮箱或密码不正确。',
};

export function messageOf({ code, retryAfter }: Failure): string {
  if (code === 'locked') {
    const minutes = String(Math.max(1, Math.ceil(retryAfter / 60)));
    return `密码连续输错 5 次，登录已锁定。请在 ${minutes} 分钟后再试。`;
  }
  return MESSAGES[code] ?? '服务器出错，这次操作没有完成。请稍后再试。';
}
