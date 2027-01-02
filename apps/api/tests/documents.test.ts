// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { testServer } from './server.ts';

interface Node {
  id: string;
  parentId: string | null;
  title: string;
}
interface Entry {
  id: string;
  spaceId: string;
  title: string;
  deletedAt: string;
  descendants: number;
}

/** A server with one private space and what its administrator does there. */
async function setUp() {
  const server = await testServer();
  const { cookie } = await server.person('ws_owner');
  const space = await server.space(cookie);
  const act = (method: 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT', url: string, body?: object) =>
    server.call(method, url, { cookie, ...(body && { body }) });
  return {
    server,
    cookie,
    space,
    act,
    add: (title: string, parentId: string | null = null) =>
      server.document(cookie, space, title, parentId),
    move: (id: string, parentId: string | null, afterId: string | null) =>
      act('PUT', `/api/documents/${id}/place`, { parentId, afterId }),
    remove: async (id: string) => (await act('DELETE', `/api/documents/${id}`)).status,
    restore: (id: string) => act('POST', `/api/trash/${id}/restore`),
    purge: async (id: string) => (await act('DELETE', `/api/trash/${id}`)).status,
    trash: async () => (await act('GET', '/api/trash')).body as unknown as Entry[],
    /** The titles of the tree, such as `a(b c(d)) e`. */
    tree: async (): Promise<string> => {
      const { body } = await act('GET', `/api/spaces/${space}/documents`);
      const nodes = body as unknown as Node[];
      const print = (parent: string | null): string =>
        nodes
          .filter(({ parentId }) => parentId === parent)
          .map(({ id, title }) => {
            const below = print(id);
            return below ? `${title}(${below})` : title;
          })
          .join(' ');
      return print(null);
    },
    /** The version of every row. It changes whenever something writes the row. */
    versions: async (): Promise<Map<string, string>> => {
      const { rows } = await sql<{ id: string; version: string }>`
        select id, xmin::text as version from documents`.execute(server.db);
      return new Map(rows.map(({ id, version }) => [id, version]));
    },
    [Symbol.asyncDispose]: () => server[Symbol.asyncDispose](),
  };
}

describe('documents (FR-2.2)', () => {
  it('are added at the end, at any depth', async () => {
    await using test = await setUp();
    const { add, act, space, tree } = test;
    const { status, body } = await act('POST', `/api/spaces/${space}/documents`, {});
    expect(status).toBe(201);
    expect(body).toEqual({
      ...{ id: body?.id, spaceId: space, parentId: null, title: '', isDeleted: false },
    });
    await act('PATCH', `/api/documents/${String(body?.id)}`, { title: ' 甲 ' });
    let parent = await add('b');
    await add('c');
    for (const title of ['d', 'e', 'f']) parent = await add(title, parent);
    expect(await tree()).toBe('甲 b(d(e(f))) c');
  });

  it('have a title of up to 200 characters in one line', async () => {
    await using test = await setUp();
    const { add, act } = test;
    const id = await add('a');
    const rename = async (title: unknown) =>
      (await act('PATCH', `/api/documents/${id}`, { title })).status;
    for (const title of ['', '   ', '𠮷'.repeat(200)]) expect(await rename(title)).toBe(204);
    for (const title of ['x'.repeat(201), 'a\nb', 'a\0b', null, 1]) {
      expect(await rename(title), String(title)).toBe(400);
    }
    expect((await act('GET', `/api/documents/${id}`)).body).toMatchObject({
      title: '𠮷'.repeat(200),
    });
  });

  it('can only be below a document of the same space', async () => {
    await using test = await setUp();
    const { server, cookie, space, act, add, move, remove, tree } = test;
    const other = await server.document(cookie, await server.space(cookie));
    const gone = await add('gone');
    await remove(gone);
    const a = await add('a');
    for (const parentId of [other, gone, randomUUID()]) {
      const conflict = { status: 409, body: { code: 'tree_changed' } };
      expect(await act('POST', `/api/spaces/${space}/documents`, { parentId })).toMatchObject(
        conflict,
      );
      expect(await move(a, parentId, null)).toMatchObject(conflict);
    }
    expect(await tree()).toBe('a');
  });

  it('do not open for people who do not belong to the space (QA 1)', async () => {
    await using test = await setUp();
    const { server, space, add } = test;
    const id = await add('Plan nobody knows');
    const { cookie } = await server.person('ws_member');
    for (const url of [`/api/documents/${id}`, `/api/spaces/${space}/documents`]) {
      const answer = await server.call('GET', url, { cookie });
      expect(answer).toMatchObject({ status: 403, body: { code: 'forbidden' } });
    }
    expect(server.log.join('')).not.toContain('nobody knows');
  });

  it('can only be read in an archived space', async () => {
    await using test = await setUp();
    const { server, cookie, space, act, add, move, remove, restore, purge, trash, tree } = test;
    const [a, b, gone] = [await add('a'), await add('b'), await add('gone')];
    await remove(gone);
    await act('PUT', `/api/spaces/${space}/archived`, { archived: true });
    expect((await move(a, b, null)).status).toBe(403);
    expect((await act('PATCH', `/api/documents/${a}`, { title: 'x' })).status).toBe(403);
    expect(await remove(a)).toBe(403);
    await expect(server.document(cookie, space)).rejects.toThrow('403');
    expect((await act('DELETE', `/api/spaces/${space}/trash`)).status).toBe(403);
    expect(await trash()).toEqual([]);
    expect(await tree()).toBe('a b');
    await act('PUT', `/api/spaces/${space}/archived`, { archived: false });
    expect((await restore(gone)).status).toBe(200);
    expect(await purge(gone)).toBe(404);
  });
});

describe('moving (FR-2.2)', () => {
  it('puts a document with everything below it anywhere, and writes one row', async () => {
    await using test = await setUp();
    const { add, move, tree, versions } = test;
    const [a, b, c] = [await add('a'), await add('b'), await add('c')];
    const d = await add('d', a);
    await add('e', d);
    const steps: [Parameters<typeof move>, string][] = [
      [[c, null, null], 'c a(d(e)) b'],
      [[c, null, a], 'a(d(e)) c b'],
      [[c, null, b], 'a(d(e)) b c'],
      [[c, null, b], 'a(d(e)) b c'],
      [[d, b, null], 'a b(d(e)) c'],
      [[c, b, d], 'a b(d(e) c)'],
      [[a, d, null], 'b(d(a e) c)'],
      [[b, null, null], 'b(d(a e) c)'],
    ];
    for (const [[id, ...target], result] of steps) {
      const before = await versions();
      expect((await move(id, ...target)).status).toBe(204);
      expect(await tree()).toBe(result);
      const after = await versions();
      expect([...after.keys()].filter((key) => after.get(key) !== before.get(key))).toEqual([id]);
    }
  });

  it('never puts a document below itself', async () => {
    await using test = await setUp();
    const { add, move, tree } = test;
    const a = await add('a');
    const b = await add('b', a);
    const c = await add('c', b);
    for (const target of [a, b, c]) {
      expect(await move(a, target, null)).toMatchObject({ status: 409, body: { code: 'cycle' } });
    }
    expect(await tree()).toBe('a(b(c))');
  });

  it('refuses a neighbour that is somewhere else', async () => {
    await using test = await setUp();
    const { add, move, remove, tree } = test;
    const [a, b] = [await add('a'), await add('b')];
    const c = await add('c', a);
    const gone = await add('gone');
    await remove(gone);
    for (const neighbour of [b, c, gone, randomUUID()]) {
      // Its own place is no neighbour either.
      expect(await move(b, null, neighbour)).toMatchObject({
        status: 409,
        body: { code: 'tree_changed' },
      });
    }
    expect(await tree()).toBe('a(c) b');
  });

  it('gives the same tree as a simple model after many random moves', async () => {
    await using test = await setUp();
    const { space, act, add, move } = test;
    const children = new Map<string | null, string[]>([[null, []]]);
    const ids: string[] = [];
    const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)] as T;
    for (let index = 0; index < 30; index += 1) {
      const parent = pick([null, ...ids]);
      const id = await add(String(index), parent);
      ids.push(id);
      children.set(id, []);
      children.get(parent)?.push(id);
    }
    const isWithin = (id: string, ancestor: string): boolean =>
      id === ancestor || (children.get(ancestor) ?? []).some((child) => isWithin(id, child));
    let cycles = 0;
    for (let step = 0; step < 150; step += 1) {
      const id = pick(ids);
      const parent = pick([null, ...ids]);
      const isCycle = parent !== null && isWithin(parent, id);
      const neighbours = (children.get(parent) ?? []).filter((other) => other !== id);
      const after = pick([null, ...neighbours]);
      expect((await move(id, parent, after)).status).toBe(isCycle ? 409 : 204);
      if (isCycle) {
        cycles += 1;
        continue;
      }
      for (const [key, list] of children) {
        children.set(
          key,
          list.filter((other) => other !== id),
        );
      }
      neighbours.splice(after === null ? 0 : neighbours.indexOf(after) + 1, 0, id);
      children.set(parent, neighbours);
    }
    expect(cycles).toBeGreaterThan(0);
    const { body } = await act('GET', `/api/spaces/${space}/documents`);
    const nodes = body as unknown as Node[];
    expect(nodes).toHaveLength(ids.length);
    for (const [parent, list] of children) {
      expect(nodes.filter(({ parentId }) => parentId === parent).map(({ id }) => id)).toEqual(list);
    }
  });

  it('keeps the tree whole when people change it at the same moment', async () => {
    await using test = await setUp();
    const { add, move, tree } = test;
    const [a, b] = [await add('a'), await add('b')];
    for (let round = 0; round < 10; round += 1) {
      const answers = await Promise.all([move(a, b, null), move(b, a, null)]);
      expect(answers.map(({ status }) => status).sort()).toEqual([204, 409]);
      await move(a, null, null);
      await move(b, null, a);
    }
    await Promise.all(Array.from({ length: 10 }, () => add('x')));
    expect(await tree()).toBe(`a b${' x'.repeat(10)}`);
  });
});

