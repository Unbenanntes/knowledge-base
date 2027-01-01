// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// How fast does a revoked session lose its WebSocket, and what happens when something is broken?
import { randomBytes } from 'node:crypto';
import { Server, type Hocuspocus } from '@hocuspocus/server';
import { hash, verify } from '@node-rs/argon2';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import * as encoding from 'lib0/encoding';
import pg from 'pg';
import { Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { docker, startPostgres } from './containers.ts';
import {
  AWARENESS,
  RawClient,
  SYNC,
  UPDATE,
  frame,
  insertion,
  syncFrame,
  wait,
} from './raw-client.ts';

const SWEEP_MS = 2000;
const MAX_UNCHECKED_MS = 4000;
const ORIGIN = 'http://kb.test';

const database = await startPostgres();
const pool = new pg.Pool({
  connectionString: database.connectionString,
  max: 10,
  connectionTimeoutMillis: 1000,
  query_timeout: 1000,
});
pool.on('error', () => undefined);

const options = {
  database: pool,
  baseURL: ORIGIN,
  secret: randomBytes(32).toString('hex'),
  emailAndPassword: {
    enabled: true,
    password: {
      hash: (password: string) => hash(password),
      verify: ({ hash: stored, password }: { hash: string; password: string }) =>
        verify(stored, password),
    },
  },
  rateLimit: { enabled: false },
  telemetry: { enabled: false },
};
const auth = betterAuth(options);
await (await getMigrations(options)).runMigrations();
// A trigger, so that every way to delete a session is covered, also a cascade or plain SQL.
await pool.query(`
  create function session_revoked() returns trigger language plpgsql as
    $$ begin perform pg_notify('session_revoked', old.id); return old; end $$;
  create trigger session_revoked after delete on session for each row execute function session_revoked();
`);

interface Context {
  sessionId: string;
  name: string;
  revoked: boolean;
  clientId?: number;
}
type Connection = ReturnType<
  NonNullable<ReturnType<Hocuspocus['documents']['get']>>['getConnections']
>[number];

let hardClose = true;
let guardWrites = true;
let authDelay = 0;
const server = new Server<Context>({
  quiet: true,
  address: '127.0.0.1',
  port: 0,
  stopOnSignals: false,
  async onAuthenticate({ requestHeaders }) {
    if (requestHeaders.get('origin') !== ORIGIN) throw new Error('wrong origin');
    const found = await auth.api.getSession({ headers: requestHeaders });
    if (!found) throw new Error('no session');
    await wait(authDelay);
    return { sessionId: found.session.id, name: found.user.name, revoked: false };
  },
  beforeHandleMessage({ context }) {
    if (guardWrites && context.revoked) throw new Error('revoked');
    return Promise.resolve();
  },
  // A connection may speak for one client ID only, and under the name of its account.
  beforeHandleAwareness({ context, states, removedClients, awareness }) {
    if (!context) return Promise.resolve();
    for (const id of [...states.keys(), ...removedClients]) {
      if (context.clientId === undefined && !awareness.getStates().has(id)) context.clientId = id;
      if (id !== context.clientId) {
        states.delete(id);
        removedClients.delete(id);
      }
    }
    for (const state of states.values()) state['user'] = { name: context.name };
    return Promise.resolve();
  },
});
await server.listen();
const url = server.webSocketURL;

const connections = () =>
  [...server.hocuspocus.documents.values()].flatMap((d) => d.getConnections() as Connection[]);
function disconnect(connection: Connection): void {
  (connection.context as Context).revoked = true;
  const socket = connection.webSocket as unknown as {
    close(code: number, reason: string): void;
    terminate?(): void;
  };
  connection.close({ code: 4401, reason: 'session revoked' });
  if (!hardClose) return;
  socket.close(4401, 'session revoked');
  setTimeout(() => socket.terminate?.(), 1000).unref();
}
const disconnectSession = (id: string) => {
  for (const c of connections()) if ((c.context as Context).sessionId === id) disconnect(c);
};

let listening = true;
let listener: pg.Client | undefined;
async function listen(): Promise<void> {
  if (!listening) return;
  const client = new pg.Client({
    connectionString: database.connectionString,
    connectionTimeoutMillis: 1000,
  });
  listener = client;
  client.on('notification', ({ payload }) => {
    if (payload) disconnectSession(payload);
  });
  client.on('error', () => undefined);
  client.on('end', () => setTimeout(() => void listen(), 500));
  await client.connect().then(
    () => client.query('listen session_revoked'),
    () => undefined,
  );
}
await listen();

let lastCheck = performance.now();
let sweeping = true;
async function sweep(): Promise<void> {
  const open = connections();
  const ids = [...new Set(open.map((c) => (c.context as Context).sessionId))];
  try {
    const { rows } = await pool.query<{ id: string }>(
      'select id from session where id = any($1) and "expiresAt" > now()',
      [ids],
    );
    const valid = new Set(rows.map((row) => row.id));
    for (const c of open) if (!valid.has((c.context as Context).sessionId)) disconnect(c);
    lastCheck = performance.now();
  } catch {
    // Nobody can say whether the sessions are still valid.
    if (performance.now() - lastCheck > MAX_UNCHECKED_MS - SWEEP_MS) open.forEach(disconnect);
  }
}
const timer = setInterval(() => {
  if (sweeping) void sweep();
}, SWEEP_MS);

let users = 0;
async function signUp(): Promise<{ cookie: string; userId: string }> {
  const name = `user-${String(users++)}`;
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ name, email: `${name}@kb.test`, password: 'correct horse 1' }),
    }),
  );
  if (!response.ok) throw new Error(await response.text());
  const { user } = (await response.json()) as { user: { id: string } };
  return {
    userId: user.id,
    cookie: response.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
  };
}
async function connect(cookie: string, document: string, origin = ORIGIN): Promise<RawClient> {
  const client = await new RawClient(url, { cookie, origin }).open();
  client.authenticate(document, 'cookie');
  return client;
}
const summary = (values: number[]) => {
  const v = values.toSorted((a, b) => a - b);
  const at = (q: number) => Math.round(v[Math.min(v.length - 1, Math.floor(q * v.length))] ?? NaN);
  return `n=${String(v.length)} p50=${String(at(0.5))} p95=${String(at(0.95))} max=${String(at(1))} ms`;
};
const report: Record<string, unknown> = {};

