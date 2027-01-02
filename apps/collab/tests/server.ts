// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { createServer as createTcpServer, connect as connectTcp, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { createAuth } from '@kb/auth';
import type { DocumentAccess, FindDocumentAccess } from '@kb/authz';
import { testDatabase } from '@kb/db/testing';
import { createLog, createServer } from '@kb/service';
import { expect, vi } from 'vitest';
import { addCollab } from '../src/app.ts';
import { Client } from './client.ts';

export const ORIGIN = 'https://kb.example.org';
const PASSWORD = 'correct horse 1';
const SECRET = 'x'.repeat(32);

/** Stands between the service and the database, and can stop passing anything on. */
async function createCable(target: URL) {
  const sockets = new Set<Socket>();
  let isFrozen = false;
  const server = createTcpServer((near) => {
    const far = connectTcp(Number(target.port), target.hostname);
    for (const [from, to] of [
      [near, far],
      [far, near],
    ] as const) {
      sockets.add(from);
      from.on('data', (data) => to.write(data));
      from.on('error', () => undefined);
      from.on('close', () => {
        sockets.delete(from);
        to.destroy();
      });
      if (isFrozen) from.pause();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = new URL(target);
  url.hostname = '127.0.0.1';
  url.port = String((server.address() as AddressInfo).port);
  return {
    url: url.href,
    freeze() {
      isFrozen = true;
      for (const socket of sockets) socket.pause();
    },
    thaw() {
      isFrozen = false;
      for (const socket of sockets) socket.resume();
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/** Answers each request on its own. */
export const eachAccess =
  (
    find: (userId: string, documentId: string) => DocumentAccess | Promise<DocumentAccess>,
  ): FindDocumentAccess =>
  (requests) =>
    Promise.all(requests.map(async ({ userId, documentId }) => find(userId, documentId)));

export interface Person {
  id: string;
  cookie: string;
}

/** The collaboration server with its own database. `access` decides who may open what. */
export async function testCollab(access?: FindDocumentAccess) {
  const database = await testDatabase();
  const cable = await createCable(new URL(database.url));
  const log: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      log.push(chunk.toString());
      done();
    },
  });
  const app = createServer(createLog('collab', destination));
  addCollab(app, { databaseUrl: cable.url, authSecret: SECRET, publicUrl: ORIGIN }, access);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as AddressInfo;
  const clients: Client[] = [];

  // What the API does, past the cable.
  const auth = createAuth({
    db: database.db,
    secret: SECRET,
    publicUrl: ORIGIN,
    allowPublicSignup: true,
    onError: () => undefined,
  });
  const dial = (
    headers: Record<string, string | undefined>,
    path = '/collab',
  ): { client: Client; status: Promise<number> } => {
    const all: Record<string, string | undefined> = { origin: ORIGIN, ...headers };
    const sent = Object.entries(all).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, value] as const],
    );
    const client = new Client(`ws://127.0.0.1:${String(port)}${path}`, Object.fromEntries(sent));
    clients.push(client);
    return { client, status: client.handshake() };
  };
  const server = {
    app,
    auth,
    cable,
    database,
    log,
    dial,
    /** Creates an account and signs in. The first one owns the workspace. */
    async person(name: string): Promise<Person> {
      const email = `${name}@example.org`;
      const created = await auth.signUp({ name, email, password: PASSWORD });
      if (created.status !== 'created') throw new Error(created.status);
      return { id: created.userId, cookie: await server.signIn(name) };
    },
    async signIn(name: string): Promise<string> {
      const result = await auth.signIn({ email: `${name}@example.org`, password: PASSWORD });
      if (result.status !== 'ok') throw new Error(result.status);
      return result.cookies.map((cookie) => cookie.split(';')[0]).join('; ');
    },
    async connect(cookie: string, ...documents: string[]): Promise<Client> {
      const { client, status } = dial({ cookie });
      expect(await status).toBe(101);
      for (const document of documents) client.open(document);
      await vi.waitFor(() => {
        expect(client.answers.size).toBe(documents.length);
      });
      return client;
    },
    /** TCP connections that the server still holds. */
    countSockets: () =>
      new Promise<number>((resolve) => {
        app.server.getConnections((_error, count) => {
          resolve(count);
        });
      }),
    async [Symbol.asyncDispose]() {
      cable.thaw();
      await Promise.all(clients.map((client) => client.end()));
      await app.close();
      await cable.close();
      await database[Symbol.asyncDispose]();
    },
  };
  await vi.waitFor(
    async () => {
      // 503 until the first look at the sessions is done.
      expect(await dial({}).status).toBe(401);
    },
    { timeout: 3000 },
  );
  return server;
}
