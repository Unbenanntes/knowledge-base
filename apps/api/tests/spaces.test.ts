// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { testServer } from './server.ts';

type Server = Awaited<ReturnType<typeof testServer>>;
interface Listed {
  id: string;
  name: string;
  role: string;
  isPinned: boolean;
  isMember: boolean;
  isArchived: boolean;
}

const list = async (server: Server, cookie: string) =>
  (await server.call('GET', '/api/spaces', { cookie })).body as unknown as Listed[];
const names = async (server: Server, cookie: string) =>
  (await list(server, cookie)).map(({ name }) => name);

describe('creating and changing (FR-2.1)', () => {
  it('takes a name alone and keeps the space private', async () => {
    await using server = await testServer();
    await server.person('ws_owner');
    const { cookie } = await server.person('ws_member');
    const created = await server.call('POST', '/api/spaces', {
      cookie,
      body: { name: '  设计组 ' },
    });
    expect(created).toMatchObject({
      status: 201,
      body: {
        name: '设计组',
        icon: null,
        description: null,
        visibility: 'private',
        defaultRole: 'viewer',
        role: 'admin',
        isMember: true,
        isPinned: false,
        isArchived: false,
      },
    });
    expect(created.body).not.toHaveProperty('workspaceRole');
  });

  it('accepts names of 1 to 50 characters, one emoji and a description', async () => {
    await using server = await testServer();
    const { cookie } = await server.person('ws_owner');
    const create = async (body: object) =>
      (await server.call('POST', '/api/spaces', { cookie, body: { name: 'x', ...body } })).status;
    expect(await create({ name: '库'.repeat(50) })).toBe(201);
    expect(await create({ name: '𠮷'.repeat(50) })).toBe(201);
    for (const icon of ['📚', '👩🏽‍💻', '🇩🇪', '1️⃣']) expect(await create({ icon })).toBe(201);
    expect(await create({ icon: null, description: '第一行\n第二行' })).toBe(201);

    for (const name of ['', '   ', '库'.repeat(51), 'a\nb'])
      expect(await create({ name })).toBe(400);
    for (const icon of ['', 'A', '📚📚', '<b>']) {
      expect(await create({ icon }), icon).toBe(400);
    }
    expect(await create({ description: 'x'.repeat(501) })).toBe(400);
    expect(await create({ visibility: 'secret' })).toBe(400);
    expect(await create({ defaultRole: 'admin' })).toBe(400);
  });

  it('changes only the given settings', async () => {
    await using server = await testServer();
    const { cookie } = await server.person('ws_owner');
    const id = await server.space(cookie, { name: 'Old', icon: '📚', description: 'text' });
    const patch = (body: object) => server.call('PATCH', `/api/spaces/${id}`, { cookie, body });
    expect((await patch({ name: ' New ', description: null })).status).toBe(204);
    expect((await patch({ visibility: 'public', defaultRole: 'editor' })).status).toBe(204);
    expect((await patch({})).status).toBe(204);
    expect((await server.call('GET', `/api/spaces/${id}`, { cookie })).body).toMatchObject({
      name: 'New',
      icon: '📚',
      description: null,
      visibility: 'public',
      defaultRole: 'editor',
    });
    const entry = server.log.find(
      (line) => line.includes('"space_changed"') && line.includes('public'),
    );
    expect(entry).toContain('"defaultRole":"editor"');
    expect(server.log.join('')).not.toContain('New');
  });
});

describe('who sees what (FR-2.1)', () => {
  it('lists private spaces only for their members', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const ada = await server.person('ws_member');
    const secret = await server.space(ada.cookie, { name: 'Secret' });
    await server.space(ada.cookie, { name: 'Open', visibility: 'public' });
    expect(await names(server, ada.cookie)).toEqual(['Open', 'Secret']);
    expect(await names(server, owner.cookie)).toEqual(['Open']);
    expect(
      await server.call('GET', `/api/spaces/${secret}`, { cookie: owner.cookie }),
    ).toMatchObject({
      status: 403,
      body: { code: 'forbidden' },
    });
  });

  it('puts pinned spaces first, for each person on their own', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const ada = await server.person('ws_member');
    await server.space(owner.cookie, { name: 'A', visibility: 'public' });
    const b = await server.space(owner.cookie, { name: 'B', visibility: 'public' });
    const pin = (pinned: boolean) =>
      server.call('PUT', `/api/spaces/${b}/pinned`, { cookie: ada.cookie, body: { pinned } });
    expect((await pin(true)).status).toBe(204);
    expect((await pin(true)).status).toBe(204);
    expect(await names(server, ada.cookie)).toEqual(['B', 'A']);
    expect(await names(server, owner.cookie)).toEqual(['A', 'B']);
    await pin(false);
    expect(await names(server, ada.cookie)).toEqual(['A', 'B']);
  });

  it('lists everybody who can be added, without the deactivated', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const ada = await server.person('ws_member');
    const bob = await server.person('ws_member');
    await server.call('POST', `/api/members/${bob.id}/deactivate`, { cookie: owner.cookie });
    const { body } = await server.call('GET', '/api/people', { cookie: ada.cookie });
    const people = body as unknown as { id: string }[];
    expect(people.map(({ id }) => id).sort()).toEqual([owner.id, ada.id].sort());
    expect(Object.keys(people[0] ?? {}).sort()).toEqual(['email', 'id', 'name']);
  });
});

