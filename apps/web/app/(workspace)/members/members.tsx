// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useState } from 'react';
import { Problem } from '../../../components/form.tsx';
import { useUser } from '../../../components/session.tsx';
import type { Invitation, Member } from '../../../lib/api.ts';
import { isAbove, isAdmin, ROLE_NAMES } from '../../../lib/roles.ts';
import { useResource } from '../../../lib/use-resource.ts';
import { InviteCode } from './invite-code.tsx';
import { InviteDialog } from './invite-dialog.tsx';
import { MemberDialog } from './member-dialog.tsx';
import { OpenInvitations } from './open-invitations.tsx';

export function Members() {
  return isAdmin(useUser().role) ? <MemberList /> : <p>只有管理员可以查看成员列表。</p>;
}

function MemberList() {
  const user = useUser();
  const members = useResource<Member[]>('/members');
  const invitations = useResource<Invitation[]>('/invitations');
  const [isInviting, setInviting] = useState(false);
  const [managed, setManaged] = useState<string | null>(null);
  const member = members.data?.find(({ id }) => id === managed);

  return (
    <>
      <div className="page-head">
        <h1>成员</h1>
        <button
          className="primary"
          onClick={() => {
            setInviting(true);
          }}
        >
          邀请成员
        </button>
      </div>
      <Problem failure={members.failure} />
      {members.data && (
        <table>
          <thead>
            <tr>
              <th scope="col">姓名</th>
              <th scope="col">邮箱</th>
              <th scope="col">角色</th>
              <th scope="col">
                <span className="hidden">操作</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {members.data
              .toSorted(
                (a, b) => Number(Boolean(a.deactivatedAt)) - Number(Boolean(b.deactivatedAt)),
              )
              .map(({ id, name, email, role, deactivatedAt }) => (
                <tr key={id} className={deactivatedAt ? 'inactive' : undefined}>
                  <th scope="row">
                    {name}
                    {id === user.id && '（你）'}
                  </th>
                  <td>{email}</td>
                  <td>{deactivatedAt ? '已停用' : ROLE_NAMES[role]}</td>
                  <td>
                    {isAbove(user.role, role) && (
                      <button
                        aria-label={`管理 ${name}`}
                        onClick={() => {
                          setManaged(id);
                        }}
                      >
                        管理
                      </button>
                    )}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      )}
      <OpenInvitations invitations={invitations} />
      <InviteCode />

      {isInviting && (
        <InviteDialog
          onChange={invitations.reload}
          onClose={() => {
            setInviting(false);
          }}
        />
      )}
      {member && (
        <MemberDialog
          member={member}
          onChange={async () => {
            await Promise.all([members.reload(), invitations.reload()]);
          }}
          onClose={() => {
            setManaged(null);
          }}
        />
      )}
    </>
  );
}
