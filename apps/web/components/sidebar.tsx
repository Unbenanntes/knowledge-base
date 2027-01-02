// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useId, useState } from 'react';
import type { Space } from '../lib/api.ts';
import { useOpen } from '../lib/use-open.ts';
import { DocumentList } from './document-list.tsx';
import { Problem } from './form.tsx';
import { NewSpace } from './new-space.tsx';
import { useUser } from './session.tsx';
import { SpaceIcon } from './space-icon.tsx';
import { useSpaces } from './spaces.tsx';

export function Sidebar() {
  const { data, failure } = useSpaces();
  const [open, toggle] = useOpen(`kb:open-spaces:${useUser().id}`);
  // Only on narrow screens. On wide ones the list is always there.
  const [isShown, setShown] = useState(false);
  const id = useId();
  const current = useParams<{ spaceId?: string }>().spaceId;

  const entries = (spaces: Space[]) =>
    spaces.map((space) => (
      <li key={space.id}>
        <div className="entry">
          <button
            className="fold"
            aria-label={`${space.name}的文档`}
            aria-expanded={open.has(space.id)}
            onClick={() => {
              toggle(space.id);
            }}
          />
          <Link
            href={`/spaces/${space.id}`}
            aria-current={space.id === current ? 'page' : undefined}
            onClick={() => {
              setShown(false);
            }}
          >
            <SpaceIcon space={space} />
            <span className="entry-name">{space.name}</span>
          </Link>
        </div>
        {open.has(space.id) && <DocumentList spaceId={space.id} />}
      </li>
    ));
  const active = data?.filter(({ isArchived }) => !isArchived) ?? [];
  const pinned = active.filter(({ isPinned }) => isPinned);
  const others = active.filter(({ isPinned }) => !isPinned);
  const archived = data?.filter(({ isArchived }) => isArchived) ?? [];

  return (
    <nav className="sidebar" aria-label="空间">
      <button
        className="sidebar-switch"
        aria-expanded={isShown}
        aria-controls={id}
        onClick={() => {
          setShown(!isShown);
        }}
      >
        空间列表
      </button>
      <div id={id} className={isShown ? 'sidebar-list shown' : 'sidebar-list'}>
        <Problem failure={failure} />
        {pinned.length > 0 && (
          <section>
            <h2 id={`${id}-pinned`}>置顶</h2>
            <ul aria-labelledby={`${id}-pinned`}>{entries(pinned)}</ul>
          </section>
        )}
        <section>
          <h2 id={`${id}-others`}>空间</h2>
          {others.length > 0 && <ul aria-labelledby={`${id}-others`}>{entries(others)}</ul>}
          <NewSpace />
        </section>
        {archived.length > 0 && (
          <details>
            <summary>已归档</summary>
            <ul aria-label="已归档">{entries(archived)}</ul>
          </details>
        )}
      </div>
    </nav>
  );
}
