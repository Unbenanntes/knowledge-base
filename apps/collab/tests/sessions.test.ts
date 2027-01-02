// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { setTimeout as wait } from 'node:timers/promises';
import { findActor } from '@kb/authz';
import { describe, expect, it, vi } from 'vitest';
import { SIGNED_OUT } from '../src/app.ts';
import type { Client } from './client.ts';
import { eachAccess, testCollab } from './server.ts';

const LIMIT = 5000;

/** How long it took until the clients noticed that they were cut off. */
async function timeUntilClosed(clients: Client[], startedAt: number): Promise<number> {
  while (clients.some(({ closed }) => !closed) && performance.now() - startedAt < 8000) {
    await wait(5);
  }
  expect(clients.filter(({ closed }) => !closed)).toEqual([]);
  return Math.max(...clients.map(({ closed }) => closed?.at ?? 0)) - startedAt;
}

describe('the handshake', () => {
  it('accepts only people who are signed in, on our own pages', async () => {
    await using server = await testCollab();
    const { cookie } = await server.person('owner');
    expect(await server.dial({ cookie }).status).toBe(101);
    expect(await server.dial({ cookie }, '/collab?x=1').status).toBe(101);

    expect(await server.dial({}).status).toBe(401);
    expect(await server.dial({ cookie: `${cookie}x` }).status).toBe(401);
    expect(await server.dial({ cookie: '__Secure-kb.session_token=made.up' }).status).toBe(401);
    for (const origin of [
      undefined,
      'null',
      'https://evil.example',
      'https://kb.example.org.evil.example',
    ]) {
      expect(await server.dial({ cookie, origin }).status).toBe(403);
    }
    expect(await server.dial({ cookie }, '/').status).toBe(404);
  });

  it('refuses a session that has ended', async () => {
    await using server = await testCollab();
    const { cookie } = await server.person('owner');
    await server.database.db
      .updateTable('sessions')
      .set({ expires_at: new Date(Date.now() - 1000) })
      .execute();
    expect(await server.dial({ cookie }).status).toBe(401);
    await server.database.db.deleteFrom('sessions').execute();
    expect(await server.dial({ cookie }).status).toBe(401);
  });

  it('refuses everybody when sessions cannot be read', async () => {
    await using server = await testCollab();
    const { cookie } = await server.person('owner');
    await server.database.asOwner('alter table users rename to gone');
    expect(await server.dial({ cookie }).status).toBe(503);
  });

  it('does not extend a session, because it cannot send the new cookie', async () => {
    await using server = await testCollab();
    const { cookie } = await server.person('owner');
    const expires_at = new Date(Date.now() + 60_000);
    await server.database.db.updateTable('sessions').set({ expires_at }).execute();
    expect(await server.dial({ cookie }).status).toBe(101);
    const row = await server.database.db
      .selectFrom('sessions')
      .select('expires_at')
      .executeTakeFirstOrThrow();
    expect(row.expires_at).toEqual(expires_at);
  });
});

