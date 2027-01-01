// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { ORIGIN, PASSWORD, testServer } from './server.ts';

type Server = Awaited<ReturnType<typeof testServer>>;
const NEW = 'another horse 2';

const reset = (server: Server, token: string, password = NEW) =>
  server.call('POST', '/api/auth/reset-password', { body: { token, password } });
const request = (server: Server, email: string) =>
  server.call('POST', '/api/auth/request-password-reset', { body: { email } });

async function adminLink(server: Server, cookie: string, id: string): Promise<string> {
  const { body } = await server.call('POST', `/api/members/${id}/reset-link`, { cookie });
  const [page, token = ''] = String(body?.link).split('#');
  expect(page).toBe(`${ORIGIN}/reset-password`);
  return token;
}

/** A mail server that keeps what it gets. `answer` is its reply to a recipient. */
async function mailServer(answer = '250 ok') {
  const mails: { from: string; to: string[]; data: string }[] = [];
  const server = createTcpServer((socket) => {
    let mail = { from: '', to: [] as string[], data: '' };
    let inData = false;
    let buffer = '';
    socket.on('error', () => undefined);
    socket.write('220 test\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      for (let end = buffer.indexOf('\r\n'); end >= 0; end = buffer.indexOf('\r\n')) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            mails.push(mail);
            mail = { from: '', to: [], data: '' };
            socket.write('250 ok\r\n');
          } else mail.data += `${line}\n`;
          continue;
        }
        const command = line.slice(0, 4).toUpperCase();
        if (command === 'MAIL') mail.from = line;
        if (command === 'RCPT') mail.to.push(line);
        if (command === 'DATA') inData = true;
        if (command === 'DATA') socket.write('354 go\r\n');
        else if (command === 'RCPT') socket.write(`${answer}\r\n`);
        else if (command === 'QUIT') socket.end('221 bye\r\n');
        else if (command === 'STAR') socket.write('502 no encryption here\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  server.listen(0, 'localhost');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return {
    mails,
    /** The text of a mail, decoded. */
    text: (index: number) => {
      const data = mails[index]?.data ?? '';
      const [head = '', ...rest] = data.split('\n\n');
      const body = rest.join('\n\n');
      return /base64/i.test(head)
        ? Buffer.from(body, 'base64').toString()
        : body.replace(/=\n/g, '').replace(/=3D/g, '=');
    },
    config: { url: `smtp://localhost:${String(port)}`, from: 'kb@example.org' },
    [Symbol.asyncDispose]: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}

describe('a link from an administrator', () => {
  it('sets a new password once, ends all sessions and opens a locked account', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const member = await server.person('ws_member');
    for (let i = 0; i < 6; i++) await server.signIn(member.email, 'wrong password 1');
    expect((await server.signIn(member.email)).status).toBe(429);
    const token = await adminLink(server, owner.cookie, member.id);

    expect((await reset(server, token, 'weak')).body?.code).toBe('weak_password');
    expect((await reset(server, token)).status).toBe(204);
    expect((await server.call('GET', '/api/auth/session', { cookie: member.cookie })).status).toBe(
      401,
    );
    expect((await server.signIn(member.email, NEW)).status).toBe(200);
    expect((await server.signIn(member.email, PASSWORD)).status).toBe(401);
    expect((await reset(server, token, 'third horse 3')).status).toBe(410);
    expect((await server.call('GET', '/api/auth/session', { cookie: owner.cookie })).status).toBe(
      200,
    );
  });

  it('is valid for 24 hours, and a new one replaces it', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const member = await server.person('ws_member');
    const first = await adminLink(server, owner.cookie, member.id);
    const second = await adminLink(server, owner.cookie, member.id);
    expect((await reset(server, first)).status).toBe(410);
    const rows = await server.db.selectFrom('password_resets').selectAll().execute();
    expect(JSON.stringify(rows)).not.toContain(second);
    const hours = (rows[0]?.expires_at.getTime() ?? 0) - (rows[0]?.created_at.getTime() ?? 0);
    expect(hours / 3_600_000).toBe(24);
    await sql`update password_resets set expires_at = now()`.execute(server.db);
    expect((await reset(server, second)).status).toBe(410);
  });

  it('does nothing for a deactivated account', async () => {
    await using server = await testServer();
    const { cookie } = await server.person('ws_owner');
    const member = await server.person('ws_member');
    const token = await adminLink(server, cookie, member.id);
    await server.call('POST', `/api/members/${member.id}/deactivate`, { cookie });
    expect((await reset(server, token)).status).toBe(410);
    const again = await server.call('POST', `/api/members/${member.id}/reset-link`, { cookie });
    expect(again.status).toBe(409);
  });

  it('works once when it is used several times at once', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    const member = await server.person('ws_member');
    const token = await adminLink(server, owner.cookie, member.id);
    const answers = await Promise.all(
      Array.from({ length: 5 }, (_, i) => reset(server, token, `${NEW}${String(i)}`)),
    );
    expect(answers.filter(({ status }) => status === 204)).toHaveLength(1);
  });
});

