// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import type { TreeNode } from '../lib/api.ts';
import { useResource } from '../lib/use-resource.ts';
import { Problem } from './form.tsx';

type Below = Map<string | null, TreeNode[]>;

function Branch({ below, parentId }: { below: Below; parentId: string | null }) {
  const nodes = below.get(parentId);
  return (
    nodes && (
      <ul className="documents">
        {nodes.map(({ id, title }) => (
          <li key={id}>
            {title || '无标题'}
            <Branch below={below} parentId={id} />
          </li>
        ))}
      </ul>
    )
  );
}

/** The titles of all documents of a space. */
export function DocumentList({ spaceId }: { spaceId: string }) {
  const { data, failure } = useResource<TreeNode[]>(`/spaces/${spaceId}/documents`);
  if (!data) return <Problem failure={failure} />;
  if (data.length === 0) return <p className="hint">还没有文档。</p>;
  return <Branch below={Map.groupBy(data, ({ parentId }) => parentId)} parentId={null} />;
}