/** Connects 20 users with 3 sockets each, revokes them, and measures until the client sees the end. */
async function measure(
  label: string,
  prepare: () => void | Promise<void> = () => undefined,
  limit = 8000,
  offset = 0,
): Promise<RawClient[]> {
  const people = await Promise.all(Array.from({ length: 20 }, signUp));
  const clients = (
    await Promise.all(
      people.map(({ cookie }) =>
        Promise.all([1, 2, 3].map((i) => connect(cookie, `doc-${String(i)}`))),
      ),
    )
  ).flat();
  await wait(300);
  const open = connections().length;
  await prepare();
  await wait(offset);
  const started = performance.now();
  await pool
    .query('delete from session where "userId" = any($1)', [people.map((p) => p.userId)])
    .catch(() => undefined);
  while (clients.some((c) => !c.closed) && performance.now() - started < limit) await wait(5);
  const times = clients.filter((c) => c.closed).map((c) => (c.closed?.at ?? 0) - started);
  report[label] =
    `${String(open)} open, closed: ${summary(times)}${times.length < clients.length ? `, STILL OPEN: ${String(clients.length - times.length)}` : ''}`;
  clients.forEach((c) => {
    c.socket.terminate();
  });
  await wait(200);
  return clients;
}

{
  // Sign-in facts.
  const { cookie } = await signUp();
  const headers = new Headers({ cookie });
  report['session valid'] = (await auth.api.getSession({ headers })) !== null;
  const { rows } = await pool.query<{ token: string }>(
    'select token from session order by "createdAt" desc limit 1',
  );
  report['database stores the token in plain text'] = decodeURIComponent(cookie).includes(
    rows[0]?.token ?? '?',
  );
  await pool.query('delete from session');
  report['HTTP check right after revocation'] =
    (await auth.api.getSession({ headers })) === null ? 'refused' : 'STILL VALID';
  const forged = await connect((await signUp()).cookie, 'origin', 'http://evil.test');
  await wait(200);
  report['WebSocket from a foreign origin'] = connections().length === 0 ? 'refused' : 'ACCEPTED';
  forged.socket.terminate();
  const stolen = `better-auth.session_token=${rows[0]?.token ?? ''}`;
  await pool.query('select 1');
  report['token from the database without the cookie signature'] =
    (await auth.api.getSession({ headers: new Headers({ cookie: stolen }) })) === null
      ? 'refused'
      : 'ACCEPTED';
}

