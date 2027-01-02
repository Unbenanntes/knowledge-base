// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import type { ReactNode } from 'react';
import { messageOf, type Space } from '../lib/api.ts';
import { useResource } from '../lib/use-resource.ts';
import { useSpaces } from './spaces.tsx';

/** Shows something for a space that the user may read, and otherwise why there is nothing. */
export function WithSpace({ id, children }: { id: string; children: (space: Space) => ReactNode }) {
  const { data } = useSpaces();
  const space = data?.find((space) => space.id === id);
  if (space) return children(space);
  return data && <MissingSpace id={id} />;
}

function MissingSpace({ id }: { id: string }) {
  const { failure } = useResource<Space>(`/spaces/${id}`);
  if (!failure) return null;
  switch (failure.code) {
    case 'forbidden':
      return (
        <>
          <h1>你没有权限查看这个空间</h1>
          <p>需要查看时，请让空间管理员把你加为成员。</p>
        </>
      );
    case 'not_found':
      return (
        <>
          <h1>没有这个空间</h1>
          <p>请检查地址是否完整。</p>
        </>
      );
    default:
      return <p className="problem">{messageOf(failure)}</p>;
  }
}
