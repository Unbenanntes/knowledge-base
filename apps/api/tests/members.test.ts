// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { ORIGIN, PASSWORD, testServer } from './server.ts';

type Server = Awaited<ReturnType<typeof testServer>>;

const tokenOf = (link: unknown) => String(link).split('#')[1] ?? '';

async function invite(server: Server, cookie: string, emails: string[], role = 'ws_member') {
  const { status, body } = await server.call('POST', '/api/invitations', {
    cookie,
    body: { emails, role },
  });
  return { status, results: body as unknown as { email: string; status: string; link?: string }[] };
}

const join = (server: Server, email: string, fields: object) =>
  server.call('POST', '/api/auth/sign-up', {
    body: { name: 'New', email, password: PASSWORD, ...fields },
  });

describe('invitations', () => {
  it('let one person join with the chosen role, once', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const { results } = await invite(
      server,
      owner.cookie,
      ['New@example.org', 'new@example.org', owner.email],
      'ws_admin',
    );
    expect(results).toEqual([
      { email: 'new@example.org', status: 'invited', link: expect.any(String) as string },
      { email: owner.email, status: 'has_account' },
    ]);
    const link = results[0]?.link;
    const invitation = tokenOf(link);
    expect(invitation).toMatch(/^[\w-]{43}$/);
    expect(link).toBe(`${ORIGIN}/join#${invitation}`);

    expect(
      await server.call('POST', '/api/auth/invitation', { body: { token: invitation } }),
    ).toMatchObject({ status: 200, body: { email: 'new@example.org', workspace: 'Workspace' } });
    expect((await join(server, 'other@example.org', { invitation })).body?.code).toBe(
      'link_invalid',
    );
    const joined = await join(server, 'NEW@example.org', { invitation });
    expect(joined.status).toBe(201);
    expect(await server.roleOf(String(joined.body?.userId))).toBe('ws_admin');

    expect((await join(server, 'new@example.org', { invitation })).status).toBe(410);
    expect(
      (await server.call('POST', '/api/auth/invitation', { body: { token: invitation } })).status,
    ).toBe(410);
  });

  it('are stored as a hash only', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const { results } = await invite(server, owner.cookie, ['new@example.org']);
    const rows = await server.db.selectFrom('invitations').selectAll().execute();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(tokenOf(results[0]?.link));
    expect(server.log.join('\n')).not.toContain(tokenOf(results[0]?.link));
  });

  it('are valid for 7 days', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const { results } = await invite(server, owner.cookie, ['new@example.org']);
    const invitation = tokenOf(results[0]?.link);
    const pass = (interval: string) =>
      sql`update invitations set expires_at = expires_at - ${interval}::interval`.execute(
        server.db,
      );
    const check = () =>
      server.call('POST', '/api/auth/invitation', { body: { token: invitation } });
    await pass('6 days 23 hours');
    expect((await check()).status).toBe(200);
    await pass('1 hour');
    expect((await check()).status).toBe(410);
    expect((await join(server, 'new@example.org', { invitation })).status).toBe(410);
    const list = await server.call('GET', '/api/invitations', { cookie: owner.cookie });
    expect(list.body).toEqual([]);
  });

  it('are replaced by a new one and can be withdrawn', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const first = (await invite(server, owner.cookie, ['new@example.org'])).results[0]?.link;
    const second = (await invite(server, owner.cookie, ['new@example.org'])).results[0]?.link;
    expect((await join(server, 'new@example.org', { invitation: tokenOf(first) })).status).toBe(
      410,
    );

    const list = await server.call('GET', '/api/invitations', { cookie: owner.cookie });
    const [open] = list.body as unknown as { id: string }[];
    expect(list.body).toMatchObject([{ email: 'new@example.org', role: 'ws_member' }]);
    const url = `/api/invitations/${String(open?.id)}`;
    expect((await server.call('DELETE', url, { cookie: owner.cookie })).status).toBe(204);
    expect((await server.call('DELETE', url, { cookie: owner.cookie })).status).toBe(404);
    expect((await join(server, 'new@example.org', { invitation: tokenOf(second) })).status).toBe(
      410,
    );
  });

  it('create one account when a link is used several times at once', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const { results } = await invite(server, owner.cookie, ['new@example.org']);
    const invitation = tokenOf(results[0]?.link);
    const answers = await Promise.all(
      Array.from({ length: 6 }, () => join(server, 'new@example.org', { invitation })),
    );
    expect(answers.filter(({ status }) => status === 201)).toHaveLength(1);
  });

  it('of an administrator are for members only', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const admin = await server.person('ws_admin');
    expect((await invite(server, admin.cookie, ['a@example.org'], 'ws_admin')).status).toBe(403);
    expect((await invite(server, admin.cookie, ['a@example.org'], 'ws_owner')).status).toBe(400);
    expect((await invite(server, admin.cookie, ['a@example.org'])).status).toBe(200);

    // An invitation of the owner for an administrator is out of reach.
    await invite(server, owner.cookie, ['boss@example.org'], 'ws_admin');
    expect((await invite(server, admin.cookie, ['boss@example.org'])).results).toEqual([
      { email: 'boss@example.org', status: 'forbidden' },
    ]);
    const { id } = await server.db
      .selectFrom('invitations')
      .select('id')
      .where('email', '=', 'boss@example.org')
      .executeTakeFirstOrThrow();
    expect(
      (await server.call('DELETE', `/api/invitations/${id}`, { cookie: admin.cookie })).status,
    ).toBe(403);
  });

  it('end when the administrator who made them loses the role or the account', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const demoted = await server.person('ws_admin');
    const deactivated = await server.person('ws_admin');
    await invite(server, demoted.cookie, ['a@example.org']);
    await invite(server, deactivated.cookie, ['b@example.org']);
    await invite(server, owner.cookie, ['c@example.org']);
    await server.call('PUT', `/api/members/${demoted.id}/role`, {
      cookie: owner.cookie,
      body: { role: 'ws_member' },
    });
    await server.call('POST', `/api/members/${deactivated.id}/deactivate`, {
      cookie: owner.cookie,
    });
    expect(await server.db.selectFrom('invitations').select('email').execute()).toEqual([
      { email: 'c@example.org' },
    ]);
  });

  it('are limited to 50 plain addresses at a time', async () => {
    await using server = await testServer();
    const { cookie } = await server.person('ws_owner');
    const many = (count: number) =>
      Array.from({ length: count }, (_, i) => `p${String(i)}@example.org`);
    expect((await invite(server, cookie, many(50))).status).toBe(200);
    for (const emails of [many(51), [], ['a@example.org, b@example.org'], ['A <a@example.org>']]) {
      expect((await invite(server, cookie, emails)).status).toBe(400);
    }
  });
});

