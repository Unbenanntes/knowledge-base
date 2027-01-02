// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { TreeNode } from './api.ts';

/** The documents of a space. Those with the same parent are in their order. */
export type Nodes = readonly TreeNode[];

/** Below a parent and behind a neighbour. Null: at the top of the space, or in front. */
export interface Place {
  parentId: string | null;
  afterId: string | null;
}

/** Where somebody lets go of a document. */
export interface Drop {
  id: string;
  where: 'after' | 'before' | 'inside';
}

export type Children = ReadonlyMap<string | null, Nodes>;

export const childrenOf = (nodes: Nodes): Children =>
  Map.groupBy(nodes, ({ parentId }) => parentId);

/** A document and everything above it, from the top. */
export function pathTo(nodes: Nodes, id: string): TreeNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const path: TreeNode[] = [];
  let node = byId.get(id);
  while (node) {
    path.unshift(node);
    node = node.parentId === null ? undefined : byId.get(node.parentId);
  }
  return path;
}

/** A document and everything below it. */
export function branchOf(nodes: Nodes, id: string): ReadonlySet<string> {
  const children = childrenOf(nodes);
  const branch = new Set([id]);
  // A set also visits what is added on the way.
  for (const parentId of branch) {
    for (const child of children.get(parentId) ?? []) branch.add(child.id);
  }
  return branch;
}

export const withoutBranch = (nodes: Nodes, id: string): Nodes => {
  const branch = branchOf(nodes, id);
  return nodes.filter((node) => !branch.has(node.id));
};

export const rename = (nodes: Nodes, id: string, title: string): Nodes =>
  nodes.map((node) => (node.id === id ? { ...node, title } : node));

/** Where a document is now. */
export function placeOf(nodes: Nodes, { id, parentId }: TreeNode): Place {
  const siblings = nodes.filter((node) => node.parentId === parentId);
  const before = siblings[siblings.findIndex((node) => node.id === id) - 1];
  return { parentId, afterId: before?.id ?? null };
}

/** Changes nothing if a document that it needs is not there any more. */
export function move(nodes: Nodes, id: string, { parentId, afterId }: Place): Nodes {
  const moved = nodes.find((node) => node.id === id);
  const others = nodes.filter((node) => node.id !== id);
  if (!moved || (parentId !== null && !others.some((node) => node.id === parentId))) return nodes;
  const isSibling = (node: TreeNode) => node.parentId === parentId;
  const neighbour = others.findIndex((node) => isSibling(node) && node.id === afterId);
  if (afterId !== null && neighbour === -1) return nodes;
  const first = others.findIndex(isSibling);
  const index = afterId === null ? (first === -1 ? others.length : first) : neighbour + 1;
  return others.toSpliced(index, 0, { ...moved, parentId });
}

/** Null: it cannot go there, because that is below itself (FR-2.2), or it is there already. */
export function toPlace(nodes: Nodes, id: string, { id: targetId, where }: Drop): Place | null {
  const moved = nodes.find((node) => node.id === id);
  const target = nodes.find((node) => node.id === targetId);
  if (!moved || !target || branchOf(nodes, id).has(targetId)) return null;
  const others = nodes.filter((node) => node.id !== id);
  const place =
    where === 'inside'
      ? {
          parentId: targetId,
          afterId: others.findLast(({ parentId }) => parentId === targetId)?.id ?? null,
        }
      : where === 'after'
        ? { parentId: target.parentId, afterId: targetId }
        : placeOf(others, target);
  const now = placeOf(nodes, moved);
  return place.parentId === now.parentId && place.afterId === now.afterId ? null : place;
}

/** All documents as they stand below each other, with how deep they are. */
export function flatten(nodes: Nodes): { node: TreeNode; level: number }[] {
  const children = childrenOf(nodes);
  const rows: { node: TreeNode; level: number }[] = [];
  const waiting = (children.get(null) ?? []).map((node) => ({ node, level: 0 })).reverse();
  for (let row = waiting.pop(); row; row = waiting.pop()) {
    rows.push(row);
    const level = row.level + 1;
    for (const node of (children.get(row.node.id) ?? []).toReversed()) {
      waiting.push({ node, level });
    }
  }
  return rows;
}

/** What to call a document. */
export const titleOf = ({ title }: { title: string }): string => title || '无标题';