describe('joining and leaving (PRD 3.1)', () => {
  it('keeps those who joined when the space becomes private', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const ada = await server.person('ws_member');
    const bob = await server.person('ws_member');
    const id = await server.space(owner.cookie, { visibility: 'public', defaultRole: 'editor' });
    expect(
      (await server.call('POST', `/api/spaces/${id}/join`, { cookie: ada.cookie })).status,
    ).toBe(204);
    expect(await list(server, ada.cookie)).toMatchObject([{ isMember: true, role: 'editor' }]);
    expect(await list(server, bob.cookie)).toMatchObject([{ isMember: false, role: 'editor' }]);

    await server.call('PATCH', `/api/spaces/${id}`, {
      cookie: owner.cookie,
      body: { visibility: 'private' },
    });
    expect(await list(server, ada.cookie)).toMatchObject([{ id, role: 'editor' }]);
    expect(await list(server, bob.cookie)).toEqual([]);

    expect(
      (await server.call('POST', `/api/spaces/${id}/leave`, { cookie: ada.cookie })).status,
    ).toBe(204);
    expect(await list(server, ada.cookie)).toEqual([]);
  });

  it('does not change the role of a member who joins again', async () => {
    await using server = await testServer();
    const { id: userId, cookie } = await server.person('ws_owner');
    const id = await server.space(cookie, { visibility: 'public' });
    await server.call('POST', `/api/spaces/${id}/join`, { cookie });
    expect(await list(server, cookie)).toMatchObject([{ role: 'admin' }]);
    expect(userId).toBeTruthy();
  });

  it('does not let anybody gain rights by leaving, or leave a space without a manager', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const ada = await server.person('ws_member');
    const id = await server.space(owner.cookie, { visibility: 'public', defaultRole: 'editor' });
    await server.setSpaceRole(id, ada.id, 'viewer');
    const leave = async (cookie: string) =>
      (await server.call('POST', `/api/spaces/${id}/leave`, { cookie })).body?.code;
    expect(await leave(ada.cookie)).toBe('forbidden');
    expect(await leave(owner.cookie)).toBe('last_admin');
    await server.setSpaceRole(id, ada.id, 'admin');
    expect(await leave(owner.cookie)).toBeUndefined();
    expect(await leave(owner.cookie)).toBe('not_found');
  });
});

describe('members of a space (PRD 3.2)', () => {
  it('can be added, changed and removed by an administrator', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const ada = await server.person('ws_member');
    const id = await server.space(owner.cookie);
    const set = (role: string, userId = ada.id) =>
      server.call('PUT', `/api/spaces/${id}/members/${userId}`, {
        cookie: owner.cookie,
        body: { role },
      });
    const read = (cookie: string) => server.call('GET', `/api/spaces/${id}`, { cookie });
    expect((await read(ada.cookie)).status).toBe(403);
    expect((await set('commenter')).status).toBe(204);
    expect((await read(ada.cookie)).body).toMatchObject({ role: 'commenter' });
    expect((await set('editor')).status).toBe(204);
    const { body } = await server.call('GET', `/api/spaces/${id}/members`, {
      cookie: owner.cookie,
    });
    expect(body).toHaveLength(2);
    expect(body).toContainEqual({
      id: ada.id,
      name: 'Test',
      email: ada.email,
      role: 'editor',
      deactivatedAt: null,
    });
    expect((await set('owner')).status).toBe(400);
    expect((await set('editor', crypto.randomUUID())).status).toBe(404);

    const remove = () =>
      server.call('DELETE', `/api/spaces/${id}/members/${ada.id}`, { cookie: owner.cookie });
    expect((await remove()).status).toBe(204);
    expect((await read(ada.cookie)).status).toBe(403);
    expect((await remove()).status).toBe(404);
    const events = server.log.flatMap(
      (line) => /"audit":"(space_member\w+)"/.exec(line)?.[1] ?? [],
    );
    expect(events).toEqual(['space_member_set', 'space_member_set', 'space_member_removed']);
  });

  it('always include an administrator', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const ada = await server.person('ws_member');
    const id = await server.space(owner.cookie);
    const url = `/api/spaces/${id}/members/${owner.id}`;
    const call = async (method: 'DELETE' | 'PUT', path: string) =>
      (
        await server.call(method, path, {
          cookie: owner.cookie,
          ...(method === 'PUT' && { body: { role: 'editor' } }),
        })
      ).body?.code;
    expect(await call('PUT', url)).toBe('last_admin');
    expect(await call('DELETE', url)).toBe('last_admin');
    // Somebody who cannot sign in manages nothing.
    await server.setSpaceRole(id, ada.id, 'admin');
    await server.call('POST', `/api/members/${ada.id}/deactivate`, { cookie: owner.cookie });
    expect(await call('PUT', url)).toBe('last_admin');
    expect(await call('PUT', `/api/spaces/${id}/members/${ada.id}`)).toBe('deactivated');
    await server.call('POST', `/api/members/${ada.id}/reactivate`, { cookie: owner.cookie });
    expect(await call('PUT', url)).toBeUndefined();
  });

  it('keep an administrator when two of them step down at the same moment', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const ada = await server.person('ws_member');
    const id = await server.space(owner.cookie);
    for (let round = 0; round < 10; round += 1) {
      await server.setSpaceRole(id, owner.id, 'admin');
      await server.setSpaceRole(id, ada.id, 'admin');
      const answers = await Promise.all(
        [owner, ada].map(({ cookie }) =>
          server.call('POST', `/api/spaces/${id}/leave`, { cookie }),
        ),
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([204, 409]);
    }
  });
});

