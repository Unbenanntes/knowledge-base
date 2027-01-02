// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Problem } from '../../components/form.tsx';
import { NewSpace } from '../../components/new-space.tsx';
import { useUser } from '../../components/session.tsx';
import { SpaceIcon } from '../../components/space-icon.tsx';
import { useSpaces } from '../../components/spaces.tsx';
import { call, type Failure, type Space } from '../../lib/api.ts';
import { DEFAULT_ROLE_NAMES, isAdmin, SPACE_ROLE_NAMES } from '../../lib/roles.ts';
import { OrphanedSpaces } from './orphaned-spaces.tsx';

const visibilityOf = ({ isArchived, visibility }: Space) =>
  `${visibility === 'public' ? '公开' : '私密'}${isArchived ? '，已归档' : ''}`;

export default function HomePage() {
  const user = useUser();
  const { data, reload } = useSpaces();
  const [failure, setFailure] = useState<Failure | null>(null);

  const join = async ({ id }: Space) => {
    const result = await call('POST', `/spaces/${id}/join`);
    setFailure(result.ok ? null : result);
    await reload();
  };
  return (
    <>
      <div className="page-head">
        <h1>{user.name}，你好</h1>
        <NewSpace className="primary" />
      </div>
      <Problem failure={failure} />
      {data?.length === 0 && (
        <p>还没有空间。空间用来存放一个团队或一个主题的文档，谁能看到由你决定。</p>
      )}
      {data && data.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">空间</th>
              <th scope="col">可见性</th>
              <th scope="col">你的角色</th>
              <th scope="col">
                <span className="hidden">操作</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data
              .toSorted((a, b) => Number(a.isArchived) - Number(b.isArchived))
              .map((space) => (
                <tr key={space.id} className={space.isArchived ? 'inactive' : undefined}>
                  <th scope="row">
                    <Link className="space-link" href={`/spaces/${space.id}`}>
                      <SpaceIcon space={space} />
                      <span>{space.name}</span>
                    </Link>
                  </th>
                  <td>{visibilityOf(space)}</td>
                  <td>
                    {space.isMember
                      ? SPACE_ROLE_NAMES[space.role]
                      : `未加入，${DEFAULT_ROLE_NAMES[space.defaultRole]}`}
                  </td>
                  <td>
                    {!space.isMember && (
                      <button aria-label={`加入 ${space.name}`} onClick={() => void join(space)}>
                        加入
                      </button>
                    )}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      )}
      {user.role === 'ws_owner' && <OrphanedSpaces />}
      {isAdmin(user.role) && data?.length === 0 && (
        <p>
          也可以先<Link href="/members">邀请成员</Link>加入工作区。
        </p>
      )}
    </>
  );
}
