// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { ORIGIN, PASSWORD, testServer } from './server.ts';

const audited = (log: string[]) =>
  log
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((entry) => 'audit' in entry);

describe('sign-up', () => {
  it('makes the first person the owner of a new workspace', async () => {
    await using server = await testServer();
    const { status, body } = await server.signUp('First@Example.org');
    expect(status).toBe(201);
    expect(await server.db.selectFrom('workspace_members').selectAll().execute()).toMatchObject([
      { user_id: body?.userId, role: 'ws_owner' },
    ]);
    expect(await server.db.selectFrom('users').select('email').execute()).toEqual([
      { email: 'first@example.org' },
    ]);
  });

  it('is closed to everybody else unless ALLOW_PUBLIC_SIGNUP is on', async () => {
    await using server = await testServer();
    await server.signUp('first@example.org');
    expect(await server.signUp('second@example.org')).toMatchObject({
      status: 403,
      body: { code: 'sign_up_closed' },
    });
    expect(await server.db.selectFrom('users').select('email').execute()).toHaveLength(1);
  });

  it('makes later people members', async () => {
    await using server = await testServer({ allowPublicSignup: true });
    await server.signUp('first@example.org');
    expect((await server.signUp('second@example.org')).status).toBe(201);
    const members = server.db.selectFrom('workspace_members').select('role').orderBy('created_at');
    expect(await members.execute()).toEqual([{ role: 'ws_owner' }, { role: 'ws_member' }]);
    expect(await server.db.selectFrom('workspaces').select('id').execute()).toHaveLength(1);
  });

  it.each([
    [true, 8],
    [false, 1],
  ])('has one owner when 8 people are first (public: %s)', async (allowPublicSignup, accounts) => {
    await using server = await testServer({ allowPublicSignup });
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => server.signUp(`person${String(i)}@example.org`)),
    );
    const members = await server.db.selectFrom('workspace_members').select('role').execute();
    expect(members).toHaveLength(accounts);
    expect(members.filter(({ role }) => role === 'ws_owner')).toHaveLength(1);
    expect(await server.db.selectFrom('workspaces').select('id').execute()).toHaveLength(1);
    expect(await server.db.selectFrom('users').select('id').execute()).toHaveLength(accounts);
  });

  it('refuses an address that has an account, in any case', async () => {
    await using server = await testServer({ allowPublicSignup: true });
    await server.signUp('first@example.org');
    expect(await server.signUp('FIRST@example.org', 'another pass 2')).toMatchObject({
      status: 409,
      body: { code: 'email_taken' },
    });
    expect((await server.signIn('first@example.org')).status).toBe(200);
  });

  it.each(['short1', 'onlyletters', '1234567890', '', 'a1'.repeat(65)])(
    'refuses the password %j',
    async (password) => {
      await using server = await testServer();
      expect((await server.signUp('first@example.org', password)).status).toBe(400);
    },
  );

  it.each(['密码密码密码密1', 'pässword1', 'a b c d 1'])(
    'accepts the password %j',
    async (password) => {
      await using server = await testServer();
      expect((await server.signUp('first@example.org', password)).status).toBe(201);
      expect((await server.signIn('first@example.org', password)).status).toBe(200);
    },
  );

  it.each([
    { name: ' ', email: 'a@example.org', password: PASSWORD },
    { name: 'a\u0000b', email: 'a@example.org', password: PASSWORD },
    { name: 'a', email: 'nobody', password: PASSWORD },
    { name: 'a', email: 'a..b@example.org', password: PASSWORD },
    { name: 'a', email: 'ä@example.org', password: PASSWORD },
    { name: 'a', email: ['a@example.org'], password: PASSWORD },
    { name: 'a', email: 'a@example.org', password: 12_345_678 },
    { name: 'a', email: 'a@example.org', password: PASSWORD, role: 'ws_owner' },
    { email: 'a@example.org', password: PASSWORD },
  ])('refuses the input %j', async (body) => {
    await using server = await testServer();
    expect((await server.call('POST', '/api/auth/sign-up', { body })).status).toBe(400);
    expect(await server.db.selectFrom('users').selectAll().execute()).toEqual([]);
  });

  it.each(['a+tag@example.org', "o'neil@example.org", 'A_b-c.d@sub.example-site.org'])(
    'creates an account for %s that can sign in',
    async (email) => {
      await using server = await testServer();
      expect((await server.signUp(email)).status).toBe(201);
      expect((await server.signIn(email)).status).toBe(200);
    },
  );

  it('stores the password as Argon2id', async () => {
    await using server = await testServer();
    await server.signUp('first@example.org');
    const account = await server.db.selectFrom('accounts').selectAll().executeTakeFirstOrThrow();
    expect(account.password).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });
});