describe('the invite code', () => {
  it('lets people join as members until it is replaced or turned off', async () => {
    await using server = await testServer();
    const { cookie } = await server.person('ws_owner');
    const options = async () => (await server.call('GET', '/api/auth/options')).body?.signUp;
    const code = async (method: 'DELETE' | 'GET' | 'POST') =>
      (await server.call(method, '/api/invite-code', { cookie })).body?.code;
    expect(await code('GET')).toBeNull();
    expect(await options()).toEqual({ firstUser: false, open: false, inviteCode: false });
    expect((await join(server, 'a@example.org', { inviteCode: '' })).status).toBe(400);
    expect((await join(server, 'a@example.org', { inviteCode: 'null' })).status).toBe(410);

    const first = String(await code('POST'));
    expect(first).toMatch(/^[2-9A-HJ-NP-Z]{12}$/);
    expect(await code('GET')).toBe(first);
    expect(await options()).toEqual({ firstUser: false, open: false, inviteCode: true });
    const joined = await join(server, 'a@example.org', { inviteCode: first.toLowerCase() });
    expect(joined.status).toBe(201);
    expect(await server.roleOf(String(joined.body?.userId))).toBe('ws_member');

    const second = String(await code('POST'));
    expect((await join(server, 'b@example.org', { inviteCode: first })).status).toBe(410);
    expect((await join(server, 'b@example.org', { inviteCode: second })).status).toBe(201);
    expect(await code('DELETE')).toBeNull();
    expect((await join(server, 'c@example.org', { inviteCode: second })).status).toBe(410);
  });
});

describe('deactivation', () => {
  it('ends the sessions, keeps the name and can be undone', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const member = await server.person('ws_member');
    const change = (action: string) =>
      server.call('POST', `/api/members/${member.id}/${action}`, { cookie: owner.cookie });

    expect((await change('deactivate')).status).toBe(204);
    expect((await server.call('GET', '/api/auth/session', { cookie: member.cookie })).status).toBe(
      401,
    );
    expect(await server.signIn(member.email)).toMatchObject({
      status: 403,
      body: { code: 'deactivated' },
      setCookie: [],
    });
    expect((await server.signIn(member.email, 'wrong password 1')).body?.code).toBe(
      'wrong_credentials',
    );
    const list = await server.call('GET', '/api/members', { cookie: owner.cookie });
    expect(list.body).toContainEqual(
      expect.objectContaining({
        id: member.id,
        name: 'Test',
        deactivatedAt: expect.any(String) as string,
      }),
    );

    expect((await change('reactivate')).status).toBe(204);
    expect((await server.call('GET', '/api/auth/session', { cookie: member.cookie })).status).toBe(
      401,
    );
    expect((await server.signIn(member.email)).status).toBe(200);
  });

  it('leaves no session behind when the person signs in at the same moment', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    for (let round = 0; round < 5; round++) {
      const member = await server.person('ws_member');
      await Promise.all([
        ...Array.from({ length: 3 }, () => server.signIn(member.email)),
        server.call('POST', `/api/members/${member.id}/deactivate`, { cookie: owner.cookie }),
        ...Array.from({ length: 2 }, () => server.signIn(member.email)),
      ]);
      const sessions = server.db.selectFrom('sessions').select('id');
      expect(await sessions.where('user_id', '=', member.id).execute()).toEqual([]);
    }
  });
});