hardClose = false;
sweeping = false;
await measure('connection.close() alone', undefined, 3000);
hardClose = true;
await measure('notification, hard close');
{
  // Clients that stop reading never answer the closing handshake. Only the server can tell.
  const count = () =>
    new Promise<number>((done) => {
      server.httpServer.getConnections((_, n) => {
        done(n);
      });
    });
  const people = await Promise.all(Array.from({ length: 20 }, () => signUp()));
  const clients = await Promise.all(people.map(({ cookie }) => connect(cookie, 'stuck')));
  await wait(300);
  const before = await count();
  clients.forEach((c) => {
    c.socket.pause();
  });
  const started = performance.now();
  await pool.query('delete from session');
  while ((await count()) > before - 20 && performance.now() - started < 8000) await wait(5);
  report['unresponsive clients'] =
    `TCP connections ${String(before)} -> ${String(await count())} after ${String(Math.round(performance.now() - started))} ms`;
  clients.forEach((c) => {
    c.socket.terminate();
  });
  await wait(200);
}
sweeping = true;
await measure('notification lost, sweep only', async () => {
  listening = false;
  await listener?.end();
  await wait(300);
});
listening = true;
await listen();
await measure('database frozen: fail closed', () => {
  docker('pause', database.id);
});
docker('unpause', database.id);
await wait(2500);

{
  // A session revoked between the check and the registration of the connection.
  sweeping = true;
  authDelay = 500;
  const { cookie, userId } = await signUp();
  const client = await connect(cookie, 'race');
  await wait(200);
  const started = performance.now();
  await pool.query('delete from session where "userId" = $1', [userId]);
  while (!client.closed && performance.now() - started < 8000) await wait(5);
  report['revoked while connecting'] = client.closed
    ? `closed after ${String(Math.round(client.closed.at - started))} ms`
    : 'STILL OPEN';
  authDelay = 0;
}
for (guardWrites of [false, true]) {
  // Writes that were already queued.
  const { cookie, userId } = await signUp();
  const name = `queue-${String(guardWrites)}`;
  const client = await connect(cookie, name);
  await wait(200);
  const document = server.hocuspocus.documents.get(name);
  const [connection] = connections().filter(
    (c) => (c.context as Context).name === `user-${String(users - 1)}`,
  );
  for (let i = 0; i < 3000; i++)
    connection?.handleMessage(syncFrame(name, SYNC, UPDATE, insertion('X')));
  const atClose = document?.getText('body').length ?? 0;
  disconnectSession((connection?.context as Context).sessionId);
  await wait(500);
  report[`queued writes applied after the close, guard ${guardWrites ? 'on' : 'off'}`] =
    `${String((document?.getText('body').length ?? 0) - atClose)} of 3000`;
  await pool.query('delete from session where "userId" = $1', [userId]);
  client.socket.terminate();
}
{
  // Presence with the hook above.
  const [a, b] = await Promise.all([signUp(), signUp()]);
  const names = () =>
    JSON.stringify([...(server.hocuspocus.documents.get('presence')?.awareness.getStates() ?? [])]);
  const send = async (c: RawClient, id: number, clock: number, name: string) => {
    const awareness = new Awareness(new Y.Doc());
    awareness.states.set(id, { user: { name } });
    awareness.meta.set(id, { clock, lastUpdated: 0 });
    const update = encodeAwarenessUpdate(awareness, [id]);
    awareness.destroy();
    c.socket.send(
      frame('presence', (e) => {
        encoding.writeVarUint(e, AWARENESS);
        encoding.writeVarUint8Array(e, update);
      }),
    );
    await wait(80);
  };
  const first = await connect(a.cookie, 'presence');
  await wait(100);
  await send(first, 111, 1, 'x');
  const second = await connect(b.cookie, 'presence');
  await wait(100);
  await send(second, 222, 1, 'The boss');
  await send(second, 111, 9, 'Forged');
  report['presence with the hook'] = names();
}
{
  // Password hashing.
  const times: number[] = [];
  for (let i = 0; i < 10; i++) {
    const t = performance.now();
    await hash('correct horse 1');
    times.push(performance.now() - t);
  }
  report['argon2id hash'] =
    `${summary(times)}, ${(await hash('x')).split('$').slice(1, 4).join(' ')}`;
}
console.log(report);
clearInterval(timer);
database.stop();
process.exit(0);