describe('asking for a link', () => {
  it('needs mail', async () => {
    await using server = await testServer();
    const owner = await server.person('ws_owner');
    expect((await server.call('GET', '/api/auth/options')).body?.mail).toBe(false);
    expect(await request(server, owner.email)).toMatchObject({
      status: 409,
      body: { code: 'no_mail' },
    });
  });

  it('sends one mail to an account, and answers the same for every address', async () => {
    await using mail = await mailServer();
    await using server = await testServer({ mail: mail.config });
    const owner = await server.person('ws_owner');
    const gone = await server.person('ws_member');
    await server.call('POST', `/api/members/${gone.id}/deactivate`, { cookie: owner.cookie });
    const answers = [
      await request(server, owner.email.toUpperCase()),
      await request(server, owner.email),
      await request(server, gone.email),
      await request(server, 'nobody@example.org'),
    ];
    for (const { status, body } of answers)
      expect({ status, body }).toEqual({ status: 202, body: {} });
    await expect.poll(() => mail.mails.length).toBe(1);
    expect(mail.mails[0]).toMatchObject({
      from: 'MAIL FROM:<kb@example.org>',
      to: [`RCPT TO:<${owner.email}>`],
    });
    const token = /\/reset-password#([\w-]+)/.exec(mail.text(0))?.[1] ?? '';
    expect(mail.text(0)).toContain(`\n${ORIGIN}/reset-password#${token}\n`);
    expect((await reset(server, token)).status).toBe(204);
    expect((await server.signIn(owner.email, NEW)).status).toBe(200);
    expect(mail.mails).toHaveLength(1);
  });

  it('sends the next mail after 5 minutes', async () => {
    await using mail = await mailServer();
    await using server = await testServer({ mail: mail.config });
    const owner = await server.person('ws_owner');
    await request(server, owner.email);
    await expect.poll(() => mail.mails.length).toBe(1);
    await sql`update password_resets set created_at = now() - interval '6 minutes'`.execute(
      server.db,
    );
    await request(server, owner.email);
    await expect.poll(() => mail.mails.length).toBe(2);
  });
});

describe('mail', () => {
  it('carries invitations', async () => {
    await using mail = await mailServer();
    await using server = await testServer({ mail: mail.config });
    const { cookie } = await server.person('ws_owner');
    const { body } = await server.call('POST', '/api/invitations', {
      cookie,
      body: { emails: ['a@example.org', 'b@example.org'], role: 'ws_member' },
    });
    await expect.poll(() => mail.mails.length).toBe(2);
    const links = (body as unknown as { link: string }[]).map(({ link }) => link).sort();
    const sent = [mail.text(0), mail.text(1)].map((text) => /https:\S+/.exec(text)?.[0]).sort();
    expect(sent).toEqual(links);
  });

  it('that fails is logged without the address, and the request still works', async () => {
    await using mail = await mailServer('550 no such user');
    await using server = await testServer({ mail: mail.config });
    const { cookie } = await server.person('ws_owner');
    const { status } = await server.call('POST', '/api/invitations', {
      cookie,
      body: { emails: ['lost@example.org'], role: 'ws_member' },
    });
    expect(status).toBe(200);
    await expect.poll(() => server.log.join('\n')).toContain('could not send a mail');
    expect(server.log.join('\n')).toContain('550');
    expect(server.log.join('\n')).not.toContain('example.org');
  });

  it('is not sent to another server without encryption', async () => {
    await using mail = await mailServer();
    const url = mail.config.url.replace('localhost', '127.0.0.1');
    await using server = await testServer({ mail: { ...mail.config, url } });
    const owner = await server.person('ws_owner');
    await request(server, owner.email);
    await expect.poll(() => server.log.join('\n')).toContain('could not send a mail');
    expect(mail.mails).toEqual([]);
  });
});

it('the command for the owner prints a link that works', async () => {
  await using server = await testServer();
  const owner = await server.person('ws_owner');
  const run = (email: string) =>
    promisify(execFile)(
      process.execPath,
      [join(import.meta.dirname, '../src/reset-link.ts'), email],
      {
        env: {
          DATABASE_URL: server.database.url,
          AUTH_SECRET: 'x'.repeat(32),
          PUBLIC_URL: ORIGIN,
        },
      },
    );
  const { stdout } = await run(owner.email);
  expect((await reset(server, stdout.trim().split('#')[1] ?? '')).status).toBe(204);
  await expect(run('nobody@example.org')).rejects.toThrow('no active account');
});
