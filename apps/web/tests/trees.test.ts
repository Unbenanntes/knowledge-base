// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { afterEach, expect, it, vi } from 'vitest';
import { createTrees } from '../lib/trees.ts';

const node = (id: string, parentId: string | null = null) => ({ id, parentId, title: id });

/** A server that answers when the test says so. */
function serve() {
  const requests: { line: string; answer: (status: number, body?: unknown) => Promise<void> }[] =
    [];
  vi.stubGlobal(
    'fetch',
    (path: string, { method }: { method: string }) =>
      new Promise<Response>((resolve) => {
        requests.push({
          line: `${method} ${path}`,
          async answer(status, body) {
            resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }));
            await new Promise((done) => setTimeout(done));
          },
        });
      }),
  );
  return requests;
}

const settle = () => new Promise((done) => setTimeout(done));

async function start() {
  const requests = serve();
  const trees = createTrees();
  void trees.reload('s');
  await settle();
  await requests[0]?.answer(200, [node('a'), node('b'), node('c')]);
  const shown = () => trees.get('s').nodes?.map(({ id, title }) => (id === title ? id : title));
  expect(shown()).toEqual(['a', 'b', 'c']);
  return { requests, trees, shown };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it('shows a move at once, and sends one request after the other', async () => {
  const { requests, trees, shown } = await start();
  const onChange = vi.fn();
  trees.subscribe(onChange);
  const first = trees.move('s', 'c', { parentId: null, afterId: null });
  const second = trees.move('s', 'a', { parentId: null, afterId: 'b' });
  expect(onChange).toHaveBeenCalledTimes(2);
  expect(shown()).toEqual(['c', 'b', 'a']);
  await settle();
  expect(requests.map(({ line }) => line)).toEqual([
    'GET /api/spaces/s/documents',
    'PUT /api/documents/c/place',
  ]);
  await requests[1]?.answer(204);
  expect(await first).toMatchObject({ ok: true });
  expect(shown()).toEqual(['c', 'b', 'a']);
  await requests[2]?.answer(204);
  expect(await second).toMatchObject({ ok: true });
  expect(shown()).toEqual(['c', 'b', 'a']);
});

it('takes back what the server refuses, keeps the rest and loads again', async () => {
  const { requests, trees, shown } = await start();
  const refused = trees.remove('s', 'b');
  void trees.rename('s', 'a', 'A');
  expect(shown()).toEqual(['A', 'c']);
  await settle();
  await requests[1]?.answer(409, { code: 'tree_changed' });
  expect(await refused).toMatchObject({ ok: false, code: 'tree_changed' });
  expect(shown()).toEqual(['A', 'b', 'c']);
  await requests[2]?.answer(204);
  // Loaded after the last change, so nothing flickers.
  expect(requests[3]?.line).toBe('GET /api/spaces/s/documents');
  await requests[3]?.answer(200, [{ ...node('a'), title: 'A' }, node('d')]);
  expect(shown()).toEqual(['A', 'd']);
});

it('shows a change on top of documents that were loaded before it was saved', async () => {
  const { requests, trees, shown } = await start();
  void trees.reload('s');
  void trees.reload('s');
  void trees.move('s', 'c', { parentId: null, afterId: null });
  await settle();
  await requests[1]?.answer(200, [node('a'), node('c'), node('e')]);
  expect(shown()).toEqual(['c', 'a', 'e']);
  // Two reloads that wait for the same thing are one.
  expect(requests.map(({ line }) => line.split(' ')[0])).toEqual(['GET', 'GET', 'PUT']);
});

it('adds a document when the server has given it an ID', async () => {
  const { requests, trees, shown } = await start();
  const created = trees.create('s', 'a');
  await settle();
  expect(shown()).toEqual(['a', 'b', 'c']);
  await requests[1]?.answer(201, { ...node('d', 'a'), spaceId: 's', isDeleted: false });
  expect(await created).toMatchObject({ ok: true, data: { id: 'd' } });
  expect(trees.get('s').nodes?.at(-1)).toEqual(node('d', 'a'));
});

it('forgets the documents when they may not be seen any more, but not when it is offline', async () => {
  const { requests, trees, shown } = await start();
  trees.reloadAll();
  await settle();
  await requests[1]?.answer(500, { code: 'internal' });
  expect(shown()).toEqual(['a', 'b', 'c']);
  expect(trees.get('s').failure?.code).toBe('internal');
  trees.reloadAll();
  await settle();
  await requests[2]?.answer(403, { code: 'forbidden' });
  expect(trees.get('s')).toMatchObject({ nodes: null, failure: { code: 'forbidden' } });
});
