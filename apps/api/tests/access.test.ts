// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { randomUUID } from 'node:crypto';
import type { SpaceRole } from '@kb/db';
import { describe, expect, it } from 'vitest';
import { testServer } from './server.ts';

/** Every route and the people who get past the access check. A new route must be added here. */
const PUBLIC = ['nobody', 'ws_member', 'ws_admin', 'ws_owner'];
const SESSION = ['ws_member', 'ws_admin', 'ws_owner'];
const ADMINS = ['ws_admin', 'ws_owner'];
const OWNER = ['ws_owner'];
const ROUTES = [
  ['GET', '/api/auth/options', PUBLIC],
  ['POST', '/api/auth/invitation', PUBLIC],
  ['POST', '/api/auth/sign-up', PUBLIC],
  ['POST', '/api/auth/sign-in', PUBLIC],
  ['POST', '/api/auth/request-password-reset', PUBLIC],
  ['POST', '/api/auth/reset-password', PUBLIC],
  ['GET', '/api/auth/session', SESSION],
  ['POST', '/api/auth/sign-out', SESSION],
  ['GET', '/api/members', ADMINS],
  ['GET', '/api/invitations', ADMINS],
  ['POST', '/api/invitations', ADMINS],
  ['DELETE', '/api/invitations/:id', ADMINS],
  ['GET', '/api/invite-code', ADMINS],
  ['POST', '/api/invite-code', ADMINS],
  ['DELETE', '/api/invite-code', ADMINS],
  ['POST', '/api/members/:id/deactivate', ADMINS],
  ['POST', '/api/members/:id/reactivate', ADMINS],
  ['POST', '/api/members/:id/reset-link', ADMINS],
  ['PUT', '/api/members/:id/role', OWNER],
  ['POST', '/api/members/:id/transfer-ownership', OWNER],
  ['GET', '/api/people', SESSION],
  ['GET', '/api/spaces', SESSION],
  ['POST', '/api/spaces', SESSION],
  ['GET', '/api/trash', SESSION],
  ['GET', '/api/orphaned-spaces', OWNER],
  ['POST', '/api/orphaned-spaces/:spaceId/admin', OWNER],
] as const;

/** The same for what happens in a space, by the role there. Everybody here is a `ws_member`. */
const READERS = ['viewer', 'commenter', 'editor', 'admin'];
const WRITERS = ['editor', 'admin'];
const MANAGERS = ['admin'];
const SPACE_ROUTES = [
  ['GET', '/api/spaces/:spaceId', READERS],
  ['PATCH', '/api/spaces/:spaceId', MANAGERS],
  ['PUT', '/api/spaces/:spaceId/archived', MANAGERS],
  ['PUT', '/api/spaces/:spaceId/pinned', READERS],
  ['POST', '/api/spaces/:spaceId/join', READERS],
  ['POST', '/api/spaces/:spaceId/leave', READERS],
  ['GET', '/api/spaces/:spaceId/members', MANAGERS],
  ['PUT', '/api/spaces/:spaceId/members/:userId', MANAGERS],
  ['DELETE', '/api/spaces/:spaceId/members/:userId', MANAGERS],
  ['GET', '/api/spaces/:spaceId/documents', READERS],
  ['POST', '/api/spaces/:spaceId/documents', WRITERS],
  ['DELETE', '/api/spaces/:spaceId/trash', MANAGERS],
  ['GET', '/api/documents/:documentId', READERS],
  ['PATCH', '/api/documents/:documentId', WRITERS],
  ['PUT', '/api/documents/:documentId/place', WRITERS],
  ['DELETE', '/api/documents/:documentId', WRITERS],
  ['POST', '/api/trash/:documentId/restore', WRITERS],
  ['DELETE', '/api/trash/:documentId', MANAGERS],
] as const;

it('knows every route', async () => {
  await using server = await testServer();
  await server.app.ready();
  const tree = server.app.printRoutes({ commonPrefix: false, includeHooks: false });
  const count = [...tree.matchAll(/\(([A-Z, ]+)\)/g)]
    .flatMap((match) => match[1]?.split(', ') ?? [])
    .filter((method) => method !== 'HEAD').length;
  const all = [...ROUTES, ...SPACE_ROUTES];
  expect(count, tree).toBe(all.length + 1); // and /healthz
  for (const [method, url] of all) {
    expect(server.app.hasRoute({ method, url }), `${method} ${url}`).toBe(true);
  }
});

it('refuses to add a route that does not say who may call it', async () => {
  await using server = await testServer();
  const message = 'does not say who may call it';
  expect(() => server.app.get('/api/forgotten', () => 'x')).toThrow(message);
  // Nobody could tell which space or document is meant.
  const config = { access: 'documents.read' } as const;
  for (const url of ['/api/other', '/api/other/:id', '/api/other/:spaceIds']) {
    expect(() => server.app.get(url, { config }, () => 'x')).toThrow(message);
  }
});

