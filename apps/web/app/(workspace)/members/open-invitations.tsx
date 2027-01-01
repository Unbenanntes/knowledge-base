// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useState } from 'react';
import { Problem } from '../../../components/form.tsx';
import { useUser } from '../../../components/session.tsx';
import { call, type Failure, type Invitation } from '../../../lib/api.ts';
import { isAbove, ROLE_NAMES } from '../../../lib/roles.ts';
import type { Resource } from '../../../lib/use-resource.ts';

const day = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });

export function OpenInvitations({ invitations }: { invitations: Resource<Invitation[]> }) {
  const user = useUser();
  const [failure, setFailure] = useState<Failure | null>(null);
  const { data, reload } = invitations;
  if (!data?.length) return <Problem failure={invitations.failure} />;

  const withdraw = async (id: string) => {
    const result = await call('DELETE', `/invitations/${id}`);
    setFailure(result.ok ? null : result);
    await reload();
  };
  return (
    <section>
      <h2>等待加入</h2>
      <Problem failure={failure} />
      <table>
        <thead>
          <tr>
            <th scope="col">邮箱</th>
            <th scope="col">角色</th>
            <th scope="col">链接有效至</th>
            <th scope="col">
              <span className="hidden">操作</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {data.map(({ id, email, role, expiresAt }) => (
            <tr key={id}>
              <th scope="row">{email}</th>
              <td>{ROLE_NAMES[role]}</td>
              <td>{day.format(new Date(expiresAt))}</td>
              <td>
                {isAbove(user.role, role) && (
                  <button
                    aria-label={`撤回给 ${email} 的邀请`}
                    onClick={() => {
                      void withdraw(id);
                    }}
                  >
                    撤回
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
