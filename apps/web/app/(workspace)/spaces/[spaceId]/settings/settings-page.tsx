// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Confirm } from '../../../../../components/dialog.tsx';
import { Form, Problem } from '../../../../../components/form.tsx';
import { useUser } from '../../../../../components/session.tsx';
import { SpaceFields, toSettings } from '../../../../../components/space-fields.tsx';
import { useSpaces } from '../../../../../components/spaces.tsx';
import { WithSpace } from '../../../../../components/with-space.tsx';
import { call, type Failure, type Space } from '../../../../../lib/api.ts';
import { mayArchive, mayManage } from '../../../../../lib/roles.ts';
import { SpaceMembers } from './space-members.tsx';

export function SettingsPage({ id }: { id: string }) {
  return <WithSpace id={id}>{(space) => <Settings space={space} />}</WithSpace>;
}

function Settings({ space }: { space: Space }) {
  const user = useUser();
  const { reload } = useSpaces();
  return (
    <>
      <p>
        <Link href={`/spaces/${space.id}`}>返回 {space.name}</Link>
      </p>
      <h1>空间设置</h1>
      {mayManage(space) ? (
        <>
          <SpaceMembers space={space} />
          <section>
            <h2>基本信息</h2>
            <div className="narrow">
              <Form
                submit="保存设置"
                done="已保存。"
                action={async (fields) => {
                  const result = await call('PATCH', `/spaces/${space.id}`, toSettings(fields));
                  if (!result.ok) return result;
                  await reload();
                  return null;
                }}
              >
                <SpaceFields space={space} />
              </Form>
            </div>
          </section>
        </>
      ) : (
        <p>只有空间管理员可以管理成员和更改设置。</p>
      )}
      {mayArchive(user, space) && <Archive space={space} />}
    </>
  );
}

function Archive({ space: { id, name, isArchived } }: { space: Space }) {
  const { reload } = useSpaces();
  const [failure, setFailure] = useState<Failure | null>(null);
  const [isAsking, setAsking] = useState(false);

  const setArchived = async (archived: boolean) => {
    const result = await call('PUT', `/spaces/${id}/archived`, { archived });
    if (!result.ok) return result;
    await reload();
    setAsking(false);
    return null;
  };
  return (
    <section>
      <h2>归档</h2>
      <Problem failure={failure} />
      {isArchived ? (
        <>
          <p>这个空间已归档，内容只能查看。取消归档后可以继续编辑。</p>
          <button onClick={() => void setArchived(false).then(setFailure)}>取消归档</button>
        </>
      ) : (
        <>
          <p>不再使用的空间可以归档：内容保留，但只能查看。以后可以取消归档。</p>
          <button
            className="danger"
            onClick={() => {
              setAsking(true);
            }}
          >
            归档空间
          </button>
        </>
      )}
      {isAsking && (
        <Confirm
          title={`归档“${name}”？`}
          confirm="归档空间"
          action={() => setArchived(true)}
          onClose={() => {
            setAsking(false);
          }}
        >
          所有人都不能再编辑这里的文档，也不能使用它的回收站。以后可以取消归档。
        </Confirm>
      )}
    </section>
  );
}
