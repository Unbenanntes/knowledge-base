// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Socket } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import type { DocumentAccess, FindDocumentAccess } from '@kb/authz';
import { expect, it, vi } from 'vitest';
import { captureConsole } from '../src/console.ts';
import { insertion } from './client.ts';
import { testCollab } from './server.ts';

/** Ada may edit everything. Bob may read `shared` and nothing else. */
const access = (ids: Record<string, string>): FindDocumentAccess => {
  return (userId, documentId) => {
    if (documentId === 'broken') return Promise.reject(new Error('the query failed'));
    if (userId === ids.ada) return Promise.resolve('edit');
    return Promise.resolve(documentId === 'shared' ? 'read' : null);
  };
};

it('opens no document yet', async () => {
  await using server = await testCollab();
  const { cookie } = await server.person('owner');
  const client = await server.connect(cookie, 'any');
  expect(client.answers.get('any')).toBe('denied');
});

it('opens only what somebody may read, and drops the changes of readers (FR-4.1)', async () => {
  const ids: Record<string, string> = {};
  await using server = await testCollab(access(ids));
  const ada = await server.person('ada');
  const bob = await server.person('bob');
  Object.assign(ids, { ada: ada.id, bob: bob.id });

  const writer = await server.connect(ada.cookie, 'shared', 'private', 'broken');
  const reader = await server.connect(bob.cookie, 'shared', 'private', 'broken');
  const observer = await server.connect(ada.cookie, 'shared', 'private');
  expect(Object.fromEntries(writer.answers)).toEqual({
    shared: 'opened',
    private: 'opened',
    broken: 'denied',
  });
  expect(Object.fromEntries(reader.answers)).toEqual({
    shared: 'opened',
    private: 'denied',
    broken: 'denied',
  });

  reader.socket.send(insertion('shared', 'from a reader'));
  reader.socket.send(insertion('private', 'from a stranger'));
  // The same messages from somebody who may: they arrive, so the others were dropped.
  writer.socket.send(insertion('shared', 'from a writer'));
  writer.socket.send(insertion('private', 'from a writer'));
  await vi.waitFor(() => {
    expect(observer.textOf('shared')).toBe('from a writer');
    expect(observer.textOf('private')).toBe('from a writer');
  });
  expect(server.log.join('')).not.toContain('from a');
});

it('drops what arrives after the session has ended', async () => {
  await using server = await testCollab(() => Promise.resolve('edit'));
  const ada = await server.person('ada');
  const observer = await server.connect((await server.person('bob')).cookie, 'one');
  const client = await server.connect(ada.cookie, 'one');
  client.socket.send(insertion('one', 'before'));
  await vi.waitFor(() => {
    expect(observer.textOf('one')).toBe('before');
  });

  // It reads nothing any more, so it does not learn that it has to stop.
  client.socket.pause();
  const { session } = await server.auth.getSession(ada.cookie);
  await server.auth.signOut(session?.id ?? '');
  await vi.waitFor(() => {
    expect(server.log.join('')).toContain('closed a connection');
  });
  client.socket.send(insertion('one', 'after'));
  client.open('one');
  client.socket.send(insertion('one', 'after opening it again'));
  await wait(300);
  expect(observer.textOf('one')).toBe('before');
  client.socket.resume();
});

it('drops what was waiting when the connection was closed', async () => {
  await using server = await testCollab(() => Promise.resolve('edit'));
  const ada = await server.person('ada');
  const observer = await server.connect((await server.person('bob')).cookie, 'one');
  const client = await server.connect(ada.cookie, 'one');
  const send = (...messages: (Uint8Array | string)[]) => {
    // In one piece, so that the server reads all of them before it handles the first one.
    const { _socket: socket } = client.socket as unknown as { _socket: Socket };
    socket.cork();
    for (const message of messages) client.socket.send(message);
    socket.uncork();
  };
  const messages = Array.from({ length: 100 }, () => insertion('one', 'x'));
  send(...messages);
  await vi.waitFor(() => {
    expect(observer.textOf('one')).toHaveLength(100);
  });
  send(...messages.map(() => insertion('one', 'y')), 'text closes the connection');
  await vi.waitFor(() => {
    expect(client.closed?.code).toBe(1003);
  });
  await wait(300);
  // The first one was being handled already.
  expect(observer.textOf('one').replaceAll('x', '').length).toBeLessThan(2);
});

it('opens nothing when the session ends while the access is checked', async () => {
  let answer: (access: DocumentAccess) => void = () => undefined;
  await using server = await testCollab((_userId, documentId) =>
    documentId === 'slow'
      ? new Promise((resolve) => {
          answer = resolve;
        })
      : Promise.resolve('edit'),
  );
  const { cookie } = await server.person('ada');
  const client = await server.connect(cookie);
  client.open('slow');
  client.socket.send(insertion('slow', 'x'));
  await wait(50);
  const { session } = await server.auth.getSession(cookie);
  await server.auth.signOut(session?.id ?? '');
  await vi.waitFor(() => {
    expect(client.closed).not.toBeNull();
  });
  answer('edit');
  await wait(50);
  expect(client.answers.size).toBe(0);
});

it('closes a connection that sends text', async () => {
  await using server = await testCollab();
  const { cookie } = await server.person('owner');
  const client = await server.connect(cookie);
  client.socket.send('hello');
  await vi.waitFor(() => {
    expect(client.closed?.code).toBe(1003);
  });
});

it('brings what the library prints into the log', () => {
  const log = { warn: vi.fn() };
  const original = { error: console.error, warn: console.warn };
  const error = new Error('broken');
  captureConsole(log as never);
  console.error('closing', error);
  Object.assign(console, original);
  expect(log.warn).toHaveBeenCalledWith({ err: error, reason: 'closing' }, 'collaboration library');
});
