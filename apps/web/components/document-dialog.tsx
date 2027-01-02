// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useParams, useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import type { Failure, Space, TreeNode } from '../lib/api.ts';
import { branchOf, childrenOf, flatten, placeOf, titleOf } from '../lib/tree.ts';
import { Confirm, Dialog } from './dialog.tsx';
import { Form, Problem } from './form.tsx';
import { useNewDocument } from './new-document.tsx';
import { useFolds, useTree, useTrees } from './trees.tsx';

interface Props {
  space: Space;
  node: TreeNode;
  onClose: () => void;
}

/** What can be done with a document, also without dragging it. */
export function DocumentDialog({ space, node, onClose }: Props) {
  const create = useNewDocument(space.id);
  const [step, setStep] = useState<'move' | 'remove' | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  if (step === 'move') return <MoveDialog space={space} node={node} onClose={onClose} />;
  if (step === 'remove') return <RemoveDialog space={space} node={node} onClose={onClose} />;
  return (
    <Dialog title={titleOf(node)} onClose={onClose}>
      <Problem failure={failure} />
      <dl className="choices">
        <div>
          <dt>
            <button
              onClick={() => {
                void create(node.id).then((result) => {
                  if (result) setFailure(result);
                  else onClose();
                });
              }}
            >
              新建子文档
            </button>
          </dt>
          <dd>放在这篇文档下面。</dd>
        </div>
        <div>
          <dt>
            <button
              onClick={() => {
                setStep('move');
              }}
            >
              移动
            </button>
          </dt>
          <dd>换到别的位置，子文档会一起移动。也可以在目录里直接拖动。</dd>
        </div>
        <div>
          <dt>
            <button
              className="danger"
              onClick={() => {
                setStep('remove');
              }}
            >
              删除
            </button>
          </dt>
          <dd>放进回收站，可以恢复。</dd>
        </div>
      </dl>
    </Dialog>
  );
}

export function MoveDialog({ space, node, onClose }: Props) {
  const id = useId();
  const trees = useTrees();
  const { setOpen } = useFolds();
  const nodes = useTree(space.id).nodes ?? [];
  const now = placeOf(nodes, node);
  const [parentId, setParentId] = useState(now.parentId ?? '');
  const [afterId, setAfterId] = useState(now.afterId ?? '');
  const branch = branchOf(nodes, node.id);
  const neighbours = (parent: string) =>
    (childrenOf(nodes).get(parent || null) ?? []).filter((other) => other.id !== node.id);
  return (
    <Dialog title={`移动“${titleOf(node)}”`} onClose={onClose}>
      <Form
        submit="移动"
        action={async () => {
          const place = { parentId: parentId || null, afterId: afterId || null };
          const isSame = place.parentId === now.parentId && place.afterId === now.afterId;
          if (!isSame) {
            const result = await trees.move(space.id, node.id, place);
            if (!result.ok) return result;
          }
          setOpen(space.id, true);
          if (parentId) setOpen(parentId, true);
          onClose();
          return null;
        }}
      >
        <div className="field">
          <label htmlFor={`${id}-parent`}>放在哪篇文档下面</label>
          <select
            id={`${id}-parent`}
            value={parentId}
            onChange={({ target }) => {
              setParentId(target.value);
              setAfterId(neighbours(target.value).at(-1)?.id ?? '');
            }}
          >
            <option value="">不放在文档下面，直接放在空间里</option>
            {flatten(nodes)
              .filter((row) => !branch.has(row.node.id))
              .map((row) => (
                <option key={row.node.id} value={row.node.id}>
                  {'\u3000'.repeat(row.level) + titleOf(row.node)}
                </option>
              ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-after`}>排在哪里</label>
          <select
            id={`${id}-after`}
            value={afterId}
            onChange={({ target }) => {
              setAfterId(target.value);
            }}
          >
            <option value="">最前面</option>
            {neighbours(parentId).map((other) => (
              <option key={other.id} value={other.id}>{`“${titleOf(other)}”后面`}</option>
            ))}
          </select>
        </div>
      </Form>
    </Dialog>
  );
}

export function RemoveDialog({ space, node, onClose }: Props) {
  const trees = useTrees();
  const router = useRouter();
  const current = useParams<{ documentId?: string }>().documentId;
  const { nodes } = useTree(space.id);
  // It stays what it was when the dialog opened: the documents disappear before it closes.
  const [branch] = useState(() => branchOf(nodes ?? [], node.id));
  return (
    <Confirm
      title={`删除“${titleOf(node)}”？`}
      confirm="放进回收站"
      onClose={onClose}
      action={async () => {
        const result = await trees.remove(space.id, node.id);
        if (!result.ok) return result;
        onClose();
        if (current && branch.has(current)) router.push(`/spaces/${space.id}`);
        return null;
      }}
    >
      {branch.size > 1 && `它下面的 ${String(branch.size - 1)} 篇文档会一起放进回收站。`}
      可以从回收站恢复。
    </Confirm>
  );
}
