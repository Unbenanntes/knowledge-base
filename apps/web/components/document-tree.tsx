// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { Failure, Space, TreeNode } from '../lib/api.ts';
import { mayEdit } from '../lib/roles.ts';
import { childrenOf, titleOf, toPlace, type Children, type Drop } from '../lib/tree.ts';
import { DocumentDialog } from './document-dialog.tsx';
import { Problem } from './form.tsx';
import { NewDocument } from './new-document.tsx';
import { useFolds, useFreshTree, useTrees } from './trees.tsx';

/** Deeper levels are not indented further, so that the titles stay readable. */
const MAX_INDENTS = 8;
/** How long somebody has to stay above a folded document until it unfolds. */
const UNFOLD_AFTER = 700;

const itemOf = (element: Element) => element.closest<HTMLElement>('li[data-id]');

/** Whether nothing comes after it with the same parent, apart from what is being dragged. */
const isLast = ({ nextElementSibling: next }: HTMLElement, dragged: string): boolean =>
  !next || (next instanceof HTMLElement && next.dataset.id === dragged && isLast(next, dragged));

/** Where a document would go if it was dropped here. */
function dropAt({ clientX, clientY, currentTarget }: DragEvent, dragged: string): Drop | null {
  // The row at this height, also when the mouse is in the empty space to the left of it.
  const row = document
    .elementFromPoint(currentTarget.getBoundingClientRect().right - 1, clientY)
    ?.closest('.tree .document');
  let item = row && itemOf(row);
  if (!row || !item) {
    // Beside the documents: at the end of the space.
    const last = currentTarget.querySelector<HTMLElement>(':scope > ul > li:last-child');
    return last && { id: last.dataset.id ?? '', where: 'after' };
  }
  const { top, height } = row.getBoundingClientRect();
  const part = (clientY - top) / height;
  if (part < 0.3) return { id: item.dataset.id ?? '', where: 'before' };
  if (part < 0.7) return { id: item.dataset.id ?? '', where: 'inside' };
  // Under an unfolded document come those below it.
  const first = item.querySelector<HTMLElement>(':scope > ul > li');
  if (first) return { id: first.dataset.id ?? '', where: 'before' };
  // Under the last one of a branch, further left means further up.
  while (clientX < item.getBoundingClientRect().left && isLast(item, dragged)) {
    const parent: HTMLElement | null = item.parentElement && itemOf(item.parentElement);
    if (!parent) break;
    item = parent;
  }
  return { id: item.dataset.id ?? '', where: 'after' };
}

interface View {
  children: Children;
  isEditable: boolean;
  current: string | undefined;
  dragged: string | null;
  drop: Drop | null;
  onAct: (node: TreeNode) => void;
}

function Branch({ view, parentId, level }: { view: View; parentId: string | null; level: number }) {
  return (
    <ul className={level > 0 && level <= MAX_INDENTS ? 'indented' : undefined}>
      {view.children.get(parentId)?.map((node) => (
        <Item key={node.id} view={view} node={node} level={level} />
      ))}
    </ul>
  );
}

function Item({ view, node, level }: { view: View; node: TreeNode; level: number }) {
  const { open, setOpen } = useFolds();
  const { id } = node;
  const title = titleOf(node);
  const isOpen = open.has(id);
  const hasChildren = view.children.has(id);
  return (
    <li
      data-id={id}
      data-drop={view.drop?.id === id ? view.drop.where : undefined}
      className={view.dragged === id ? 'dragged' : undefined}
    >
      <div className="entry document" draggable={view.isEditable}>
        {hasChildren ? (
          <button
            className="fold"
            aria-label={`${title}的子文档`}
            aria-expanded={isOpen}
            onClick={() => {
              setOpen(id, !isOpen);
            }}
          />
        ) : (
          <span className="fold-space" />
        )}
        <Link
          href={`/documents/${id}`}
          prefetch={false}
          draggable={false}
          aria-current={id === view.current ? 'page' : undefined}
        >
          <span className="entry-name">{title}</span>
        </Link>
        {view.isEditable && (
          <button
            className="more"
            aria-label={`操作 ${title}`}
            onClick={() => {
              view.onAct(node);
            }}
          >
            ⋯
          </button>
        )}
      </div>
      {hasChildren && isOpen && <Branch view={view} parentId={id} level={level + 1} />}
    </li>
  );
}

/** The documents of a space in the sidebar. Whoever may edit them can drag them (FR-2.2). */
export function DocumentTree({ space }: { space: Space }) {
  const trees = useTrees();
  const { nodes, failure } = useFreshTree(space.id);
  const { open, setOpen } = useFolds();
  const current = useParams<{ documentId?: string }>().documentId;
  const [dragged, setDragged] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [acting, setActing] = useState<TreeNode | null>(null);
  const [problem, setProblem] = useState<Failure | null>(null);
  const unfolding = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(unfolding.current);
    },
    [],
  );
  if (!nodes) return <Problem failure={failure} />;
  const children = childrenOf(nodes);
  const isEditable = mayEdit(space);

  const hover = (next: Drop | null) => {
    if (next?.id === drop?.id && next?.where === drop?.where) return;
    setDrop(next);
    clearTimeout(unfolding.current);
    if (next?.where === 'inside' && children.has(next.id) && !open.has(next.id)) {
      unfolding.current = setTimeout(() => {
        setOpen(next.id, true);
      }, UNFOLD_AFTER);
    }
  };
  const stop = () => {
    hover(null);
    setDragged(null);
  };
  return (
    <div
      className="tree"
      onDragStart={(event) => {
        const id = itemOf(event.target as Element)?.dataset.id;
        if (!id) return;
        event.dataTransfer.effectAllowed = 'move';
        // Firefox drags nothing without data.
        event.dataTransfer.setData('application/x-document', id);
        // A problem from before stays until the end: without it, everything would move up now.
        setDragged(id);
      }}
      onDragOver={(event) => {
        // Something else, or a document of another space.
        if (!dragged) return;
        const next = dropAt(event, dragged);
        if (next && toPlace(nodes, dragged, next)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          hover(next);
        } else hover(null);
      }}
      onDragLeave={({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget as Node | null)) hover(null);
      }}
      onDrop={(event) => {
        if (!dragged) return;
        event.preventDefault();
        const target = dropAt(event, dragged);
        const place = target && toPlace(nodes, dragged, target);
        stop();
        if (!place) return;
        if (target.where === 'inside') setOpen(target.id, true);
        void trees.move(space.id, dragged, place).then((result) => {
          setProblem(result.ok ? null : result);
        });
      }}
      onDragEnd={stop}
    >
      <Problem failure={problem ?? failure} />
      {nodes.length > 0 ? (
        <Branch
          view={{ children, isEditable, current, dragged, drop, onAct: setActing }}
          parentId={null}
          level={0}
        />
      ) : (
        !isEditable && <p className="hint">还没有文档。</p>
      )}
      {isEditable && <NewDocument spaceId={space.id} />}
      {acting && (
        <DocumentDialog
          space={space}
          node={acting}
          onClose={() => {
            setActing(null);
          }}
        />
      )}
    </div>
  );
}
