// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { childrenOf, titleOf } from '../lib/tree.ts';
import { Problem } from './form.tsx';
import { useTree } from './trees.tsx';

/** The documents directly below another one, or at the top of the space. */
export function DocumentLinks({
  spaceId,
  parentId,
  empty,
}: {
  spaceId: string;
  parentId: string | null;
  empty: string;
}) {
  const { nodes, failure } = useTree(spaceId);
  if (!nodes) return <Problem failure={failure} />;
  const children = childrenOf(nodes).get(parentId);
  if (!children) return <p className="hint">{empty}</p>;
  return (
    <ul className="document-links">
      {children.map((node) => (
        <li key={node.id}>
          <Link href={`/documents/${node.id}`} prefetch={false}>
            {titleOf(node)}
          </Link>
        </li>
      ))}
    </ul>
  );
}
