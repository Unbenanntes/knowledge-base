// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Confirm } from '../../../../components/dialog.tsx';
import { DocumentLinks } from '../../../../components/document-links.tsx';
import { NewDocument } from '../../../../components/new-document.tsx';
import { Problem } from '../../../../components/form.tsx';
import { useUser } from '../../../../components/session.tsx';
import { SpaceIcon } from '../../../../components/space-icon.tsx';
import { useSpaces } from '../../../../components/spaces.tsx';
import { useFreshTree } from '../../../../components/trees.tsx';
import { WithSpace } from '../../../../components/with-space.tsx';
import { call, type Failure, type Space } from '../../../../lib/api.ts';
import {
  DEFAULT_ROLE_NAMES,
  mayArchive,
  mayEdit,
  mayLeave,
  mayManage,
  SPACE_ROLE_NAMES,
} from '../../../../lib/roles.ts';

export function SpacePage({ id }: { id: string }) {
  return <WithSpace id={id}>{(space) => <SpaceView space={space} />}</WithSpace>;
}

function describe({ visibility, isMember, role, defaultRole }: Space): string {
  if (visibility === 'private') return `私密空间，你是${SPACE_ROLE_NAMES[role]}。`;
  const everybody = `公开空间，工作区里的所有人都${DEFAULT_ROLE_NAMES[defaultRole]}。`;
  return `${everybody}${isMember ? `你是${SPACE_ROLE_NAMES[role]}。` : '你还没有加入。'}`;
}

function SpaceView({ space }: { space: Space }) {
  const user = useUser();
  const router = useRouter();
  const { reload } = useSpaces();
  const [failure, setFailure] = useState<Failure | null>(null);
  const [isLeaving, setLeaving] = useState(false);
  const { id, name, description, visibility, isMember, isPinned, isArchived } = space;
  const address = `/spaces/${id}` as const;
  useFreshTree(id);

  const change = async (method: 'POST' | 'PUT', action: string, body?: object) => {
    const result = await call(method, `${address}/${action}`, body);
    setFailure(result.ok ? null : result);
    await reload();
  };
  return (
    <>
      <div className="page-head">
        <h1 className="space-name">
          <SpaceIcon space={space} />
          {name}
        </h1>
        <div className="actions">
          <button onClick={() => void change('PUT', 'pinned', { pinned: !isPinned })}>
            {isPinned ? '取消置顶' : '置顶'}
          </button>
          {!isMember && <button onClick={() => void change('POST', 'join')}>加入空间</button>}
          {mayLeave(space) && (
            <button
              onClick={() => {
                setLeaving(true);
              }}
            >
              退出空间
            </button>
          )}
          {(mayManage(space) || mayArchive(user, space)) && (
            <Link className="button" href={`${address}/settings`}>
              空间设置
            </Link>
          )}
        </div>
      </div>
      <Problem failure={failure} />
      {description && <p className="description">{description}</p>}
      <p className="hint">{describe(space)}</p>
      {isArchived && <p>这个空间已归档，内容只能查看。</p>}
      <section>
        <h2>文档</h2>
        <DocumentLinks spaceId={id} parentId={null} empty="还没有文档。" />
        {mayEdit(space) && <NewDocument spaceId={id} />}
      </section>
      {isLeaving && (
        <Confirm
          title={`退出“${name}”？`}
          confirm="退出空间"
          onClose={() => {
            setLeaving(false);
          }}
          action={async () => {
            const result = await call('POST', `${address}/leave`);
            if (!result.ok) return result;
            if (visibility === 'private') router.push('/');
            await reload();
            setLeaving(false);
            return null;
          }}
        >
          {visibility === 'private'
            ? '你会立即看不到这个空间。要重新加入，需要空间管理员添加你。'
            : '空间是公开的，你仍然可以查看，也可以随时重新加入。'}
        </Confirm>
      )}
    </>
  );
}
