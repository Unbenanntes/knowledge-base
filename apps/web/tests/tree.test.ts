// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import {
  branchOf,
  childrenOf,
  flatten,
  move,
  pathTo,
  placeOf,
  toPlace,
  withoutBranch,
  type Nodes,
} from '../lib/tree.ts';

/** `a(b c(d)) e`: a letter is a document, and what is below it follows in brackets. */
function parse(text: string): Nodes {
  const path: string[] = [];
  const nodes: { id: string; parentId: string | null; title: string }[] = [];
  for (const sign of text.replaceAll(' ', '')) {
    if (sign === '(') path.push(nodes.at(-1)?.id ?? '');
    else if (sign === ')') path.pop();
    else nodes.push({ id: sign, parentId: path.at(-1) ?? null, title: sign });
  }
  return nodes;
}

function print(nodes: Nodes): string {
  const children = childrenOf(nodes);
  const list = (parentId: string | null): string =>
    (children.get(parentId) ?? [])
      .map(({ id }) => (children.has(id) ? `${id}(${list(id)})` : id))
      .join(' ');
  return list(null);
}

const nodes = parse('a(b c(d)) e f');

describe('a tree', () => {
  it('knows what is above and below a document', () => {
    expect(print(nodes)).toBe('a(b c(d)) e f');
    expect(pathTo(nodes, 'd').map(({ id }) => id)).toEqual(['a', 'c', 'd']);
    expect(pathTo(nodes, '?')).toEqual([]);
    expect([...branchOf(nodes, 'a')]).toEqual(['a', 'b', 'c', 'd']);
    expect(print(withoutBranch(nodes, 'a'))).toBe('e f');
  });

  it('can be written as a list', () => {
    const rows = flatten(nodes).map(({ node, level }) => `${node.id}${String(level)}`);
    expect(rows).toEqual(['a0', 'b1', 'c1', 'd2', 'e0', 'f0']);
  });

  it.each([
    ['e', null, null, 'e a(b c(d)) f'],
    ['a', null, 'f', 'e f a(b c(d))'],
    ['a', 'e', null, 'e(a(b c(d))) f'],
    ['f', 'a', 'b', 'a(b f c(d)) e'],
    ['f', 'a', null, 'a(f b c(d)) e'],
    ['d', 'a', 'c', 'a(b c d) e f'],
    // Something that it needs is gone.
    ['?', null, null, 'a(b c(d)) e f'],
    ['f', '?', null, 'a(b c(d)) e f'],
    ['f', 'a', 'e', 'a(b c(d)) e f'],
  ])('moves %s below %s behind %s', (id, parentId, afterId, result) => {
    expect(print(move(nodes, id, { parentId, afterId }))).toBe(result);
  });

  it('takes a document back to where it was', () => {
    for (const node of nodes) {
      for (const parentId of [null, ...nodes.map(({ id }) => id)]) {
        if (parentId && branchOf(nodes, node.id).has(parentId)) continue;
        const moved = move(nodes, node.id, { parentId, afterId: null });
        expect(print(move(moved, node.id, placeOf(nodes, node)))).toBe(print(nodes));
      }
    }
  });
});

describe('letting go of a document (FR-2.2)', () => {
  it.each([
    ['f', 'inside', 'a', 'a(b c(d) f) e'],
    ['f', 'inside', 'b', 'a(b(f) c(d)) e'],
    ['f', 'before', 'b', 'a(f b c(d)) e'],
    ['f', 'before', 'c', 'a(b f c(d)) e'],
    ['f', 'after', 'd', 'a(b c(d f)) e'],
    ['b', 'after', 'a', 'a(c(d)) b e f'],
    ['a', 'before', 'f', 'e a(b c(d)) f'],
    ['a', 'inside', 'e', 'e(a(b c(d))) f'],
    ['b', 'inside', 'a', 'a(c(d) b) e f'],
  ] as const)('%s %s %s', (id, where, target, result) => {
    const place = toPlace(nodes, id, { id: target, where });
    expect(place && print(move(nodes, id, place))).toBe(result);
  });

  it.each([
    // Below itself.
    ['a', 'inside', 'a'],
    ['a', 'inside', 'd'],
    ['a', 'after', 'b'],
    ['a', 'before', 'd'],
    ['c', 'after', 'c'],
    // Where it is already.
    ['e', 'after', 'a'],
    ['e', 'before', 'f'],
    ['d', 'inside', 'c'],
    ['a', 'before', 'e'],
    // Gone.
    ['?', 'inside', 'a'],
    ['a', 'inside', '?'],
  ] as const)('does nothing: %s %s %s', (id, where, target) => {
    expect(toPlace(nodes, id, { id: target, where })).toBeNull();
  });
});