describe('a session that ends while it is connected (FR-1.1)', () => {
  it('cuts off all connections of a deactivated person, and nobody else', async () => {
    await using server = await testCollab(eachAccess(() => 'edit'));
    const owner = await server.person('owner');
    const ada = await server.person('ada');
    const other = await server.connect(owner.cookie, 'one');
    const clients = await Promise.all([
      server.connect(ada.cookie),
      server.connect(ada.cookie, 'one', 'two'),
      server.connect(await server.signIn('ada'), 'one'),
    ]);
    const actor = await findActor(server.database.db, owner.id);
    if (!actor) throw new Error('the owner has no role');

    const startedAt = performance.now();
    expect(await server.auth.members.deactivate(actor, ada.id)).toEqual({ status: 'done' });
    expect(await timeUntilClosed(clients, startedAt)).toBeLessThan(1000);
    expect(clients.map(({ closed }) => closed?.code)).toEqual(clients.map(() => SIGNED_OUT));
    expect(other.closed).toBeNull();
    expect(await server.dial({ cookie: ada.cookie }).status).toBe(401);
    expect(server.log.join('')).toContain(ada.id);
    expect(server.log.join('')).not.toContain(ada.cookie.split('=')[1]?.slice(0, 20));
  });

  it('cuts off one device when somebody signs out there', async () => {
    await using server = await testCollab();
    const { cookie } = await server.person('owner');
    const here = await server.connect(cookie);
    const there = await server.connect(await server.signIn('owner'));
    const { session } = await server.auth.getSession(cookie);
    const startedAt = performance.now();
    await server.auth.signOut(session?.id ?? '');
    expect(await timeUntilClosed([here], startedAt)).toBeLessThan(1000);
    expect(there.closed).toBeNull();
  });

  it('notices within 5 seconds when the announcement is lost', async () => {
    await using server = await testCollab();
    const { cookie } = await server.person('owner');
    const client = await server.connect(cookie);
    await server.database.asOwner('drop trigger session_revoked on sessions');
    const startedAt = performance.now();
    await server.database.db.deleteFrom('sessions').execute();
    expect(await timeUntilClosed([client], startedAt)).toBeLessThan(LIMIT);
    expect(client.closed?.code).toBe(SIGNED_OUT);
  });

  it('notices within 5 seconds when the session expires', async () => {
    await using server = await testCollab();
    const { cookie } = await server.person('owner');
    const client = await server.connect(cookie);
    const startedAt = performance.now();
    await server.database.db.updateTable('sessions').set({ expires_at: new Date() }).execute();
    expect(await timeUntilClosed([client], startedAt)).toBeLessThan(LIMIT);
  });

  it('cuts off everybody within 5 seconds when the database stops answering', async () => {
    await using server = await testCollab();
    const { cookie } = await server.person('owner');
    const clients = await Promise.all([server.connect(cookie), server.connect(cookie)]);
    const startedAt = performance.now();
    server.cable.freeze();
    expect(await timeUntilClosed(clients, startedAt)).toBeLessThan(LIMIT);
    // They may try again, unlike somebody who has been signed out.
    expect(clients.map(({ closed }) => closed?.code)).toEqual([1013, 1013]);
    expect(await server.dial({ cookie }).status).toBe(503);

    server.cable.thaw();
    await expect.poll(() => server.dial({ cookie }).status, { timeout: 5000 }).toBe(101);
  });

  it('does not wait for a client that does not answer', async () => {
    await using server = await testCollab();
    const { cookie } = await server.person('owner');
    const client = await server.connect(cookie);
    const before = await server.countSockets();
    client.socket.pause();
    const startedAt = performance.now();
    await server.database.db.deleteFrom('sessions').execute();
    await expect
      .poll(() => server.countSockets(), { timeout: 8000, interval: 20 })
      .toBeLessThan(before);
    expect(performance.now() - startedAt).toBeLessThan(LIMIT);
    client.socket.resume();
  });

  it('also covers a session that ends during the handshake', async () => {
    await using server = await testCollab();
    await server.person('owner');
    const opened: Client[] = [];
    // The end moves through the whole handshake, which takes a few milliseconds.
    for (let step = 0; step < 24; step += 1) {
      const cookie = await server.signIn('owner');
      const { client, status } = server.dial({ cookie });
      await wait(step / 2);
      await server.database.db.deleteFrom('sessions').execute();
      if ((await status) === 101) opened.push(client);
    }
    expect(opened.length).toBeGreaterThan(0);
    expect(opened.length).toBeLessThan(24);
    expect(await timeUntilClosed(opened, performance.now())).toBeLessThan(LIMIT);
  });
});

it('closes the connections and stops when the service stops', async () => {
  await using server = await testCollab(eachAccess(() => 'edit'));
  const { cookie } = await server.person('owner');
  const client = await server.connect(cookie, 'one');
  const startedAt = performance.now();
  await server.app.close();
  expect(performance.now() - startedAt).toBeLessThan(3000);
  await vi.waitFor(() => {
    expect(client.closed?.code).toBe(1001);
  });
});
