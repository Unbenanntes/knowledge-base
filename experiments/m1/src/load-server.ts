// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// The collaboration server alone in its process, reporting its own load to the parent.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { Server } from '@hocuspocus/server';
import * as Y from 'yjs';

let stored = 0;
const server = new Server({
  quiet: true,
  address: '127.0.0.1',
  port: 0,
  flushDelay: Number(process.env.FLUSH ?? 0),
  debounce: 2000,
  // Typing never pauses here, so without this nothing is stored during the measurement.
  maxDebounce: 3000,
  onAuthenticate: () => Promise.resolve({ revoked: false }),
  beforeHandleMessage: () => Promise.resolve(),
  beforeHandleAwareness: () => Promise.resolve(),
  onLoadDocument({ document }) {
    // Paragraphs of 99 characters.
    const fragment = document.getXmlFragment('default');
    fragment.insert(
      0,
      Array.from({ length: Number(process.env.PARAGRAPHS ?? 50) }, () => {
        const paragraph = new Y.XmlElement('paragraph');
        paragraph.insert(0, [new Y.XmlText('知识库'.repeat(33))]);
        return paragraph;
      }),
    );
    return Promise.resolve();
  },
  onStoreDocument({ document }) {
    stored = Y.encodeStateAsUpdate(document).length;
    return Promise.resolve();
  },
});
await server.listen();
const delay = monitorEventLoopDelay({ resolution: 1 });
let cpu = process.cpuUsage();
let at = performance.now();
process.on('message', (message) => {
  if (message === 'start') {
    delay.reset();
    delay.enable();
    cpu = process.cpuUsage();
    at = performance.now();
  } else {
    const used = process.cpuUsage(cpu);
    process.send?.({
      cpuPercent: Math.round((used.user + used.system) / 10 / (performance.now() - at)),
      loopP99: Math.round(delay.percentile(99) / 1e5) / 10,
      rssMb: Math.round(process.memoryUsage().rss / 1e6),
      storedKb: Math.round(stored / 1000),
    });
  }
});
process.send?.(server.webSocketURL);
