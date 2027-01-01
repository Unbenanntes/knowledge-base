// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Frame rate of a real editor while others type. Usage: browser.ts [others,others,...] [paragraphs]
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { temporaryDirectory } from '@kb/service/testing';
import { chromium } from 'playwright';
import { build, preview } from 'vite';
import { wait } from './raw-client.ts';

const sizes = (process.argv[2] ?? '0,9,49').split(',').map(Number);
const paragraphs = process.argv[3] ?? '50';
const PER_THREAD = 10;
const SLOTS = 4000;
const MS = 5000;

await using directory = await temporaryDirectory();
const root = join(import.meta.dirname, '../page');
await build({
  root,
  logLevel: 'error',
  build: { outDir: directory.path, emptyOutDir: false, minify: !process.env.PROFILE },
});
const site = await preview({
  root,
  logLevel: 'error',
  build: { outDir: directory.path },
  preview: { host: '127.0.0.1', port: 0 },
});
const { port } = site.httpServer.address() as { port: number };
const browser = await chromium.launch({ channel: 'chromium' });
console.log(`Chromium ${browser.version()}, ${paragraphs} paragraphs`);

const rows: object[] = [];
for (const others of sizes) {
  const server = fork(join(import.meta.dirname, 'load-server.ts'), {
    env: { ...process.env, PARAGRAPHS: paragraphs },
  });
  const [url] = (await once(server, 'message')) as [string];
  const sent = new SharedArrayBuffer(others * SLOTS * 8);
  const workers = Array.from(
    { length: Math.ceil(others / PER_THREAD) },
    (_, i) =>
      new Worker(join(import.meta.dirname, 'load-client.ts'), {
        workerData: {
          url,
          first: i * PER_THREAD,
          count: Math.min(PER_THREAD, others - i * PER_THREAD),
          sent,
          slots: SLOTS,
          keysPerSecond: 5,
        },
      }),
  );
  await Promise.all(workers.map((worker) => once(worker, 'message')));
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', (error) => {
    console.error(error);
  });
  await page.goto(`http://127.0.0.1:${String(port)}/?server=${encodeURIComponent(url)}`);
  await page.waitForFunction(() => 'ready' in window);
  await page.evaluate('focusEditor()');
  workers.forEach((worker) => {
    worker.postMessage('type');
  });
  const cdp = await page.context().newCDPSession(page);
  for (const slowdown of [1, 4]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: slowdown });
    await wait(1500);
    if (process.env.PROFILE) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.start');
    }
    const result = page.evaluate<object>(`measure(${String(MS)})`);
    const typing = new AbortController();
    const typed = (async () => {
      while (!typing.signal.aborted) {
        await page.keyboard.press('b');
        await wait(200);
      }
    })();
    const measured = await result;
    typing.abort();
    await typed;
    rows.push({ others, slowdown, ...measured });
    if (process.env.PROFILE) {
      const { profile } = await cdp.send('Profiler.stop');
      const self = new Map<string, number>();
      const names = new Map(profile.nodes.map(({ id, callFrame }) => [id, callFrame.functionName]));
      profile.samples?.forEach((id, i) => {
        const name = names.get(id) ?? '';
        self.set(name, (self.get(name) ?? 0) + (profile.timeDeltas?.[i] ?? 0) / 1000);
      });
      console.table([...self].sort((a, b) => b[1] - a[1]).slice(0, 15));
    }
  }
  if (others === sizes.at(-1) && process.env.SCREENSHOT)
    await page.screenshot({ path: process.env.SCREENSHOT });
  await page.close();
  await Promise.all(workers.map((worker) => worker.terminate()));
  server.kill();
}
console.table(rows);
await browser.close();
await site.close();
