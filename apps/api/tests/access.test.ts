// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { testServer } from './server.ts';

/** Every route and who may call it. A new route must be added here. */
const ROUTES = [
  ['POST', '/api/auth/sign-up', 'public'],
  ['POST', '/api/auth/sign-in', 'public'],
  ['POST', '/api/auth/sign-out', 'session'],
  ['GET', '/api/auth/session', 'session'],
] as const;

it('knows every route', async () => {
  await using server = await testServer();
  await server.app.ready();
  const tree = server.app.printRoutes({ commonPrefix: false, includeHooks: false });
  const count = [...tree.matchAll(/\(([A-Z, ]+)\)/g)]
    .flatMap((match) => match[1]?.split(', ') ?? [])
    .filter((method) => method !== 'HEAD').length;
  expect(count, tree).toBe(ROUTES.length + 1); // and /healthz
  for (const [method, url] of ROUTES) expect(server.app.hasRoute({ method, url })).toBe(true);
});

it('refuses to add a route that does not say who may call it', async () => {
  await using server = await testServer();
  expect(() => server.app.get('/api/forgotten', () => 'x')).toThrow('does not say who may call it');
});

describe.each(ROUTES)('%s %s', (method, url, access) => {
  it.runIf(access === 'session')('needs a session', async () => {
    await using server = await testServer();
    for (const cookie of ['', '__Secure-kb.session_token=made.up', 'kb.session_token=x']) {
      expect(await server.call(method, url, { cookie })).toMatchObject({
        status: 401,
        body: { code: 'signed_out' },
      });
    }
  });

  it.runIf(method === 'POST')('refuses requests from other sites', async () => {
    await using server = await testServer();
    await server.signUp('first@example.org');
    const cookie = await server.cookieOf('first@example.org');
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
});