describe('managing people', () => {
  const ACTIONS = ['deactivate', 'reactivate', 'reset-link'] as const;

  it('never reaches the same or a higher role, or oneself', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const admin = await server.person('ws_admin');
    const other = await server.person('ws_admin');
    for (const [who, target] of [
      [admin, owner],
      [admin, other],
      [admin, admin],
      [owner, owner],
    ] as const) {
      for (const action of ACTIONS) {
        expect(
          await server.call('POST', `/api/members/${target.id}/${action}`, { cookie: who.cookie }),
        ).toMatchObject({ status: 403, body: { code: 'forbidden' } });
      }
    }
    for (const action of ['transfer-ownership', ...ACTIONS]) {
      const url = `/api/members/${owner.id}/${action}`;
      expect((await server.call('POST', url, { cookie: owner.cookie })).status).toBe(403);
    }
    expect(await server.db.selectFrom('password_resets').selectAll().execute()).toEqual([]);
  });

  it('does not reach people of another workspace', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const stranger = await server.person('ws_member');
    const { id } = await server.db
      .insertInto('workspaces')
      .values({ name: 'Other' })
      .returning('id')
      .executeTakeFirstOrThrow();
    await server.db
      .updateTable('workspace_members')
      .set({ workspace_id: id })
      .where('user_id', '=', stranger.id)
      .execute();
    for (const action of ACTIONS) {
      const url = `/api/members/${stranger.id}/${action}`;
      expect((await server.call('POST', url, { cookie: owner.cookie })).status).toBe(404);
    }
    const list = await server.call('GET', '/api/members', { cookie: owner.cookie });
    expect(JSON.stringify(list.body)).not.toContain(stranger.id);
  });

  it('changes roles and hands over the ownership', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const member = await server.person('ws_member');
    const setRole = async (cookie: string, id: string, role: string) =>
      (await server.call('PUT', `/api/members/${id}/role`, { cookie, body: { role } })).status;
    expect(await setRole(owner.cookie, member.id, 'ws_owner')).toBe(400);
    expect(await setRole(owner.cookie, owner.id, 'ws_member')).toBe(403);
    expect(await setRole(owner.cookie, member.id, 'ws_admin')).toBe(204);
    expect(await server.roleOf(member.id)).toBe('ws_admin');

    const transfer = (target: string) =>
      server.call('POST', `/api/members/${target}/transfer-ownership`, { cookie: owner.cookie });
    const gone = await server.person('ws_member');
    await server.call('POST', `/api/members/${gone.id}/deactivate`, { cookie: owner.cookie });
    expect((await transfer(gone.id)).status).toBe(409);
    expect((await transfer(member.id)).status).toBe(204);
    expect(await server.roleOf(member.id)).toBe('ws_owner');
    expect(await server.roleOf(owner.id)).toBe('ws_admin');
    expect((await transfer(member.id)).status).toBe(403);
  });

  it('makes one new owner when two handovers run at once', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const targets = await Promise.all([server.person('ws_member'), server.person('ws_member')]);
    await Promise.all(
      targets.map(({ id }) =>
        server.call('POST', `/api/members/${id}/transfer-ownership`, { cookie: owner.cookie }),
      ),
    );
    const roles = await server.db.selectFrom('workspace_members').select('role').execute();
    expect(roles.map(({ role }) => role).sort()).toEqual(['ws_admin', 'ws_member', 'ws_owner']);
  });

  it('is recorded with who did it to whom', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const member = await server.person('ws_member');
    const options = { cookie: owner.cookie };
    await server.call('PUT', `/api/members/${member.id}/role`, {
      ...options,
      body: { role: 'ws_admin' },
    });
    await server.call('POST', `/api/members/${member.id}/reset-link`, options);
    await server.call('POST', `/api/members/${member.id}/deactivate`, options);
    await server.call('POST', `/api/members/${owner.id}/deactivate`, options); // refused
    await invite(server, owner.cookie, ['new@example.org']);
    const entries = server.log
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter(({ audit }) => audit && !['account_created', 'sign_in'].includes(audit as string));
    const who = { userId: owner.id, targetId: member.id };
    expect(entries).toMatchObject([
      { audit: 'role_changed', ...who, role: 'ws_admin' },
      { audit: 'reset_link_created', ...who },
      { audit: 'member_deactivated', ...who },
      { audit: 'members_invited', userId: owner.id, count: 1 },
    ]);
    expect(server.log.join('\n')).not.toContain('example.org');
  });
});
