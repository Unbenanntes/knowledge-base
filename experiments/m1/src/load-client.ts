// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// A thread with several simulated people, each with a real provider and a real Yjs document.
import { parentPort, workerData } from 'node:worker_threads';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import * as Y from 'yjs';

const { url, first, count, sent, slots, keysPerSecond } = workerData as {
  url: string;
  first: number;
  count: number;
  sent: SharedArrayBuffer;
  slots: number;
  keysPerSecond: number;
};
const times = new Float64Array(sent);
const now = () => performance.timeOrigin + performance.now();
const latencies: number[] = [];
let recording = false;
let disconnects = 0;
let typed = 0;

const people = await Promise.all(
  Array.from({ length: count }, async (_, i) => {
    const index = first + i;
    const document = new Y.Doc();
    document.clientID = index + 1;
    const websocketProvider = new HocuspocusProviderWebsocket({ url });
    const provider = new HocuspocusProvider({
      websocketProvider,
      name: 'load',
      document,
      token: 'x',
    });
    provider.attach();
    provider.setAwarenessField('user', { name: `Person ${String(index)}`, color: '#305500' });
    await new Promise<void>((resolve) => {
      provider.on('synced', () => {
        resolve();
      });
    });
    provider.on('disconnect', () => {
      disconnects++;
    });
    document.on('update', (update: Uint8Array, origin: unknown) => {
      if (!recording || origin !== provider) return;
      const arrived = now();
      for (const { id, length } of Y.decodeUpdate(update).structs) {
        for (let c = id.clock; c < id.clock + length; c++) {
          const at = times[(id.client - 1) * slots + c];
          if (at) latencies.push(arrived - at);
        }
      }
    });
    const text = (document.getXmlFragment('default').get(index % 50) as Y.XmlElement).get(
      0,
    ) as Y.XmlText;
    return { index, document, provider, text };
  }),
);
parentPort?.postMessage('ready');

const timers: NodeJS.Timeout[] = [];
parentPort?.on('message', (message) => {
  if (message === 'type') {
    for (const { index, document, provider, text } of people) {
      const key = () => {
        const clock = Y.getState(document.store, document.clientID);
        times[index * slots + clock] = now();
        text.insert(text.length, 'a');
        const at = Y.relativePositionToJSON(
          Y.createRelativePositionFromTypeIndex(text, text.length),
        ) as object;
        provider.setAwarenessField('cursor', { anchor: at, head: at });
        typed++;
      };
      const interval = 1000 / keysPerSecond;
      setTimeout(() => {
        timers.push(setInterval(key, interval));
      }, Math.random() * interval);
    }
  } else if (message === 'record') {
    recording = true;
  } else {
    timers.forEach(clearInterval);
    setTimeout(() => {
      const hashes = people.map(({ document }) =>
        JSON.stringify(document.getXmlFragment('default')),
      );
      parentPort?.postMessage({
        latencies,
        disconnects,
        typed,
        text: hashes[0],
        same: new Set(hashes).size === 1,
      });
    }, 1500);
  }
});