describe('archiving (PRD 3.1)', () => {
  it('is for managers, and for administrators of the workspace if the space is public', async () => {
    await using server = await testServer();
    await server.person('ws_owner');
    const admin = await server.person('ws_admin');
    const ada = await server.person('ws_member');
    const open = await server.space(ada.cookie, { visibility: 'public' });
    const secret = await server.space(ada.cookie);
    const archive = (id: string, cookie: string, archived = true) =>
      server.call('PUT', `/api/spaces/${id}/archived`, { cookie, body: { archived } });
    expect((await archive(secret, admin.cookie)).status).toBe(403);
    expect((await archive(secret, ada.cookie)).status).toBe(204);
    expect((await archive(open, admin.cookie)).status).toBe(204);
    expect(await list(server, admin.cookie)).toMatchObject([{ id: open, isArchived: true }]);
    expect((await archive(open, admin.cookie, false)).status).toBe(204);
    expect(await list(server, admin.cookie)).toMatchObject([{ id: open, isArchived: false }]);
  });
});

describe('spaces without an administrator (PRD 3.2)', () => {
  it('are shown to the owner of the workspace with names and members, and get a new one', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const admin = await server.person('ws_admin');
    const ada = await server.person('ws_member');
    const bob = await server.person('ws_member');
    const id = await server.space(ada.cookie, { name: 'Secret', description: 'hidden' });
    await server.setSpaceRole(id, bob.id, 'editor');
    await server.space(bob.cookie, { name: 'Fine' });
    const orphaned = (cookie = owner.cookie) =>
      server.call('GET', '/api/orphaned-spaces', { cookie });
    const assign = (userId: string, cookie = owner.cookie) =>
      server.call('POST', `/api/orphaned-spaces/${id}/admin`, { cookie, body: { userId } });

    expect((await orphaned()).body).toEqual([]);
    expect((await assign(owner.id)).body?.code).toBe('has_admin');

    await server.call('POST', `/api/members/${ada.id}/deactivate`, { cookie: owner.cookie });
    const { body } = await orphaned();
    expect(body).toMatchObject([{ id, name: 'Secret', visibility: 'private' }]);
    expect(JSON.stringify(body)).not.toContain('hidden');
    const [space] = body as unknown as { members: { id: string; role: string }[] }[];
    expect(space?.members.map((member) => member.id).sort()).toEqual([ada.id, bob.id].sort());
    // Until then the owner sees nothing else of it.
    expect((await server.call('GET', `/api/spaces/${id}`, { cookie: owner.cookie })).status).toBe(
      403,
    );
    expect((await orphaned(admin.cookie)).status).toBe(403);
    expect((await assign(bob.id, admin.cookie)).status).toBe(403);

    expect((await assign(ada.id)).body?.code).toBe('deactivated');
    expect((await assign(crypto.randomUUID())).status).toBe(404);
    expect((await assign(bob.id)).status).toBe(204);
    expect((await orphaned()).body).toEqual([]);
    expect(await list(server, bob.cookie)).toContainEqual(
      expect.objectContaining({ id, role: 'admin' }),
    );
    const entry = server.log.find((line) => line.includes('"space_admin_assigned"')) ?? '';
    expect(JSON.parse(entry)).toMatchObject({ userId: owner.id, spaceId: id, targetId: bob.id });
  });
});