it('lets exactly the right people call every route', async () => {
  await using server = await testServer();
  const people = {
    nobody: '',
    ws_owner: (await server.person('ws_owner')).cookie,
    ws_admin: (await server.person('ws_admin')).cookie,
    ws_member: (await server.person('ws_member')).cookie,
  };
  for (const [method, url, allowed] of ROUTES) {
    if (url === '/api/auth/sign-out') continue; // it would end the session
    for (const [who, cookie] of Object.entries(people)) {
      // The input is wrong or names nobody, so that nothing changes.
      const { status, body } = await server.call(method, url.replace(/:\w+/, randomUUID()), {
        cookie,
        ...(method !== 'GET' && url !== '/api/invite-code' && { body: {} }),
      });
      const refused = body?.code === 'signed_out' || body?.code === 'forbidden';
      expect(refused, `${who}: ${method} ${url} gave ${String(status)}`).toBe(
        !allowed.includes(who),
      );
      if (refused) expect(status).toBe(who === 'nobody' ? 401 : 403);
    }
  }
});

it('lets exactly the right people call every route of a space', async () => {
  await using server = await testServer();
  const owner = await server.person('ws_owner');
  const space = await server.space(owner.cookie);
  const people: Record<string, string> = {
    nobody: '',
    // PRD 3.2: not even the owner of the workspace gets into a private space.
    stranger: (await server.person('ws_admin')).cookie,
  };
  for (const role of READERS) {
    const { id, cookie } = await server.person('ws_member');
    await server.setSpaceRole(space, id, role as SpaceRole);
    people[role] = cookie;
  }
  for (const [method, url, allowed] of SPACE_ROUTES) {
    for (const [who, cookie] of Object.entries(people)) {
      const isLeaving = url.endsWith('/leave');
      const document = await server.document(owner.cookie, space);
      const isInTrash = url.startsWith('/api/trash/');
      if (isInTrash) {
        await server.call('DELETE', `/api/documents/${document}`, { cookie: owner.cookie });
      }
      const path = url
        .replace(':spaceId', space)
        .replace(':documentId', document)
        .replace(':userId', randomUUID());
      const { status, body } = await server.call(method, path, {
        cookie,
        // Fields that do not exist, so that nothing changes.
        ...((['PUT', 'PATCH'].includes(method) || url.endsWith('/documents')) &&
          method !== 'GET' && { body: { wrong: true } }),
      });
      const mayRead = READERS.includes(who);
      // For those who may not use the recycle bin, what is in it is gone.
      const refused =
        body?.code === 'signed_out' ||
        body?.code === 'forbidden' ||
        (isInTrash && mayRead && body?.code === 'not_found');
      expect(refused, `${who}: ${method} ${url} gave ${String(status)}`).toBe(
        !(allowed as readonly string[]).includes(who),
      );
      if (refused) expect(status).toBe(who === 'nobody' ? 401 : isInTrash && mayRead ? 404 : 403);
      if (isLeaving && !refused) {
        const { id } = await server.userOf(cookie);
        await server.setSpaceRole(space, id, who as SpaceRole);
      }
    }
    expect(
      (
        await server.call(
          method,
          url.replaceAll(/:\w+/g, () => randomUUID()),
          { cookie: owner.cookie, ...(['PUT', 'PATCH'].includes(method) && { body: {} }) },
        )
      ).status,
    ).toBe(404);
  }
});

it('takes a changed role into account at once', async () => {
  await using server = await testServer();
  await server.person('ws_owner');
  const { id, cookie } = await server.person('ws_admin');
  expect((await server.call('GET', '/api/members', { cookie })).status).toBe(200);
  await server.db
    .updateTable('workspace_members')
    .set({ role: 'ws_member' })
    .where('user_id', '=', id)
    .execute();
  expect((await server.call('GET', '/api/members', { cookie })).status).toBe(403);
});

it('refuses when the role cannot be read', async () => {
  await using server = await testServer();
  const { cookie } = await server.person('ws_owner');
  const space = await server.space(cookie);
  await server.database.asOwner('alter table space_members rename to gone');
  expect((await server.call('GET', `/api/spaces/${space}`, { cookie })).status).toBe(500);
  await server.database.asOwner('alter table workspace_members rename to gone_too');
  expect((await server.call('GET', '/api/members', { cookie })).status).toBe(500);
});

describe.each([...ROUTES, ...SPACE_ROUTES].filter(([method]) => method !== 'GET'))(
  '%s %s',
  (method, url) => {
    it('refuses requests from other sites', async () => {
      await using server = await testServer();
      const { cookie } = await server.person('ws_owner');
      for (const origin of [
        '',
        'null',
        'https://evil.example',
        'https://kb.example.org.evil.example',
      ]) {
        expect(await server.call(method, url, { cookie, origin })).toMatchObject({
          status: 403,
          body: { code: 'wrong_origin' },
        });
      }
      expect((await server.call('GET', '/api/auth/session', { cookie })).status).toBe(200);
    });
  },
);

it.each(['__Secure-kb.session_token=made.up', 'kb.session_token=x'])(
  'refuses the cookie %s',
  async (cookie) => {
    await using server = await testServer();
    expect((await server.call('POST', '/api/auth/sign-out', { cookie })).status).toBe(401);
  },
);