describe('sign-in', () => {
  it('sets a cookie that scripts cannot read and that works until sign-out', async () => {
    await using server = await testServer();
    await server.signUp('first@example.org');
    const { setCookie } = await server.signIn('FIRST@example.org');
    expect(setCookie).toHaveLength(1);
    expect(setCookie[0]).toMatch(/^__Secure-kb\.session_token=/);
    for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) {
      expect(setCookie[0]).toContain(attribute);
    }
    const cookie = setCookie[0]?.split(';')[0] ?? '';
    expect(await server.call('GET', '/api/auth/session', { cookie })).toMatchObject({
      status: 200,
      headers: { 'cache-control': 'no-store' },
      body: { user: { name: 'Test', email: 'first@example.org' } },
    });
    const signOut = await server.call('POST', '/api/auth/sign-out', { cookie });
    expect(signOut.status).toBe(204);
    expect(signOut.setCookie.join()).toMatch(/session_token=;.*Max-Age=0/);
    expect((await server.call('GET', '/api/auth/session', { cookie })).status).toBe(401);
    expect(await server.db.selectFrom('sessions').select('id').execute()).toEqual([]);
  });

  it('says the same for a wrong password and an unknown address', async () => {
    await using server = await testServer();
    await server.signUp('first@example.org');
    const wrong = await server.signIn('first@example.org', 'wrong password 1');
    const unknown = await server.signIn('nobody@example.org', 'wrong password 1');
    expect(wrong).toMatchObject({ status: 401, body: { code: 'wrong_credentials' } });
    expect([unknown.status, unknown.body]).toEqual([wrong.status, wrong.body]);
  });

  it.each(['first@example.org', 'nobody@example.org'])(
    'locks %s for 15 minutes after 5 wrong passwords',
    async (email) => {
      await using server = await testServer();
      await server.signUp('first@example.org');
      for (let i = 0; i < 5; i++) {
        expect((await server.signIn(email, 'wrong password 1')).status).toBe(401);
      }
      const locked = await server.signIn(email.toUpperCase());
      expect(locked).toMatchObject({ status: 429, body: { code: 'locked' } });
      expect(Number(locked.headers['retry-after'])).toBeGreaterThan(890);
      expect(Number(locked.headers['retry-after'])).toBeLessThanOrEqual(900);
    },
  );

  it('opens again after 15 minutes and counts from zero', async () => {
    await using server = await testServer();
    await server.signUp('first@example.org');
    for (let i = 0; i < 6; i++) await server.signIn('first@example.org', 'wrong password 1');
    const pass = (minutes: number) =>
      sql`update sign_in_attempts set locked_until = locked_until - make_interval(mins => ${minutes})`.execute(
        server.db,
      );
    await pass(14);
    expect((await server.signIn('first@example.org')).status).toBe(429);
    await pass(1);
    for (let i = 0; i < 4; i++) {
      expect((await server.signIn('first@example.org', 'wrong password 1')).status).toBe(401);
    }
    expect((await server.signIn('first@example.org')).status).toBe(200);
  });

  it('counts only wrong passwords in a row', async () => {
    await using server = await testServer();
    await server.signUp('first@example.org');
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 4; i++) await server.signIn('first@example.org', 'wrong password 1');
      expect((await server.signIn('first@example.org')).status).toBe(200);
    }
  });

  it('checks at most 5 of 40 passwords that are sent at the same time', async () => {
    await using server = await testServer();
    await server.signUp('first@example.org');
    const results = await Promise.all(
      Array.from({ length: 40 }, () => server.signIn('first@example.org', 'wrong password 1')),
    );
    expect(results.filter(({ status }) => status === 401)).toHaveLength(5);
    expect(results.filter(({ status }) => status === 429)).toHaveLength(35);
  });
});

