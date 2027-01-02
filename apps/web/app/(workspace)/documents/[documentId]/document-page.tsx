// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MoveDialog, RemoveDialog } from '../../../../components/document-dialog.tsx';
import { DocumentLinks } from '../../../../components/document-links.tsx';
import { Missing } from '../../../../components/missing.tsx';
import { NewDocument } from '../../../../components/new-document.tsx';
import { useFreshTree, useTrees } from '../../../../components/trees.tsx';
import { WithSpace } from '../../../../components/with-space.tsx';
import type { Document, Space, TreeNode } from '../../../../lib/api.ts';
import { mayEdit } from '../../../../lib/roles.ts';
import { pathTo, titleOf } from '../../../../lib/tree.ts';
import { useResource } from '../../../../lib/use-resource.ts';
import { TitleField } from './title-field.tsx';

export function DocumentPage({ id }: { id: string }) {
  const { data, failure, reload } = useResource<Document>(`/documents/${id}`);
  if (failure) return <Missing what="document" failure={failure} />;
  if (!data) return null;
  if (data.isDeleted) {
    return (
      <>
        <h1>{titleOf(data)}</h1>
        <p>
          这篇文档在<Link href="/trash">回收站</Link>里。恢复后才能继续使用。
        </p>
      </>
    );
  }
  return (
    <WithSpace id={data.spaceId}>
      {(space) => <InTree space={space} id={id} onMissing={reload} />}
    </WithSpace>
  );
}

function InTree({
  space,
  id,
  onMissing,
}: {
  space: Space;
  id: string;
  onMissing: () => Promise<void>;
}) {
  const { nodes, failure } = useFreshTree(space.id);
  const trees = useTrees();
  const path = nodes && pathTo(nodes, id);
  const node = path?.at(-1);
  const isMissing = path?.length === 0;
  useEffect(() => {
    if (!isMissing) return;
    // Somebody has deleted it, or the documents in the sidebar are too old.
    void onMissing();
    void trees.reload(space.id);
  }, [isMissing, onMissing, trees, space.id]);
  if (!path || !node) return failure && <Missing what="document" failure={failure} />;
  return <DocumentView space={space} node={node} above={path.slice(0, -1)} />;
}

function DocumentView({ space, node, above }: { space: Space; node: TreeNode; above: TreeNode[] }) {
  const [step, setStep] = useState<'move' | 'remove' | null>(null);
  const isEditable = mayEdit(space);
  const close = () => {
    setStep(null);
  };
  return (
    <>
      <nav aria-label="位置">
        <ol className="path">
          <li>
            <Link href={`/spaces/${space.id}`}>{space.name}</Link>
          </li>
          {above.map((parent) => (
            <li key={parent.id}>
              <Link href={`/documents/${parent.id}`}>{titleOf(parent)}</Link>
            </li>
          ))}
        </ol>
      </nav>
      {isEditable ? (
        <TitleField spaceId={space.id} node={node} />
      ) : (
        <h1 className="document-title">{titleOf(node)}</h1>
      )}
      {space.isArchived && <p>这个空间已归档，内容只能查看。</p>}
      <p className="hint">正文编辑器还没有上线。现在可以先整理标题和目录。</p>
      <section>
        <h2>子文档</h2>
        <DocumentLinks spaceId={space.id} parentId={node.id} empty="没有子文档。" />
        {isEditable && (
          <div className="actions">
            <NewDocument spaceId={space.id} parentId={node.id} label="新建子文档" />
            <button
              onClick={() => {
                setStep('move');
              }}
            >
              移动
            </button>
            <button
              className="danger"
              onClick={() => {
                setStep('remove');
              }}
            >
              删除
            </button>
          </div>
        )}
      </section>
      {step === 'move' && <MoveDialog space={space} node={node} onClose={close} />}
      {step === 'remove' && <RemoveDialog space={space} node={node} onClose={close} />}
    </>
  );
}
