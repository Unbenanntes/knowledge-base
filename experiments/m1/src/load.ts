// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// How many people can type in one document? Usage: load.ts [people,people,...] [seconds]
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { wait } from './raw-client.ts';

const sizes = (process.argv[2] ?? '10,50,100,200').split(',').map(Number);
const seconds = Number(process.argv[3] ?? 8);
const PER_THREAD = 10;
const slots = 4000;
interface Result {
  latencies: number[];
  disconnects: number;
  typed: number;
  text: string;
  same: boolean;
}

const rows = [];
for (const people of sizes) {
  const server = fork(join(import.meta.dirname, 'load-server.ts'));
  const [url] = (await once(server, 'message')) as [string];
  const sent = new SharedArrayBuffer(people * slots * 8);
  const workers = Array.from(
    { length: Math.ceil(people / PER_THREAD) },
    (_, i) =>
      new Worker(join(import.meta.dirname, 'load-client.ts'), {
        workerData: {
          url,
          first: i * PER_THREAD,
          count: Math.min(PER_THREAD, people - i * PER_THREAD),
          sent,
          slots,
          keysPerSecond: 5,
        },
      }),
  );
  await Promise.all(workers.map((w) => once(w, 'message')));
  workers.forEach((w) => {
    w.postMessage('type');
  });
  await wait(2000);
  workers.forEach((w) => {
    w.postMessage('record');
  });
  server.send('start');
  await wait(seconds * 1000);
  const load = once(server, 'message');
  server.send('stop');
  const [stats] = (await load) as [object];
  const results = Promise.all(
    workers.map(async (w) => ((await once(w, 'message')) as [Result])[0]),
  );
  workers.forEach((w) => {
    w.postMessage('stop');
  });
  const all = await results;
  const l = all.flatMap((r) => r.latencies).sort((a, b) => a - b);
  const at = (q: number) =>
    Math.round((l[Math.min(l.length - 1, Math.floor(l.length * q))] ?? NaN) * 10) / 10;
  rows.push({
    people,
    samples: l.length,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: at(1),
    disconnects: all.reduce((n, r) => n + r.disconnects, 0),
    converged: all.every((r) => r.same) && new Set(all.map((r) => r.text)).size === 1,
    ...stats,
  });
  await Promise.all(workers.map((w) => w.terminate()));
  server.kill();
}
console.table(rows);
