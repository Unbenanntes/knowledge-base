// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Can a read-only connection change a document? Every attack must leave the server document and
// the other clients untouched; the same frame from a writer must work, or the attack proves nothing.
import { Server } from '@hocuspocus/server';
import * as encoding from 'lib0/encoding';
import { Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import {
  AWARENESS,
  BROADCAST_STATELESS,
  RawClient,
  STATELESS,
  STEP2,
  SYNC,
  SYNC_REPLY,
  UPDATE,
  frame,
  insertion,
  syncFrame,
  wait,
} from './raw-client.ts';

const stateless: string[] = [];
const server = new Server({
  quiet: true,
  address: '127.0.0.1',
  port: 0,
  onAuthenticate({ token, connectionConfig }) {
    if (token !== 'writer' && token !== 'reader') throw new Error('unknown token');
    connectionConfig.readOnly = token === 'reader';
    return Promise.resolve({ token });
  },
  onStateless({ payload }) {
    stateless.push(payload);
    return Promise.resolve();
  },
});
await server.listen();
const url = server.webSocketURL;
const text = (name: string) => server.hocuspocus.documents.get(name)?.getText('body').toString();

function awarenessOf(clientId: number, clock: number, state: object | null): Uint8Array {
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  awareness.states.set(clientId, state ?? {});
  awareness.meta.set(clientId, { clock, lastUpdated: Date.now() });
  if (!state) awareness.states.delete(clientId);
  const update = encodeAwarenessUpdate(awareness, [clientId]);
  awareness.destroy();
  return update;
}

const attacks: Record<string, (name: string) => Uint8Array> = {
  update: (n) => syncFrame(n, SYNC, UPDATE, insertion('X')),
  'sync step 2': (n) => syncFrame(n, SYNC, STEP2, insertion('X')),
  'update as sync reply': (n) => syncFrame(n, SYNC_REPLY, UPDATE, insertion('X')),
  'sync step 2 as sync reply': (n) => syncFrame(n, SYNC_REPLY, STEP2, insertion('X')),
};
const rows: { attack: string; writer: string; reader: string; observerGotUpdates: number }[] = [];
let n = 0;
for (const [attack, build] of Object.entries(attacks)) {
  const result: Record<string, string> = {};
  let seen = 0;
  for (const role of ['writer', 'reader']) {
    const name = `doc-${String(n++)}`;
    const observer = await new RawClient(url).open();
    observer.authenticate(name, 'reader');
    const client = await new RawClient(url).open();
    client.authenticate(name, role);
    await wait(80);
    const before = observer.types.length;
    client.socket.send(build(name));
    await wait(80);
    result[role] = text(name) === 'X' ? 'applied' : 'dropped';
    if (role === 'reader') seen = observer.types.slice(before).filter((t) => t === SYNC).length;
    observer.socket.close();
    client.socket.close();
  }
  rows.push({
    attack,
    writer: result['writer'] ?? '',
    reader: result['reader'] ?? '',
    observerGotUpdates: seen,
  });
}
console.table(rows);

const facts: Record<string, unknown> = {};
{
  // Before and without authentication.
  const name = 'doc-unauthenticated';
  const writer = await new RawClient(url).open();
  writer.authenticate(name, 'writer');
  const stranger = await new RawClient(url).open();
  stranger.socket.send(syncFrame(name, SYNC, UPDATE, insertion('X')));
  await wait(50);
  stranger.authenticate(name, 'nobody');
  await wait(100);
  stranger.socket.send(syncFrame(name, SYNC, UPDATE, insertion('X')));
  await wait(100);
  facts['write without valid token'] = text(name) === '' ? 'dropped' : 'APPLIED';
  const early = await new RawClient(url).open();
  early.socket.send(syncFrame(name, SYNC, UPDATE, insertion('X')));
  early.authenticate(name, 'reader');
  await wait(100);
  facts['write queued before a reader authenticates'] = text(name) === '' ? 'dropped' : 'APPLIED';
}
{
  // One socket, two documents, different rights.
  const client = await new RawClient(url).open();
  client.authenticate('doc-a', 'reader');
  client.authenticate('doc-b', 'writer');
  await wait(80);
  client.socket.send(syncFrame('doc-a', SYNC, UPDATE, insertion('X')));
  client.socket.send(syncFrame('doc-b', SYNC, UPDATE, insertion('X')));
  await wait(80);
  facts['reader of A, writer of B on one socket'] =
    `A ${text('doc-a') === '' ? 'dropped' : 'APPLIED'}, B ${text('doc-b') === 'X' ? 'applied' : 'dropped'}`;
}
{
  // A writer loses the right while connected.
  const name = 'doc-downgrade';
  const client = await new RawClient(url).open();
  client.authenticate(name, 'writer');
  await wait(80);
  for (const c of server.hocuspocus.documents.get(name)?.getConnections() ?? []) c.readOnly = true;
  client.socket.send(syncFrame(name, SYNC, UPDATE, insertion('X')));
  await wait(80);
  facts['write after setting readOnly on the open connection'] =
    text(name) === '' ? 'dropped' : 'APPLIED';
}
{
  // Presence and messages.
  const name = 'doc-presence';
  const writer = await new RawClient(url).open();
  writer.authenticate(name, 'writer');
  await wait(50);
  const send = (c: RawClient, update: Uint8Array) => {
    c.socket.send(
      frame(name, (e) => {
        encoding.writeVarUint(e, AWARENESS);
        encoding.writeVarUint8Array(e, update);
      }),
    );
  };
  send(writer, awarenessOf(111, 1, { user: 'Writer' }));
  const reader = await new RawClient(url).open();
  reader.authenticate(name, 'reader');
  await wait(80);
  const states = () =>
    JSON.stringify([...(server.hocuspocus.documents.get(name)?.awareness.getStates() ?? [])]);
  send(reader, awarenessOf(222, 1, { user: 'The boss' }));
  await wait(50);
  facts['reader claims another name'] = states().includes('The boss') ? 'ACCEPTED' : 'dropped';
  send(reader, awarenessOf(111, 9, { user: 'Forged' }));
  await wait(50);
  facts["reader overwrites the writer's presence"] = states().includes('Forged')
    ? 'ACCEPTED'
    : 'dropped';
  reader.socket.send(
    frame(name, (e) => {
      encoding.writeVarUint(e, STATELESS);
      encoding.writeVarString(e, 'hi');
    }),
  );
  await wait(50);
  facts['reader sends a stateless message'] =
    stateless.length > 0 ? 'reaches the onStateless hook' : 'dropped';
  const before = writer.types.length;
  reader.socket.send(
    frame(name, (e) => {
      encoding.writeVarUint(e, BROADCAST_STATELESS);
      encoding.writeVarString(e, 'hi');
    }),
  );
  await wait(50);
  facts['reader broadcasts to everyone'] = writer.types.slice(before).includes(STATELESS)
    ? 'ACCEPTED'
    : 'dropped';
}
console.log(facts);
await server.destroy();
process.exit(0);
