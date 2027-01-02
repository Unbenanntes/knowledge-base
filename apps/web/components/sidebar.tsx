// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useId, useState } from 'react';
import type { Space } from '../lib/api.ts';
import { mayEdit } from '../lib/roles.ts';
import { DocumentTree } from './document-tree.tsx';
import { Problem } from './form.tsx';
import { NewSpace } from './new-space.tsx';
import { SpaceIcon } from './space-icon.tsx';
import { useSpaces } from './spaces.tsx';
import { useFolds } from './trees.tsx';

export function Sidebar() {
  const { data, failure } = useSpaces();
  const { open, setOpen } = useFolds();
  const pathname = usePathname();
  // Only on narrow screens. On wide ones the list is always there.
  // It folds again when another page opens.
  const [shownAt, setShownAt] = useState<string | null>(null);
  const isShown = shownAt === pathname;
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
              setOpen(space.id, !open.has(space.id));
            }}
          />
          <Link
            href={`/spaces/${space.id}`}
            aria-current={space.id === current ? 'page' : undefined}
          >
            <SpaceIcon space={space} />
            <span className="entry-name">{space.name}</span>
          </Link>
        </div>
        {open.has(space.id) && <DocumentTree space={space} />}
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
          setShownAt(isShown ? null : pathname);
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
        {data?.some(mayEdit) && (
          <Link
            className="trash-link"
            href="/trash"
            aria-current={pathname === '/trash' ? 'page' : undefined}
          >
            回收站
          </Link>
        )}
      </div>
    </nav>
  );
}