describe('sessions', () => {
  it('end when they expire, are deleted or the cookie is changed', async () => {
    await using server = await testServer();
    await server.signUp('first@example.org');
    const status = async (cookie: string) =>
      (await server.call('GET', '/api/auth/session', { cookie })).status;

    const changed = await server.cookieOf('first@example.org');
    expect(await status(changed)).toBe(200);
    expect(await status(changed.replace(/.{4}$/, 'AAAA'))).toBe(401);
    const { token } = await server.db
      .selectFrom('sessions')
      .select('token')
      .executeTakeFirstOrThrow();
    expect(await status(`__Secure-kb.session_token=${token}`)).toBe(401);

    await server.db.updateTable('sessions').set({ expires_at: new Date() }).execute();
    expect(await status(changed)).toBe(401);

    const deleted = await server.cookieOf('first@example.org');
    expect(await status(deleted)).toBe(200);
    await server.db.deleteFrom('sessions').execute();
    expect(await status(deleted)).toBe(401);
  });

  it('are extended while they are used', async () => {
    await using server = await testServer();
    await server.signUp('first@example.org');
    const cookie = await server.cookieOf('first@example.org');
    const soon = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await server.db.updateTable('sessions').set({ expires_at: soon }).execute();
    const { status, setCookie } = await server.call('GET', '/api/auth/session', { cookie });
    expect(status).toBe(200);
    expect(setCookie.join()).toContain('session_token=');
    const session = await server.db.selectFrom('sessions').selectAll().executeTakeFirstOrThrow();
    expect(session.expires_at.getTime()).toBeGreaterThan(soon.getTime());
  });

  it('do not store where people sign in from', async () => {
    await using server = await testServer();
    await server.signUp('first@example.org');
    await server.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in',
      headers: { origin: ORIGIN, 'user-agent': 'Browser', 'x-forwarded-for': '192.0.2.1' },
      payload: { email: 'first@example.org', password: PASSWORD },
    });
    const sessions = await server.db.selectFrom('sessions').selectAll().execute();
    expect(sessions).toHaveLength(1);
    expect(JSON.stringify(sessions)).not.toMatch(/Browser|192\.0\.2\.1/);
  });
});

describe('when the database does not answer', () => {
  it('refuses everything, and sign-out does not claim to have worked', async () => {
    await using server = await testServer();
    await server.signUp('first@example.org');
    const cookie = await server.cookieOf('first@example.org');
    await server.database.asOwner('alter table sessions rename to gone');
    for (const [method, url] of [
      ['GET', '/api/auth/session'],
      ['POST', '/api/auth/sign-out'],
    ] as const) {
      const response = await server.call(method, url, { cookie });
      expect(response).toMatchObject({ status: 500, body: { code: 'internal' } });
      expect(JSON.stringify(response.body)).not.toMatch(/sessions|relation/);
    }
  });
});

describe('the audit log', () => {
  it('records accounts and sign-ins without addresses, passwords or cookies', async () => {
    await using server = await testServer();
    const { body } = await server.signUp('first@example.org');
    const cookie = await server.cookieOf('first@example.org');
    await server.call('POST', '/api/auth/sign-out', { cookie });
    for (let i = 0; i < 6; i++) await server.signIn('first@example.org', 'wrong password 1');
    await server.signIn('nobody@example.org', 'wrong password 1');

    const userId = body?.userId;
    expect(audited(server.log)).toMatchObject([
      { audit: 'account_created', userId, role: 'ws_owner' },
      { audit: 'sign_in', userId },
      { audit: 'sign_out', userId },
      ...Array.from({ length: 5 }, () => ({ audit: 'sign_in_failed', userId })),
      { audit: 'sign_in_locked' },
      { audit: 'sign_in_failed', userId: null },
    ]);
    const token = decodeURIComponent(cookie).split('=')[1]?.split('.')[0] ?? '';
    expect(token.length).toBeGreaterThan(20);
    const printed = server.log.join('\n');
    for (const secret of ['example.org', 'wrong password', PASSWORD, token]) {
      expect(printed).not.toContain(secret);
    }
  });
});