it('refuses a change when the role is taken away while it waits', async () => {
  await using test = await setUp();
  const { server, space, add, tree } = test;
  const ada = await server.person('ws_member');
  await server.setSpaceRole(space, ada.id, 'editor');
  const id = await add('a');
  const waiting = await server.db.transaction().execute(async (transaction) => {
    await sql`select from spaces for update`.execute(transaction);
    const answer = server.call('DELETE', `/api/documents/${id}`, { cookie: ada.cookie });
    await expect
      .poll(async () => {
        const { rows } = await sql`
          select from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`.execute(server.db);
        return rows.length;
      })
      .toBe(1);
    await transaction.updateTable('space_members').set({ role: 'viewer' }).execute();
    return { answer };
  });
  expect((await waiting.answer).status).toBe(403);
  expect(await tree()).toBe('a');
});

describe('the recycle bin (FR-2.3)', () => {
  it('takes a document with everything below it, and gives it back', async () => {
    await using test = await setUp();
    const { space, add, act, remove, restore, trash, tree } = test;
    await add('a');
    const b = await add('b');
    await add('e');
    const c = await add('c', b);
    await add('d', c);
    expect(await remove(b)).toBe(204);
    expect(await tree()).toBe('a e');
    const entries = await trash();
    expect(entries).toEqual([
      { id: b, spaceId: space, title: 'b', deletedAt: entries[0]?.deletedAt, descendants: 2 },
    ]);
    expect(Math.abs(Date.parse(entries[0]?.deletedAt ?? '') - Date.now())).toBeLessThan(60_000);

    // It can still be looked at, but nothing else.
    expect((await act('GET', `/api/documents/${c}`)).body).toMatchObject({ isDeleted: true });
    expect((await act('PATCH', `/api/documents/${c}`, { title: 'x' })).status).toBe(404);
    expect(await remove(b)).toBe(404);
    // It went with its parent, so it is not an entry.
    expect((await restore(c)).status).toBe(404);

    expect(await restore(b)).toMatchObject({
      status: 200,
      body: { id: b, parentId: null, isDeleted: false },
    });
    expect(await tree()).toBe('a b(c(d)) e');
    expect(await trash()).toEqual([]);
    expect((await restore(b)).status).toBe(404);
  });

  it('keeps apart what was deleted apart', async () => {
    await using test = await setUp();
    const { add, remove, restore, trash, tree } = test;
    const a = await add('a');
    const b = await add('b', a);
    await add('c', b);
    await add('d', a);
    await remove(b);
    await remove(a);
    expect((await trash()).map(({ title, descendants }) => [title, descendants])).toEqual([
      ['a', 1],
      ['b', 1],
    ]);
    await restore(a);
    expect(await tree()).toBe('a(d)');
    expect((await restore(b)).body).toMatchObject({ parentId: a });
    expect(await tree()).toBe('a(b(c) d)');
  });

  it('gives a document back to the end of the space when its parent is deleted', async () => {
    await using test = await setUp();
    const { add, remove, restore, purge, trash, tree } = test;
    const a = await add('a');
    const b = await add('b', a);
    await add('c', b);
    const d = await add('d', a);
    await add('e');
    await remove(b);
    await remove(d);
    await remove(a);
    expect((await restore(b)).body).toMatchObject({ parentId: null });
    expect(await tree()).toBe('e b(c)');
    // Also when the parent does not exist any more.
    expect(await purge(a)).toBe(204);
    expect((await trash()).map(({ title }) => title)).toEqual(['d']);
    expect((await restore(d)).body).toMatchObject({ parentId: null });
    expect((await tree()).split(' ').sort()).toEqual(['b(c)', 'd', 'e']);
  });

  it('gives a document back next to what took its place', async () => {
    await using test = await setUp();
    const { server, add, move, remove, restore, tree } = test;
    const [a, b] = [await add('a'), await add('b')];
    await add('c');
    await remove(b);
    const x = await add('x');
    await move(x, null, a);
    const positions = await server.db
      .selectFrom('documents')
      .select('position')
      .where('id', 'in', [b, x])
      .execute();
    expect(positions[0]).toEqual(positions[1]);
    expect((await restore(b)).status).toBe(200);
    expect(await tree()).toBe('a x b c');
  });

  it('deletes for good only what is in it', async () => {
    await using test = await setUp();
    const { server, space, act, add, remove, purge, trash, tree } = test;
    const a = await add('a');
    const b = await add('b', a);
    await add('c', b);
    expect(await purge(a)).toBe(404);
    await remove(b);
    expect(await purge(b)).toBe(204);
    expect((await act('GET', `/api/documents/${b}`)).status).toBe(404);
    expect(await server.db.selectFrom('documents').select('id').execute()).toEqual([{ id: a }]);

    const other = await server.space(test.cookie);
    await remove(await server.document(test.cookie, other, 'other'));
    for (const title of ['x', 'y']) await remove(await add(title, a));
    expect((await act('DELETE', `/api/spaces/${space}/trash`)).status).toBe(204);
    expect((await trash()).map(({ title }) => title)).toEqual(['other']);
    expect(await tree()).toBe('a');
  });

  it('shows what somebody may restore, in all spaces', async () => {
    await using test = await setUp();
    const { server, cookie, space, add, act, remove, trash } = test;
    const ada = await server.person('ws_member');
    const [first, second] = [await add('first'), await add('second')];
    await remove(first);
    await remove(second);
    const other = await server.space(cookie, { visibility: 'public' });
    await remove(await server.document(cookie, other, 'third'));
    const titles = async () => {
      const { body } = await server.call('GET', '/api/trash', { cookie: ada.cookie });
      return (body as unknown as Entry[]).map(({ title }) => title);
    };
    expect((await trash()).map(({ title }) => title)).toEqual(['third', 'second', 'first']);
    expect(await titles()).toEqual([]);
    await server.setSpaceRole(space, ada.id, 'editor');
    expect(await titles()).toEqual(['second', 'first']);
    await server.setSpaceRole(space, ada.id, 'viewer');
    expect(await titles()).toEqual([]);
    const answer = await server.call('GET', `/api/documents/${first}`, { cookie: ada.cookie });
    expect(answer.status).toBe(404);
    await act('PATCH', `/api/spaces/${other}`, { defaultRole: 'editor' });
    expect(await titles()).toEqual(['third']);
  });

  it('records what happens, without the titles (5.3)', async () => {
    await using test = await setUp();
    const { server, space, act, add, remove, restore, purge } = test;
    const a = await add('secret');
    await add('hidden', a);
    await remove(a);
    await restore(a);
    await remove(a);
    await purge(a);
    await act('DELETE', `/api/spaces/${space}/trash`);
    const lines = server.log.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(
      lines
        .filter(({ audit }) => /^(?:document|trash)_/.test(String(audit)))
        .map(({ audit, documentId, spaceId, count }) => [audit, documentId ?? spaceId, count]),
    ).toEqual([
      ['document_deleted', a, 2],
      ['document_restored', a, 2],
      ['document_deleted', a, 2],
      ['document_purged', a, 2],
      ['trash_emptied', space, 0],
    ]);
    expect(server.log.join('')).not.toMatch(/secret|hidden/);
  });
});
